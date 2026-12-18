import type {Report} from './api'
import type {PoliticalState} from './report'
import type {Work} from './Interview'

export type StyleRating={dimension:string;rating:number;segment:number;quote:string;reason:string}
type Span={start_sec:number;end_sec:number}
type Part={key:string;name:string;weight:number;value:number|null;detail:string;at?:number;quote?:string}
export type Assessment={parts:Part[];score:number|null;coverage:number;scope:string;words:number;seconds:number;
  kind:'timing'|'rubric'|'coaching';approximate:boolean;label:string}
const content:[string,string,number][]=[
  ['clarity','Clarity',20],['structure','Structure',15],['vocabulary','Vocabulary',10],
  ['relevance','Relevance & directness',15],['examples','Examples & attribution',10]]
const clamp=(n:number)=>Math.round(Math.min(100,Math.max(0,n)))
const grade=(score:number|null)=>score==null?'Insufficient data':score>=85?'Strong':score>=70?'Good':score>=50?'Developing':'Needs review'

// Only time spans belonging to the selected speaker are joined. Excluded turns break a run.
export function assess(report:Report,state?:PoliticalState,work?:Work,until=Infinity):Assessment{
  const practice=report.mode==='practice'
  const rows=practice?work?.rows:state?.turns
  const scope=practice?'Selected answer':state?.confirmed?'Confirmed speaker':'Whole clip'
  const selected=report.segments.map((s,i)=>practice?work?.rows[i]?.selected!==false:
    !state?.confirmed||state.turns[i]?.role==='speaker')
  const runs:Span[][]=[]
  let approximate=false,join=false
  report.segments.forEach((s,i)=>{
    if(!selected[i]||!s.words?.length||!(rows?.[i]?.text??s.text).trim()){join=false;return}
    if(rows?.[i]&&rows[i].text!==s.text)approximate=true
    if(!join)runs.push([])
    join=true
    runs[runs.length-1].push(...s.words.filter(w=>w.end_sec<=until&&w.text.trim()&&w.end_sec>=w.start_sec))
  })
  const sp=report.delivery?.speech
  const words=runs.reduce((n,r)=>n+r.length,0)
  let seconds=0,longGap=0,fillers=0,repeats=0
  const rates:number[]=[],rateTimes:number[]=[]
  let gapAt:number|undefined,issueAt:number|undefined,longest=1.5
  for(const run of runs){
    if(!run.length)continue
    const start=run[0].start_sec,end=run[run.length-1].end_sec
    seconds+=end-start
    const inside=(item:Span)=>item.start_sec>=start-.001&&item.end_sec<=end+.001
    const fs:Span[]=sp?.fillers?.filter(inside)||[],rs:Span[]=sp?.repetitions?.filter(inside)||[]
    fillers+=fs.length
    repeats+=rs.length
    issueAt??=fs[0]?.start_sec??rs[0]?.start_sec
    for(let i=1;i<run.length;i++){
      const gap=run[i].start_sec-run[i-1].end_sec
      if(gap>longest){longest=gap;gapAt=run[i-1].start_sec}
      longGap+=Math.max(0,gap-1.5)
    }
    for(let i=0;i+8<=run.length;i+=8){
      const length=run[i+7].end_sec-run[i].start_sec
      if(length>.5){rates.push(8/length);rateTimes.push(run[i].start_sec)}
    }
  }
  const timed=!!sp?.available&&words>=24&&seconds>=12
  const avg=rates.length?rates.reduce((sum,n)=>sum+n,0)/rates.length:0
  const spread=avg?Math.sqrt(rates.reduce((sum,n)=>sum+(n-avg)**2,0)/rates.length)/avg:0
  const unusual=rates.reduce((best,n,i)=>Math.abs(n-avg)>Math.abs(rates[best]-avg)?i:best,0)
  const gaps=seconds?longGap/seconds:0
  const parts:Part[]=content.map(([key,name,weight])=>{
    const r=until===Infinity&&state?.confirmed?state.ratings?.find(x=>x.dimension===key):undefined
    return {key,name,weight,value:r?r.rating*25:null,detail:r?.reason||'Needs a cited language review.',
      at:r?state?.turns[r.segment]?.start_sec:undefined,quote:r?.quote}
  })
  parts.push(
    {key:'pace',name:'Pace consistency',weight:10,at:rates.length>=3?rateTimes[unusual]:undefined,value:timed&&rates.length>=3?clamp(100-150*spread):null,
      detail:rates.length>=3?Math.round(spread*100)+'% variation across groups of eight words. Replay abrupt changes in speed.':'Needs three groups of eight timed words.'},
    {key:'fluency',name:'Fluency',weight:15,at:issueAt,value:timed?clamp(100-600*(fillers+repeats)/words):null,
      detail:fillers+' possible fillers and '+repeats+' immediate repeats. Check deliberate emphasis and transcription omissions.'},
    {key:'delivery',name:'Vocal delivery · continuity',weight:5,at:gapAt,value:timed?clamp(100-400*gaps):null,
      detail:longGap.toFixed(1)+' s beyond the first 1.5 s of each pause. Longer breaks may be intentional.'})
  const rated=parts.filter(p=>p.value!=null)
  const weight=rated.reduce((n,p)=>n+p.weight,0)
  const full=weight>=75&&['clarity','relevance'].every(k=>rated.some(p=>p.key===k))
  const used=full?rated:rated.filter(p=>['pace','fluency','delivery'].includes(p.key))
  const coverage=used.reduce((n,p)=>n+p.weight,0)
  const score=coverage>=20?Math.round(used.reduce((n,p)=>n+p.weight*p.value!,0)/coverage):null
  const common={words,seconds,approximate,scope}
  const fb=until===Infinity&&practice&&!work?.stale?work?.receipt?.feedback:null
  if(fb&&fb.score!=null){
    const weights=(fb as {weights?:Record<string,number>}).weights||{}
    return {...common,score:Math.round(fb.score),label:grade(fb.score),kind:'coaching',coverage:fb.rated_weight,
      parts:fb.ratings.map(r=>({key:r.dimension,name:r.dimension.replaceAll('_',' '),weight:weights[r.dimension]||0,
        value:r.rating*25,detail:r.reason,quote:r.quote,at:work?.rows[r.segment]?.start_sec}))}
  }
  return {...common,score,coverage,parts,label:grade(score),kind:full?'rubric':'timing'}
}

