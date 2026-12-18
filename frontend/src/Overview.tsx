import {useState} from 'react'
import {ChevronRight,FileUp,RotateCcw} from 'lucide-react'
import {time,type Work} from './Interview'
import type {Delivery} from './Delivery'
import {attempt,validate,type Attempt,type PointState,type PoliticalState} from './report'
import type {SpeakerQuote} from './generated-types'

const fmt=(v:number|null|undefined,unit='',digits=0)=>v==null?'—':v.toFixed(digits)+unit
const count=<T,>(items:T[],key:(x:T)=>string)=>items.reduce<Record<string,number>>((m,x)=>{const k=key(x);m[k]=(m[k]||0)+1;return m},{})

function Tiles({rows}:{rows:[string,string][]}){
  return <div className="dl-tiles">{rows.map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
}

export function Compare({current,previous}:{current:Attempt;previous?:Attempt}){
  const [imported,setImported]=useState<Attempt>()
  const [error,setError]=useState('')
  const prior=imported||previous
  async function load(file?:File){
    if(!file)return
    setError('')
    try{
      if(file.size>5_000_000)throw Error('Choose a report under 5 MB.')
      let data
      try{data=JSON.parse(await file.text())}catch{throw Error('The file is not valid JSON.')}
      const report=await validate(data)
      if(report.mode!=='practice')throw Error('Choose an interview practice report.')
      setImported(attempt(report))
    }catch(e){setError(e instanceof Error?e.message:String(e))}
  }
  const flags=prior?[
    prior.question!==current.question&&'Different questions',
    prior.language!==current.language&&'Different languages',
    prior.measurement!==current.measurement&&'Different measurement versions',
    prior.warnings!==current.warnings&&`Recording quality differs (${prior.warnings} vs ${current.warnings} warnings)`,
  ].filter(Boolean) as string[]:[]
  const scoreOk=prior&&prior.rubric&&prior.rubric===current.rubric&&prior.score!=null&&current.score!=null
  const rows:[string,(a:Attempt)=>string][]=[['Duration',a=>time(a.duration)],['Pace',a=>fmt(a.wpm,' wpm')],
    ['Pauses over 0.7 s',a=>fmt(a.pauses)],['Fillers',a=>fmt(a.fillers,' / min',1)],
    ['Camera-facing (approx.)',a=>a.camera==null?'—':Math.round(a.camera*100)+'%'],['Rubric score',a=>a.score==null?'—':a.score+' (v'+a.rubric+')']]
  return <div className="ov-compare">
    <div className="bar"><h3>Compare attempts</h3>
      <label className="outline ov-file"><FileUp/> Import a v1.1 report<input type="file" accept=".json,application/json" onChange={e=>{load(e.target.files?.[0]);e.target.value=''}}/></label></div>
    {prior?<>
      <table className="dl-table"><thead><tr><th>Measure</th><th>{imported?'Imported':'Previous'}</th><th>This attempt</th></tr></thead>
        <tbody>{rows.map(([k,f])=><tr key={k}><td>{k}</td><td>{f(prior)}</td><td>{f(current)}</td></tr>)}</tbody></table>
      {flags.map(f=><small key={f} role="note">⚠ {f} — compare with care.</small>)}
      {!scoreOk&&(prior.score!=null||current.score!=null)&&<small>Score change hidden: both attempts need a score from the same rubric version.</small>}
      {scoreOk&&!flags.includes('Different questions')&&<small>Score change {current.score!-prior.score!>=0?'+':''}{(current.score!-prior.score!).toFixed(1)} points.</small>}
    </>:<small>Retry in this tab or import an earlier report to compare pace, pauses, fillers, camera-facing time and rubric scores.</small>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

export function PracticeOverview({question,work,points,delivery,current,previous,retry,go}:{
  question:string;work?:Work;points:PointState[];delivery?:Delivery|null;current:Attempt;previous?:Attempt
  retry:(q:string)=>void;go:(tab:string)=>void
}){
  const fb=work?.receipt?.feedback
  const cover=count(points.filter(p=>p.point.trim()),p=>p.coverage)
  const warnings=delivery?.quality.filter(q=>q.status==='warning')||[]
  return <section className="review overview">
    <h2>Overview</h2>
    <blockquote className="ov-question">{question||'No question entered'}</blockquote>
    <Tiles rows={[
      ['Points covered',points.length?`${cover.answered||0} answered · ${cover.partial||0} partial · ${(cover.unaddressed||0)+(cover.unclear||0)} open`:'Not reviewed'],
      ['Coaching score',fb?(fb.score==null?'Not enough coverage':fb.score+' / 100'):'—'],
      ['Pace',fmt(delivery?.speech?.wpm,' wpm')],
      ['Recording checks',warnings.length?warnings.length+' to check':'No warnings'],
    ]}/>
    {fb?.improvements[0]&&<p><b>Top improvement</b> · {fb.improvements[0].explanation} {fb.improvements[0].exercise}</p>}
    {!fb&&<p>Review your answer in <button className="ov-link" onClick={()=>go('coach')}>Coach</button>, then mark each point in <button className="ov-link" onClick={()=>go('relevance')}>Answer relevance</button>.</p>}
    <div className="pc-row">
      <button className="outline" onClick={()=>retry(question)}><RotateCcw/> Try this question again</button>
      {fb?.follow_up&&<button className="outline" onClick={()=>retry(fb.follow_up)}>Follow-up · {fb.follow_up}<ChevronRight/></button>}
    </div>
    <Compare current={current} previous={previous}/>
  </section>
}

export function PoliticalOverview({state,quotes,points,delivery,go}:{
  state?:PoliticalState;quotes:SpeakerQuote[];points:PointState[];delivery?:Delivery|null;go:(tab:string)=>void
}){
  const claims=state?.claims||[]
  const checkable=claims.filter(c=>c.status!=='outside_scope')
  const verdicts=count(checkable.filter(c=>c.verdict),c=>c.verdict.replaceAll('_',' '))
  const unresolved=checkable.filter(c=>c.status!=='checked').length
  const cited=checkable.filter(c=>c.sources.length).length
  const conflicts=(state?.arithmetic||[]).filter(a=>a.result==='conflict').length
  return <section className="review overview">
    <h2>Overview</h2>
    {!state?.confirmed&&<p>Start in <button className="ov-link" onClick={()=>go('claims')}>Claims</button>: confirm who spoke, then add claims.</p>}
    <Tiles rows={[
      ['Claims',String(claims.length)],['Unresolved',String(unresolved)],
      ['Evidence coverage',checkable.length?`${cited} / ${checkable.length}`:'—'],['Arithmetic conflicts',String(conflicts)],
      ['Comparisons',String(state?.comparisons.length||0)],['Confirmed own-words quotes',String(quotes.length)],
      ['Question points',String(points.length)],['Recording checks',String(delivery?.quality.filter(q=>q.status==='warning').length||0)+' to check'],
    ]}/>
    {!!Object.keys(verdicts).length&&<div className="pc-row">{Object.entries(verdicts).map(([k,v])=><span className="ov-chip" key={k}>{k} · {v}</span>)}</div>}
    <small>Counts describe individual claims in this clip. They are not a score for the speaker, and delivery measurements never affect verdicts.</small>
  </section>
}
