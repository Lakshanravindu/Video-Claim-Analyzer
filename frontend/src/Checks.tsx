import {useState} from 'react'
import {Calculator, Gavel, Play, Quote} from 'lucide-react'
import {submit, type Session} from './api'
import {time} from './Interview'

export type Overlap={matched:string[];absent:string[];shared:string[]}
export type Page={overlap?:Overlap|null;id:string;title:string;publisher:string;url:string;published:string;retrieved_at:string;excerpt:string;snippet:string;locator:string;duplicate_of?:string|null;language?:string;local?:boolean}
export type Citation=Page&{quote:string;language:string;stance:string;limitation:string;timing?:string}
export type Decision={id:number;status:string;verdict?:string;explanation:string;strength?:string;reason?:string;citations?:Citation[];verified_at?:string;reviewer?:string}
export type Arithmetic={index:number;stated_index:number;quote:string;before:string;after:string;stated:string|null;result:string;formula:string;explanation:string;approximate:boolean}
export type Figure={index:number;text:string;kind:string}
export type Contrast={first:number;second:number;category:string;difference:string;limitations:string;source:'astra'|'manual'}

export const name=(s:string)=>s.replaceAll('_',' ')
export const dateText=(s:string)=>s?s.slice(0,10):'Date unknown'
export const VERDICTS:Record<string,string>={
  supported:'Comparable reliable evidence supports the material claim.',
  contradicted:'Comparable reliable evidence directly conflicts with it.',
  partially_supported:'An inseparable claim has supported and unsupported elements. Name both.',
  missing_context:'A documented omission materially changes the interpretation.',
  outdated:'Information was already superseded at the relevant time. Needs a conflicting source dated before the recording.',
  unverifiable:'Available evidence is insufficient, ambiguous or in unresolved conflict.'}
export const CATEGORIES:Record<string,string>={changed_policy:'Changed policy',changed_circumstances:'Changed circumstances',
  differing_definitions:'Differing definitions',unresolved:'Unresolved discrepancy',consistent:'No conflict found'}
const TIMING:Record<string,string>={before_event:'Published before the recording',after_event:'Published after the recording · may describe later developments',unknown:'Publication date not compared'}
const RESULT:Record<string,string>={conflict:'Arithmetic conflict',consistent:'Arithmetic consistent',inconclusive:'Inconclusive',computed:'Computed only'}

export function Verdict({value:v}:{value:Decision}){
  return <div className={'decision '+v.verdict}>
    <strong>{name(v.verdict||v.status)}</strong>{v.reviewer&&<small>{v.reviewer==='manual'?'Recorded by you':'Proposed by Astra from the selected passages'}</small>}
    <p>{v.explanation}</p>
    {v.strength&&<small>Evidence strength · {v.strength} — {v.reason}</small>}
    {v.citations?.map((c,i)=><article key={i}>
      <a href={c.url} rel="noreferrer" target="_blank">{c.id} · {c.title}</a>
      <blockquote>“{c.quote}”</blockquote>
      <small>{c.stance}{c.language?' · '+c.language:''} · {c.publisher} · {dateText(c.published)} · {c.locator}</small>
      {c.timing&&<small className={'pc-timing '+c.timing}>{TIMING[c.timing]}</small>}
      {c.duplicate_of&&<small>Same passage as {c.duplicate_of} · counted once</small>}
      {c.limitation&&<small>{c.limitation}</small>}
    </article>)}
    {v.verified_at&&<small>Checked {v.verified_at} · Review the cited passages yourself.</small>}
  </div>
}

export function Checks({rows,seek,start}:{rows:Arithmetic[];seek?:(t:number)=>void;start?:(i:number)=>number}){
  if(!rows.length)return null
  return <div className="pc-arith">{rows.map((r,i)=><div key={i} className={'pc-math '+r.result}>
    <strong><Calculator/> {RESULT[r.result]||name(r.result)}</strong>
    {seek&&start&&<button onClick={()=>seek(start(r.index))}><Play/>{time(start(r.index))}</button>}
    <p>{r.before} → {r.after}{r.stated?' · stated '+r.stated:''}</p>
    {r.formula&&<code>{r.formula}</code>}
    <small>{r.explanation}</small>
  </div>)}</div>
}

