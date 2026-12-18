import {useState} from 'react'
import {ChevronRight, Play, Sparkles} from 'lucide-react'
import {submit,type Report,type Segment,type Session,type Profile} from './api'
import {PRESET_ORDER,dimensionName,presetName,promptsFor,type Catalog} from './presets'

export const defaultProfile:Profile={role:'',level:'Any level',kind:'general',preset:'interview',language:'auto',reply_language:'auto',target:'0'}
export const LANGUAGE_NAMES:Record<string,string>={auto:'Auto',en:'English',si:'සිංහල',mixed:'සිංහල + English'}
export const time=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const usd=(n:number)=>'$'+n.toFixed(5)

export function generate(profile:Profile,index:number,catalog?:Catalog){
  const listed=promptsFor(catalog,profile)
  if(listed?.length)return listed[index%listed.length]
  const role=profile.role.trim()||'this position'
  const si=profile.language==='si'
  const prompts=profile.kind==='behavioral'?
    (si?['ඔබ අභියෝගයක් ජයගත් අවස්ථාවක් විස්තර කරන්න.','ඔබ කණ්ඩායමක ගැටලුවක් විසඳුවේ කෙසේද?']:
      ['Tell me about a challenge relevant to '+role+'. What did you do and what changed?','Describe a disagreement with a teammate. How did you resolve it?']):
    profile.kind==='technical'?
    (si?['සංකීර්ණ ගැටලුවක් විසඳූ ආකාරය සහ විසඳුම පරීක්ෂා කළ ආකාරය විස්තර කරන්න.','විසඳුම් දෙකක් අතර තේරීමක් කළේ කෙසේද?']:
      ['Walk me through a technical problem in '+role+'. How did you verify the solution?','Which trade-offs mattered in your last technical decision?']):
    (si?['ඔබ ගැන කෙටියෙන් කියන්න.','මෙම රැකියාව සඳහා ඔබ සුදුසු ඇයි?','ඔබගේ ප්‍රධාන ශක්තිය කුමක්ද?']:
      ['Tell me about yourself.','Why are you interested in '+role+'?','Which skills would you bring to '+role+'?'])
  return prompts[index%prompts.length]
}

export function ProfileInputs({profile,change,catalog}:{profile:Profile;change:(p:Profile)=>void;catalog?:Catalog}){
  const options={
    level:['Any level','Entry','Mid','Senior','Lead'],kind:['general','behavioral','technical'],
    language:['auto','en','si','mixed'],reply_language:['auto','en','si'],target:['0','30','60','90','120','180','300']
  }
  const interview=(profile.preset||'interview')==='interview'
  const fields=(interview?['level','kind','language','reply_language','target']:['language','reply_language','target']) as ('level'|'kind'|'language'|'reply_language'|'target')[]
  return <><label className="pc-language">Practice type
      <select value={profile.preset} onChange={e=>change({...profile,preset:e.target.value})}>
        {PRESET_ORDER.filter(k=>!catalog||catalog.presets[k]).map(k=><option key={k} value={k}>{presetName(catalog,k)}</option>)}</select></label>
    {catalog&&<small className="pc-audience">Audience · {catalog.presets[profile.preset||'interview']?.audience}</small>}
    <details className="profile"><summary>{interview?'Customize interview':'Customize practice'}</summary>
    {interview&&<label>Role<input placeholder="e.g. Software engineer" maxLength={120} value={profile.role} onChange={e=>change({...profile,role:e.target.value})}/></label>}
    {fields.map(k=><label key={k}>
      {({level:'Seniority',kind:'Interview type',language:'Speech language',reply_language:'Feedback language',target:'Time target'})[k]}
      <select value={profile[k]} onChange={e=>change({...profile,[k]:e.target.value})}>
        {options[k].map(v=><option key={v} value={v}>{k==='target'?(v==='0'?'No target':v+' sec'):(k==='reply_language'&&v==='auto'?'Same as speech':LANGUAGE_NAMES[v]||v)}</option>)}
      </select></label>)}
  </details></>
}

