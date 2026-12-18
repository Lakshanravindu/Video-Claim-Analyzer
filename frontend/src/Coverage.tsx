import {useEffect,useState} from 'react'
import {Play,Plus,Sparkles,Trash2} from 'lucide-react'
import {post} from './api'
import {time} from './Interview'
import type {Coverage,PointState,Response} from './report'
import type {Span} from './generated-types'

export type Question={key:string;text:string;span?:Span}
export type Proposal={key:string;point:string;coverage:string;evidence:number[];explanation:string}
const LEVELS:Coverage[]=['answered','partial','unaddressed','unclear']

/** Question–answer relevance. Reviewer annotations in Free; Astra proposals need acceptance. */
export function AnswerRelevance({questions,responses,points,setPoints,proposals,seek,political}:{
  questions:Question[];responses:Response[];points:PointState[];setPoints:(p:PointState[])=>void
  proposals:Proposal[];seek:(t:number)=>void;political:boolean
}){
  const [error,setError]=useState('')
  const keys=questions.map(q=>q.key+'|'+q.text).join('\n')
  useEffect(()=>{
    // Split each new question into requested points. Existing annotations are kept.
    const missing=questions.filter(q=>!points.some(p=>p.key===q.key&&p.question===q.text))
    if(!missing.length)return
    let live=true
    Promise.all(missing.map(q=>post('/api/questions/split',{question:q.text.slice(0,1000)}).then(r=>({q,list:r.points as string[]}))))
      .then(rows=>{if(!live)return
        const keep=points.filter(p=>questions.some(q=>q.key===p.key&&q.text===p.question))
        setPoints([...keep,...rows.flatMap(({q,list})=>(list.length?list:[q.text]).map(point=>({key:q.key,question:q.text,span:q.span,
          point,coverage:'unclear' as Coverage,evidence:[],explanation:'',source:'manual' as const})))])})
      .catch(e=>setError(String(e)))
    return ()=>{live=false}
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[keys])
  if(!questions.length)return <section className="review relevance"><h2>Answer relevance</h2>
    <p>{political?'No interviewer question is marked in this clip, so this panel is omitted. Mark interviewer turns in Claims to add one.':'No interview question was entered, so this panel is omitted.'}</p></section>
  const edit=(i:number,patch:Partial<PointState>)=>setPoints(points.map((p,j)=>i===j?{...p,...patch,source:'manual'}:p))
  return <section className="review relevance">
    <h2>Answer relevance</h2>
    <p>Each requested point is marked answered, partial, unaddressed or unclear, with the answer span that shows it. Relevance does not show whether an answer is accurate or why something was left out.</p>
    {questions.map(q=><div key={q.key} className="rl-question">
      <div className="bar"><b>{q.span&&<button onClick={()=>seek(q.span!.start_sec)}><Play/>{time(q.span.start_sec)}</button>} {q.text}</b></div>
      {proposals.filter(p=>p.key===q.key).map((p,i)=><div key={i} className="rl-proposal"><Sparkles/>
        <span>Astra proposed <b>{p.coverage}</b> for “{p.point}”. {p.explanation}</span>
        <button className="outline" onClick={()=>{
          const at=points.findIndex(x=>x.key===q.key&&x.point===p.point)
          const row:PointState={key:q.key,question:q.text,span:q.span,point:p.point,coverage:p.coverage as Coverage,
            evidence:p.evidence,explanation:p.explanation,source:'astra'}
          setPoints(at>=0?points.map((x,j)=>j===at?row:x):[...points,row])}}>Accept</button></div>)}
      {points.map((p,i)=>p.key!==q.key?null:<div key={i} className="rl-point">
        <div className="rl-row">
          <input aria-label="Requested point" maxLength={300} value={p.point} onChange={e=>edit(i,{point:e.target.value})}/>
          <select aria-label={'Coverage for '+p.point} value={p.coverage} onChange={e=>edit(i,{coverage:e.target.value as Coverage})}>
            {LEVELS.map(l=><option key={l}>{l}</option>)}</select>
          <button aria-label={'Remove point '+p.point} onClick={()=>setPoints(points.filter((_,j)=>j!==i))}><Trash2/></button>
        </div>
        <div className="rl-spans">{responses.filter(r=>r.text.trim()).map(r=>{const on=p.evidence.includes(r.index)
          return <label key={r.index} className={on?'on':''}><input type="checkbox" checked={on}
            onChange={()=>edit(i,{evidence:on?p.evidence.filter(x=>x!==r.index):[...p.evidence,r.index]})}/>
            {time(r.start_sec)} · {r.text.slice(0,60)}{r.text.length>60?'…':''}</label>})}</div>
        {(p.coverage==='answered'||p.coverage==='partial')&&!p.evidence.length&&<small role="alert">Select the answer span that shows this. Uncited points export as unclear.</small>}
        <input aria-label="Coverage explanation" maxLength={600} placeholder="What the answer covers or leaves out" value={p.explanation} onChange={e=>edit(i,{explanation:e.target.value})}/>
        {p.source==='astra'&&<small>Accepted from Astra · edit to make it yours</small>}
      </div>)}
      <button className="rl-add" onClick={()=>setPoints([...points,{key:q.key,question:q.text,span:q.span,point:'',coverage:'unclear',evidence:[],explanation:'',source:'manual'}])}><Plus/> Add a point</button>
    </div>)}
    <small>An unanswered point differs from an inaudible recording. Mark unclear when the words cannot be heard.</small>
    {error&&<p role="alert">{error}</p>}
  </section>
}
