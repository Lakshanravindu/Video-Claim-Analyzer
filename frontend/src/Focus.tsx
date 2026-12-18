import type {Expressions} from './ExpressionReview'
import {useMemo} from 'react'
import {Activity} from 'lucide-react'
import type {Work} from './Interview'
import type {Report} from './api'
import type {PoliticalState} from './report'
import type {LiveFace} from './Live'
import type {Scorecard} from './generated-types'
import {assess,decision,evidenceAt} from './assessment'
import {runningScores,measuresSoFar} from './scorecard'
import './focus.css'

const names:Record<string,string>={supported:'True',contradicted:'False',missing_context:'Misleading',outdated:'Outdated',partially_supported:'Partly true',unverifiable:'Unverified',pending:'Check this statement',failed:'Search failed'}
type Props={info:Expressions;report:Report;now:number;playing:boolean;face:LiveFace|null;political?:PoliticalState;card?:Scorecard;work?:Work;go:(id:string)=>void}
type Span={start_sec:number;end_sec:number}
const active=(a:Span[]|undefined,t:number)=>a?.some(x=>x.start_sec<=t&&t<x.end_sec)
export function Caption({report,now,political}:{report:Report;now:number;political?:PoliticalState}){
 const i=report.segments.findIndex(s=>s.start_sec<=now&&now<s.end_sec)
 const claim=evidenceAt(political,now).here[0]
 return i<0?null:<div className={'focus-sub'+(claim?' marked':'')}>{political?.turns[i]?.text||report.segments[i].text}</div>
}
export function Focus({info,report:r,now,playing,face,political,card,work,go}:Props){
 const practice=r.mode==='practice',d=r.delivery,b=d?.body
 const si=r.profile.reply_language==='si'||(r.profile.reply_language==='auto'&&r.language_review?.language==='si')
 const tx=(en:string,s:string)=>si?s:en
 const {all,here}=evidenceAt(political,now)
 const c=here[0],status=c?decision(c):'pending'
 const played=all.filter(x=>x.occurrences.some(o=>o.start_sec<=now))
 const seg=r.segments.findIndex(s=>s.start_sec<=now&&now<s.end_sec)
 const text=political?.turns[seg]?.text||r.segments[seg]?.text
 const m=measuresSoFar(r,now)
 const scores=card&&runningScores(card,now).categories
 const move=active(b?.gesture_spans,now)?tx('Hand gesture','අත් චලනයක්'):active(b?.posture_spans,now)?tx('Posture shift','ඉරියව්ව වෙනස් වුණා'):null
 const look=face?.yaw!=null?Math.abs(face.yaw)>20?tx('Head turned','හිස හරවා ඇත'):tx('Facing forward','ඉදිරියට මුහුණලා'):null
 const series=d?.series,step=series?.step_sec||.5
 const words=useMemo(()=>r.segments.flatMap(s=>s.words||[]),[r])
 const bins=useMemo(()=>{let i=0,j=0;return (series?.level_db||[]).map((db,k)=>{
   const t=(k+1)*step
   while(i<words.length&&words[i].end_sec<=t)i++
   while(j<i&&words[j].end_sec<=t-10)j++
   return {db,pace:t>=10&&i>j?(i-j)*6:null}
 })},[series,words,step])
 const end=Math.floor(now/step),last=bins[end-1],pace=last?.pace
 const speed=pace==null?tx('Pace pending','වේගය මනිමින්'):pace+' wpm'
 const until=Math.floor(now*2)/2
 const a=useMemo(()=>assess(r,political,work,until),[r,political,work,until])
 const score=scores?.voice??a.score
 const grade=score==null?'':score>=85?tx('Strong','ඉතා හොඳයි'):score>=70?tx('Good','හොඳයි'):tx('Review','නැවත බලන්න')
 const row=(title:string,value:string,sub:string)=><div className="focus-row"><span>{title}</span><strong>{value}</strong><small>{sub}</small></div>
 const states:Record<string,string>={supported:'නිවැරදියි',contradicted:'වැරදියි',partially_supported:'කොටසක් නිවැරදියි',missing_context:'නොමඟ යවන සුලුයි',unverifiable:'තහවුරු කර නැහැ',pending:'ප්‍රකාශය පරීක්ෂා කරන්න'}
 return <section className="focus">
  <div className="bar"><h2><Activity/> {practice?'Interview Coach':'Live analysis'}</h2><small>{playing?'● Playing':'Paused'}</small></div>
  {!practice?<button className={'focus-claim '+status} onClick={()=>go('claims')}>
    <strong>{c||text?tx(names[status],states[status]||names[status]):tx('Waiting for speech','කතාව ආරම්භ වනතුරු')}</strong>
    <span>{c?.proposition||text||tx('Play to see the current statement.','ප්‍රකාශය බලන්න වීඩියෝව ධාවනය කරන්න.')}</span>
    {c&&<small>{c.sources.length} sources · {c.explanation||'Review evidence'} {here.length>1?' · +'+(here.length-1)+' more':''}</small>}
  </button>:row('Camera focus',m.eyeContact==null?'—':Math.round(100*m.eyeContact)+'%',active(d?.face?.away_spans,now)?tx('Try returning to the camera','කැමරාව දෙස නැවත බලන්න'):tx('Approximate share so far','මේ දක්වා ඇස්තමේන්තුව'))}
  {row(practice?'Speaking':tx('How is the delivery?','කතා විලාශය'),score==null?tx('Listening…','සවන් දෙමින්…'):grade+' · '+score+' / 100', (scores?.voice!=null?'Voice so far':tx('Timing so far','මේ දක්වා කථන රිද්මය'))+' · '+(active(d?.speech?.pauses?.items,now)?tx('Pause','විරාමය'):speed))}
  {row(tx('Body language','ශරීර භාෂාව'),scores?.body_language!=null?scores.body_language+' / 100':move||look||'—', [scores?.body_language!=null?move:null,move||scores?.body_language!=null?look:null, face?.gaze&&face.gaze!=='Unavailable'?face.gaze:null].filter(Boolean).join(' · ')||tx('No clear movement to report','පැහැදිලි චලනයක් නැහැ'))}
  {(d?.face?.movement||face)&&<button className="focus-row expression-link" onClick={()=>go('card')}>
   <span>{tx('Expression','මුහුණේ ඉරියව්ව')}</span><strong>{info.title} →</strong><small>{info.cues}</small>
  </button>}
  <div className="focus-graph"><small>Voice level　 <b>Speaking pace</b> · last 30 s</small>
   <svg preserveAspectRatio="none" viewBox="0 0 360 42" role="img" aria-label="Speech level bars and rolling ten-second pace">
   {bins.slice(Math.max(0,end-60),end).map(({db,pace:p},i,arr)=>{
    const x=357-6*(arr.length-1-i),y=(v:number)=>40-Math.min(38,v/7),prev=arr[i-1]?.pace,h=db==null?0:Math.max(1,Math.min(19,(db+60)*.43))
    return <g key={i}><path d={'M'+x+' '+(21-h)+'v'+2*h} stroke="#7ab6fa" strokeWidth="3"/>{p!=null&&prev!=null&&<line x1={x-6} x2={x} y1={y(prev)} y2={y(p)} stroke="#1640bc" strokeWidth="2"/>}</g>})}</svg>
   {practice?<button onClick={()=>go('mistakes')}>{m.fillers} possible fillers · Review moments →</button>:<button onClick={()=>go('claims')}>{played.length===0?'Choose a statement to check →':<>{played.filter(x=>['supported','contradicted','partially_supported','missing_context','outdated'].includes(decision(x))).length} of {played.length} claims resolved so far · Fact check →</>}</button>}
  </div>
 </section>
}
