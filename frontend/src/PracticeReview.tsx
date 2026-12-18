import {ExcerptSender} from './Advanced'
import type {Session} from './api'
import {useState} from 'react'
import {unclearWords} from './scorecard'
import type {Scorecard} from './generated-types'
import type {Report} from './api'
import {time} from './Interview'

export function PracticeReview({report:r,seek,question,retry,card,file,url,session,maximum,busy,setBusy}:{file?:File;url:string;session?:Session;maximum:number;busy:boolean;setBusy:(b:boolean)=>void;report:Report;seek:(t:number)=>void;question:string;retry:(q:string)=>void;card?:Scorecard}){
 const [target,setTarget]=useState<{text:string;start_sec:number;end_sec:number}>()
 const [feedback,setFeedback]=useState<{sound:string;exercise:string;result:string}>()
 const [note,setNote]=useState('')
 const d=r.delivery,words=unclearWords(r)
 const review=(items:{start_sec:number;end_sec:number}[]|undefined,label:string,tip:string)=>
  (items||[]).map(x=>({...x,label,tip}))
 const moments=[...(card?.fix||[]),
  ...review(d?.face?.away_spans,'Looked away','Try returning to the camera as you deliver your key point.'),
  ...review(d?.body?.posture_spans,'Posture changed','Check your framing. If you drifted, return to a comfortable upright position.'),
  ...review(d?.speech?.fillers,'Possible filler','Try a short silent pause before the next sentence.'),
  ...review(d?.speech?.pauses?.items,'Pause','Listen for a natural break. Rehearse the transition if you lost your place.').filter(x=>x.end_sec-x.start_sec>=2)
 ].sort((a,b)=>a.start_sec-b.start_sec)
 function listen(text:string){
   const u=new SpeechSynthesisUtterance(text)
   u.lang=/[඀-෿]/.test(text)?'si-LK':'en-US'
   u.rate=.8
   u.onerror=()=>setNote('A matching speech voice is unavailable on this device.')
   setNote('');speechSynthesis.cancel();speechSynthesis.speak(u)
 }
 return <section className="review"><h2>What to rehearse</h2><p>Replay each moment in context. A pause or movement can be intentional.</p>
 {!moments.length&&<p>No specific moments flagged with the available data.</p>}
 <ul className="cc-list">{moments.map((x,i)=><li key={i}><button className="cc-time" onClick={()=>seek(x.start_sec)}>▶ {time(x.start_sec)}</button><div><b>{x.label}</b><p>{x.tip}</p></div></li>)}</ul>
 <h3>Pronunciation practice</h3><p>These words were hard to transcribe. Compare your recording with a spoken example before retrying.</p>
 {!words.length&&<small>No low-confidence words available.</small>}
 {words.map((w,i)=><div key={i} className="pc-row"><button onClick={()=>seek(w.start_sec)}>▶ {time(w.start_sec)} · {w.text}</button><button className="outline" onClick={()=>listen(w.text)}>Hear example</button><button onClick={()=>retry('Practice saying “'+w.text+'” in a sentence.')}>Retry word</button></div>)}
 {r.tier==='advanced'&&session&&file&&<>
 <label>Assess a word from the recording<select disabled={busy} value={target?.start_sec??''} onChange={e=>{
   setTarget(r.segments.flatMap(s=>s.words||[]).find(w=>w.start_sec===Number(e.target.value)));setFeedback(undefined)
 }}><option disabled value="">Choose a word</option>
 {r.segments.flatMap(s=>s.words||[]).map((w,i)=><option key={i} value={w.start_sec}>{time(w.start_sec)} · {w.text}</option>)}</select></label>
 {target&&<ExcerptSender purpose="pronunciation" claim={target.text} start={Math.max(0,target.start_sec-.7)} end={Math.min(r.duration_sec,target.end_sec+.7,target.start_sec+4)}
 tracks={['audio']} frames={0} {...{file,url,session,maximum,busy,setBusy}} label={'Practice word · '+target.text} onResult={v=>setFeedback(v['excerpt-pronunciation'])}/>}
 {feedback&&<p><b>{feedback.result}</b> · {feedback.sound} {feedback.exercise}</p>}
 </>}
 {note&&<p role="alert">{note}</p>}
 <button className="primary" onClick={()=>retry(question)}>Try the full answer again</button></section>
}
