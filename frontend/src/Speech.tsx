import {type RefObject} from 'react'
import {Radio,Volume2,Gauge,Eye,MessageSquareQuote,ShieldCheck,Play,ArrowRight} from 'lucide-react'
import type {SpeakerQuote} from './generated-types'
import type {PoliticalState} from './report'
import {decision,evidenceLabel,type EvidenceClaim} from './assessment'
import {usePlaybackReadings} from './LiveCues'
import {FAST_RATE,QUIET_SNR} from './cues'
import {captionAt,type Partial} from './scorecard'

const clock=(t:number)=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const GOOD=new Set(['supported']),BAD=new Set(['contradicted','failed'])
const verdictTone=(v:string)=>GOOD.has(v)?'good':BAD.has(v)?'bad':v==='pending'?'none':'mid'

/**
 * Shown while the analysis runs: play the video and see live readings from this browser, plus the
 * transcript as each part finishes on the server. Scores come once the analysis is done.
 */
export function LiveWhileAnalyzing({video,parts,now,playing}:{video:RefObject<HTMLVideoElement|null>;parts:Partial[];now:number;playing:boolean}){
  const live=usePlaybackReadings(video,true)
  const caption=captionAt(parts,now)
  const voice=live.clarity==null?'—':live.clarity<QUIET_SNR?'Quiet':'Clear'
  const pace=live.rate==null?'—':live.rate>FAST_RATE?'Fast':'Steady'
  return <div className="sp-live" aria-live="polite">
    <h3><Radio/> Live while it analyses</h3>
    {!playing&&now<.5&&<p>Play the video now. Readings appear as it plays; scores follow when the analysis is done.</p>}
    <div className="cue-strip">
      <span><Volume2/>Voice <b>{voice}</b></span>
      <span><Gauge/>Pace <b>{pace}</b><small>approx.</small></span>
      <span><Eye/>Facing camera <b>{live.faces!==1?'—':live.facing==null?'—':Math.round(live.facing*100)+'%'}</b></span>
    </div>
    <div className="sp-caption">
      {caption.text?<q>{caption.text}</q>:
        <small>{caption.waiting?'Transcribing… text is ready up to '+clock(caption.reached):'No speech at this moment.'}</small>}
      {caption.fillers>0&&<small>Fillers so far: {caption.fillers}</small>}
    </div>
  </div>
}

/** Fact-check and quote summaries for the Speech review card. */
export function SpeechExtras({political,quotes,seek,go}:{political?:PoliticalState;quotes:SpeakerQuote[];seek:(t:number)=>void;go:(id:string)=>void}){
  const claims:EvidenceClaim[]=political?.confirmed?political.claims.filter(c=>c.status!=='outside_scope'):[]
  const counts:Record<string,number>={}
  for(const c of claims){const v=decision(c);counts[v]=(counts[v]||0)+1}
  return <>
    <h3><ShieldCheck/> Are the claims true?</h3>
    {!political?.confirmed?<p>Mark the speaker's turns in Fact-check first. Claims are then found and checked against sources.</p>:
      !claims.length?<p>No checkable claims yet. Open Fact-check to find claims in the speaker's turns.</p>:<>
        <div className="sp-verdicts">{Object.entries(counts).map(([v,n])=><span key={v} className={verdictTone(v)}><b>{n}</b>{evidenceLabel(v)}</span>)}</div>
        <ul className="cc-list">{claims.slice(0,6).map(c=>{const v=decision(c),at=c.occurrences[0]?.start_sec
          return <li key={c.id} className={verdictTone(v)==='good'?'good':verdictTone(v)==='bad'?'bad':''}>
            {at!=null&&<button className="cc-time" onClick={()=>seek(at)} aria-label={'Replay at '+clock(at)}><Play/>{clock(at)}</button>}
            <div><span className="cc-chip">{evidenceLabel(v)}</span><strong>{c.proposition}</strong>{c.explanation&&<p>{c.explanation}</p>}</div></li>})}</ul>
      </>}
    <button className="outline" onClick={()=>go('claims')}>Open fact-check <ArrowRight/></button>
    <h3><MessageSquareQuote/> In the speaker's own words</h3>
    {quotes.length?<ul className="cc-list">{quotes.slice(0,4).map((q,i)=><li key={i}>
      <button className="cc-time" onClick={()=>seek(q.start_sec)} aria-label={'Replay at '+clock(q.start_sec)}><Play/>{clock(q.start_sec)}</button>
      <div><strong>“{q.original}”</strong></div></li>)}</ul>:
      <p>No quotes saved yet. Choose the speaker's key sentences in Quotes.</p>}
    <button className="outline" onClick={()=>go('words')}>Open quotes <ArrowRight/></button>
  </>
}

/** Claim moments for the live panel: each verdict pops in when its claim is spoken. */
export function claimMoments(political?:PoliticalState){
  if(!political?.confirmed)return []
  return (political.claims as EvidenceClaim[]).filter(c=>c.status!=='outside_scope').flatMap((c,i)=>{
    const v=decision(c),at=c.occurrences[0]?.start_sec
    return at==null?[]:[{key:'c'+i,start_sec:at,good:v==='supported',neutral:!['supported','contradicted','failed'].includes(v),title:'Claim · '+evidenceLabel(v),detail:c.proposition}]
  })
}
