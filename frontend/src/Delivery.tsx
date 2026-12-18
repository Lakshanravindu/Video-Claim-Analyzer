import {useEffect,useRef,useState} from 'react'
import {scriptOf} from './Language'
import {CircleAlert,CircleCheck,CircleHelp,CircleMinus,Play} from 'lucide-react'
import {time} from './Interview'
import './delivery.css'

type Span={start_sec:number;end_sec:number}
type Quality={id:string;label:string;status:'ok'|'warning'|'unknown'|'unavailable';advice:string;value:number|null;unit:string;spans:Span[];note:string}
type Change=Span&{metric:string;label:string;value:number;baseline:number;unit:string;coverage:number;direction:string;warnings:string[]}
type Window=Span&{value:number|null;coverage:number;warnings?:string[]}
type Item=Span&{text:string}
export type Delivery={
  measurement_version:string;error?:string;quality:Quality[];changes:Change[];change_notes:Record<string,string>
  voice:Record<string,any>;speech:Record<string,any>;face:Record<string,any>|null;body?:Record<string,any>|null
  series:{level_db?:(number|null)[];pitch_hz?:(number|null)[];step_sec?:number}
  windows:Record<string,Window[]>;skipped:string[];warnings:string[]
}
type Point={t:number;v:number|null}

const STATUS={ok:['OK',CircleCheck],warning:['Check',CircleAlert],unknown:['Unknown',CircleHelp],unavailable:['Unavailable',CircleMinus]} as const
const num=(v:number|null|undefined,digits=1)=>v==null?'Unavailable':Number(v).toLocaleString(undefined,{maximumFractionDigits:digits})
const pct=(v:number|null|undefined)=>v==null?'Unavailable':Math.round(v*100)+'%'
const span=(s:Span)=>s.end_sec-s.start_sec<1?time(s.start_sec):time(s.start_sec)+'–'+time(s.end_sec)
const centers=(rows:Window[]=[])=>rows.map(r=>({t:(r.start_sec+r.end_sec)/2,v:r.coverage>=.5?r.value:null}))
const binned=(values:(number|null)[]=[],step=.5)=>values.map((v,i)=>({t:i*step+step/2,v}))
const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b);return s.length?(s[(s.length-1)>>1]+s[s.length>>1])/2:null}

function useWidth(){
  const ref=useRef<HTMLDivElement>(null)
  const [width,setWidth]=useState(600)
  useEffect(()=>{
    if(!ref.current)return
    const observer=new ResizeObserver(([entry])=>setWidth(Math.max(240,entry.contentRect.width)))
    observer.observe(ref.current)
    return ()=>observer.disconnect()
  },[])
  return [ref,width] as const
}

function ticks(duration:number){
  const step=[5,10,15,30,60,120].find(s=>duration/s<=6)||300
  return Array.from({length:Math.floor(duration/step)+1},(_,i)=>i*step)
}