export type EvidenceClaim={id:string;status:string;verdict?:string|null;occurrences:Span[];proposition:string;
  sources:{publisher:string;url:string;stance:string;preview:string}[];evidence_strength?:string;reviewer?:string;explanation:string}
const verdictLabels:Record<string,string>={supported:'Supported',contradicted:'Contradicted',
  partially_supported:'Partial support',missing_context:'Missing context',outdated:'Outdated',unverifiable:'Unverifiable'}
export function decision(c:EvidenceClaim){
  if(c.status==='failed')return 'failed'
  if(c.status!=='checked'||!c.verdict||!Object.hasOwn(verdictLabels,c.verdict))return 'pending'
  if(c.verdict==='unverifiable')return c.verdict
  const cited=c.sources.filter(s=>s.preview.trim()&&s.url)
  const has=(stance:string)=>cited.some(s=>s.stance===stance)
  if(!cited.length||(['supported','partially_supported'].includes(c.verdict)&&!has('supports'))||
    (['contradicted','partially_supported','outdated'].includes(c.verdict)&&!has('conflicts')))return 'unverifiable'
  return c.verdict
}
export const evidenceLabel=(v:string)=>verdictLabels[v]||({failed:'Check failed',pending:'Not checked'} as Record<string,string>)[v]||'Not checked'
export function evidenceAt(state:PoliticalState|undefined,now:number){
  const all:EvidenceClaim[]=state?.confirmed?state.claims.filter(c=>c.status!=='outside_scope'):[]
  const here=all.filter(c=>c.occurrences.some(s=>s&&now>=s.start_sec&&now<s.end_sec))
  const items=here.length?here:all
  const counts:Record<string,number>={}
  for(const c of items){const v=decision(c);counts[v]=(counts[v]||0)+1}
  const keys=Object.keys(counts)
  const matching=counts.supported||0,conflicts=counts.contradicted||0
  const reviewed=items.length-(counts.pending||0)-(counts.failed||0)
  const status=keys.length===1?keys[0]:keys.length?'mixed':'none'
  const label=!items.length?state?.confirmed?'Add claims':'Not checked':status==='mixed'?
    (matching||conflicts?matching+' match · '+conflicts+' conflict':reviewed+' / '+items.length+' reviewed'):evidenceLabel(status)
  const publishers=items.length===1?new Set(items[0].sources.map(s=>s.publisher)).size:0
  const source=items[0]?.reviewer==='astra'?'AI':'Manual'
  const detail=!state?.confirmed?'Confirm speaker turns':!items.length?'Open Claims & sources':
    (here.length?'Now':'Clip')+' · '+(items.length===1&&items[0].sources.length?
      source+' · '+(items[0].evidence_strength||'unknown')+' · '+publishers+(publishers===1?' publisher':' publishers'):
      reviewed+' of '+items.length+' reviewed')
  return {all,here,status,label,detail,counts}
}