interface Quote {
  quote_id:string;estimated_usd:number;maximum_usd:number;limit_usd:number
  configured:boolean;allowed:boolean;cached:boolean;spent_usd:number;reserved_usd:number
}
interface Note {segment:number;quote:string;explanation:string;exercise:string}
interface Feedback {
  strengths:Note[];improvements:Note[];practice_plan:string[]|string;rewrite:string;follow_up:string;preset?:string
  coverage:string;missing:string;score:number|null;rated_weight:number
  points?:{point:string;coverage:string;segment:number;quote:string;explanation:string}[]
  ratings:{dimension:string;rating:number;segment:number;quote:string;reason:string}[]
}
interface Receipt {
  feedback?:Feedback;error?:string;cost_usd:number|null;spent_usd:number;cached:boolean
  input_tokens:number;output_tokens:number;reserved_usd:number
}
export interface Edit extends Segment {selected:boolean}
export interface Work {rows:Edit[];receipt?:Receipt;limit:number;spent:number;stale?:string}
export function initialWork(r:Report,limit:number):Work{
  const rows=r.segments.length?r.segments:[{text:'',start_sec:0,end_sec:r.duration_sec}]
  return {rows:rows.map(row=>({...row,selected:true})),limit,spent:0}
}
export const countWords=(rows:Edit[])=>rows.reduce((sum,r)=>sum+(r.text.trim().match(/\S+/g)?.length||0),0)

