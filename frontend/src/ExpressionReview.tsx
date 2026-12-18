import {useMemo} from 'react'
import {clearView,descriptions,instant,moments} from './expressions'
import type {LiveFace,Movement} from './Live'
import {time} from './Interview'

export function useExpressions(m:Movement|undefined,face:LiveFace|null,now:number,si:boolean){
 const events=useMemo(()=>moments(m),[m])
 const labels=descriptions(si)
 const blocked=face&&!clearView(face)
 const current=events.find(x=>x.start_sec<=now&&now<x.end_sec)
 const kind=blocked?undefined:m?current?.kind:instant(face)
 const reading=kind?labels[kind]:null
 const missing=blocked||(!m?.valid&&!face)
 const title=reading?.title||(missing?(si?'පැහැදිලි දසුනක් නැහැ':'View unclear'):(si?'විශේෂ රටාවක් නැහැ':'No clear pattern'))
 const cues=reading?.cues||(missing?(si?'එක් මුහුණක් පැහැදිලිව පෙනිය යුතුයි':'One clear, front-facing view needed'):(si?'වෙනස්කම් බලන්න':'Review expressions'))
 return {events,labels,title,cues,reading,si}
}
export type Expressions=ReturnType<typeof useExpressions>
export function ExpressionReview({info,seek}:{info:Expressions;seek:(t:number)=>void}){
 const {events,labels,title,cues,reading,si}=info
 const tx=(en:string,s:string)=>si?s:en
 const row=(x:typeof events[number])=><button key={x.start_sec} className="outline" onClick={()=>seek(x.start_sec)} title={labels[x.kind].cues}>▶ {time(x.start_sec)}.{Math.round(x.start_sec*10)%10} · {labels[x.kind].title}</button>
 return <section className="expression-review">
  <h2>{tx('Facial expressions','මුහුණේ ඉරියව්')}</h2>
  <p><strong>{title}</strong> · {cues}</p>
  <p>{reading?.note||(events.length?tx('Select a moment to replay the expression alongside the words.','ඒ වෙලාවේ කියන දේත් එක්ක ඉරියව්ව බලන්න අවස්ථාවක් තෝරන්න.'):tx('No sustained expression to replay.','නැවත බැලීමට තරම් පැවති රටාවක් නැහැ.'))}</p>
  {!!events.length&&<div>{events.slice(0,5).map(row)}</div>}
  {events.length>5&&<details><summary>{tx('More moments','තවත් අවස්ථා')} ({events.length-5})</summary><div>{events.slice(5).map(row)}</div></details>}
  <details><summary>{tx('Stress, smiles and crying · What can a face tell us?','ආතතිය, සිනහව සහ ඇඬීම ගැන මුහුණෙන් කියන්න පුළුවන් මොනවාද?')}</summary>
   {Object.values(labels).map(x=><p key={x.title}><strong>{x.title}</strong> · {x.cues}. {x.note}</p>)}
  </details>
 </section>
}
