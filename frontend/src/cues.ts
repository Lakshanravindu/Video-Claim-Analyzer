/**
 * Live cues while recording an answer. Everything runs on this device: the face mesh on the camera
 * preview and a loudness envelope from the microphone. No audio, video or text leaves the browser,
 * so there is no live transcript; pace is estimated from loudness peaks (roughly one per syllable).
 * Thresholds are provisional.
 */

/** Same rule as camera_facing in backend/app/vision.py. */
export const LOOK=['eyeLookOutLeft','eyeLookOutRight','eyeLookInLeft','eyeLookInRight','eyeLookUpLeft','eyeLookUpRight','eyeLookDownLeft','eyeLookDownRight']
export function cameraFacing(f:{yaw:number;pitch:number;shapes:Record<string,number>}):boolean|null{
  // Scores here are 0–1.
  if(!LOOK.some(k=>k in f.shapes))return null
  if(Math.min(f.shapes.eyeBlinkLeft??0,f.shapes.eyeBlinkRight??0)>.55)return null
  const look=Math.max(0,...LOOK.map(k=>f.shapes[k]??0))
  return Math.abs(f.yaw)<=15&&Math.abs(f.pitch)<=15&&look<.45
}

const FRAME_WINDOW=10   // seconds of loudness kept
export const VOICE_DB=10      // a frame is voiced when it is this far above the noise floor
export const PEAK_DB=12, DIP_DB=3, PEAK_GAP=.1
// Browsers apply automatic gain, so loudness is judged against the background, not in absolute dBFS.
export const QUIET_SNR=15     // loud parts of speech less than this far above the noise floor are hard to hear
const percentile=(v:number[],p:number)=>{const s=[...v].sort((a,b)=>a-b);return s.length?s[Math.min(s.length-1,Math.floor(p*s.length))]:NaN}

/** Loudness frames (dBFS) from the microphone: noise floor, voicing, level and syllable-like peaks. */
export class AudioMeter{
  frames:{t:number;db:number}[]=[]
  peaks:number[]=[]
  floor=-60
  // Hysteresis peak picking: after a valley, the level must rise DIP_DB to start a peak,
  // and the peak counts once the level falls DIP_DB below it.
  private seeking:'peak'|'valley'='valley'
  private top={t:0,db:-Infinity}
  private valley=Infinity
  push(t:number,db:number){
    this.frames.push({t,db})
    while(this.frames.length&&this.frames[0].t<t-FRAME_WINDOW)this.frames.shift()
    if(this.frames.length%15===0)this.floor=Math.max(-75,Math.min(-30,percentile(this.frames.map(f=>f.db),.1)))
    if(this.seeking==='valley'){
      this.valley=Math.min(this.valley,db)
      if(db>=this.valley+DIP_DB){this.seeking='peak';this.top={t,db}}
    }else{
      if(db>this.top.db)this.top={t,db}
      if(db<=this.top.db-DIP_DB){
        const last=this.peaks[this.peaks.length-1]??-Infinity
        if(this.top.db>=this.floor+PEAK_DB&&this.top.t-last>=PEAK_GAP)this.peaks.push(this.top.t)
        this.seeking='valley';this.valley=db
      }
    }
    while(this.peaks.length&&this.peaks[0]<t-FRAME_WINDOW)this.peaks.shift()
  }
  voiced(since:number){return this.frames.filter(f=>f.t>=since&&f.db>=this.floor+VOICE_DB)}
  /** Seconds since the last voiced frame, or null before any speech. */
  silentFor(t:number){
    for(let i=this.frames.length-1;i>=0;i--)if(this.frames[i].db>=this.floor+VOICE_DB)return t-this.frames[i].t
    return null
  }
  /** How far the loud part of recent speech is above the noise floor (dB), or null with under a second of speech. */
  clarity(t:number,span=3){
    const v=this.voiced(t-span)
    return v.length>=30?percentile(v.map(f=>f.db),.9)-this.floor:null
  }
  /**
   * Syllable-like peaks per second over the last span seconds, pauses included as in words per minute,
   * or null with under 4 s of speech in the span. On a 4-minute speech this found 85% of the
   * transcript's syllables; 15-second estimates were within about 35 words a minute.
   */
  rate(t:number,span=10){
    if(!this.frames.length||t-this.frames[0].t<span*.9)return null
    const v=this.voiced(t-span)
    const step=(this.frames[this.frames.length-1].t-this.frames[0].t)/Math.max(1,this.frames.length-1)
    return v.length*step>=4?this.peaks.filter(p=>p>=t-span).length/span:null
  }
}

export type Observation={t:number;faces:number;facing:boolean|null;pitch:number|null;roll:number|null;centre:number|null
  clarity:number|null;silent:number|null;rate:number|null}
export type CueKey='frame'|'eyes'|'centre'|'head_down'|'head_tilt'|'louder'|'slower'|'continue'
export const CUES:Record<CueKey,{text:string;hold:number;rank:number}>={
  frame:{text:'Move into the frame',hold:1.5,rank:0},
  eyes:{text:'Look at the camera',hold:2,rank:1},
  louder:{text:'Speak a little louder',hold:2.5,rank:2},
  slower:{text:'Slow down a little',hold:3,rank:3},
  head_down:{text:'Lift your head',hold:2,rank:4},
  head_tilt:{text:'Straighten your head',hold:2.5,rank:5},
  centre:{text:'Move to the centre',hold:3,rank:6},
  continue:{text:'Keep going, or wrap up',hold:0,rank:7}}
/** Peaks per second above which the pace cue shows: about 220 words a minute (one word per 1.2 peaks). */
export const FAST_RATE=4.4
export const PAUSE_SEC=5
const LINGER=1.5

/** Turns observations into at most one cue at a time. A cue needs its condition for `hold` seconds. */
export class CueEngine{
  private since:Partial<Record<CueKey,number>>={}
  private shown:{key:CueKey;until:number}|null=null
  counts:Partial<Record<CueKey,number>>={}
  update(o:Observation):CueKey|null{
    const active:Record<CueKey,boolean>={
      frame:o.faces===0,
      eyes:o.faces===1&&o.facing===false,
      centre:o.faces===1&&o.centre!=null&&(o.centre<.22||o.centre>.78),
      // Positive pitch is the head lowered, as in the recording analysis.
      head_down:o.faces===1&&o.pitch!=null&&o.pitch>20,
      head_tilt:o.faces===1&&o.roll!=null&&Math.abs(o.roll)>15,
      louder:o.clarity!=null&&o.clarity<QUIET_SNR,
      slower:o.rate!=null&&o.rate>FAST_RATE,
      continue:o.silent!=null&&o.silent>=PAUSE_SEC}
    let best:CueKey|null=null
    for(const key of Object.keys(CUES) as CueKey[]){
      if(!active[key]){delete this.since[key];continue}
      this.since[key]??=o.t
      if(o.t-this.since[key]!>=CUES[key].hold&&(best==null||CUES[key].rank<CUES[best].rank))best=key
    }
    if(best){
      if(this.shown?.key!==best)this.counts[best]=(this.counts[best]||0)+1
      this.shown={key:best,until:o.t+LINGER}
      return best
    }
    if(this.shown&&o.t<this.shown.until)return this.shown.key
    this.shown=null
    return null
  }
}
