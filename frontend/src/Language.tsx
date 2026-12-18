import {useState} from 'react'
import {Download, Play, Plus, X} from 'lucide-react'
import {LANGUAGE_NAMES, time} from './Interview'
import type {Flag, Report} from './api'
import {save} from './report'
import type {Translation} from './generated-types'

export const scriptOf=(text:string)=>/[඀-෿]/.test(text)?'si':/[A-Za-z]/.test(text)?'en':undefined

const MEASURES:[string,string][]=[['transcription','Transcription'],['fillers','Filler detection'],['pace','Pace and syllable rate'],
  ['numerals','Sinhala number reading'],['flags','Words-to-check flags']]
// English has no Sinhala-specific checks; its measures await a benchmark on annotated recordings instead.
const ENGLISH_MEASURES:[string,string][]=[['transcription','Transcription'],['fillers','Filler detection'],['pace','Pace'],['flags','Words-to-check flags']]
const KINDS:Record<string,string>={numeral:'Number',date:'Date',negation:'Negation',name:'Name'}
const pct=(n:number|null|undefined)=>n==null?'—':Math.round(n*100)+'%'
type Filler={text:string;start_sec:number;end_sec:number;language?:string}

/** Native-speaker review of what the recognizer heard and counted (Phase 6). Nothing here changes the report. */
export function LanguageCheck({report,now,seek,reviewed}:{report:Report;now:number;seek:(t:number)=>void;reviewed?:string[]}){
  const review=report.language_review
  const fillers:Filler[]=report.delivery?.speech?.fillers||[]
  const [verdicts,setVerdicts]=useState<Record<number,string>>({})
  const [expected,setExpected]=useState<Record<number,string>>({})
  const [labels,setLabels]=useState<Record<number,string>>({})
  const [missed,setMissed]=useState<{time_sec:number;text:string}[]>([])
  const [missedText,setMissedText]=useState('')
  const [reviewer,setReviewer]=useState({native_sinhala:false,native_english:false})
  const [checked,setChecked]=useState(false)
  const [note,setNote]=useState('')
  if(!review)return <section className="review"><h2>Language check</h2>
    <p>No language information for this recording. Restart the local server and analyze the video again.</p></section>
  const spoken=review.language
  const flags=review.flags.map((f,i)=>({...f,i}))
  const meaning=flags.filter(f=>f.kind!=='number_word')
  const numbers=flags.filter(f=>f.kind==='number_word')
  const native=spoken==='en'?reviewer.native_english:reviewer.native_sinhala
  const verdict=(f:Flag&{i:number},good:string,bad:string)=><select aria-label={'Check '+f.text} value={verdicts[f.i]||''}
    onChange={e=>setVerdicts({...verdicts,[f.i]:e.target.value})}>
    <option value="">Not checked</option><option value="correct">{good}</option><option value="misheard">{bad}</option></select>

  function download(){
    save({kind:'speaklens-language-validation',version:1,language:spoken,reviewer,
      recognizer:'faster-whisper on this computer',measurement_version:report.delivery?.measurement_version||'none',
      duration_sec:report.duration_sec,transcript_checked:checked,
      segments:report.segments.map((s,i)=>({start_sec:s.start_sec,end_sec:s.end_sec,recognized:s.text,reference:reviewed?.[i]??s.text})),
      fillers:fillers.map((f,i)=>({...f,label:labels[i]||null})),missed_fillers:missed,
      numbers:numbers.map(f=>({text:f.text,parsed:f.value,start_sec:f.start_sec,
        correct:verdicts[f.i]==='correct'?true:verdicts[f.i]==='misheard'?false:null,expected:expected[f.i]||''})),
      flags:meaning.map(f=>({kind:f.kind,text:f.text,start_sec:f.start_sec,probability:f.probability,verdict:verdicts[f.i]||null}))},
      'speaklens-language-validation.json')
    setNote('Downloaded. Send it to the validation team. It is not part of the report.')
  }

  return <section className="review language">
    <h2>Language check</h2>
    <p>{spoken==='en'?'This recording was recognized as English. You can still confirm what the app heard and counted here and download notes for the team. Sinhala number reading does not apply.':
      'Sinhala and mixed Sinhala-English support is new. A native speaker can confirm here what the app heard and counted, then download validation notes for the team.'} Nothing on this tab changes the report.</p>
    <div className="lg-summary">
      <div><small>Speech language</small><strong>{LANGUAGE_NAMES[spoken]||spoken}</strong></div>
      <div><small>Sinhala words</small><strong>{pct(review.mix.sinhala_share)}</strong></div>
      <div><small>English words</small><strong>{pct(review.mix.english_share)}</strong></div>
      <div><small>Language switches</small><strong>{review.mix.switches}</strong></div>
    </div>
    <ul className="lg-status" aria-label="Validation status">{(spoken==='en'?ENGLISH_MEASURES:MEASURES).map(([key,label])=><li key={key} className={review.validation[key]?'ok':''}>
      <strong>{label}</strong><span>{review.validation[key]?'Validated':spoken==='en'?'Not yet benchmarked on annotated recordings':'Not yet validated with native speakers'}</span></li>)}</ul>
    {spoken!=='en'&&<small>English words spoken inside Sinhala can be written in Sinhala script by the recognizer, and Sinhala hesitation sounds can be dropped. Counts that depend on them may be incomplete.</small>}

    <h3>Words to check</h3>
    <p>Numbers, dates, negations and names the recognizer was less than {Math.round(review.low_confidence*100)}% sure of. A misheard “not” or “4.5” changes the meaning.</p>
    {meaning.length?<ul className="lg-rows">{meaning.map(f=><li key={f.i}>
      <button onClick={()=>seek(f.start_sec)}><Play/>{time(f.start_sec)}</button>
      <span><b lang={scriptOf(f.text)}>{f.text}</b><small>{KINDS[f.kind]} · {pct(f.probability)} confidence</small></span>
      {verdict(f,'Heard correctly','Misheard')}</li>)}</ul>:<p className="lg-empty">No uncertain numbers, dates, negations or names.</p>}

    <h3>Sinhala numbers</h3>
    <p>Number words read as digits for arithmetic checks. Ordinary words such as එක are converted only beside a scale, currency or percent.</p>
    {numbers.length?<ul className="lg-rows">{numbers.map(f=><li key={f.i}>
      <button onClick={()=>seek(f.start_sec)}><Play/>{time(f.start_sec)}</button>
      <span><b lang="si">{f.text}</b><small>Read as {f.value}{f.ambiguous?' · also an ordinary word':''}</small></span>
      {verdict(f,'Read correctly','Wrong value')}
      {verdicts[f.i]==='misheard'&&<input aria-label={'Correct value for '+f.text} placeholder="Correct value" maxLength={40}
        value={expected[f.i]||''} onChange={e=>setExpected({...expected,[f.i]:e.target.value})}/>}</li>)}</ul>:
      <p className="lg-empty">No Sinhala number words in this transcript.</p>}

    <h3>Fillers</h3>
    <p>Each detected filler, with its time. Mark ordinary grammatical uses as not a filler, and add fillers the app missed.</p>
    {fillers.length?<ul className="lg-rows">{fillers.map((f,i)=><li key={i}>
      <button onClick={()=>seek(f.start_sec)}><Play/>{time(f.start_sec)}</button>
      <span><b lang={f.language||scriptOf(f.text)}>{f.text}</b></span>
      <select aria-label={'Is '+f.text+' a filler'} value={labels[i]||''} onChange={e=>setLabels({...labels,[i]:e.target.value})}>
        <option value="">Not checked</option><option value="filler">Filler</option><option value="not_filler">Not a filler</option></select></li>)}</ul>:
      <p className="lg-empty">No fillers detected.</p>}
    <div className="lg-add"><input aria-label="Missed filler" placeholder="e.g. අ or ඉතින්" maxLength={40} value={missedText} onChange={e=>setMissedText(e.target.value)}/>
      <button className="outline" disabled={!missedText.trim()} onClick={()=>{setMissed([...missed,{time_sec:Math.round(now*10)/10,text:missedText.trim()}]);setMissedText('')}}>
        <Plus/> Add missed filler at {time(now)}</button></div>
    {!!missed.length&&<ul className="lg-rows">{missed.map((m,i)=><li key={i}>
      <button onClick={()=>seek(m.time_sec)}><Play/>{time(m.time_sec)}</button><span><b lang={scriptOf(m.text)}>{m.text}</b><small>Missed by the app</small></span>
      <button aria-label={'Remove '+m.text} onClick={()=>setMissed(missed.filter((_,j)=>j!==i))}><X/></button></li>)}</ul>}

    <h3>Validation notes</h3>
    <label className="pc-check"><input type="checkbox" checked={reviewer.native_sinhala} onChange={e=>setReviewer({...reviewer,native_sinhala:e.target.checked})}/>I am a native Sinhala speaker</label>
    <label className="pc-check"><input type="checkbox" checked={reviewer.native_english} onChange={e=>setReviewer({...reviewer,native_english:e.target.checked})}/>I am a native English speaker</label>
    <label className="pc-check"><input type="checkbox" checked={checked} onChange={e=>setChecked(e.target.checked)}/>I corrected every passage against the audio, so the reviewed transcript can be used as a reference</label>
    <button className="primary" disabled={!native} onClick={download}><Download/> Download validation notes</button>
    {!native&&<small>Only a native speaker of the recording's language can contribute validation notes.</small>}
    <small className="retention">The notes contain the transcript. Share them only with the validation team. Results are summarized with backend/validate_language.py.</small>
    {note&&<p role="status">{note}</p>}
  </section>
}

/** A translation kept beside the original wording. Checks, quotes and verdicts always use the original. */
export function TranslationField({original,value,change}:{original:string;value?:Translation|null;change:(t:Translation|null)=>void}){
  const target=value?.language||(scriptOf(original)==='si'?'en':'si')
  return <details className="tl" open={!!value}>
    <summary>Translation · kept separate from the original</summary>
    <label>Translated into<select value={target} onChange={e=>change(value?{...value,language:e.target.value as Translation['language']}:null)}>
      <option value="en">English</option><option value="si">සිංහල</option></select></label>
    <textarea lang={target} maxLength={4000} aria-label="Translation" value={value?.text||''}
      onChange={e=>change(e.target.value.trim()?{text:e.target.value,language:target,by:'user',reviewed:true}:null)}/>
    <small>Your own translation, exported as a separate field. Quotes, verdicts and arithmetic use the original words only.</small>
  </details>
}
