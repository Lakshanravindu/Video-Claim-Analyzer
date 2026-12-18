import {useMemo,useState,type ReactNode} from 'react'
import {Activity,CircleCheck,CircleX,CircleDot,Play,Sparkles,Eye,AudioLines,PersonStanding,MessageSquareText,LoaderCircle,Info} from 'lucide-react'
import {submit,type Report,type Session} from './api'
import type {Scorecard} from './generated-types'
import {categoriesFor,runningScores,scoreSeries,recent,unclearWords,measuresSoFar,grade,tone,type CategoryKey} from './scorecard'
import './coach.css'

const clock=(t:number)=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0')
const ICONS:Record<CategoryKey,typeof Eye>={eye_contact:Eye,body_language:PersonStanding,voice:AudioLines,content:MessageSquareText}
const namesFor=(mode:string)=>Object.fromEntries(categoriesFor(mode)) as Record<CategoryKey,string>
const pct=(v:number|null|undefined)=>v==null?'—':Math.round(v*100)+'%'

/** Score ring: the arc length shows the score out of 100. */
function Ring({score,size=120}:{score:number|null;size?:number}){
  const r=size/2-9,c=2*Math.PI*r
  return <svg className={'cc-ring '+tone(score)} width={size} height={size} style={{width:size,height:size}} viewBox={`0 0 ${size} ${size}`} role="img" aria-label={score==null?'No score':score+' out of 100'}>
    <circle cx={size/2} cy={size/2} r={r} className="track"/>
    <circle cx={size/2} cy={size/2} r={r} className="value" strokeDasharray={`${c*(score??0)/100} ${c}`} transform={`rotate(-90 ${size/2} ${size/2})`}/>
    <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" style={{fontSize:size/3.4}}>{score??'—'}</text>
  </svg>
}

/** Running overall score over time; the part after the playhead is not drawn yet. */
function Graph({card,duration,now}:{card:Scorecard;duration:number;now:number}){
  const step=Math.max(1,duration/150)
  const series=useMemo(()=>scoreSeries(card,duration,step),[card,duration,step])
  const W=300,H=70,x=(t:number)=>t/duration*W,y=(v:number)=>H-4-(v/100)*(H-8)
  const played=series.filter(p=>p.t<=now&&p.value!=null)
  const path=played.map((p,i)=>(i?'L':'M')+x(p.t).toFixed(1)+' '+y(p.value!).toFixed(1)).join(' ')
  return <svg className="cc-graph" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Score so far over time">
    {[50,70,85].map(v=><line key={v} x1={0} x2={W} y1={y(v)} y2={y(v)} className="grid"/>)}
    {path&&<path d={path} className="line"/>}
    <line x1={x(now)} x2={x(now)} y1={0} y2={H} className="head"/>
  </svg>
}

export type Feed={key:string;start_sec:number;good:boolean;neutral?:boolean;title:string;detail:string}
function feedItems(report:Report,card?:Scorecard,extra:Feed[]=[]):Feed[]{
  const speech=report.mode==='political'
  const d=report.delivery
  const items:Feed[]=[]
  if(card){
    card.fix.forEach((x,i)=>items.push({key:'f'+i,start_sec:x.start_sec,good:false,title:x.label+(x.text?' · '+x.text:''),detail:x.tip||x.note}))
    card.good.forEach((x,i)=>items.push({key:'g'+i,start_sec:x.start_sec,good:true,title:x.label+(x.text?' · '+x.text:''),detail:x.note}))
  }
  ;((d?.speech?.fillers||[]) as {text:string;start_sec:number}[]).forEach((f,i)=>items.push({key:'u'+i,start_sec:f.start_sec,good:false,title:'Filler · “'+f.text+'”',detail:'Pause silently instead.'}))
  if(!speech)((d?.face?.away_spans||[]) as {start_sec:number;end_sec:number}[]).forEach((a,i)=>items.push({key:'a'+i,start_sec:a.start_sec,good:false,
    title:'Looked away · '+(a.end_sec-a.start_sec).toFixed(1)+' s',detail:'Bring your eyes back to the camera lens.'}))
  unclearWords(report).forEach((w,i)=>items.push({key:'w'+i,start_sec:w.start_sec,good:false,title:'Possibly unclear · “'+w.text+'”',detail:'Replay and check this word.'}))
  // A local moment that an AI note already covers is shown once, as the AI note.
  const noted=new Set(card?[...card.fix,...card.good].map(x=>x.start_sec):[])
  return [...items.filter(x=>x.key[0]==='f'||x.key[0]==='g'||!noted.has(x.start_sec)),...extra]
}

