/**
 * Interview report card helpers. The AI scores each transcript segment (backend/app/scorecard.py);
 * here those scores are averaged by duration up to the playhead, so the score shown while the video
 * plays is the score of what has been seen so far. Measurements below come from the local analysis.
 */
import type {Scorecard,CardItem} from './generated-types'
import type {Report} from './api'

export const CATEGORIES=[['eye_contact','Eye contact'],['body_language','Body language'],['voice','Voice & fluency'],['content','Answer content']] as const
export type CategoryKey=typeof CATEGORIES[number][0]
/** Speech review scores the same fields with speech names; eye contact is never scored for speeches. */
export const SPEECH_CATEGORIES=[['voice','Professional delivery'],['body_language','Body language'],['content','Message clarity']] as const
export const categoriesFor=(mode:string):readonly (readonly [CategoryKey,string])[]=>mode==='political'?SPEECH_CATEGORIES:CATEGORIES
/** Same as UNCLEAR in backend/app/scorecard.py: recognizer confidence below this is a replay hint. */
export const UNCLEAR=.4
/** Same as COMMON in the backend: short function words often get low confidence without being unclear. */
const COMMON=new Set('a an and are as at be but by do for from had has have he her his i if in is it its me my no not of on or our she so that the their them then there they this to us was we were what when which who will with you your'.split(' '))
export type Running={overall:number|null;categories:Record<CategoryKey,number|null>}

/** Duration-weighted mean of each category over the part of every segment before t. */
export function runningScores(card:Pick<Scorecard,'segments'>,t:number):Running{
  const categories={} as Record<CategoryKey,number|null>
  for(const [key] of CATEGORIES){
    let sum=0,weight=0
    for(const s of card.segments){
      const value=s[key],w=Math.min(t,s.end_sec)-s.start_sec
      if(value==null||w<=0)continue
      sum+=value*w;weight+=w
    }
    categories[key]=weight>0?Math.round(sum/weight):null
  }
  const known=Object.values(categories).filter((v):v is number=>v!=null)
  return {overall:known.length>=2?Math.round(known.reduce((a,b)=>a+b,0)/known.length):null,categories}
}

/** Running overall score every step seconds, for the live graph. */
export function scoreSeries(card:Pick<Scorecard,'segments'>,duration:number,step=1){
  const out:{t:number;value:number|null}[]=[]
  for(let t=step;t<=duration+1e-6;t+=step)out.push({t:Math.round(t*100)/100,value:runningScores(card,t).overall})
  return out
}

/** Notes whose moment has just played: started within the last `window` seconds before t. */
export function recent<T extends {start_sec:number}>(items:T[],t:number,window=4){
  return items.filter(x=>x.start_sec<=t&&t-x.start_sec<=window)
}

type Word={text:string;start_sec:number;end_sec:number;probability?:number}
/** Words the recognizer was unsure of, as in the backend. Fillers are not listed. */
export function unclearWords(report:Pick<Report,'segments'|'delivery'>){
  const fillers=new Set(((report.delivery?.speech?.fillers||[]) as Word[]).map(f=>f.start_sec+'-'+f.end_sec))
  const bare=(w:Word)=>w.text.trim().replace(/^[.,!?;:'"]+|[.,!?;:'"]+$/g,'').toLowerCase()
  return report.segments.flatMap(s=>((s.words||[]) as Word[]).filter(w=>w.probability!=null&&w.probability<UNCLEAR&&
    bare(w).length>2&&!COMMON.has(bare(w))&&!fillers.has(w.start_sec+'-'+w.end_sec))
    .map(w=>({text:w.text.trim(),start_sec:w.start_sec,end_sec:w.end_sec,probability:w.probability!})))
}

/** Measurements up to t from the local analysis, shown with or without AI scores. */
export function measuresSoFar(report:Pick<Report,'delivery'|'segments'>,t:number){
  const d=report.delivery,face=d?.face,speech=d?.speech
  const facing=((face?.facing_series?.values||[]) as (number|null)[]).slice(0,Math.max(0,Math.floor(t)))
    .filter((v):v is number=>v!=null)
  const words=report.segments.flatMap(s=>(s.words||[]) as Word[]).filter(w=>w.end_sec<=t&&w.text.trim())
  const first=words[0]?.start_sec
  const minutes=first==null?0:(t-first)/60
  const fillers=((speech?.fillers||[]) as Word[]).filter(f=>f.start_sec<=t).length
  return {eyeContact:facing.length>=3?facing.reduce((a,b)=>a+b,0)/facing.length:null,
    fillers,words:words.length,wpm:minutes>=.25?Math.round(words.length/minutes):null,
    lookAways:((face?.away_spans||[]) as {start_sec:number}[]).filter(x=>x.start_sec<=t).length,
    gestures:((d?.body?.gesture_spans||[]) as {start_sec:number}[]).filter(x=>x.start_sec<=t).length}
}

export const grade=(score:number|null)=>score==null?'—':score>=85?'Excellent':score>=70?'Good':score>=50?'Needs work':'Weak'
export const tone=(score:number|null)=>score==null?'none':score>=70?'good':score>=50?'mid':'bad'
export type {CardItem}

export type Partial={start_sec:number;end_sec:number;text:string;fillers:{text:string;start_sec:number}[]}
/** While the analysis runs: the caption at t, and how far the transcript has got. */
export function captionAt(parts:Partial[],t:number){
  const here=parts.find(p=>t>=p.start_sec&&t<p.end_sec+.5)
  const reached=parts.length?parts[parts.length-1].end_sec:0
  return {text:here?.text??null,reached,fillers:parts.flatMap(p=>p.fillers).filter(f=>f.start_sec<=t).length,
    waiting:!here&&t>reached}
}