/** One metric over time. Gaps stay gaps: a missing measurement is never drawn as zero. */
function Track({title,unit,points,duration,now,events,seek,digits=0}:{title:string;unit:string;points:Point[];duration:number;now:number;events:Change[];seek:(t:number)=>void;digits?:number}){
  const [ref,width]=useWidth()
  const [hover,setHover]=useState<Point>()
  const H=118,L=48,R=14,T=14,B=22
  const values=points.flatMap(p=>p.v==null?[]:[p.v])
  if(!values.length)return <div className="dl-track empty"><b>{title}</b><small>Unavailable for this recording.</small></div>
  let lo=Math.min(...values),hi=Math.max(...values)
  if(hi-lo<1e-9){lo-=1;hi+=1}
  const pad=(hi-lo)*.12;lo-=pad;hi+=pad
  const x=(t:number)=>L+(width-L-R)*Math.min(1,Math.max(0,t/duration))
  const y=(v:number)=>T+(H-T-B)*(1-(v-lo)/(hi-lo))
  const paths:string[]=[];let current=''
  points.forEach(p=>{if(p.v==null){if(current)paths.push(current);current=''}else current+=(current?'L':'M')+x(p.t).toFixed(1)+' '+y(p.v).toFixed(1)})
  if(current)paths.push(current)
  const base=median(values)
  const sparse=points.length<=16
  const label=(v:number)=>num(v,digits)+' '+unit
  function move(e:React.PointerEvent<SVGSVGElement>){
    const box=e.currentTarget.getBoundingClientRect()
    const t=(e.clientX-box.left-L)/(width-L-R)*duration
    const near=points.filter(p=>p.v!=null).reduce<Point|undefined>((best,p)=>!best||Math.abs(p.t-t)<Math.abs(best.t-t)?p:best,undefined)
    setHover(near)
  }
  return <div className="dl-track" ref={ref}>
    <b>{title}</b>
    <svg width={width} height={H} style={{width,height:H}} role="img" aria-label={`${title}: ${values.length} measured points from ${label(Math.min(...values))} to ${label(Math.max(...values))}. Clip median ${base==null?'unavailable':label(base)}.`}
      onPointerMove={move} onPointerLeave={()=>setHover(undefined)} onClick={e=>seek(Math.max(0,Math.min(duration,(e.clientX-e.currentTarget.getBoundingClientRect().left-L)/(width-L-R)*duration)))}>
      {events.map((e,i)=><rect key={i} className="dl-band" x={x(e.start_sec)} y={T} width={Math.max(2,x(e.end_sec)-x(e.start_sec))} height={H-T-B}><title>{e.label} {e.direction} · {span(e)}</title></rect>)}
      {[lo+pad,hi-pad].map((v,i)=><g key={i}><line className="dl-grid" x1={L} x2={width-R} y1={y(v)} y2={y(v)}/><text className="dl-axis" x={L-6} y={y(v)+4} textAnchor="end">{num(v,digits)}</text></g>)}
      {ticks(duration).map(t=><text key={t} className="dl-axis" x={x(t)} y={H-6} textAnchor="middle">{time(t)}</text>)}
      {base!=null&&<><line className="dl-ref" x1={L} x2={width-R} y1={y(base)} y2={y(base)}/>
        <text className="dl-axis" x={width-R} y={y(base)-5} textAnchor="end">clip median {label(base)}</text></>}
      {paths.map((d,i)=><path key={i} className="dl-line" d={d}/>)}
      {sparse&&points.map((p,i)=>p.v!=null&&<circle key={i} className="dl-dot" cx={x(p.t)} cy={y(p.v)} r={4}/>)}
      <line className="dl-playhead" x1={x(now)} x2={x(now)} y1={T-4} y2={H-B}/>
      {hover&&hover.v!=null&&<><line className="dl-cross" x1={x(hover.t)} x2={x(hover.t)} y1={T} y2={H-B}/><circle className="dl-dot" cx={x(hover.t)} cy={y(hover.v)} r={5}/></>}
    </svg>
    {hover&&hover.v!=null&&<div className="dl-tip" style={{left:Math.min(width-150,Math.max(0,x(hover.t)-60))}}>{time(hover.t)} · <b>{label(hover.v)}</b><small>Click to replay</small></div>}
  </div>
}

function Lane({duration,now,pauses,fillers,repeats,seek}:{duration:number;now:number;pauses:Span[];fillers:Item[];repeats:Item[];seek:(t:number)=>void}){
  const [ref,width]=useWidth()
  const L=48,R=14,x=(t:number)=>L+(width-L-R)*Math.min(1,t/duration)
  return <div className="dl-track" ref={ref}><b>Pauses over 0.7 s, fillers and repeats</b>
    <svg width={width} height={44} style={{width,height:44}} role="img" aria-label={`${pauses.length} pauses, ${fillers.length} fillers, ${repeats.length} repeats. Listed below.`}>
      <line className="dl-grid" x1={L} x2={width-R} y1={18} y2={18}/>
      {pauses.map((p,i)=><rect key={'p'+i} className="dl-pause" x={x(p.start_sec)} y={8} width={Math.max(3,x(p.end_sec)-x(p.start_sec))} height={20} rx={3} onClick={()=>seek(p.start_sec)}><title>Pause {span(p)}</title></rect>)}
      {[...fillers.map(f=>({...f,kind:'Filler'})),...repeats.map(r=>({...r,kind:'Repeat'}))].map((f,i)=><circle key={'f'+i} className={f.kind==='Filler'?'dl-dot':'dl-dot alt'} cx={x(f.start_sec)} cy={18} r={4.5} onClick={()=>seek(f.start_sec)}><title>{f.kind} “{f.text}” at {time(f.start_sec)}</title></circle>)}
      <line className="dl-playhead" x1={x(now)} x2={x(now)} y1={2} y2={34}/>
    </svg>
    <div className="dl-legend"><span><i className="pause"/>Pause</span><span><i className="filler"/>Filler</span><span><i className="repeat"/>Repeat</span></div>
  </div>
}

