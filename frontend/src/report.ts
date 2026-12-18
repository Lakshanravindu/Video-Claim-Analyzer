import {descriptions,moments} from './expressions'
import {makeProfile} from './profile'
import type {Assessment,StyleRating} from './assessment'
import type * as T from './generated-types'
import type {CrossItem,VisualRecord} from './Advanced'
import {SCHEMA_VERSION} from './generated-types'
import {post,type Report as Raw} from './api'
import type {Work} from './Interview'
import type {PlanStep} from './presets'

export type Turn={index:number;text:string;role:string;start_sec:number;end_sec:number}
export type PoliticalState={
  metadata:{speaker:string;event:string;jurisdiction:string}
  ratings?:StyleRating[];claims:any[];comparisons:any[];arithmetic:any[];confirmed:boolean;turns:Turn[]
  answers:{question:number;response:number;coverage:string;explanation:string}[]
  receipts:unknown[];spent_usd:number
}
export type Coverage=T.AnswerPoint['coverage']
export type PointState={key:string;question:string;span?:T.Span;point:string;coverage:Coverage;evidence:number[];explanation:string;source:'manual'|'astra'}
export type Response={index:number;text:string;start_sec:number;end_sec:number}
export type Attempt={question:string;language:string;duration:number;wpm:number|null;fillers:number|null;pauses:number|null;camera:number|null;
  score:number|null;rubric:string|null;measurement:string;warnings:number;preset:string|null;generated:string;ratings:Record<string,number|null>;label?:string}

const WEIGHTS:Record<string,number>={relevance:25,clarity:15,conciseness:15,grammar:10,vocabulary:10,tone:10,pace:10,fillers:5}
const span=(s:{start_sec:number;end_sec:number}):T.Span=>({start_sec:s.start_sec,end_sec:s.end_sec})

export const METHODOLOGY=[
  'Transcription runs locally with faster-whisper. Reviewed text is kept separately from the original recognition.',
  'Visual measurements describe the frame. Speaker labels apply to the transcript only. A person in the picture may not be the speaker.',
  'Delivery measurements compare each signal with the same recording only, in 15-second windows with a 5-second stride.',
  'Stated arithmetic is recalculated in code from the spoken figures. It does not verify the underlying amounts.',
  'Verdicts require a verbatim quote from a retrieved page passage. Search snippets are never used as evidence.',
  'Question coverage cites answer spans. Coverage is not accuracy and does not explain omissions.']
export const LIMITATIONS=[
  'Delivery signals have many explanations. They do not indicate stress, fear, honesty or confidence.',
  'Visibility and coverage state how much data was measured. They are not accuracy percentages. Facial scores are model outputs, not muscle measurements.',
  'Change thresholds are provisional and not yet calibrated on annotated clips.',
  'Camera-facing time is approximate. Eyelid closure intervals were checked on two labeled clips only. No blink rate is reported.',
  'Gesture, posture and nod counts describe movement only. They are never scored and do not show meaning or emotion.',
  'Filler counts may be incomplete because the recognizer can omit disfluencies.',
  'A self-report records the speaker\'s own account and does not establish a present internal state.',
  'Private notes, raw media, landmarks and access tokens are excluded from this report.']

/** Answer points for the report. Points that claim coverage without a cited span become unclear. */
export function answerPoints(points:PointState[],responses:Response[]):T.AnswerPoint[]{
  return points.filter(p=>p.point.trim()).map(p=>{
    const evidence=p.evidence.flatMap(i=>{const r=responses.find(x=>x.index===i);return r?[span(r)]:[]})
    const uncited=(p.coverage==='answered'||p.coverage==='partial')&&!evidence.length
    return {question:p.span||p.question,point:p.point.trim(),evidence,coverage:uncited?'unclear':p.coverage,
      explanation:(uncited?'No answer span was cited. ':'')+p.explanation}
  })
}

function measure(metric:string,value:number|null|undefined,unit:string,duration:number,warnings:string[]=[],coverage=1):T.Measure{
  const ok=value!=null&&Number.isFinite(value)
  return {start_sec:0,end_sec:duration,metric,value:ok?value:null,unit,baseline:null,coverage:ok?coverage:0,warnings:ok?warnings:['Unavailable',...warnings]}
}

