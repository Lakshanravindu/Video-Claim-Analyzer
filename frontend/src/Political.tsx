import type {StyleRating} from './assessment'
import {useEffect,useState} from 'react'
import {Calculator, GitCompare, ListChecks, Play, Search, ShieldCheck} from 'lucide-react'
import {post,submit,type Report,type Session} from './api'
import {TranslationField,scriptOf} from './Language'
import type {Translation} from './generated-types'
import {time} from './Interview'
import {CATEGORIES,Checks,ManualReview,Verdict,dateText,name,type Arithmetic,type Contrast,type Decision,type Figure,type Overlap,type Page} from './Checks'
import './political.css'

const emptyMeta={speaker:'',jurisdiction:'',event:'',published:'',background:'',earlier:'',earlier_date:'',originalUrl:'',earlierUrl:''}
const labels={speaker:'Speaker',jurisdiction:'Country or jurisdiction',event:'Recording date',published:'Publication date',background:'Surrounding context',earlier:'Earlier statement for comparison',earlier_date:'Earlier statement date',originalUrl:'Original recording URL',earlierUrl:'Earlier source URL'}
type Role='speaker'|'question'|'quotation'|'omit'
type Turn={index:number;text:string;role:Role;start_sec:number;end_sec:number}
type Finding={kind:string;occurrences:number[];proposition:string;query:string;alternate_query?:string}
type Claim=Finding&{pages:Page[];selected:string[];decision?:Decision;status:string;formula?:string;history:string[];note:string
  local?:boolean;variants?:{query:string;note:string}[];translation?:Translation|null}
const SCRIPT:Record<string,string>={si:'Sinhala',en:'English',ta:'Tamil',mixed:'Sinhala and English'}
type Extraction={ratings?:StyleRating[];claims:Finding[];comparisons:Omit<Contrast,'source'>[];answers:{question:number;response:number;coverage:string;explanation:string}[];omitted:number}
type Stage='extract'|'verify'|'style'
type Price={stage:Stage;quote_id:string;estimated_usd:number;maximum_usd:number;configured:boolean;cached:boolean;allowed:boolean;reserved_usd:number}
const usd=(cost:number)=>'$'+cost.toFixed(5)
const outside=(kind:string)=>['opinion','prediction','personal'].includes(kind)
const card=(f:Finding):Claim=>({...f,pages:[],selected:[],history:[],note:'',status:outside(f.kind)?'outside_scope':'pending'})
const normalize=(s:string)=>s.normalize().toLowerCase().trim().replace(/\s+/g,' ')
const safe=(url:string)=>/^https:\/\/[^\s]+$/i.test(url)
const unresolved=new Set(['pending','failed','search failed','no usable passages'])

function Numbers({save,session,quote}:{save:(formula:string)=>void;session:Session;quote:string}){
  const pair=quote.match(/\bfrom\s+(\d+(?:\.\d+)?)\s*(%|million|billion|thousand)?\s+to\s+(\d+(?:\.\d+)?)\s*(%|million|billion|thousand)?(?![\d,])/i)
  const matched=pair&&pair[2]?.toLowerCase()===pair[4]?.toLowerCase()
  const [op,setOp]=useState(matched&&pair[2]==='%'?'rates':'change')
  const [a,setA]=useState(matched?pair[1]:'')
  const [b,setB]=useState(matched?pair[3]:'')
  const [stated,setStated]=useState('')
  const [unit,setUnit]=useState('percent')
  const [result,setResult]=useState<{result?:string;explanation?:string}>({})
  const [error,setError]=useState('')
  const fields=op==='share'?['Part','Total']:op==='sum'?['First value','Second value']:['Before','After']
  const comparable=op==='change'||op==='rates'
  async function calculate(){
    setError('');setResult({})
    try{
      const r=await submit(session,'calculate',{operation:op,before:a,after:b,...(comparable&&stated?{stated,stated_unit:unit}:{})})
      setResult(r)
      save(r.formula+(r.explanation?' '+r.explanation:''))
    }catch{setError('Check the figures and denominator. Use decimal numbers without commas.')}
  }
  return <details><summary><Calculator/> Check the numbers yourself</summary>
    <small>Use the same currency, scale, period and definition. Arithmetic cannot verify the underlying figures.</small>
    <div className="pc-row">
      <select aria-label="Calculation" value={op} onChange={e=>{setOp(e.target.value);setResult({})}}>
        <option value="change">Relative change</option><option value="rates">Percentage points</option>
        <option value="share">Share of total</option><option value="sum">Sum</option>
      </select>
      {[a,b].map((v,i)=><input key={i} aria-label={fields[i]} placeholder={fields[i]} type="number" step="any" value={v} onChange={e=>(i?setB:setA)(e.target.value)}/>)}
      {comparable&&<><input aria-label="Stated change" placeholder="Stated change (optional)" type="number" step="any" value={stated} onChange={e=>setStated(e.target.value)}/>
        <select aria-label="Stated unit" value={unit} onChange={e=>setUnit(e.target.value)}><option value="percent">%</option><option value="points">points</option></select></>}
      <button className="outline" disabled={!a||!b} onClick={calculate}>Calculate</button>
    </div>
    {result.result&&<small className={'pc-math '+result.result}>{name(result.result)} · {result.explanation}</small>}
    {error&&<small role="alert">{error}</small>}
  </details>
}

