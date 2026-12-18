import {AudioLines,BookOpenCheck,ChevronRight,Play} from 'lucide-react'
import {decision,evidenceAt,evidenceLabel,type Assessment} from './assessment'
import type {PoliticalState} from './report'
import {time} from './Interview'
import './assessment.css'

type Actions={go:(tab:string)=>void;seek:(t:number)=>void}

export function SpeakingQuality({assessment:a,practice,standard,go,seek}:Actions&{
  assessment:Assessment;practice:boolean;standard:boolean}){
  const timing=a.kind==='timing'
  return <section className="review qa-panel">
    <div className="qa-heading"><h2><AudioLines/> Professional delivery</h2>
      <button className="outline" onClick={()=>go(practice?'coach':'claims')}>{practice?'Open coach':'Review speaker turns'} <ChevronRight/></button></div>
    <div className="qa-grade">
      <strong>{a.score??'—'} <small>/ 100</small></strong>
      <div><b>{a.label} · {timing?'Timing estimate':a.kind==='coaching'?'Practice rubric':'Speaking rubric'}</b>
        <small>{a.scope} · {a.words} timed words · {a.seconds.toFixed(1)} s · {a.score==null?'Insufficient coverage':a.coverage+'% of rubric used'}</small>
      </div>
    </div>
    {timing&&<p>{a.score==null?'At least 24 timed words and 12 seconds are needed for a local estimate. ':
      'The estimate covers rhythm, fluency and pauses only. '}
      {a.scope==='Whole clip'?'Confirm speaker turns to exclude questions and quotations. ':''}
      {standard?(practice?'Use Coach for a cited review of your selected answer.':'In Claims & sources, confirm the turns and estimate a speaking review or combined claim extraction.'):
        'Standard and Advanced add a language review with transcript quotes.'}</p>}
    {timing&&a.parts.some(p=>p.quote)&&<p>Some wording was rated, but coverage was too low to combine the scores. See the cited criteria below.</p>}
    {a.approximate&&<p>Text edited. Timing and filler estimates still use the original word alignment.</p>}
    <div className="qa-parts">{a.parts.map(p=><article key={p.key}>
      <div><b>{p.name}</b><small>{p.weight}% weight</small></div>
      {p.value!=null&&<div className="qa-progress"><progress max="100" value={p.value} aria-label={p.name}/><b>{p.value}</b></div>}
      <p>{p.detail}</p>
      {p.at!=null&&<button onClick={()=>seek(p.at!)}><Play/>{time(p.at)} · {p.quote?'“'+p.quote+'”':'Replay example'}</button>}
    </article>)}</div>
    <details><summary>Scoring method & limitations</summary>
      {a.kind==='coaching'?<p>Uses the selected practice preset and cited ratings from Coach.</p>:<>
        <p>The local estimate scales the available timing criteria to 100. Pace starts at 100 and subtracts 1.5 points per percentage point of variation in eight-word speaking rates. Fluency subtracts six points per filler or immediate repeat per 100 words. Continuity subtracts four points per percentage point of time beyond 1.5 seconds per pause. Each criterion is bounded between 0 and 100.</p>
        <p>Language ratings use a 0–4 scale with a quoted speaker passage. A combined score requires clarity, relevance and at least 75% of the rubric weight. Missing criteria are excluded. Examples are judged for presentation only.</p>
      </>}
      <p>Strong starts at 85, good at 70 and developing at 50. These provisional thresholds may miss context, deliberate pauses or emphasis. Recognition can omit fillers. Sinhala and mixed-language measurements still need validation. No face data, identity, accent or factual verdict contributes to this score.</p>
    </details>
  </section>
}

export function EvidenceSummary({political,now,go,seek}:Actions&{political?:PoliticalState;now:number}){
  const {all,here}=evidenceAt(political,now)
  if(!all.length)return null
  return <section className="review qa-panel">
    <div className="qa-heading"><h2><BookOpenCheck/> Evidence by statement</h2>
      <button className="outline" onClick={()=>go('claims')}>Claims & sources <ChevronRight/></button></div>
    <p>Each decision applies to the quoted statement. Open it to inspect dates, limitations and source passages.</p>
    {all.map(c=><article key={c.id} className={'qa-claim '+(here.includes(c)?'current':'')}>
      <div><b data-verdict={decision(c)}>{evidenceLabel(decision(c))}</b>
        <small>{here.includes(c)?'Current passage · ':''}{c.reviewer==='astra'?'AI proposal':c.reviewer==='manual'?'Manual review':'Awaiting review'}</small></div>
      <div><strong>{c.proposition}</strong>
        {c.explanation&&<p>{c.explanation}</p>}
        <div className="pc-row">{c.occurrences.map((s,i)=><button key={i} onClick={()=>seek(s.start_sec)}><Play/>{time(s.start_sec)}</button>)}
        {c.sources.map((s,i)=><a key={i} href={s.url} title={s.preview} target="_blank" rel="noreferrer">{s.publisher} · {s.stance}</a>)}</div>
      </div>
      <button className="outline" onClick={()=>{go('claims');setTimeout(()=>document.getElementById('claim-'+c.id)?.scrollIntoView({block:'start'}),0)}}>Inspect</button>
    </article>)}
  </section>
}
