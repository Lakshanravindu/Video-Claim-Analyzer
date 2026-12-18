/**
 * Eyelid closure from face-mesh landmarks, the same rule as backend/app/movement.py (measurement 1.1).
 * Closure is the share of the eye's usual opening that is lost, averaged over both eyes. The usual
 * opening is the median of the readings seen within USUAL_SEC of the playhead. Only two numbers per
 * frame are kept, in memory, for this page; landmarks are not stored.
 */
export const CLOSED=.40,REOPEN=.30,USUAL_SEC=10,MIN_SAMPLES=10
const MAX_ROWS=20000
// Face-mesh indices per eye (person's left, then right): two corners, then two upper and two lower lid points.
export const EYELIDS=[[362,263,385,387,380,373],[33,133,160,158,144,153]] as const
type Point={x:number;y:number}
export type Eyelid={closure:number;closed:boolean}

/** Eye aspect ratio per eye: mean lid gap over corner distance, in pixels. Near 0 when closed. */
export function eyelidOpening(points:Point[],width:number,height:number):[number,number]|null{
  if(points.length<=Math.max(...EYELIDS.flat()))return null
  const gap=(a:number,b:number)=>Math.hypot((points[a].x-points[b].x)*width,(points[a].y-points[b].y)*height)
  const out=EYELIDS.map(([inner,outer,up1,up2,low1,low2])=>{
    const span=gap(inner,outer)
    return span>0?(gap(up1,low1)+gap(up2,low2))/(2*span):NaN
  })
  return out.every(Number.isFinite)?[out[0],out[1]]:null
}

function median(values:number[]){
  const s=[...values].sort((a,b)=>a-b),m=s.length>>1
  return s.length%2?s[m]:(s[m-1]+s[m])/2
}

/** Keeps eye openings by video time so the usual opening survives seeking back and forth. */
export class EyelidTracker{
  private rows:{t:number;eyes:[number,number]}[]=[]
  private closed=false

  /** Forget the open or closed state, for example after a seek. Readings are kept. */
  release(){this.closed=false}

  /** Returns null until MIN_SAMPLES readings lie within USUAL_SEC of this time. */
  update(t:number,eyes:[number,number]):Eyelid|null{
    let i=this.rows.findIndex(r=>r.t>=t-1e-3)
    if(i<0)i=this.rows.length
    if(this.rows[i]&&Math.abs(this.rows[i].t-t)<1e-3)this.rows[i]={t,eyes}
    else if(this.rows.length<MAX_ROWS)this.rows.splice(i,0,{t,eyes})
    const near=this.rows.filter(r=>Math.abs(r.t-t)<=USUAL_SEC)
    if(near.length<MIN_SAMPLES){this.closed=false;return null}
    const usual=[0,1].map(k=>median(near.map(r=>r.eyes[k])))
    const lost=(1-eyes[0]/Math.max(usual[0],1e-6)+1-eyes[1]/Math.max(usual[1],1e-6))/2
    const closure=Math.min(1,Math.max(0,lost))
    this.closed=this.closed?closure>=REOPEN:closure>=CLOSED
    return {closure,closed:this.closed}
  }
}