export function Interview({report,session,seek,work,setWork,retry,points,busy,setBusy,maximum,catalog}:{
  report:Report;session?:Session;seek:(t:number)=>void;work:Work;setWork:(w:Work)=>void
  retry:(question:string)=>void;points:string[];busy:boolean;setBusy:(b:boolean)=>void;maximum:number;catalog?:Catalog
}){
  const [quote,setQuote]=useState<Quote>()
  const [error,setError]=useState('')
  const [approved,approve]=useState(false)
  const [privateNote,setPrivateNote]=useState('')
  const {rows,receipt,limit}=work
  const feedback=receipt?.feedback
  const words=countWords(rows)
  const checked=rows.map((r,index)=>({index,text:r.text.trim(),selected:r.selected}))
    .filter(r=>r.selected&&r.text).map(({index,text})=>({index,text}))
  const change=(next:Partial<Work>)=>{
    setWork({...work,...next,receipt:undefined,stale:undefined})
    setQuote(undefined);approve(false);setError('')
  }
  async function run(confirm:boolean){
    if(!session||busy)return
    setBusy(true);setError('')
    try{
      if(confirm&&quote&&approved){
        const result:Receipt=await submit(session,'coach',{quote_id:quote.quote_id,consent:true})
        setWork({...work,receipt:result,spent:result.spent_usd,stale:undefined})
        setQuote(undefined);approve(false)
      }else{
        const result:Quote=await submit(session,'estimate',{segments:checked,limit_cents:limit,points:points.slice(0,6)})
        setQuote(result);approve(false)
      }
    }catch(e){setError(e instanceof Error?e.message:'Could not reach the local server.');setQuote(undefined)}
    finally{setBusy(false)}
  }
  return <section className="review interview">
    <div className="bar"><h2>Review your answer</h2><strong>{words} words · {Math.round(60*words/report.duration_sec)} WPM</strong></div>
    <small>Word count uses spaces and includes pauses in the time. Replay each excerpt to check names and numbers. Edits keep the original time range.</small>
    {report.warning&&<p>{report.warning}</p>}
    <div className="excerpts">{rows.map((r,i)=><div key={i}>
      <button onClick={()=>seek(r.start_sec)}><Play size={13}/>{time(r.start_sec)}–{time(r.end_sec)}</button>
      {session&&<input type="checkbox" disabled={busy} aria-label={'Include excerpt '+(i+1)} checked={r.selected} onChange={()=>change({rows:rows.map((x,j)=>j===i?{...x,selected:!x.selected}:x)})}/>}
      <textarea disabled={busy} maxLength={6000} aria-label={'Transcript excerpt '+(i+1)} value={r.text} placeholder="Type the words spoken in this answer…" onChange={e=>change({rows:rows.map((x,j)=>j===i?{...x,text:e.target.value}:x)})}/>
    </div>)}</div>
    {report.profile.target_seconds>0&&<p>Time target · {time(report.profile.target_seconds)} — {Math.abs(report.duration_sec-report.profile.target_seconds).toFixed(1)} seconds {report.duration_sec>report.profile.target_seconds?'over':'under'}</p>}
    <details><summary>Private practice notes</summary>
      <small>Record a time and how you felt. These notes stay in this panel and are excluded from coaching and exports.</small>
      <textarea aria-label="Private practice notes" placeholder="0:15 — I needed a moment to think…" value={privateNote} onChange={e=>setPrivateNote(e.target.value)}/>
    </details>
    {report.quiet_intervals.filter(g=>g.start_sec>0.2&&g.end_sec<report.duration_sec-0.2).slice(0,2).map(g=>
      <button key={g.start_sec} onClick={()=>seek(g.start_sec)}>Replay {time(g.start_sec)} · Was this {(g.end_sec-g.start_sec).toFixed(1)}s pause useful?</button>)}
    {session&&<div className="budget">
      <h2><Sparkles/> Astra coaching</h2>
      <p>Only the checked text, time ranges, prompt, practice settings and the {presetName(catalog,report.profile.preset)} rubric go to GPT-6.3 Astra. No video or audio is sent. Remove private details first.</p>
      {!!points.length&&<small>Question points from Answer relevance · {points.join(' · ')}</small>}
      <small>{report.question} · {presetName(catalog,report.profile.preset)}{(report.profile.preset||'interview')==='interview'?` · ${report.profile.role||'No role'} · ${report.profile.level} · ${report.profile.kind}`:''} · {report.profile.language} · {report.profile.target_seconds||'No'} target seconds</small>
      <div className="costline">
        <label>Limit per attempt (US cents)<input type="number" min={1} max={maximum} disabled={busy} value={limit||''} onChange={e=>change({limit:Number(e.target.value)})}/></label>
        <span>Spent {usd(work.spent)}</span>
        <button className="outline" disabled={!checked.length||busy||!Number.isInteger(limit)||limit<1||limit>maximum} onClick={()=>run(false)}>Estimate cost</button>
      </div>
      <small>Limit 1–{maximum}¢ · Up to {report.tier==='advanced'?5:3} requests per upload{report.tier==='advanced'?', shared with excerpt reads':''}. A new upload starts a new budget.</small>
      {quote&&<>
        <p>Estimated {usd(quote.estimated_usd)} · Reserved up to {usd(quote.maximum_usd)} · Limit {usd(quote.limit_usd)}</p>
        {!quote.allowed?<p role="alert">{quote.reserved_usd?'Previous usage unknown. Requests paused.':'Limit exceeded. Select less text or check your budget and request count.'}</p>:
          !quote.configured&&!quote.cached?<p>Set OPENAI_API_KEY in backend/.env and restart the server to enable coaching.</p>:<>
          <label><input type="checkbox" disabled={busy} checked={approved} onChange={e=>approve(e.target.checked)}/>{quote.cached?'Reuse the saved feedback at no charge.':'I approve this selected text and the estimated API cost.'}</label>
          <button className="primary" disabled={busy||!approved} onClick={()=>run(true)}>{busy?'Reviewing…':quote.cached?'Reuse feedback':'Get coaching'}</button>
        </>}
      </>}
      {receipt&&<p>{receipt.cost_usd===null?'Cost unknown':receipt.cached?'Saved feedback · $0 additional cost':'Usage cost '+usd(receipt.cost_usd)+' · '+receipt.input_tokens+' input / '+receipt.output_tokens+' output tokens'} {receipt.error}</p>}
    </div>}
    {feedback&&work.stale&&<p role="alert" className="ax-stale">{work.stale}</p>}
    {feedback&&<div className="feedback">
      <h2>Answer coverage · {feedback.coverage}</h2><p>{feedback.missing}</p>
      <strong>{feedback.score==null?'Insufficient coverage for a score':feedback.score+' / 100'} · {feedback.rated_weight}% of rubric rated</strong>
      <details><summary>{presetName(catalog,report.profile.preset)} rubric v{catalog?.rubric_version||'1.0'}</summary>{feedback.ratings.map(r=><p key={r.dimension}><button onClick={()=>seek(rows[r.segment].start_sec)}>{dimensionName(catalog,r.dimension)} · {r.rating}/4</button> “{r.quote}” — {r.reason}</p>)}</details>
      {(['strengths','improvements'] as const).map(key=><div key={key}><h3>{key}</h3>{feedback[key].map((n,i)=><article key={i}>
        <button onClick={()=>seek(rows[n.segment].start_sec)}>{time(rows[n.segment].start_sec)} · “{n.quote}”</button><p>{n.explanation} {n.exercise}</p>
      </article>)}</div>)}
      <h3>Suggested rewrite</h3><p>{feedback.rewrite}</p><h3>Practice plan</h3><ol>{(Array.isArray(feedback.practice_plan)?feedback.practice_plan:[feedback.practice_plan]).map((x,i)=><li key={i}>{x}</li>)}</ol>
      <button onClick={()=>retry(feedback.follow_up)}>Follow-up · {feedback.follow_up}<ChevronRight/></button>
    </div>}
    {feedback?.points&&<small>Point-by-point proposals are in Answer relevance. Accept them there to include them in the report.</small>}
    <button className="outline" disabled={busy} onClick={()=>retry(report.question)}>Try this prompt again</button>
    {error&&<p role="alert">{error}</p>}
  </section>
}
