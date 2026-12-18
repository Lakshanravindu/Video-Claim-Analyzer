import {useEffect,useRef,useState,type RefObject} from 'react'
import {Eye,Volume2,Gauge,Frame,ArrowUp,RotateCcw,Move,MessageCircle} from 'lucide-react'
import {landmarker,yawOf} from './Live'
import {AudioMeter,CueEngine,CUES,cameraFacing,FAST_RATE,QUIET_SNR,type CueKey} from './cues'

const ICONS:Record<CueKey,typeof Eye>={frame:Frame,eyes:Eye,centre:Move,head_down:ArrowUp,head_tilt:RotateCcw,louder:Volume2,slower:Gauge,continue:MessageCircle}
export type CueStats={cue:CueKey|null;eyeContact:number|null;clarity:number|null;rate:number|null;faces:number}

/**
 * Watches the camera preview and microphone while recording and returns the current cue.
 * The face mesh runs about ten times a second; loudness is read on every animation frame.
 * Nothing is stored except running counts for this recording.
 */
export function useLiveCues(video:RefObject<HTMLVideoElement|null>,stream:MediaStream|null,enabled:boolean){
  const [stats,setStats]=useState<CueStats>({cue:null,eyeContact:null,clarity:null,rate:null,faces:1})
  const engine=useRef(new CueEngine())
  useEffect(()=>{
    if(!enabled||!stream){setStats(s=>({...s,cue:null}));return}
    let stop=false,frame=0,lastFace=0
    const meter=new AudioMeter()
    let model:Awaited<ReturnType<typeof landmarker>>|undefined
    landmarker().then(m=>{model=m}).catch(()=>{})
    const audio=new AudioContext()
    const analyser=audio.createAnalyser()
    analyser.fftSize=2048
    audio.createMediaStreamSource(stream).connect(analyser)
    const samples=new Float32Array(analyser.fftSize)
    let facing=0,readable=0
    let face={faces:1,facing:null as boolean|null,pitch:null as number|null,roll:null as number|null,centre:null as number|null}
    const tick=()=>{
      if(stop)return
      frame=requestAnimationFrame(tick)
      const t=performance.now()/1000
      analyser.getFloatTimeDomainData(samples)
      let sum=0
      for(const x of samples)sum+=x*x
      meter.push(t,10*Math.log10(sum/samples.length+1e-12))
      const v=video.current
      if(model&&v&&v.readyState>=2&&t-lastFace>=.1){
        lastFace=t
        try{
          const r=model.detectForVideo(v,performance.now())
          const n=r.faceLandmarks.length
          if(n!==1)face={faces:n,facing:null,pitch:null,roll:null,centre:null}
          else{
            const m=r.facialTransformationMatrixes?.[0]?.data
            const shapes:Record<string,number>={}
            for(const c of r.faceBlendshapes?.[0]?.categories||[])shapes[c.categoryName]=c.score
            const yaw=yawOf(m),pitch=m?Math.atan2(m[6],m[10])*180/Math.PI:null,roll=m?Math.atan2(m[1],m[0])*180/Math.PI:null
            const f=yaw!=null&&pitch!=null?cameraFacing({yaw,pitch,shapes}):null
            if(f!=null){readable++;facing+=+f}
            const xs=r.faceLandmarks[0].map(p=>p.x)
            face={faces:1,facing:f,pitch,roll,centre:(Math.min(...xs)+Math.max(...xs))/2}
          }
        }catch{model=undefined}
      }
      const clarity=meter.clarity(t),rate=meter.rate(t)
      const cue=engine.current.update({t,...face,clarity,silent:meter.silentFor(t),rate})
      setStats(s=>{
        const next={cue,eyeContact:readable>=10?facing/readable:null,clarity,rate,faces:face.faces}
        return s.cue===next.cue&&s.faces===next.faces&&Math.abs((s.eyeContact??-1)-(next.eyeContact??-1))<.01&&
          Math.abs((s.clarity??-99)-(next.clarity??-99))<1&&Math.abs((s.rate??-9)-(next.rate??-9))<.1?s:next
      })
    }
    frame=requestAnimationFrame(tick)
    return ()=>{stop=true;cancelAnimationFrame(frame);void audio.close()}
  },[enabled,stream,video])
  return {...stats,counts:engine.current.counts}
}

/** Cue pill over the preview and a strip of live readings under it. */
export function CueOverlay({stats}:{stats:CueStats}){
  const Icon=stats.cue?ICONS[stats.cue]:null
  return <div className="cue-pill" aria-live="polite">{stats.cue&&Icon&&<span key={stats.cue}><Icon/>{CUES[stats.cue].text}</span>}</div>
}
export function CueStrip({stats}:{stats:CueStats}){
  const pace=stats.rate==null?'—':stats.rate>FAST_RATE?'Fast':'OK'
  const voice=stats.clarity==null?'—':stats.clarity<QUIET_SNR?'Quiet':'Clear'
  return <div className="cue-strip">
    <span><Eye/>Eye contact <b>{stats.eyeContact==null?'—':Math.round(stats.eyeContact*100)+'%'}</b></span>
    <span><Volume2/>Voice <b>{voice}</b></span>
    <span><Gauge/>Pace <b>{pace}</b><small>approx.</small></span>
  </div>
}
