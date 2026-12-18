import {useState} from 'react'
import {ChevronRight,FileUp,ListChecks,RotateCcw} from 'lucide-react'
import {dimensionName,presetName,type Catalog,type PlanStep} from './presets'
import {time,type Work} from './Interview'
import type {Delivery} from './Delivery'
import {attempt,validate,type Attempt,type PointState,type PoliticalState} from './report'
import type {SpeakerQuote} from './generated-types'

const fmt=(v:number|null|undefined,unit='',digits=0)=>v==null?'—':v.toFixed(digits)+unit
const count=<T,>(items:T[],key:(x:T)=>string)=>items.reduce<Record<string,number>>((m,x)=>{const k=key(x);m[k]=(m[k]||0)+1;return m},{})

function Tiles({rows}:{rows:[string,string][]}){
  return <div className="dl-tiles">{rows.map(([k,v])=><div key={k}><small>{k}</small><strong>{v}</strong></div>)}</div>
}

const dateOf=(iso:string)=>{const d=new Date(iso);return Number.isNaN(d.getTime())?'Undated':d.toLocaleDateString(undefined,{day:'numeric',month:'short'})+' '+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})}

/** Compare this attempt with earlier reports (imported v1.1 JSON) or the previous attempt in this tab. */
export function Compare({current,previous,catalog}:{current:Attempt;previous?:Attempt;catalog?:Catalog}){
  const [imported,setImported]=useState<Attempt[]>([])
  const [error,setError]=useState('')
  async function load(files?:FileList|null){
    if(!files?.length)return
    setError('')
    const added:Attempt[]=[]
    for(const file of Array.from(files).slice(0,6)){
      try{
        if(file.size>5_000_000)throw Error('Choose reports under 5 MB.')
        let data
        try{data=JSON.parse(await file.text())}catch{throw Error('The file is not valid JSON.')}
        const report=await validate(data)
        if(report.mode!=='practice')throw Error('Choose a practice report.')
        added.push({...attempt(report),label:file.name.replace(/\.json$/i,'')})
      }catch(e){setError(file.name+': '+(e instanceof Error?e.message:String(e)));break}
    }
    setImported(list=>[...list,...added].sort((a,b)=>a.generated.localeCompare(b.generated)).slice(-5))
  }
  const priors=[...imported,...(previous?[{...previous,label:'Previous in this tab'}]:[])]
  const columns=[...priors,{...current,label:'This attempt'}]
  const flags=(a:Attempt)=>[
    a.preset!==current.preset&&'different practice type',
    a.question!==current.question&&'different prompt',
    a.language!==current.language&&'different language',
    a.measurement!==current.measurement&&'different measurement version',
    a.warnings!==current.warnings&&`recording quality differs (${a.warnings} vs ${current.warnings} warnings)`,
  ].filter(Boolean) as string[]
  const sameRubric=(a:Attempt)=>!!a.rubric&&a.rubric===current.rubric
  const latest=[...priors].reverse().find(a=>sameRubric(a)&&a.score!=null)
  const rows:[string,(a:Attempt)=>string][]=[['Practice type',a=>presetName(catalog,a.preset||undefined)],['Duration',a=>time(a.duration)],
    ['Pace',a=>fmt(a.wpm,' wpm')],['Pauses over 0.7 s',a=>fmt(a.pauses)],['Fillers',a=>fmt(a.fillers,' / min',1)],
    ['Camera-facing (approx.)',a=>a.camera==null?'—':Math.round(a.camera*100)+'%'],
    ['Rubric score',a=>a.score==null?'—':a.score+(a.rubric?' ('+a.rubric+')':'')]]
  const dims=Object.keys(current.ratings)
  return <div className="ov-compare">
    <div className="bar"><h3>Compare attempts</h3>
      <label className="outline ov-file"><FileUp/> Import earlier reports<input type="file" multiple accept=".json,application/json" onChange={e=>{load(e.target.files);e.target.value=''}}/></label></div>
    {priors.length?<>
      <div className="ov-scroll"><table className="dl-table"><thead><tr><th>Measure</th>{columns.map((a,i)=><th key={i}>{a.label}<small>{dateOf(a.generated)}</small></th>)}</tr></thead>
        <tbody>{rows.map(([k,f])=><tr key={k}><td>{k}</td>{columns.map((a,i)=><td key={i}>{f(a)}</td>)}</tr>)}
          {dims.map(d=><tr key={d}><td>{dimensionName(catalog,d)}</td>{columns.map((a,i)=><td key={i}>{sameRubric(a)&&a.ratings[d]!=null?a.ratings[d]+'/4':'—'}</td>)}</tr>)}</tbody></table></div>
      {priors.map((a,i)=>{const f=flags(a);return f.length?<small key={i} role="note">⚠ {a.label}: {f.join(', ')} — compare with care.</small>:null})}
      {current.score!=null&&latest&&!flags(latest).includes('different prompt')?
        <small>Score change since {latest.label}: {current.score-latest.score!>=0?'+':''}{(current.score-latest.score!).toFixed(1)} points (same rubric).</small>:
        (current.score!=null||priors.some(a=>a.score!=null))&&<small>Score change hidden: it needs an earlier score from the same practice type, rubric version and prompt.</small>}
      {!!dims.length&&<small>Dimension ratings appear only for attempts scored with the same rubric.</small>}
      {!!imported.length&&<button className="ov-link" onClick={()=>setImported([])}>Clear imported reports</button>}
    </>:<small>Retry in this tab or import up to five earlier reports to compare pace, pauses, fillers, camera-facing time and rubric scores.</small>}
    {error&&<p role="alert">{error}</p>}
  </div>
}