/** Panel beside the video: the score so far and moments as they play. */
export function LiveCoach({report,now,playing,card,go,extra}:{report:Report;now:number;playing:boolean;card?:Scorecard;go:(id:string)=>void;extra?:Feed[]}){
  const speech=report.mode==='political'
  const running=card?runningScores(card,now):null
  const m=measuresSoFar(report,now)
  const unclearSoFar=useMemo(()=>unclearWords(report),[report]).filter(w=>w.start_sec<=now).length
  const feed=useMemo(()=>feedItems(report,card,extra),[report,card,extra])
  const shown=recent(feed,now,5).sort((a,b)=>b.start_sec-a.start_sec).slice(0,3)
  return <section className="lv cc-live" aria-label="Live coach">
    <div className="lv-title"><h2><Activity/> {speech?'Live review':'Live coach'}</h2>
      <span className={'lv-state '+(playing?'play':'')}>{playing?'Playing':now>=report.duration_sec-.1?'Ended':'Paused'}</span></div>
    {card&&running?<>
      <div className="cc-now"><Ring score={running.overall} size={72}/>
        <div><small>Score so far</small><strong>{grade(running.overall)}</strong>
          <small>Final {card.overall??'—'} / 100</small></div></div>
      <Graph card={card} duration={report.duration_sec} now={now}/>
      <div className="cc-bars">{categoriesFor(report.mode).map(([key,name])=>{const v=running.categories[key]
        return <div key={key}><span>{name}</span><span className="track"><b className={tone(v)} style={{width:(v??0)+'%'}}/></span><strong>{v??'—'}</strong></div>})}</div>
    </>:<>
      <div className="cc-measures">
        {speech?<div><small>Gestures so far</small><strong>{m.gestures}</strong></div>:
        <div><small>Eye contact so far</small><strong>{pct(m.eyeContact)}</strong></div>}
        <div><small>Pace</small><strong>{m.wpm??'—'} wpm</strong></div>
        <div><small>Fillers so far</small><strong>{m.fillers}</strong></div>
        {speech?<div><small>Unclear words</small><strong>{unclearSoFar}</strong></div>:
        <div><small>Look-aways</small><strong>{m.lookAways}</strong></div>}
      </div>
      <button className="outline cc-get" onClick={()=>go('card')}><Sparkles/> Get AI scores</button>
    </>}
    <div className="cc-feed" aria-live="polite">
      <small>Just now</small>
      {shown.length?shown.map(x=><div key={x.key} className={x.neutral?'none':x.good?'good':'bad'}>
        {x.neutral?<CircleDot/>:x.good?<CircleCheck/>:<CircleX/>}<span><strong>{x.title}</strong><small>{x.detail}</small></span></div>):
        <p>Play the video. Moments to keep or fix appear here as they happen.</p>}
    </div>
  </section>
}

type Quote={quote_id:string;estimated_usd:number;maximum_usd:number;limit_usd:number;allowed:boolean;configured:boolean;cached:boolean}
const usd=(n:number)=>'$'+n.toFixed(n<.01?4:3)