type Draft={quote:string;stance:string;limitation:string}
export function ManualReview({id,pages,event,session,save}:{id:number;pages:Page[];event:string;session:Session;save:(d:Decision)=>void}){
  const [verdict,setVerdict]=useState('unverifiable')
  const [explanation,setExplanation]=useState('')
  const [strength,setStrength]=useState('low')
  const [reason,setReason]=useState('')
  const [drafts,setDrafts]=useState<Record<string,Draft>>({})
  const [error,setError]=useState('')
  const draft=(p:Page)=>drafts[p.id]||{quote:'',stance:'supports',limitation:''}
  const edit=(p:Page,patch:Partial<Draft>)=>{setError('');setDrafts({...drafts,[p.id]:{...draft(p),...patch}})}
  const used=pages.filter(p=>draft(p).quote.trim())
  async function record(){
    setError('')
    try{
      save(await submit(session,'facts/manual',{id,verdict,explanation,strength,reason,event:event||null,
        citations:used.map(p=>({source:p.id,...draft(p)}))}))
    }catch(e){setError(e instanceof Error?e.message:String(e))}
  }
  return <details className="pc-manual"><summary><Gavel/> Record a verdict yourself</summary>
    <small>Highlight words in a passage above, then select <b>Use highlighted text</b>. Every verdict except unverifiable needs an exact quote from a retrieved page.</small>
    {!pages.length&&<p>Select at least one retrieved passage above to cite it.</p>}
    {pages.map(p=>{const d=draft(p);const exact=!d.quote||p.excerpt.includes(d.quote)
      return <div className="pc-cite" key={p.id}>
        <div className="pc-row"><b>{p.id} · {p.publisher}</b>
          <button className="outline" onMouseDown={e=>e.preventDefault()} onClick={()=>{
            const text=window.getSelection()?.toString().trim()||''
            setError(text&&p.excerpt.includes(text)?'':'Highlight 12–290 characters inside passage '+p.id+' first.')
            if(text&&p.excerpt.includes(text))edit(p,{quote:text.slice(0,290)})}}><Quote/> Use highlighted text</button>
          <select aria-label={'Stance '+p.id} value={d.stance} onChange={e=>edit(p,{stance:e.target.value})}>
            <option value="supports">Supports</option><option value="conflicts">Conflicts</option><option value="context">Context</option></select></div>
        <textarea aria-label={'Quoted words from '+p.id} maxLength={290} placeholder="Exact words from this passage (leave empty to skip)" value={d.quote} onChange={e=>edit(p,{quote:e.target.value})}/>
        {!exact&&<small role="alert">These words do not appear exactly in passage {p.id}.</small>}
        <input aria-label={'Limitation '+p.id} maxLength={400} placeholder="Limitation, e.g. different year or population" value={d.limitation} onChange={e=>edit(p,{limitation:e.target.value})}/>
      </div>})}
    <div className="pc-grid">
      <label>Verdict<select value={verdict} onChange={e=>setVerdict(e.target.value)}>{Object.keys(VERDICTS).map(k=><option key={k} value={k}>{name(k)}</option>)}</select></label>
      <label>Evidence strength<select value={strength} onChange={e=>setStrength(e.target.value)}>{['low','medium','high'].map(k=><option key={k}>{k}</option>)}</select></label>
    </div>
    <small>{VERDICTS[verdict]} High strength needs two independent publishers.</small>
    <label>Explanation<textarea maxLength={1500} value={explanation} onChange={e=>setExplanation(e.target.value)}/></label>
    <label>Why this strength?<input maxLength={400} placeholder="Directness, independence, comparability" value={reason} onChange={e=>setReason(e.target.value)}/></label>
    <button className="outline" disabled={!explanation.trim()} onClick={record}>Save verdict</button>
    {error&&<small role="alert">{error}</small>}
  </details>
}