function Tiles({rows}:{rows:[string,string,string?][]}){
  return <div className="dl-tiles">{rows.map(([k,v,note])=><div key={k}><small>{k}</small><strong>{v}</strong>{note&&<small>{note}</small>}</div>)}</div>
}

export function DeliveryPanel({delivery:d,duration,now,seek,view,children}:{view:string;children?:React.ReactNode;delivery:Delivery;duration:number;now:number;seek:(t:number)=>void}){
  const [hidden,setHidden]=useState<Set<string>>(new Set())
  if(d.error)return <section className="review delivery">{children}<p role="alert">{d.error}</p></section>
  const s=d.speech||{},v=d.voice||{},f=d.face,b=d.body
  const events=(metric:string)=>d.changes.filter(c=>c.metric===metric)
  const step=d.series.step_sec||.5
  const repeats:Item[]=(s.repetitions||[]).filter((r:Item)=>!hidden.has(r.text+r.start_sec))
  const tracks:[string,string,Point[],string,number][]=[
    ['Pace','words/min',centers(d.windows.pace_wpm),'pace_wpm',0],
    ['Median pitch','Hz',binned(d.series.pitch_hz,step),'pitch_hz',0],
    ['Speech level','dBFS',binned(d.series.level_db,step),'level_db',1],
    ['Camera-facing time (approximate)','%',centers(d.windows.camera_facing).map(p=>({...p,v:p.v==null?null:p.v*100})),'camera_facing',0],
    ['Head turn (yaw)','°',centers(d.windows.head_yaw),'head_yaw',0],
    ['Hand gestures (while visible)','/min',centers(d.windows.gesture_rate),'gesture_rate',0],
    ['Shoulder movement','widths/s',centers(d.windows.shoulder_movement),'shoulder_movement',2],
  ]
  return <section className="review delivery">
    {children}
    {view==='technical'&&<>
    <h3>Recording quality</h3>
    <div className="dl-quality">{d.quality.map(q=>{const [word,Icon]=STATUS[q.status];return <div key={q.id} className={'dl-q '+q.status}>
      <div className="bar"><span><Icon/> <b>{q.label}</b></span><small>{word}{q.value!=null?' · '+num(q.value)+' '+q.unit:''}</small></div>
      {q.advice&&<p>{q.advice}</p>}{q.note&&<small>{q.note}</small>}
      {!!q.spans.length&&<div className="dl-spans">{q.spans.slice(0,8).map((x,i)=><button key={i} onClick={()=>seek(x.start_sec)}><Play/>{span(x)}</button>)}</div>}
    </div>})}</div>

    </>}
    {view==='delivery'&&<>
    <h3>Behavioral timeline</h3>
    <p>Compare 15-second windows with the median of the same shot. Five usable windows are required. Multiple speakers can affect these comparisons. These signals do not establish emotion, honesty or intent.</p>
    <small>Each chart compares the recording with itself. Shaded intervals are change markers. Gaps mean the measurement was unavailable, not zero. Click a chart to replay that moment.</small>
    {s.available&&<Lane duration={duration} now={now} pauses={s.pauses?.items||[]} fillers={s.fillers||[]} repeats={repeats} seek={seek}/>}
    {tracks.filter(([, , points])=>points.some(p=>p.v!=null)).map(([title,unit,points,metric,digits])=>
      <Track key={metric} {...{title,unit,points,duration,now,seek,digits}} events={events(metric)}/>)}
    {Object.entries(d.change_notes).length>0&&<small>{Array.from(new Set(Object.values(d.change_notes))).join(' ')}</small>}
    {Object.entries(d.face?.movement?.signals||{}).map(([key,signal])=>d.windows[key]&&
      <Track key={key} title={(signal as {label:string}).label} unit="score" points={centers(d.windows[key])} digits={2} {...{duration,now,seek}} events={events(key)}/>)}
    <details><summary>Table view</summary><div className="lv-table">
      <table className="dl-table"><thead><tr><th>Window</th>{Object.keys(d.windows).map(k=><th key={k}>{k.replaceAll('_',' ')}</th>)}</tr></thead>
        <tbody>{(Object.values(d.windows)[0]||[]).map((w,i)=><tr key={i}><td><button onClick={()=>seek(w.start_sec)}>{span(w)}</button></td>
          {Object.values(d.windows).map((rows,j)=><td key={j}>{rows[i]?.value==null?'—':num(rows[i].value,2)}{rows[i]&&rows[i].coverage<1?<small>coverage {pct(rows[i].coverage)}</small>:null}</td>)}</tr>)}</tbody></table></div>
      {!Object.keys(d.windows).length&&<small>No 15-second windows. The clip is shorter than one window.</small>}
    </details>

    </>}
    {view==='voice'&&<>
    <h3>Voice and speech</h3>
    {s.available?<Tiles rows={[
      ['Pace',num(s.wpm,0)+' words/min','Elapsed time incl. pauses'],
      ['Active-speech pace',s.active_wpm==null?'Unavailable':num(s.active_wpm,0)+' words/min','Voiced time only'],
      ...(s.syllables_per_min!=null?[['Sinhala syllable rate',num(s.syllables_per_min,0)+' / min','Approximate · not yet validated'] as [string,string,string]]:[]),
      ['Pauses over 0.7 s',String(s.pauses.count),s.pauses.count?`Mean ${num(s.pauses.mean_sec)} s · longest ${num(s.pauses.longest_sec)} s`:''],
      ['Leading / trailing silence',num(s.pauses.leading_sec)+' s / '+num(s.pauses.trailing_sec)+' s'],
      ['Fillers',s.fillers_per_min==null?String(s.fillers.length):num(s.fillers_per_min)+' / min','May be incomplete'],
      ['Repeats',String(repeats.length)],
    ]}/>:<p>{s.reason}{s.pauses?` · ${s.pauses.count} pauses over 0.7 s from the sound level.`:''}</p>}
    {s.available&&<small>Count method · {s.count_method}. Pace targets differ between Sinhala and English, so no single target is applied.{s.validated&&s.language!=='en'&&!s.validated.fillers?' Sinhala fillers and pace are not yet validated with native speakers.':''}</small>}
    {!!s.fillers?.length&&<div className="dl-spans">{s.fillers.map((x:Item,i:number)=><button key={i} onClick={()=>seek(x.start_sec)}><Play/>{time(x.start_sec)} <span lang={scriptOf(x.text)}>“{x.text}”</span></button>)}</div>}
    {!!repeats.length&&<div className="dl-spans">{repeats.map((x,i)=><span key={i}><button onClick={()=>seek(x.start_sec)}><Play/>{time(x.start_sec)} “{x.text}”</button>
      <button className="dl-dismiss" aria-label={'Dismiss repeat '+x.text+' as deliberate emphasis'} onClick={()=>setHidden(new Set([...hidden,x.text+x.start_sec]))}>Deliberate</button></span>)}</div>}
    {v.available?<Tiles rows={[
      ['Median pitch',v.pitch_median_hz==null?'Unavailable':num(v.pitch_median_hz,0)+' Hz',v.pitch_range_hz?`10–90%: ${num(v.pitch_range_hz[0],0)}–${num(v.pitch_range_hz[1],0)} Hz`:'Too little voiced sound'],
      ['Pitch variation',v.pitch_variation_st==null?'Unavailable':num(v.pitch_variation_st)+' semitones',v.pitch_scope==='recognized speech'?'Standard deviation · within recognized speech only':'Standard deviation · all voiced sound, including any music'],
      ['Speech level',v.speech_level_db==null?'Unavailable':num(v.speech_level_db)+' dBFS',v.level_variation_db==null?'':`Varies ${num(v.level_variation_db)} dB`],
      ['Voiced time',num(v.voiced_sec)+' s'],
    ]}/>:<p>{v.reason}</p>}

    </>}
    {view==='face'&&<>
    <h3>Face and head</h3>
    {f?<><Tiles rows={[
      ['Face visible',pct(f.visible_fraction),`${f.valid} of ${f.sampled} frames at ${f.sample_fps} fps`],
      ['Usable face samples',pct(f.usable_fraction),'Excludes low light, tiny faces and recent groups'],
      ['Camera-facing time',pct(f.camera_facing_fraction),'Approximate'],
      ['Head yaw / pitch',f.yaw_median==null?'Unavailable':num(f.yaw_median,0)+'° / '+num(f.pitch_median,0)+'°','Median'],
      ['Head movement',f.head_movement_deg_s==null?'Unavailable':num(f.head_movement_deg_s)+' °/s','Median turning speed'],
      ['Eyebrow movement',f.brow_variation==null?'Unavailable':num(f.brow_variation,2),'Range of blendshape score'],
      ['Mouth movement',f.mouth_variation==null?'Unavailable':num(f.mouth_variation,2),'Includes articulation'],
      ['Smile-like movement',pct(f.smile_like_fraction),'Share of frames'],
      ['Lip press',pct(f.lip_press_fraction),'Share of frames'],
      ['Nod-like movements',f.nods==null?'Unavailable':String(f.nods),f.nods_per_min==null?'Too little face time for a rate':num(f.nods_per_min)+' per minute'],
    ]}/>{!!f.nod_spans?.length&&<div className="dl-spans">{f.nod_spans.slice(0,12).map((x:Span,i:number)=><button key={i} onClick={()=>seek(x.start_sec)}><Play/>Nod-like · {span(x)}</button>)}</div>}{f.notes?.map((n:string)=><small key={n}>{n}</small>)}</>:
      <p>{d.quality.find(q=>q.id==='face')?.note||'Visual measurements were skipped.'}</p>}

    </>}
    {view==='body'&&<>
    <h3>Upper body and gestures</h3>
    {b?<><Tiles rows={[
      ['Shoulders visible',pct(b.upper_body_visible_fraction),`${b.valid} of ${b.sampled} frames at ${b.sample_fps} fps`],
      ['Hands visible',pct(b.hands_visible_fraction),'Share of frames with shoulders'],
      ['Hand gestures',String(b.gestures),b.gestures_per_min==null?'Too little hand time for a rate':num(b.gestures_per_min)+' per minute while visible'],
      ['Repetitive hand movement',String(b.repetitive_spans.length),'Intervals with a regular rhythm'],
      ['Posture shifts',String(b.posture_shifts),'Sideways or forward moves of the shoulders'],
      ['Shoulder movement',b.shoulder_movement_sw_s==null?'Unavailable':num(b.shoulder_movement_sw_s,2)+' widths/s','Median'],
      ['Shoulder tilt',b.shoulder_tilt_median==null?'Unavailable':num(b.shoulder_tilt_median,0)+'°','Median, relative to the camera'],
    ]}/>
      {[['Gesture',b.gesture_spans],['Repetitive',b.repetitive_spans],['Posture shift',b.posture_spans]].map(([label,items])=>!!(items as Span[]).length&&
        <div key={label as string} className="dl-spans">{(items as Span[]).slice(0,12).map((x,i)=><button key={i} onClick={()=>seek(x.start_sec)}><Play/>{label as string} · {span(x)}</button>)}</div>)}
      {b.notes?.map((n:string)=><small key={n}>{n}</small>)}</>:
      <p>{d.skipped.find(x=>x.startsWith('Upper-body'))||'Upper-body measurements were skipped.'}</p>}

    </>}
    {view==='delivery'&&<>
    <h3>Change markers</h3>
    {d.changes.length?<ul className="dl-changes">{d.changes.map((c,i)=><li key={i}><button onClick={()=>seek(c.start_sec)}><Play/>{span(c)}</button>
      <span><b>{c.label}</b> {c.direction} than the shot median · {num(c.value,3)} vs {num(c.baseline,3)} {c.unit} · coverage {pct(c.coverage)}{c.warnings.length?' · '+c.warnings.join(' '):''}</span></li>)}</ul>:
      <p>No changes beyond the provisional thresholds{Object.keys(d.change_notes).length?', or too few usable windows':''}.</p>}
    <small>Thresholds are provisional and not yet calibrated on annotated clips. A coincident change never explains a statement's accuracy.</small>

    </>}
    {view==='technical'&&<>
    {(!!d.warnings.length||!!d.skipped.length)&&<><h3>Limitations</h3><ul className="dl-notes">{[...d.warnings,...d.skipped.map(x=>'Skipped · '+x)].map(x=><li key={x}>{x}</li>)}</ul></>}
    <small>Measurement version {d.measurement_version}</small></>}
  </section>
}