/** The Report card tab: AI scores, what to fix and keep, and the local measurements behind them. */
export function ReportCard({report,session,maximum,card,setCard,seek,busy,setBusy,turns,go,children}:{report:Report;session?:Session;maximum:number
  card?:Scorecard;setCard:(c:Scorecard)=>void;seek:(t:number)=>void;busy:boolean;setBusy:(b:boolean)=>void
  /** Speech review: the speaker's segment indices once turns are confirmed, else null. */
  turns?:number[]|null;go?:(id:string)=>void;children?:ReactNode}){
  const isSpeech=report.mode==='political',names=namesFor(report.mode)
  const [quote,setQuote]=useState<Quote>()
  const [approved,setApproved]=useState(false)
  const [error,setError]=useState('')
  const m=measuresSoFar(report,report.duration_sec)
  const speech=report.delivery?.speech||{}
  const unclear=useMemo(()=>unclearWords(report),[report])
  const longPauses=((speech.pauses?.items||[]) as {start_sec:number;end_sec:number}[]).filter(p=>p.end_sec-p.start_sec>=2).length
  const free=report.tier==='free'
  async function estimate(){
    if(!session)return
    setError('');setBusy(true)
    try{setQuote(await submit(session,'scorecard/estimate',{limit_cents:maximum,segments:turns||[]}));setApproved(false)}
    catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
  }
  async function score(){
    if(!session||!quote)return
    setError('');setBusy(true)
    try{
      const r=await submit(session,'scorecard',{quote_id:quote.quote_id,consent:true})
      if(r.scorecard){setCard(r.scorecard);setQuote(undefined)}else setError(r.error||'No scores were returned.')
    }catch(e){setError(e instanceof Error?e.message:String(e))}finally{setBusy(false)}
  }
  const row=(x:Scorecard['fix'][number],i:number,good:boolean)=>{
    const Icon=ICONS[x.category as CategoryKey]
    return <li key={i} className={good?'good':'bad'}>
      <button className="cc-time" onClick={()=>seek(x.start_sec)} aria-label={'Replay at '+clock(x.start_sec)}><Play/>{clock(x.start_sec)}</button>
      <div><span className="cc-chip"><Icon/>{names[x.category as CategoryKey]||x.label}</span>
        <strong>{x.label}{x.text&&(x.kind==='segment'?' · “'+x.text+'”':' · '+x.text)}</strong>
        <p>{x.note}</p>{x.tip&&<p className="tip">{good?'':'Try: '}{x.tip}</p>}</div>
    </li>
  }
  return <section className="review cc-card">
    {card?<>
      <div className="cc-hero"><Ring score={card.overall}/>
        <div><h2>{grade(card.overall)}</h2>
          <p>{isSpeech?'Overall delivery score from AI for the speaker\'s turns, based on measurements and the transcript. It does not judge whether claims are true; see below.':
            'Overall interview score from AI, based on your measurements and transcript. Your video and face were not sent.'}</p></div></div>
      {!isSpeech&&card.rated_weight!=null&&<p>Clarity · {card.clarity??'—'} / 100 · {card.rated_weight}% of the rubric rated. Content 30%, clarity 20%, body language 15%, camera focus 10%, pace and fluency 10%. Pronunciation (15%) needs a separate audio check and is excluded from this average.</p>}
      <div className="cc-cats">{categoriesFor(report.mode).map(([key,name])=>{const c=card.categories.find(x=>x.key===key);const Icon=ICONS[key]
        return <div key={key} className={tone(c?.score??null)}><span><Icon/>{name}</span><strong>{c?.score??'—'}<small> / 100</small></strong>
          <p>{c?.score==null?'Not enough evidence in this recording.':c.summary}</p></div>})}</div>
      {!!card.fix.length&&<><h3><CircleX/> Fix these</h3><ul className="cc-list">{card.fix.map((x,i)=>row(x,i,false))}</ul></>}
      {!!card.good.length&&<><h3><CircleCheck/> Keep doing</h3><ul className="cc-list">{card.good.map((x,i)=>row(x,i,true))}</ul></>}
      {card.dropped>0&&<small>{card.dropped} AI note{card.dropped>1?'s were':' was'} left out because its moment or quote could not be checked against this recording.</small>}
    </>:free?null:<div className="cc-ask">
      <h2><Sparkles/> {isSpeech?'Get delivery scores':'Get your interview scores'}</h2>
      <p>{isSpeech?'AI scores professional delivery, body language and message clarity of the speaker\'s turns, then lists strengths and weak moments, each with a moment to replay.':
        'AI scores your eye contact, body language, voice and answer content, then lists what to fix and what to keep, each with a moment to replay.'}</p>
      {isSpeech&&!turns&&!free?<><p className="cc-note"><Info/>First mark which turns are the speaker's in Fact-check, step 1. Interviewer and audience turns are not scored.</p>
        {go&&<button className="outline" onClick={()=>go('claims')}>Mark speaker turns</button>}</>:
      free?<p className="cc-note"><Info/>Optional AI review is off. Local feedback is available below.</p>:
      !quote?<button className="primary" disabled={busy||!session||(isSpeech&&!turns?.length)} onClick={estimate}>{busy?<LoaderCircle className="spin"/>:<Sparkles/>}Check the cost</button>:<>
        <p className="cc-note"><Info/>Sends {isSpeech?'the speaker\'s turns of the transcript':'your transcript'} and the measurements below to OpenAI. The video, audio and face are not sent.
          Estimated {usd(quote.estimated_usd)}, at most {usd(quote.maximum_usd)} (limit {usd(quote.limit_usd)}).</p>
        {!quote.configured?<p role="alert">No OpenAI key is configured on the server.</p>:!quote.allowed?<p role="alert">This would pass the spending limit or the request limit for this upload.</p>:<>
          <label className="pc-check"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)}/>{quote.cached?'Reuse the saved scores at no charge.':'I approve sending this text and the estimated cost.'}</label>
          <button className="primary" disabled={!approved||busy} onClick={score}>{busy?<LoaderCircle className="spin"/>:<Sparkles/>}{isSpeech?'Score the delivery':'Score my answer'}</button></>}
      </>}
      {error&&<p role="alert">{error}</p>}
    </div>}
    {children}
    <h3>Measurements</h3>
    {report.transcription?.source==='openai'&&<p className="cc-note"><Info/>Transcribed with OpenAI {report.transcription.model} for {usd(report.transcription.cost_usd)}.
      Phrase times are measured on this computer; word times inside a phrase are estimates, so pace and filler times are approximate.</p>}
    <div className="dl-tiles">
      {isSpeech?<div><small>Hand gestures</small><strong>{m.gestures}</strong><small>in the whole clip</small></div>:
      <div><small>Eye contact</small><strong>{pct(report.delivery?.face?.camera_facing_fraction??m.eyeContact)}</strong><small>of the time facing the camera</small></div>}
      <div><small>Pace</small><strong>{speech.wpm!=null?Math.round(speech.wpm)+' wpm':'—'}</strong><small>about 120–160 is comfortable</small></div>
      <div><small>Fillers</small><strong>{speech.fillers_per_min!=null?speech.fillers_per_min+' / min':'—'}</strong><small>{m.fillers} in total</small></div>
      {!isSpeech&&<div><small>Looked away</small><strong>{m.lookAways}×</strong><small>for 2 s or longer</small></div>}
      <div><small>Long pauses</small><strong>{longPauses}</strong><small>2 s or longer</small></div>
    </div>
    {!!unclear.length&&<><h3>Possibly unclear words</h3>
      <p>The speech recognizer was unsure of these words. Replay them: unclear pronunciation is one possible reason, background noise is another.</p>
      <div className="cc-words">{unclear.slice(0,30).map((w,i)=><button key={i} onClick={()=>seek(w.start_sec)}><Play/>{w.text}<small>{clock(w.start_sec)}</small></button>)}</div></>}
  </section>
}
