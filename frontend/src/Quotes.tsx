import {useState} from 'react'
import {MessageSquareQuote,Play,Search} from 'lucide-react'
import {submit,type Session} from './api'
import {time} from './Interview'
import type {SpeakerQuote} from './generated-types'
import type {Turn} from './report'
import type {Delivery} from './Delivery'
import {TranslationField,scriptOf} from './Language'

type Candidate={index:number;original:string;cue:string;flags:Record<string,boolean>;checks:string[];note:string}
type Draft={attribution:boolean;reviewed:boolean;event:string;when:string}
export const MISSING='No direct statement about feelings found in this clip.'

/** Speaker's own words. Nothing is shown as a quote until the reviewer confirms it. */
export function SpeakerWords({session,turns,ready,speaker,language,delivery,quotes,setQuotes,seek,showDelivery}:{
  session:Session;turns:Turn[];ready:boolean;speaker:string;language:string;delivery?:Delivery|null
  quotes:SpeakerQuote[];setQuotes:(q:SpeakerQuote[])=>void;seek:(t:number)=>void;showDelivery:(t:number)=>void
}){
  const [found,setFound]=useState<Candidate[]>()
  const [drafts,setDrafts]=useState<Record<number,Draft>>({})
  const [rejected,setRejected]=useState<Set<string>>(new Set())
  const [error,setError]=useState('')
  const speakers=turns.filter(t=>t.role==='speaker'&&t.text.trim())
  async function scan(){
    setError('')
    try{setFound((await submit(session,'quotes',{passages:speakers.map(({index,text})=>({index,text}))})).candidates)}
    catch(e){setError(String(e))}
  }
  const pending=(found||[]).filter(c=>!rejected.has(c.original)&&!quotes.some(q=>q.original===c.original))
  const draft=(i:number)=>drafts[i]||{attribution:false,reviewed:false,event:'',when:''}
  function confirm(c:Candidate,i:number){
    const t=turns.find(x=>x.index===c.index)!
    const before=turns.filter(x=>x.index<c.index&&x.role==='question').at(-1)
    const d=draft(i)
    setQuotes([...quotes,{start_sec:t.start_sec,end_sec:t.end_sec,speaker:speaker||'Speaker',original:c.original,language:scriptOf(c.original)||language,
      context:[before?'Question: '+before.text:'',d.event?'Refers to: '+d.event:''].filter(Boolean).join(' · '),
      event_time:d.when.trim()||null,confirmed:true}])
  }
  const cuts=(delivery?.quality.find(q=>q.id==='cuts')?.spans)||[]
  return <section className="review words">
    <h2><MessageSquareQuote/> Speaker's own words</h2>
    <p>Direct statements in which the speaker describes their own fear or pressure. Each quote needs your confirmation of attribution, negation, hypothetical wording and time reference. A statement is an account, not evidence of a present internal state.</p>
    {!ready?<p>Confirm the speaker turns in the Claims tab first.</p>:
      <button className="outline" onClick={scan}><Search/> Find possible statements in {speakers.length} speaker passages</button>}
    {found&&!found.length&&<small>No first-person statements about feelings were detected. Automatic detection can miss paraphrases, so read the transcript too.</small>}
    {pending.map(c=>{const i=found!.indexOf(c);const d=draft(i);const t=turns.find(x=>x.index===c.index)
      return <article key={i} className="wd-card">
        <div className="bar">{t&&<button onClick={()=>seek(t.start_sec)}><Play/>{time(t.start_sec)}</button>}<small>Possible self-report · not yet shown in the report</small></div>
        <blockquote lang={scriptOf(c.original)}>{c.original}</blockquote>
        {c.checks.length?<ul>{c.checks.map(x=><li key={x}>{x}</li>)}</ul>:<small>No negation, hypothetical or past-time wording detected. Check playback anyway.</small>}
        <label className="pc-check"><input type="checkbox" checked={d.attribution} onChange={e=>setDrafts({...drafts,[i]:{...d,attribution:e.target.checked}})}/>The speaker in this recording says these exact words about themselves</label>
        <label className="pc-check"><input type="checkbox" checked={d.reviewed} onChange={e=>setDrafts({...drafts,[i]:{...d,reviewed:e.target.checked}})}/>I replayed it and checked negation, conditional wording and when it happened</label>
        <div className="pc-grid">
          <label>Event referred to<input maxLength={200} value={d.event} onChange={e=>setDrafts({...drafts,[i]:{...d,event:e.target.value}})}/></label>
          <label>When it happened, as stated<input maxLength={80} placeholder="e.g. last year, during the campaign" value={d.when} onChange={e=>setDrafts({...drafts,[i]:{...d,when:e.target.value}})}/></label>
        </div>
        <div className="pc-row"><button className="outline" disabled={!d.attribution||!d.reviewed} onClick={()=>confirm(c,i)}>Confirm quote</button>
          <button onClick={()=>setRejected(new Set([...rejected,c.original]))}>Not a self-report</button></div>
      </article>})}
    <h3>Confirmed quotes</h3>
    {quotes.length?quotes.map((q,i)=>{const near=cuts.filter(c=>Math.abs(c.start_sec-q.start_sec)<=10)
      return <article key={i} className="wd-card confirmed">
        <div className="bar"><button onClick={()=>seek(q.start_sec)}><Play/>{time(q.start_sec)}</button><small>{q.speaker} · {q.language}{q.event_time?' · refers to '+q.event_time:''}</small></div>
        <blockquote lang={scriptOf(q.original)}>“{q.original}”</blockquote>
        {q.context&&<small>{q.context}</small>}
        <TranslationField original={q.original} value={q.translation} change={t=>setQuotes(quotes.map((x,j)=>j===i?{...x,translation:t}:x))}/>
        <small>Recorded context: {near.length?near.length+' suspected edit'+(near.length>1?'s':'')+' within 10 seconds. ':'No suspected edits nearby. '}
          <button className="wd-link" onClick={()=>showDelivery(q.start_sec)}>Open the separate delivery timeline at {time(q.start_sec)}</button></small>
        <button onClick={()=>setQuotes(quotes.filter((_,j)=>j!==i))}>Remove</button>
      </article>}):<p className="wd-missing">{MISSING}</p>}
    {!!pending.length&&!quotes.length&&<small>{pending.length} possible statement{pending.length>1?'s':''} await your review. The person's internal state remains undetermined.</small>}
    {error&&<p role="alert">{error}</p>}
  </section>
}
