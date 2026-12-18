import type {CommunicationProfile,ProfileSnapshot,ProfileMoment,AnswerPoint,Span,Scorecard} from './generated-types'
import type {Report} from './api'
import type {PoliticalState} from './report'
import type {Assessment} from './assessment'
import type {Movement} from './Live'

const pct=(v:number)=>Math.round(100*v)+'%'
const num=(v:number)=>Number(v.toFixed(2))
export function makeProfile(raw:Report, a:Assessment, political:PoliticalState|undefined, answers:AnswerPoint[],
  earlier:ProfileSnapshot[],generated_at:string,card?:Scorecard|null):CommunicationProfile{
  const d=raw.delivery, f=d?.face,b=d?.body,s=d?.speech,v=d?.voice
  const movement:Movement|undefined=f?.movement
  const practice=raw.mode==='practice'
  const preset=raw.profile.preset||'interview'
  const context=practice?' · '+(preset==='interview'?'interview-'+raw.profile.kind:preset):''
  const snapshot:ProfileSnapshot={
    mode:practice?'practice':'political',generated_at,version:d?.measurement_version||'none',
    language:raw.language_review?.language||s?.language||raw.profile.language,
    duration:raw.duration_sec,pace:s?.wpm??null,camera:f?.camera_facing_fraction??null,
    pauses_min:s?.pauses?.count==null?null:num(60*s.pauses.count/raw.duration_sec),
    score:a.score,basis:(a.kind==='timing'?'Timing only':a.kind==='rubric'?'Speaking rubric':'Practice rubric v1.0')+context,scope:a.scope,rated_weight:a.score==null?0:a.coverage,
    ai_overall:card?.overall??null,ai_categories:card?Object.fromEntries(['eye_contact','body_language','voice','content']
      .map(k=>[k,card.categories.find(c=>c.key===k)?.score??null])) as ProfileSnapshot['ai_categories']:null}
  const observations:string[]=[],strengths:string[]=[],review:string[]=[],moments:ProfileMoment[]=[]
  const add=(span:Span|undefined,label:string,detail:string)=>{
    if(!span||span.start_sec>=raw.duration_sec)return
    moments.push({start_sec:span.start_sec,end_sec:Math.min(span.end_sec,raw.duration_sec),label,detail})
  }
  if((practice||political?.confirmed)&&a.words&&a.seconds>0){
    observations.push(a.scope+' · '+a.words+' timed words in '+num(a.seconds)+' s ('+Math.round(60*a.words/a.seconds)+' words/min). Excluded turns break the timing window.')
  }
  if(s?.available){
    observations.push('The recording averaged '+s.wpm+' words/min with '+(s.pauses?.count??0)+' pauses over 0.7 s, '+
      (s.fillers?.length??0)+' possible fillers and '+(s.repetitions?.length??0)+' immediate repeats.')
    const longest:Span|undefined=[...(s.pauses?.items||[])].sort((x,y)=>(y.end_sec-y.start_sec)-(x.end_sec-x.start_sec))[0]
    if(longest)add(longest,'Longest pause',num(longest.end_sec-longest.start_sec)+' s between recognized words. Check the transition in playback.')
    add(s.fillers?.[0],'Possible filler','Check the wording against the audio.')
    add(s.repetitions?.[0],'Repeated wording','Check whether the repetition adds emphasis.')
  }else review.push('Timed words are insufficient. Check the transcript manually before assessing fluency.')
  if(v?.pitch_median_hz!=null)observations.push('Median pitch was '+num(v.pitch_median_hz)+' Hz'+
    (v.pitch_variation_st!=null?' with '+num(v.pitch_variation_st)+' semitones of variation':'')+'.')
  if(a.score==null)review.push('Insufficient evidence for a delivery score.')
  else{
    if(a.kind==='timing')review.push('Only timing was scored. Review the wording, structure and relevance separately.')
    const rated=a.parts.filter(p=>p.value!=null&&(a.kind!=='timing'||!p.quote)).sort((x,y)=>y.value!-x.value!)
    for(const p of rated.filter(p=>p.value!>=75).slice(0,2))
      strengths.push(p.name+' scored '+p.value+'/100. '+p.detail.slice(0,600))
    const weakest=rated.at(-1)
    if(weakest&&weakest.value!<75){
      review.push(weakest.name+' scored '+weakest.value+'/100. '+weakest.detail.slice(0,600))
      if(weakest.at!=null)add({start_sec:weakest.at,end_sec:weakest.at},weakest.name,'Replay this passage. '+weakest.detail.slice(0,240))
    }
  }
  if(['si','mixed'].includes(snapshot.language))review.push('Sinhala pace and filler estimates still need native-speaker validation.')
  if(a.approximate)review.push('Transcript edits use the original timing. Confirm alignment in playback.')
  if(f&&(f.usable??f.valid)>=10){
    observations.push('One face was detected in '+pct(f.visible_fraction)+' of sampled frames. '+
      (snapshot.camera==null?'Gaze coverage was insufficient.':'The near-camera estimate was '+pct(snapshot.camera)+ ' of usable gaze samples ('+pct(f.gaze_samples/f.sampled)+' of frames had a gaze estimate).')+
      ' The tracker recorded '+(f.nods??0)+' nod-like movements.')
    add(f.nod_spans?.[0],'Head movement','Nod-like movement. Its meaning depends on context.')
  }else review.push('Insufficient single-face footage. Facial measurements cannot be attributed to a speaker.')
  if(movement?.signals?.eye_closure)review.push('Eyelid closure intervals include blinks and some partial closures. Replay the video before counting them.')
  if(f&&f.multiple_faces_fraction>0)review.push('Multiple faces appear in '+pct(f.multiple_faces_fraction)+' of frames. The tracker can miss additional people, especially in profile or low light.')
  if(b&&b.valid>=10){
    observations.push('Shoulders were visible in '+pct(b.upper_body_visible_fraction)+' of samples. '+
      (b.hands_visible_fraction==null?'Hand visibility is unknown.':'Hands were visible in '+pct(b.hands_visible_fraction)+' of shoulder samples.')+
      ' The tracker recorded '+b.posture_shifts+' posture shift'+(b.posture_shifts===1?'.':'s.'))
    if(b.gestures_per_min==null)review.push('Less than 20 seconds of visible hands. A gesture rate would be unreliable.')
    add(b.gesture_spans?.[0],'Hand movement','Movement while the hands were in frame.')
    add(b.posture_spans?.[0],'Posture shift','A change in shoulder position or distance.')
  }else observations.push('Upper-body data is insufficient.')
  if(d?.quality?.some(q=>q.id==='cuts'&&q.status==='warning'))review.push('Check camera changes and cutaways. Visual summaries cover the recording, including any other people on screen.')
  if(answers.length)observations.push(answers.filter(p=>p.coverage==='answered').length+' of '+answers.length+' question points were marked answered with a cited span.')
  if(!practice){
    const claims=political?.confirmed?political.claims.filter(c=>c.status!=='outside_scope'):[]
    const checked=claims.filter(c=>c.status==='checked'&&c.verdict&&c.verdict!=='unverifiable'&&c.sources.length)
    observations.push(claims.length?checked.length+' of '+claims.length+' factual claims have cited findings. '+
      checked.filter(c=>c.verdict==='supported').length+' supported, '+checked.filter(c=>c.verdict==='contradicted').length+' contradicted.':
      'No factual claims are ready for review. Accuracy of the statements is unknown.')
    if(!political?.confirmed)review.unshift('Confirm speaker turns before drawing conclusions about one person. The current figures cover the whole recording.')
    if(checked.length<claims.length)review.push('Review unresolved claims against independent sources for the relevant date.')
    for(const c of checked.slice(0,2))add(c.occurrences[0],c.id+' · '+c.verdict.replaceAll('_',' '),'See the quoted evidence and limitations in Claims.')
    if(political?.comparisons?.length)observations.push(political.comparisons.length+' statement comparisons recorded. See Consistency for scope and dates.')
  }
  for(const c of (d?.changes||[]).slice(0,4))add(c,c.label+' · '+c.direction,num(c.value)+' vs '+num(c.baseline)+' '+c.unit+' in the same shot.')
  const best=new Set<string>()
  for(const e of [...(movement?.events||[])].sort((x,y)=>y.peak-x.peak)){
    if(best.has(e.metric))continue
    best.add(e.metric)
    add(e,e.label,'Model peak '+num(e.peak)+' at '+e.peak_sec+' s. Movement only.')
    if(best.size===2)break
  }
  return {speaker:political?.confirmed?political.metadata.speaker.trim():'',snapshot,observations,
    strengths,review:review.slice(0,8),moments:moments.slice(0,12).sort((x,y)=>x.start_sec-y.start_sec),
    movements:Object.values(movement?.signals||{}).map(({label,median,peak,count,active_sec,speech,gap})=>
      ({label,median,peak,count,active_sec,speech,gap})),earlier}
}

export function comparable(a:ProfileSnapshot,b:ProfileSnapshot){
  return a.mode===b.mode&&a.version===b.version&&a.basis===b.basis&&a.language===b.language&&
    a.scope===b.scope&&a.rated_weight===b.rated_weight
}
