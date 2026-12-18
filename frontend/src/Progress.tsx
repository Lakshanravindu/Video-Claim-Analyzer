import {useState} from 'react'
import {TrendingUp,ArrowUp,ArrowDown,Minus,Sparkles,Trash2,ShieldCheck} from 'lucide-react'
import {categoriesFor,grade} from './scorecard'
import {clear,deltas,previousOf,type Entry} from './history'
import './progress.css'

const day=(iso:string)=>new Date(iso).toLocaleDateString(undefined,{month:'short',day:'numeric'})
const when=(iso:string)=>new Date(iso).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})

function Change({value,since}:{value:number|null;since?:string}){
  if(value==null)return <small className="pg-change">{since?'No earlier score':'First scored attempt'}</small>
  const Icon=value>0?ArrowUp:value<0?ArrowDown:Minus
  return <small className={'pg-change '+(value>0?'up':value<0?'down':'')}><Icon/>{value>0?'+':''}{value} since {since}</small>
}

/** Overall score per attempt: one series, so no legend; hover or focus a point for its details. */
function Trend({list,current}:{list:Entry[];current:string}){
  const [hover,setHover]=useState<number>()
  const points=list.map((e,i)=>({e,i})).filter(p=>p.e.overall!=null)
  if(points.length<2)return <p className="pg-empty">Score one more attempt in this mode to see a trend.</p>
  const W=560,H=180,L=34,R=12,T=12,B=26
  const x=(i:number)=>L+(list.length===1?0:i/(list.length-1))*(W-L-R),y=(v:number)=>T+(1-v/100)*(H-T-B)
  const path=points.map((p,k)=>(k?'L':'M')+x(p.i).toFixed(1)+' '+y(p.e.overall!).toFixed(1)).join(' ')
  const shown=hover==null?undefined:list[hover]
  return <div className="pg-trend">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={'Overall score over '+points.length+' attempts'} onMouseLeave={()=>setHover(undefined)}>
      {[0,50,70,85,100].map(v=><g key={v}><line x1={L} x2={W-R} y1={y(v)} y2={y(v)} className="grid"/>
        <text x={L-6} y={y(v)} className="axis" textAnchor="end" dominantBaseline="central">{v}</text></g>)}
      {[0,list.length-1].map(i=><text key={i} x={x(i)} y={H-8} className="axis" textAnchor={i?'end':'start'}>{day(list[i].at)}</text>)}
      <path d={path} className="line"/>
      {hover!=null&&<line x1={x(hover)} x2={x(hover)} y1={T} y2={H-B} className="cross"/>}
      {points.map(({e,i})=><g key={e.id}>
        <circle cx={x(i)} cy={y(e.overall!)} r={e.id===current?6:4} className={'dot'+(e.id===current?' now':'')}/>
        {/* Hit target larger than the mark. */}
        <circle cx={x(i)} cy={y(e.overall!)} r={14} className="hit" tabIndex={0} aria-label={when(e.at)+' · '+e.overall}
          onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} onBlur={()=>setHover(undefined)}/>
      </g>)}
    </svg>
    {shown&&<div className="pg-tip" style={{left:(x(hover!)/W*100)+'%'}}>
      <strong>{shown.overall??'—'}</strong><small>{when(shown.at)}</small><small>{shown.title}</small></div>}
  </div>
}

/** The Progress tab: how this attempt compares with earlier ones saved in this browser. */
export function Progress({mode,history,setHistory,currentId,go,children}:{mode:string;history:Entry[];setHistory:(h:Entry[])=>void
  currentId?:string;go:(id:string)=>void;children?:React.ReactNode}){
  const list=history.filter(e=>e.mode===(mode==='political'?'political':'practice'))
  const current=list.find(e=>e.id===currentId)
  const before=current?previousOf(list,current):undefined
  const change=current?deltas(current,before):undefined
  const since=before?day(before.at):undefined
  const cats=categoriesFor(mode)
  return <section className="review pg">
    <div className="bar"><h2><TrendingUp/> {mode==='political'?'Speech progress':'Your progress'}</h2>
      {!!history.length&&<button className="outline" onClick={()=>setHistory(clear())}><Trash2/> Clear history</button>}</div>
    {!current?<div className="pg-empty"><p>Scores are saved here after you get AI scores for an attempt.</p>
      <button className="outline" onClick={()=>go('card')}><Sparkles/> {mode==='political'?'Get delivery scores':'Get your scores'}</button></div>:
    <div className="pg-tiles">
      <div className="pg-main"><small>Overall</small><strong>{current.overall??'—'}</strong><small>{grade(current.overall)}</small><Change value={change!.overall} since={since}/></div>
      {cats.map(([k,name])=><div key={k}><small>{name}</small><strong>{current.categories[k]??'—'}</strong><Change value={change![k]} since={since}/></div>)}
    </div>}
    <h3>Overall score by attempt</h3>
    <Trend list={list} current={currentId||''}/>
    {!!list.length&&<div className="lv-table"><table className="dl-table"><thead><tr><th>Date</th><th>{mode==='political'?'Speech':'Question'}</th><th>Overall</th>
      {cats.map(([k,name])=><th key={k}>{name}</th>)}<th>Pace</th></tr></thead>
      <tbody>{[...list].reverse().map(e=><tr key={e.id} className={e.id===currentId?'now':''}><td>{when(e.at)}</td><td>{e.title}</td><td>{e.overall??'—'}</td>
        {cats.map(([k])=><td key={k}>{e.categories[k]??'—'}</td>)}<td>{e.wpm==null?'—':e.wpm+' wpm'}</td></tr>)}</tbody></table></div>}
    <small className="pg-privacy"><ShieldCheck/>Saved in this browser only: scores, the question or speaker name, and pace. No transcript, video or audio. Scores from different questions are not strictly comparable.</small>
    {children}
  </section>
}