export function PracticeOverview({question,work,points,delivery,current,previous,retry,go,catalog,plan,makePlan,planNote}:{
  question:string;work?:Work;points:PointState[];delivery?:Delivery|null;current:Attempt;previous?:Attempt
  retry:(q:string)=>void;go:(tab:string)=>void;catalog?:Catalog;plan:PlanStep[];makePlan:()=>void;planNote:string
}){
  const fb=work?.receipt?.feedback
  const cover=count(points.filter(p=>p.point.trim()),p=>p.coverage)
  const warnings=delivery?.quality.filter(q=>q.status==='warning')||[]
  return <section className="review overview">
    <h2>Overview · {presetName(catalog,current.preset||undefined)}</h2>
    <blockquote className="ov-question">{question||'No prompt entered'}</blockquote>
    <Tiles rows={[
      ['Points covered',points.length?`${cover.answered||0} answered · ${cover.partial||0} partial · ${(cover.unaddressed||0)+(cover.unclear||0)} open`:'Not reviewed'],
      ['Coaching score',fb?(fb.score==null?'Not enough coverage':fb.score+' / 100'):'—'],
      ['Pace',fmt(delivery?.speech?.wpm,' wpm')],
      ['Recording checks',warnings.length?warnings.length+' to check':'No warnings'],
    ]}/>
    {fb?.improvements[0]&&<p><b>Top improvement</b> · {fb.improvements[0].explanation} {fb.improvements[0].exercise}</p>}
    {!fb&&<p>Review your answer in <button className="ov-link" onClick={()=>go('coach')}>Coach</button>, tick your <button className="ov-link" onClick={()=>go('star')}>Self-review</button> and mark each point in <button className="ov-link" onClick={()=>go('relevance')}>Answer relevance</button>.</p>}
    <div className="ov-plan">
      <div className="bar"><h3>Practice plan</h3><button className="outline" onClick={makePlan}><ListChecks/> {plan.length?'Update plan':'Make a plan from this attempt'}</button></div>
      {plan.length?<ol>{plan.map((p,i)=><li key={i}><b>{p.focus}</b> · {p.exercise}<small>{p.reason}</small></li>)}</ol>:
        <small>Built on this computer from your measurements, self-review and answer relevance. It is not a score.</small>}
      {planNote&&<small role="status">{planNote}</small>}
    </div>
    <div className="pc-row">
      <button className="outline" onClick={()=>retry(question)}><RotateCcw/> Try this prompt again</button>
      {fb?.follow_up&&<button className="outline" onClick={()=>retry(fb.follow_up)}>Follow-up · {fb.follow_up}<ChevronRight/></button>}
    </div>
    <Compare current={current} previous={previous} catalog={catalog}/>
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