export function buildReport(o:{earlier?:T.ProfileSnapshot[];assessment?:Assessment;raw:Raw;mode:string;question:string;work?:Work;star:string[];political?:PoliticalState
  points:PointState[];responses:Response[];quotes:T.SpeakerQuote[];includeTranscript:boolean
  checklist?:string[];plan?:PlanStep[];cross?:CrossItem[];visual?:VisualRecord[];reads?:number;scorecard?:T.Scorecard}):T.Report{
  const {raw}=o
  const d=raw.delivery||undefined
  const duration=raw.duration_sec
  const language=raw.profile.language||'auto'
  const spoken=raw.language_review?.language||language
  const edits=o.mode==='practice'?o.work?.rows.map(r=>r.text):o.political?.turns.map(t=>t.text)
  const roles=o.political?.turns.map(t=>({speaker:'Speaker',question:'Interviewer',quotation:'Quoted material'} as Record<string,string>)[t.role]??null)
  const transcript:T.Segment[]=o.includeTranscript?raw.segments.map((s,i)=>{
    const reviewed=edits?.[i]??s.text
    return {...span(s),speaker:roles?.[i]??null,original:s.text,reviewed,
      words:(s.words||[]).map(w=>({...span(w),text:w.text,language:w.language||spoken,approximate:reviewed!==s.text}))}
  }):[]
  const quality:T.Measure[]=(d?.quality||[]).map(q=>({
    ...(q.spans[0]?span(q.spans[0]):{start_sec:0,end_sec:duration}),metric:'quality.'+q.id,
    value:q.value??null,unit:q.unit,baseline:null,coverage:q.status==='unavailable'||q.status==='unknown'?0:1,
    warnings:[q.status,q.advice,q.note].filter(Boolean)}))
  const s=d?.speech||{},v=d?.voice||{},f=d?.face,b=d?.body
  const metrics:T.Measure[]=d?[
    measure('pace_wpm',s.wpm,'words/min',duration,['Elapsed time including pauses']),
    measure('active_pace_wpm',s.active_wpm,'words/min',duration),
    ...(s.syllables_per_min!=null?[measure('sinhala_syllables_per_min',s.syllables_per_min,'syllables/min',duration,['Approximate','Not yet validated with native speakers'])]:[]),
    measure('pauses',s.pauses?.count,'pauses over 0.7 s',duration,[s.pause_source||'']),
    measure('fillers_per_min',s.fillers_per_min,'per minute',duration,['May be incomplete']),
    measure('repetitions',s.repetitions?.length,'count',duration),
    measure('pitch_median_hz',v.pitch_median_hz,'Hz',duration),
    measure('pitch_variation_st',v.pitch_variation_st,'semitones',duration),
    measure('speech_level_db',v.speech_level_db,'dBFS',duration),
    measure('face_visible',f?.visible_fraction,'fraction',duration),
    measure('camera_facing',f?.camera_facing_fraction,'fraction',duration,['Approximate'],f?.sampled&&f.gaze_samples!=null?f.gaze_samples/f.sampled:f?.visible_fraction??0),
    ...(f?[measure('usable_face',f.usable_fraction,'fraction',duration,['Single face with sufficient size and light, outside the group cooldown']),
      measure('multiple_faces',f.multiple_faces_fraction,'fraction',duration),
      measure('head_pitch_median',f.pitch_median,'degrees',duration,['Approximate'],f.usable_fraction??0),
      measure('head_turn_rate',f.head_movement_deg_s,'degrees/s',duration,['Median'],f.usable_fraction??0)]:[]),
    measure('head_yaw_median',f?.yaw_median,'degrees',duration,['Approximate'],f?.usable_fraction??f?.visible_fraction??0),
    ...(f?[measure('nod_like_movements',f.nods,'count',duration,['Descriptive only'],f.usable_fraction??f.visible_fraction??0)]:[]),
    ...(b?[measure('upper_body_visible',b.upper_body_visible_fraction,'fraction',duration),
      measure('hands_visible',b.hands_visible_fraction,'fraction',duration,['Of shoulder samples'],b.upper_body_visible_fraction??0),
      measure('shoulder_movement',b.shoulder_movement_sw_s,'widths/s',duration,['Median'],b.upper_body_visible_fraction??0),
      measure('gestures_per_min',b.gestures_per_min,'per minute while hands visible',duration,['Descriptive only','Provisional threshold'],b.hands_visible_fraction??0),
      measure('posture_shifts',b.posture_shifts,'count',duration,['Descriptive only'],b.upper_body_visible_fraction??0)]:[]),
  ]:[]
  const style=o.assessment
  if(style?.score!=null&&style.kind!=='coaching'){
    metrics.push(measure('professional_delivery_'+style.kind,style.score,'points / 100',duration,
      [style.scope,style.kind==='timing'?'Timing only. Provisional estimate.':'Quote-grounded language review with measured timing where available.',
        'Rubric weight used '+style.coverage+'%','Word timing and disfluencies may be approximate.']))
    for(const p of style.parts)if(p.value!=null)metrics.push(measure('delivery_'+p.key,p.value,'points / 100',duration,['Weight '+p.weight+'%']))
  }
  const changes:T.Measure[]=(d?.changes||[]).map(c=>({...span(c),metric:c.metric,value:c.value,unit:c.unit,
    baseline:c.baseline,coverage:c.coverage,warnings:[`${c.direction} than the shot median`,...c.warnings]}))
  const advanced=raw.tier==='advanced'
  const skipped=[...(d?.skipped||[]),advanced?(o.reads?'':'Audio/video cross-check: no excerpt was approved, so no media was sent.'):
    'Audio/video cross-check and Astra frame reading need the Advanced mode. Manual replay and visual checks remain available.'].filter(Boolean)
  const source={spoken:'spoken words',on_screen:'on-screen text',caption:'caption'} as const
  const cross:T.CrossCheck[]=(o.cross||[]).map(c=>({start_sec:c.start_sec,end_sec:c.end_sec,tracks:c.tracks,original:c.original,
    suggested:c.suggested,reason:`${c.reason} (read from ${source[c.source]}; Astra proposal)`.slice(0,2000),review:c.review}))
  const visual:T.VisualCheck[]=(o.visual||[]).map(({explanation:_,...v})=>v)
  const generated_at=new Date().toISOString()
  const answer_points=answerPoints(o.points,o.responses)
  const profile=o.assessment?makeProfile(raw,o.assessment,o.political,answer_points,o.earlier||[],generated_at,o.scorecard):null
  if(profile){
    const labels=descriptions(raw.profile.reply_language==='si'||(raw.profile.reply_language==='auto'&&raw.language_review?.language==='si'))
    const seen=new Set<string>()
    const selected=moments(d?.face?.movement).filter(x=>{
      if(seen.has(x.kind)||x.start_sec>=raw.duration_sec)return false
      seen.add(x.kind)
      return true
    }).map(({kind,start_sec,end_sec})=>{
      const {title,cues,note}=labels[kind]
      return {start_sec,end_sec:Math.min(end_sec,raw.duration_sec),label:title,detail:cues+'. '+note}
    })
    profile.moments=[...selected,...profile.moments].slice(0,12).sort((a,b)=>a.start_sec-b.start_sec)
  }
  const common={profile,schema_version:SCHEMA_VERSION as '1.1',measurement_version:d?.measurement_version||'none',
    generated_at,duration_sec:duration,tier:raw.tier as T.Report['tier'],
    answer_points,cross_checks:cross,visual_checks:visual,skipped_checks:skipped,
    languages:spoken==='mixed'?['si','en']:[spoken],transcript,transcript_omitted:!o.includeTranscript,
    warnings:[raw.warning,...(d?.warnings||[]),o.mode==='practice'?o.work?.stale:''].filter(Boolean) as string[],quality,metrics,changes,
    methodology:METHODOLOGY,limitations:LIMITATIONS}
  if(o.mode==='practice'){
    // Coaching that predates an accepted correction is withheld; the warning explains why.
    const fb=o.work?.stale?undefined:o.work?.receipt?.feedback
    const rows=o.work?.rows||[]
    const at=(i:number)=>rows[i]?span(rows[i]):{start_sec:0,end_sec:duration}
    const note=(n:{segment:number;quote:string;explanation:string;exercise:string})=>({...at(n.segment),
      observation:'“'+n.quote+'”',impact:n.explanation,alternative:'',exercise:n.exercise})
    const preset=raw.profile.preset||'interview'
    const weights=(fb as {weights?:Record<string,number>}|undefined)?.weights||WEIGHTS
    const astraPlan=fb?(Array.isArray(fb.practice_plan)?fb.practice_plan:[fb.practice_plan]).filter(Boolean):[]
    return {...common,mode:'practice',question:o.question,preset,scorecard:o.scorecard??null,
      star_checklist:(o.checklist||[]).filter(x=>o.star.includes(x)).slice(0,12),
      practice_plan:[...(o.plan||[]),...astraPlan.map(x=>({focus:'Coach suggestion',exercise:x,reason:'From Astra coaching on the selected excerpts.',source:'astra' as const}))].slice(0,8),
      coaching:fb?{question:o.question,preset:preset==='interview'?'interview-'+raw.profile.kind:preset,rubric_version:'1.0',
        ratings:Object.entries(weights).map(([dimension,weight])=>{const r=fb.ratings.find(x=>x.dimension===dimension)
          return {dimension,weight,rating:r?r.rating:null,reason:r?r.reason:'Unrated · no evidence',examples:r?[at(r.segment)]:[]}}),
        score:fb.score,rated_weight:fb.rated_weight,strengths:fb.strengths.map(note),improvements:fb.improvements.map(note),
        rewrite:fb.rewrite,plan:astraPlan,follow_up:fb.follow_up}:null}
  }
  const p=o.political
  const claims:T.Claim[]=(p?.claims||[]).map(c=>({id:c.id,occurrences:c.occurrences.filter(Boolean),quote:c.quote,
    context:c.context,proposition:c.proposition,as_of:c.as_of,jurisdiction:c.jurisdiction,status:c.status,
    verdict:c.status==='checked'?c.verdict:null,explanation:c.explanation,
    sources:c.sources.map((x:any)=>({title:x.title,publisher:x.publisher,url:x.url,published:x.published,
      retrieved_at:x.retrieved_at,locator:x.locator,preview:x.preview,language:x.language||'',stance:x.stance,
      limitations:[...x.limitations,...(x.timing==='after_event'?['Published after the recording']:[])]})),
    evidence_strength:c.status==='checked'?c.evidence_strength:null,strength_reason:c.strength_reason,
    calculations:c.calculations.slice(0,20),translation:c.translation||null}))
  const comparisons:T.Comparison[]=(p?.comparisons||[]).map(c=>({first:c.first,second:c.second,spans:c.spans,
    sources:[],scope_differences:c.scope_differences,explanation:c.explanation,category:c.category}))
  return {...common,mode:'political',claims,comparisons,speaker_quotes:o.quotes,scorecard:o.scorecard??null}
}

export async function validate(data:unknown):Promise<T.Report>{
  return post('/api/reports/validate',data)
}

export function save(data:unknown,name:string){
  const link=document.createElement('a')
  link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}))
  link.download=name;link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),1000)
}

export function attempt(r:T.Report):Attempt{
  const m=(name:string)=>r.metrics.find(x=>x.metric===name)?.value??null
  const coaching=r.mode==='practice'?r.coaching:null
  return {question:r.mode==='practice'?r.question:'',language:r.languages[0]||'auto',duration:r.duration_sec,
    wpm:m('pace_wpm'),fillers:m('fillers_per_min'),pauses:m('pauses'),camera:m('camera_facing'),
    score:coaching?.score??null,rubric:coaching?coaching.preset.replace(/^interview-.*/,'interview')+' v'+coaching.rubric_version:null,
    measurement:r.measurement_version,warnings:r.quality.filter(q=>q.warnings[0]==='warning').length,
    preset:r.mode==='practice'?(r.preset||coaching?.preset?.replace(/^interview-.*/,'interview')||'interview'):null,generated:r.generated_at,
    ratings:Object.fromEntries((coaching?.ratings||[]).map(x=>[x.dimension,x.rating]))}
}