export type Correction={id:string;index:number;text:string;at:number}

export function Political({report,session,seek,maximum,busy,setBusy,save,correction,picked}:{
  picked?:number;
  report:Report;session:Session;seek:(t:number)=>void;maximum:number;busy:boolean;
  setBusy:(b:boolean)=>void;save:(data:unknown)=>void;correction?:Correction
}){
  const standard=report.tier!=='free'
  const [meta,setMeta]=useState(emptyMeta)
  const [turns,setTurns]=useState<Turn[]>(()=> (report.segments.length?report.segments:
    [{text:'',start_sec:0,end_sec:report.duration_sec}]).map(({text,start_sec,end_sec},index)=>({index,text,start_sec,end_sec,role:'omit'})))
  const [claims,setClaims]=useState<Claim[]>([])
  const [extraction,setExtraction]=useState<Extraction>()
  const [confirmed,setConfirmed]=useState(false)
  const [ratings,setRatings]=useState<StyleRating[]>([])
  const [arith,setArith]=useState<{checks:Arithmetic[];figures:Figure[];suggestions?:(Finding&{names:string[]})[];earlier?:(Overlap&{index:number})[]}>({checks:[],figures:[]})
  const [price,setPrice]=useState<Price>()
  const [limit,setLimit]=useState(maximum)
  const [approved,setApproved]=useState(false)
  const [error,setError]=useState('')
  const [message,setMessage]=useState('')
  const [spent,setSpent]=useState(0)
  const [receipts,setReceipts]=useState<unknown[]>([])
  const [left,setLeft]=useState<number>()
  const [pair,setPair]=useState([-1,0])
  const [category,setCategory]=useState('unresolved')
  const [scope,setScope]=useState('')
  const [difference,setDifference]=useState('')
  const [contrasts,setContrasts]=useState<Contrast[]>([])
  const speakers=turns.filter(t=>t.role==='speaker'&&t.text.trim())
  const included=turns.filter(t=>t.role!=='omit'&&t.text.trim())
  const targets=claims.flatMap((c,id)=>!outside(c.kind)&&c.selected.length&&!c.decision?
    [{id,proposition:c.proposition,occurrences:c.occurrences,sources:c.selected}]:[])
  const statuses=claims.map(c=>c.decision?.verdict||c.decision?.status||c.status)
  const checkable=claims.filter(c=>!outside(c.kind))
  const cited=checkable.filter(c=>c.decision?.citations?.length).length
  const verdicts=Array.from(new Set(checkable.flatMap(c=>c.decision?.verdict?[c.decision.verdict]:[])))
  const reset=()=>{setPrice(undefined);setApproved(false);setError('');setMessage('')}
  function update(i:number,patch:Partial<Claim>){
    reset()
    setClaims(list=>list.map((c,j)=>i===j?{...c,...patch}:c))
  }
  useEffect(()=>{
    // Structured export following the report contract, plus the reviewer's working state.
    const span=(n:number)=>n<0?null:{start_sec:turns[n].start_sec,end_sec:turns[n].end_sec}
    const words=(n:number)=>n<0?meta.earlier:turns[n].text
    const exported=claims.map((c,i)=>({
      id:'C'+(i+1),occurrences:c.occurrences.map(span),quote:turns[c.occurrences[0]]?.text||'',
      context:turns.slice(Math.max(c.occurrences[0]-1,0),c.occurrences[0]+2).map(t=>t.role+': '+t.text).join('\n'),
      proposition:c.proposition,kind:c.kind,as_of:meta.event||null,jurisdiction:meta.jurisdiction||null,
      status:outside(c.kind)?'outside_scope':c.decision?.status==='checked'?'checked':c.decision?.status==='failed'||c.status==='search failed'?'failed':'pending',
      verdict:c.decision?.verdict??null,explanation:c.decision?.explanation||'',reviewer:c.decision?.reviewer??null,
      sources:(c.decision?.citations||[]).map(s=>({title:s.title,publisher:s.publisher,url:s.url,published:s.published||null,
        retrieved_at:s.retrieved_at,locator:s.locator,preview:s.quote,language:s.language,stance:s.stance,
        timing:s.timing,limitations:s.limitation?[s.limitation]:[]})),
      evidence_strength:c.decision?.strength??null,strength_reason:c.decision?.reason||'',
      calculations:[...arith.checks.filter(x=>c.occurrences.includes(x.index)||c.occurrences.includes(x.stated_index)).map(x=>x.formula+' '+x.explanation),...(c.formula?[c.formula]:[])],
      searches:c.history,notes:c.note,translation:c.translation||null}))
    const comparisons=[...(extraction?.comparisons||[]).map(c=>({...c,source:'astra' as const})),...contrasts].map(c=>({
      first:words(c.first),second:words(c.second),spans:[span(c.first),span(c.second)].filter(Boolean),sources:[],
      category:c.category,scope_differences:c.limitations?[c.limitations]:[],explanation:c.difference,reviewer:c.source}))
    save({metadata:meta,ratings,claims:exported,comparisons,arithmetic:arith.checks,confirmed,
      answers:extraction?.answers||[],turns,receipts,spent_usd:spent})
  },[meta,turns,claims,ratings,extraction,receipts,spent,contrasts,arith,confirmed,save])
  useEffect(()=>{
    // An accepted cross-check correction changes the reviewed wording. Claims quoting that passage
    // lose their verdict, and stated calculations are recomputed from the corrected speaker turns.
    if(!correction)return
    const next=turns.map(t=>t.index===correction.index?{...t,text:correction.text}:t)
    setTurns(next);setRatings([]);reset();setArith({checks:[],figures:[]})
    const note='Transcript corrected at '+time(correction.at)+' after review. Recheck sources and verdict.'
    setClaims(list=>list.map(c=>c.occurrences.includes(correction.index)?
      {...c,decision:undefined,status:outside(c.kind)?c.status:'pending',history:[...c.history,note]}:c))
    setExtraction(e=>e&&{...e,ratings:[],comparisons:e.comparisons.filter(c=>c.first!==correction.index&&c.second!==correction.index),answers:e.answers.filter(a=>a.response!==correction.index&&a.question!==correction.index)})
    if(confirmed)submit(session,'numbers',{earlier:meta.earlier,passages:next.filter(t=>t.role==='speaker'&&t.text.trim()).map(({index,text})=>({index,text}))})
      .then(setArith).catch(()=>setMessage('Could not recalculate the stated figures. Confirm speaker turns again.'))
    setMessage('Accepted correction applied. Dependent claims were reset to pending.')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  },[correction?.id])
  function add(t:Turn){
    reset()
    const existing=claims.findIndex(c=>normalize(c.proposition)===normalize(t.text))
    if(existing>=0){
      const old=claims[existing]
      update(existing,{occurrences:Array.from(new Set([...old.occurrences,t.index])),decision:undefined})
      setMessage('Repeated statement linked to the existing claim.')
    }else setClaims([...claims,card({kind:arith.checks.some(x=>x.index===t.index||x.stated_index===t.index)?'statistic':'assertion',
      proposition:t.text.slice(0,600),occurrences:[t.index],query:t.text.slice(0,300)})])
  }
  async function confirmTurns(){
    reset();setConfirmed(true);setPair([meta.earlier?-1:speakers[0].index,speakers.at(-1)!.index])
    setBusy(true)
    try{
      const r=await submit(session,'numbers',{earlier:meta.earlier,passages:speakers.map(({index,text})=>({index,text}))})
      setArith(r)
      const conflicts=r.checks.filter((c:Arithmetic)=>c.result==='conflict').length
      setMessage(r.checks.length?r.checks.length+' stated calculations found · '+conflicts+' arithmetic conflicts':'No stated calculations found. Check figures manually.')
    }catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  async function estimate(stage:Stage){
    reset();setBusy(true)
    const {originalUrl,earlierUrl,...context}=meta
    try{
      const result=await submit(session,'facts/'+stage+'/estimate',{
        limit_cents:limit,context:{...context,event:meta.event||null,published:meta.published||null,
          earlier_date:meta.earlier_date||null,language:report.profile.language,reply_language:report.profile.reply_language||'auto'},
        turns:included.map(({index,text,role})=>({index,text,role})),targets:stage==='verify'?targets:[]})
      setPrice({...result,stage})
      setTimeout(()=>document.getElementById('pc-budget')?.scrollIntoView({block:'center'}),0)
    }catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  async function confirm(){
    if(!price||!approved||busy)return
    const stage=price.stage
    setBusy(true);reset()
    try{
      const r=await submit(session,'facts/'+stage+'/confirm',{quote_id:price.quote_id,consent:true})
      setSpent(r.spent_usd)
      setReceipts(old=>[...old,{stage,cost:r.cost_usd,cached:r.cached,input:r.input_tokens,output:r.output_tokens,error:r.error}])
      if(r.error)throw Error(r.error)
      if(stage==='extract'){
        setExtraction(r.extract);setClaims(r.extract.claims.map(card));setRatings(r.extract.ratings||[])
      }else if(stage==='style'){
        setRatings(r.style)
      }else{
        setClaims(old=>old.map((c,i)=>({...c,decision:r.verify.find((v:Decision)=>v.id===i)||c.decision})))
      }
      setMessage((r.cached?'Reused prior result':'Analysis complete')+' · '+usd(r.cost_usd)+' · '+r.input_tokens+' input / '+r.output_tokens+' output tokens')
    }catch(e){setError(String(e))}
    finally{setBusy(false)}
  }
  async function lookup(i:number){
    const claim=claims[i]
    setBusy(true);reset()
    try{
      const r=await submit(session,'evidence',{query:claim.query,proposition:claim.proposition,consent:true,local:!!claim.local})
      const pages:Page[]=Array.from(new Map<string,Page>([...claim.pages,...r.results].map(p=>[p.id,p])).values())
      update(i,{pages,history:[...claim.history,claim.query+(claim.local?' (Sri Lanka)':'')],status:pages.some(p=>p.excerpt)?'pending':'no usable passages'})
      setLeft(r.remaining)
      setMessage(r.cached?'Reused this query · 0 credits':r.results.length+' results · Basic search')
    }catch(e){update(i,{status:'search failed'});setError(String(e))}
    finally{setBusy(false)}
  }
  function compare(){
    setContrasts([...contrasts,{first:pair[0],second:pair[1],category,limitations:scope.trim(),difference:difference.trim(),source:'manual'}])
    setScope('');setDifference('');setMessage('Comparison saved.')
  }
  const jump=(i:number)=>i===-1?<div><small>Earlier excerpt · {meta.earlier_date||'date not supplied'}</small>{meta.earlier}
    {safe(meta.earlierUrl)&&<p><a target="_blank" rel="noreferrer" href={meta.earlierUrl}>Earlier source · user supplied</a></p>}</div>:
    <div><button onClick={()=>seek(turns[i].start_sec)}><Play/>{time(turns[i].start_sec)}</button> “{turns[i].text}”</div>
  const billable=Number.isInteger(limit)&&limit>=1&&limit<=maximum
  const drafts=(arith.suggestions||[]).filter(f=>!claims.some(c=>normalize(c.proposition)===normalize(f.proposition)))
  function addDrafts(list:Finding[]){
    reset()
    setClaims([...claims,...list.slice(0,10-claims.length).map(card)])
    setMessage('Drafts added. Review each proposition and public search query before sending.')
  }
  const priceLabel=price?.stage==='extract'?'Extract claims and review speaking':price?.stage==='style'?'Review speaking':'Verify evidence'
  const conflicts=arith.checks.filter(c=>c.result==='conflict')
  return <section className="review politics">
    <h2>Choose statements to check</h2>
    <p>Confirm who spoke and what they said. Only selected public material leaves this computer.</p>
    <fieldset disabled={busy}>
      {picked!=null&&turns[picked]&&<div className="pc-overlap">
        <b>At {time(turns[picked].start_sec)}</b><blockquote>{turns[picked].text}</blockquote>
        {!confirmed?<button className="outline" onClick={()=>setTurns(turns.map((x,i)=>i===picked?{...x,role:'speaker'}:x))}>Select this speaker passage</button>:
          turns[picked].role==='speaker'&&<button className="outline" disabled={claims.length>=10||claims.some(c=>c.occurrences.includes(picked))} onClick={()=>add(turns[picked])}>Add this claim for review</button>}
      </div>}
      <details open={!confirmed}><summary>1 · Recording and transcript</summary>
        <small>Dates and speaker details are supplied by you and remain unverified. Source URLs are saved locally as references.</small>
        <details><summary>Speaker, dates and earlier sources</summary><div className="pc-grid">{(Object.keys(meta) as (keyof typeof meta)[]).map(k=>
          <label key={k}>{labels[k]}<input disabled={confirmed} type={['event','published','earlier_date'].includes(k)?'date':k.endsWith('Url')?'url':'text'}
            maxLength={k==='speaker'?120:k==='jurisdiction'?100:k==='background'?800:900}
            value={meta[k]} onChange={e=>setMeta({...meta,[k]:e.target.value})}/></label>)}</div>
        </details><p>{report.warning||'Mark questions and quotations separately. Unassigned passages are excluded.'}</p>
        {!confirmed&&<button className="outline" onClick={()=>setTurns(turns.map(t=>({...t,role:'speaker'})))}>Mark all as speaker</button>}
        <div className="pc-turns">{turns.map((t,i)=><article key={i}>
          <div className="pc-row"><button onClick={()=>seek(t.start_sec)}><Play/>{time(t.start_sec)}–{time(t.end_sec)}</button>
          <select disabled={confirmed} aria-label={'Role '+(i+1)} value={t.role} onChange={e=>setTurns(turns.map((x,j)=>i===j?{...x,role:e.target.value as Role}:x))}>
            <option value="omit">Unassigned / exclude</option><option value="speaker">Speaker</option><option value="question">Interviewer</option><option value="quotation">Quoted material</option>
          </select></div>
          <textarea disabled={confirmed} aria-label={'Passage '+(i+1)} maxLength={3000} value={t.text}
            onChange={e=>setTurns(turns.map((x,j)=>i===j?{...x,text:e.target.value}:x))}/>
        </article>)}</div>
      </details>
      {!confirmed?<button className="primary" disabled={!speakers.length} onClick={confirmTurns}>Confirm speaker turns</button>:
      <>
        <button onClick={()=>{reset();setConfirmed(false);setRatings([]);setExtraction(undefined);setClaims([]);setContrasts([]);setArith({checks:[],figures:[]})}}>Edit turns & clear dependent checks</button>
        {safe(meta.originalUrl)&&<p><a href={meta.originalUrl} target="_blank" rel="noreferrer">Original recording · user supplied</a></p>}
        <div className="pc-overview" aria-label="Overview">
          <div><small>Claims</small><strong>{claims.length}</strong></div>
          <div><small>Unresolved</small><strong>{checkable.filter(c=>!c.decision||unresolved.has(c.decision.status)).length}</strong></div>
          <div><small>Evidence coverage</small><strong>{checkable.length?cited+' / '+checkable.length:'—'}</strong></div>
          <div><small>Arithmetic conflicts</small><strong>{conflicts.length}</strong></div>
        </div>
        {!!verdicts.length&&<div className="pc-row">{verdicts.map(v=><span key={v}>{name(v)} · {checkable.filter(c=>c.decision?.verdict===v).length}</span>)}</div>}
        <small>Counts describe individual claims in this clip. They are not a score for the speaker.</small>

        {standard&&<div className="pc-row">
          <button className="outline" disabled={!billable} onClick={()=>estimate('style')}>Estimate speaking review</button>
          {!claims.length&&<button className="outline" disabled={!billable} onClick={()=>estimate('extract')}>Estimate claims + speaking review</button>}
          <small>{ratings.length?ratings.length+' cited ratings in Speaking quality.':'Review speaker wording, structure and directness with Astra.'}</small>
        </div>}
        <h3><Calculator/> Stated calculations</h3>
        <small>Compares only the numbers spoken in each passage, e.g. “from 100 to 80, a 40% cut”. Whether the amounts themselves are accurate needs records.</small>
        {arith.checks.length?<Checks rows={arith.checks} seek={seek} start={i=>turns[i].start_sec}/>:<p>No “from … to …” calculations detected. Use “Check the numbers yourself” inside a claim.</p>}
        {!!arith.figures.length&&<details><summary>Numbers to confirm against playback · {arith.figures.length}</summary>
          <small>Recognition errors such as 4.5 versus 45 change a check. Replay and correct the transcript before searching.</small>
          <div className="pc-row">{arith.figures.map((f,i)=><button key={i} className="outline" onClick={()=>seek(turns[f.index].start_sec)}>{f.text} · {f.kind}</button>)}</div>
        </details>}

        <h3><ListChecks/> 2 · Claims and evidence</h3>
        <small>Use one check per proposition. Confirm dates, scope and units. Opinions, predictions and personal accounts are outside the factual verdicts.</small>
        <div className="pc-row"><select aria-label="Add a manual claim" value="" disabled={claims.length>=10}
          onChange={e=>add(turns[Number(e.target.value)])}><option value="" disabled>Add a speaker passage manually…</option>
          {speakers.map(t=><option key={t.index} value={t.index}>{time(t.start_sec)} · {t.text.slice(0,74)}</option>)}</select>

        </div>
        {!!drafts.length&&claims.length<10&&<details className="pc-drafts" open={!claims.length}>
          <summary>{drafts.length} local claim suggestions · review before searching</summary>
          <p>These drafts use numbers, names and reporting phrases. Check speaker attribution, predictions, dates and units. No searches have been sent by this step.</p>
          <button className="outline" onClick={()=>addDrafts(drafts)}>Add first {Math.min(10-claims.length,drafts.length)} drafts</button>
          {drafts.map((f,i)=><div className="pc-draft" key={i}>
            <button onClick={()=>seek(turns[f.occurrences[0]].start_sec)}><Play/>{time(turns[f.occurrences[0]].start_sec)}</button>
            <span>{f.proposition}{f.names.length>0&&<small>Possible names · {f.names.join(' · ')}</small>}</span>
            <button className="outline" onClick={()=>addDrafts([f])}>Add</button></div>)}
        </details>}
        {!standard&&<p>Free mode · Search public records, select passages and record cited verdicts yourself. Optional AI review adds extraction and proposed verdicts.</p>}
        {extraction&&!claims.length&&<p>No attributed claims returned. Select a speaker passage above.</p>}
        {!!extraction?.omitted&&<small>Additional claims omitted · {extraction.omitted}</small>}
        {claims.map((c,i)=><article className="pc-card" id={'claim-C'+(i+1)} key={i}>
          <div className="bar"><strong>Claim {i+1} · {name(statuses[i])}</strong>
          <select value={c.kind} aria-label="Classification" onChange={e=>update(i,{kind:e.target.value,decision:undefined,selected:[],status:outside(e.target.value)?'outside_scope':'pending'})}>
            {['assertion','statistic','quotation','opinion','prediction','personal'].map(k=><option key={k}>{k}</option>)}</select></div>
          {c.occurrences.map(n=><blockquote key={n}>{jump(n)}</blockquote>)}
          <TranslationField original={turns[c.occurrences[0]]?.text||''} value={c.translation} change={t=>update(i,{translation:t})}/>
          {c.kind==='quotation'&&<small>Check who originally said this separately from whether its content is accurate.</small>}
          <details><summary>Surrounding transcript</summary>{c.occurrences.map(n=><div key={n}>{turns.slice(Math.max(n-1,0),n+2).map(t=><p key={t.index}>{t.role} · {t.text}</p>)}</div>)}</details>
          {!outside(c.kind)&&<>
            <label>Proposition<input maxLength={600} value={c.proposition} onChange={e=>update(i,{proposition:e.target.value,decision:undefined,selected:[],pages:c.pages.map(p=>({...p,overlap:null})),formula:undefined,status:'pending'})}/></label>
            <Checks rows={arith.checks.filter(x=>c.occurrences.includes(x.index)||c.occurrences.includes(x.stated_index))}/>
            <Numbers session={session} quote={turns[c.occurrences[0]].text} save={formula=>update(i,{formula})}/>
            {c.formula&&<p><b>Arithmetic only</b> · {c.formula}</p>}
            <label>Public search terms<input lang={scriptOf(c.query)} maxLength={300} value={c.query} onChange={e=>update(i,{query:e.target.value})}/></label>
            <div className="pc-row pc-wording">
              <button className="outline" disabled={!c.query.trim()} onClick={async()=>{
                try{update(i,{variants:(await post('/api/search/variants',{query:c.query})).variants})}catch(e){setError(String(e))}}}>Other spellings</button>
              {c.alternate_query&&<button onClick={()=>update(i,{query:c.alternate_query!})}>Use Astra's English wording</button>}
              {c.variants&&!c.variants.length&&<small>No other spellings. Write an English or Sinhala version yourself.</small>}
              {c.variants?.map(v=><button key={v.query} title={v.note} onClick={()=>update(i,{query:v.query})}>{v.query}</button>)}</div>
            <button className="outline" disabled={!meta.speaker.trim()} onClick={()=>update(i,{query:('"'+meta.speaker.trim()+'" '+c.proposition+(meta.event?' before:'+meta.event:'')).slice(0,300)})}>Prepare earlier statement search</button>
            <small>Enter the speaker and recording date before confirming turns. Review the query before sending. Compare dated passages in context.</small>
            <label className="pc-check"><input type="checkbox" checked={!!c.local} onChange={e=>update(i,{local:e.target.checked})}/>Prefer Sri Lankan sources (pages from other countries can still appear)</label>
            <div className="pc-row"><button className="outline" disabled={c.query.trim().length<3} onClick={()=>lookup(i)}><Search/> Send query to Tavily</button>
              <small>Basic · up to 1 credit {left!=null?' · '+left+' searches left':''}</small></div>
            {!!c.history.length&&<small>Searched · {c.history.join(' · ')}</small>}
            {c.pages.map(p=><div className="pc-page" key={p.id}>
              <a href={p.url} target="_blank" rel="noreferrer">{p.id} · {p.title}</a>
              <small>{p.publisher}{p.local?' · Sri Lankan site':''}{p.language?' · '+(SCRIPT[p.language]||p.language):''} · {dateText(p.published)} · retrieved {p.retrieved_at}{meta.event&&p.published&&p.published.slice(0,10)>meta.event?' · after the recording date':''}</small>
              {p.duplicate_of&&<small>Same passage as {p.duplicate_of} · syndicated copies count once</small>}
              <p lang={scriptOf(p.excerpt||p.snippet)}>{p.excerpt||p.snippet}</p>
              {p.overlap&&<div className="pc-overlap">
                {!!p.overlap.matched.length&&<small>Figures also found · {p.overlap.matched.join(', ')}</small>}
                {!!p.overlap.absent.length&&<small>Figures not found in this excerpt · {p.overlap.absent.join(', ')}</small>}
                {!!p.overlap.shared.length&&<small>Shared terms · {p.overlap.shared.join(' · ')}</small>}
                <small>Text overlap alone cannot confirm the claim. Check the period, subject, units and direction.</small>
              </div>}
              <small>{p.locator||'Snippet only · excluded from verdicts'}</small>
              {p.excerpt&&<label className="pc-check"><input type="checkbox" checked={c.selected.includes(p.id)}
                onChange={e=>update(i,{decision:undefined,status:'pending',selected:e.target.checked?[...c.selected,p.id]:c.selected.filter(s=>s!==p.id)})}/>Use this passage in the evidence review</label>}
            </div>)}
            {c.status==='no usable passages'&&!c.decision&&<p>No page text returned. Try another public query, or <button onClick={()=>update(i,{decision:{id:i,status:'checked',verdict:'unverifiable',reviewer:'manual',explanation:'No usable page text in this search. Underlying facts remain unverified.'}})}>mark unverifiable</button>.</p>}
            {c.decision&&<>
              <Verdict value={c.decision}/>
              <button className="outline" onClick={()=>update(i,{decision:undefined,status:'pending'})}>Reopen this claim</button>
            </>}
            {!c.decision&&<ManualReview key={c.selected.join()} id={i} event={meta.event} session={session}
              pages={c.pages.filter(p=>c.selected.includes(p.id))} save={d=>{update(i,{decision:d});setMessage('Verdict saved with verified citations.')}}/>}
            <label>Manual review notes<input value={c.note} onChange={e=>update(i,{note:e.target.value})}/></label>
          </>}
        </article>)}
        {standard&&<div className="budget" id="pc-budget">
          <h2><ShieldCheck/> GPT-6.3 Astra · {usd(spent)} spent</h2>
          <label>Upload limit in US cents (1–{maximum})<input type="number" min="1" max={maximum} value={limit||''} onChange={e=>{reset();setLimit(Number(e.target.value))}}/></label>
          {!!claims.length&&<button className="outline" disabled={!targets.length||!billable} onClick={()=>estimate('verify')}>Estimate verification · {targets.length} claims</button>}
          <small>One shared limit for speaking review, extraction and verification. Up to 3 calls per upload. Select page passages before verification.</small>
          {price&&<>
            <p>{priceLabel} · Estimated {usd(price.estimated_usd)} · Reserve {usd(price.maximum_usd)}</p>
            {!price.allowed?<p>Budget or request limit reached. Reduce your selection or continue manually.</p>:!price.configured&&!price.cached?<p>OpenAI key missing. Continue manually.</p>:<>
              <label className="pc-check"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/>
                {price.cached?'Reuse this result at no charge.':'Approve sending confirmed turns, context and earlier excerpt'+(price.stage==='verify'?', selected claims and evidence':'')+' to Astra within this budget.'}</label>
              <button className="primary" disabled={!approved} onClick={confirm}>{priceLabel}</button>
            </>}
          </>}
        </div>}
        {extraction?.answers.map((a,i)=><article key={i}><h3>Answer coverage · {a.coverage}</h3>{jump(a.question)}{jump(a.response)}<p>{a.explanation}</p></article>)}

        <h3><GitCompare/> 3 · Consistency</h3>
        {!!arith.earlier?.length&&<details><summary>Related passages from the earlier statement · {arith.earlier.length}</summary>
          {jump(-1)}{arith.earlier.map(r=><article key={r.index}>{jump(r.index)}
            <small>Shared terms · {r.shared.join(' · ')}</small>
            {!!r.absent.length&&<small>Figures not found in the earlier excerpt · {r.absent.join(', ')}</small>}
            <button className="outline" onClick={()=>setPair([-1,r.index])}>Compare these statements</button></article>)}
        </details>}
        <small>Compare dates, populations and definitions. A discrepancy alone does not show which statement is accurate or establish intent.</small>
        <div className="pc-grid">{pair.map((n,i)=><div key={i}><select aria-label={'Statement '+(i+1)} value={n} onChange={e=>setPair(pair.map((x,j)=>j===i?Number(e.target.value):x))}>
          {!!meta.earlier&&<option value={-1}>Earlier excerpt</option>}
          {speakers.map(t=><option key={t.index} value={t.index}>{time(t.start_sec)} · {t.text.slice(0,40)}</option>)}</select>
          {jump(n)}</div>)}</div>
        {pair[0]===pair[1]?<small>Choose a different passage or add an earlier excerpt in step 1.</small>:<>
          <div className="pc-grid">
            <label>Finding<select value={category} onChange={e=>setCategory(e.target.value)}>{Object.entries(CATEGORIES).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
            <label>Differences in scope, date or circumstances<input maxLength={400} value={scope} onChange={e=>setScope(e.target.value)}/></label>
          </div>
          <label>Explanation<input maxLength={800} value={difference} onChange={e=>setDifference(e.target.value)}/></label>
          <button className="outline pc-save" disabled={!difference.trim()} onClick={compare}>Save comparison</button>
        </>}
        {[...(extraction?.comparisons||[]).map(c=>({...c,source:'astra' as const})),...contrasts].map((c,i)=><article key={i} className="pc-card">
          <div className="bar"><strong>{CATEGORIES[c.category]||name(c.category)}</strong><small>{c.source==='manual'?'Recorded by you':'Proposed by Astra'}</small></div>
          {jump(c.first)}{jump(c.second)}<p>{c.difference}</p>{c.limitations&&<small>{c.limitations}</small>}
          {c.source==='manual'&&<button onClick={()=>setContrasts(contrasts.filter(x=>x!==c))}>Remove</button>}
        </article>)}
      </>}
    </fieldset>
    {(busy||message||error)&&<div className="pc-status" role={error?'alert':'status'}>{busy?'Processing…':error||message}</div>}
  </section>
}
