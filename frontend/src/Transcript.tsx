import {useEffect,useRef,useState} from 'react'
import {Play} from 'lucide-react'
import {time} from './Interview'
import type {Segment} from './api'
import type {Delivery} from './Delivery'
import {scriptOf} from './Language'

/** Full transcript with current-word highlighting from word timestamps. */
export function Transcript({segments,reviewed,roles,now,seek}:{segments:Segment[];reviewed?:string[];roles?:string[];now:number;seek:(t:number)=>void}){
  const [follow,setFollow]=useState(false)
  const active=useRef<HTMLElement>(null)
  const current=segments.findIndex(s=>now>=s.start_sec&&now<s.end_sec)
  useEffect(()=>{if(follow)active.current?.scrollIntoView({block:'nearest'})},[current,follow])
  if(!segments.length)return <section className="review transcript"><h2>Transcript</h2><p>No transcript. The offline speech model was unavailable or no speech was detected.</p></section>
  return <section className="review transcript">
    <div className="bar"><h2>Transcript</h2><label className="pc-check"><input type="checkbox" checked={follow} onChange={e=>setFollow(e.target.checked)}/>Follow playback</label></div>
    <small>Times are seconds from the start of local playback. Edited passages keep their original timing and are marked approximate.</small>
    <div className="tr-list">{segments.map((s,i)=>{
      const edited=reviewed&&reviewed[i]!==undefined&&reviewed[i]!==s.text
      const on=i===current
      return <article key={i} ref={on?active:undefined} className={on?'on':''} aria-current={on?'true':undefined}>
        <button onClick={()=>seek(s.start_sec)} aria-label={'Play from '+time(s.start_sec)}><Play/>{time(s.start_sec)}</button>
        {roles?.[i]&&roles[i]!=='omit'&&<small className="tr-role">{roles[i]==='question'?'Interviewer':roles[i]==='quotation'?'Quoted':'Speaker'}</small>}
        <p lang={scriptOf(edited?reviewed![i]:s.text)}>{edited?reviewed![i]:s.words?.length?s.words.map((w,j)=><span key={j} lang={w.language||scriptOf(w.text)} className={now>=w.start_sec&&now<w.end_sec?'word on':'word'}>{w.text}</span>):s.text}</p>
        {edited&&<details><summary>Edited · original recognition</summary><p lang={scriptOf(s.text)}>{s.text}</p></details>}
      </article>})}</div>
  </section>
}

/** Level strip under the player with pause markers and a keyboard-accessible playhead. */
export function Waveform({delivery,quiet,duration,now,seek}:{delivery?:Delivery|null;quiet:{start_sec:number;end_sec:number}[];duration:number;now:number;seek:(t:number)=>void}){
  const box=useRef<HTMLDivElement>(null)
  const levels=delivery?.series.level_db||[]
  const step=delivery?.series.step_sec||.5
  const pauses=delivery?.speech?.pauses?.items||quiet
  const pick=(clientX:number)=>{const r=box.current!.getBoundingClientRect();seek(Math.max(0,Math.min(duration,(clientX-r.left)/r.width*duration)))}
  return <div className="wave" ref={box} role="slider" tabIndex={0} aria-label="Playback position" aria-valuemin={0} aria-valuemax={Math.round(duration)}
    aria-valuenow={Math.round(now)} aria-valuetext={time(now)+' of '+time(duration)}
    onClick={e=>pick(e.clientX)} onKeyDown={e=>{
      const jump={ArrowLeft:-5,ArrowRight:5,PageDown:-15,PageUp:15,Home:-duration,End:duration}[e.key]
      if(jump!=null){e.preventDefault();seek(Math.max(0,Math.min(duration,now+jump)))}}}>
    <svg viewBox={`0 0 ${duration} 40`} preserveAspectRatio="none" style={{width:'100%',height:40}} aria-hidden="true">
      {pauses.map((p:{start_sec:number;end_sec:number},i:number)=><rect key={'p'+i} className="wave-pause" x={p.start_sec} y={0} width={Math.max(.2,p.end_sec-p.start_sec)} height={40}/>)}
      {levels.map((v,i)=>v==null?null:<rect key={i} className="wave-bar" x={i*step+step*.15} width={step*.7} y={20-Math.max(1,(v+60)/60*19)} height={Math.max(2,(v+60)/60*38)}/>)}
      <rect className="wave-head" x={Math.min(now,duration)} y={0} width={duration/400} height={40}/>
    </svg>
    <small>{levels.length?'Speech level':'No level data'} · shaded areas are pauses over 0.7 s · ←/→ move 5 s</small>
  </div>
}
