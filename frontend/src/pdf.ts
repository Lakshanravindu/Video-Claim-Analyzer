import type * as T from './generated-types'
import {comparable} from './profile'

/**
 * PDF export (section 8). The validated report is laid out as a print document and the browser
 * saves it as PDF. The browser shapes Sinhala text with an installed Sinhala font (Noto Sans Sinhala,
 * Nirmala UI or Iskoola Pota) and embeds that font in the PDF. Source links stay clickable.
 * This module only builds HTML, so it can be checked outside the browser.
 */
const esc=(v:unknown)=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
const sinhala=(v:string)=>/[඀-෿]/.test(v)
const text=(v:string|null|undefined)=>{const s=String(v??'');return sinhala(s)?`<span lang="si">${esc(s)}</span>`:esc(s)}
const clock=(s:number)=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0')
const at=(s:T.Span)=>s.end_sec-s.start_sec<1?clock(s.start_sec):clock(s.start_sec)+'–'+clock(s.end_sec)
const num=(v:number|null)=>v==null?'Unavailable':Number(v).toLocaleString('en',{maximumFractionDigits:2})
const safeUrl=(u:string)=>/^https:\/\/[^\s"'<>]+$/i.test(u)?u:''
const list=(items:string[])=>items.length?'<ul>'+items.map(x=>`<li>${x}</li>`).join('')+'</ul>':'<p class="muted">None.</p>'
const section=(title:string,body:string)=>`<section><h2>${esc(title)}</h2>${body}</section>`

const STYLE=`
@page{size:A4;margin:16mm 15mm;@bottom-left{content:"SpeakLens   /   Recording review";font:9pt Arial;color:#63708a}@bottom-right{content:counter(page) "  /  " counter(pages);font:9pt Arial;color:#63708a}}
*{box-sizing:border-box}
body{font:10.5pt/1.5 "Segoe UI","Noto Sans Sinhala","Nirmala UI","Iskoola Pota",Arial,sans-serif;color:#182338;margin:0}
:lang(si){font-family:"Noto Sans Sinhala","Nirmala UI","Iskoola Pota",sans-serif;line-height:1.75}
h1{font-size:19pt;margin:0 0 2mm}h2{font-size:13pt;margin:7mm 0 2mm;border-bottom:1px solid #dfe5ef;padding-bottom:1mm}
h3{font-size:11pt;margin:4mm 0 1mm}p{margin:1mm 0 2mm}.muted,small{color:#63708a}
table{width:100%;border-collapse:collapse;margin:2mm 0;font-size:9.5pt}th,td{text-align:left;padding:1.4mm 2mm;border-bottom:1px solid #e6ebf3;vertical-align:top}
th{background:#f5f8ff}a{color:#335be7}blockquote{margin:2mm 0;padding:1mm 4mm;border-left:3px solid #335be7}
tr,li,blockquote,.snapshot,.summaryBlock{break-inside:avoid}h1,h2,h3,thead{break-after:avoid}ul,ol{margin:1mm 0 2mm;padding-left:6mm}
body{overflow-wrap:anywhere;print-color-adjust:exact;-webkit-print-color-adjust:exact}
table{table-layout:fixed}th{color:#28467a}td,th{overflow-wrap:anywhere}
.brand{font-weight:700;font-size:10pt;color:#335be7;letter-spacing:1.4pt;margin-bottom:3mm}
.snapshot{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));border-radius:3mm;background:#eff4ff;padding:3mm;gap:3mm;margin:4mm 0}
.snapshot b{display:block;font-size:14pt;color:#204aab}
.summaryBlock h2{margin-top:4mm}.profiledetail{break-before:page}
.profiledetail h2:first-child{margin-top:0}.times td:first-child{width:17%;color:#244eb6}.times td:nth-child(2){width:26%}
.transcript td:first-child{width:20%}.moves td:first-child,.moves th:first-child{width:24%}
.measurements th:first-child{width:23%}.measurements th:nth-child(2){width:13%}.measurements th:nth-child(4){width:16%}
.meta{display:flex;flex-wrap:wrap;gap:2mm 6mm;font-size:9.5pt;color:#63708a;margin-bottom:3mm}
.note{background:#fff8e6;border:1px solid #f1dfb0;padding:2mm 3mm;border-radius:2mm;font-size:9.5pt}`

function profileHtml(p:T.CommunicationProfile){
  const s=p.snapshot
  const near=(v:number|null)=>v==null?'—':Math.round(v*100)+'%'
  const group=(label:string,items:string[])=>'<div class="summaryBlock">'+section(label,
    items.length?list(items.map(text)):'<p class="muted">Insufficient evidence for this section.</p>')+'</div>'
  const prior=p.earlier||[]
  return `<p>${p.speaker?'<b>'+text(p.speaker)+'</b> · name supplied by reviewer · ':''}${text(s.scope)} · ${text(s.basis)} · ${s.rated_weight}% of rubric used</p>
    <div class="snapshot">
      <div><small>Delivery estimate</small><b>${s.score==null?'—':s.score+' / 100'}</b></div>
      <div><small>Clip pace</small><b>${s.pace==null?'—':num(s.pace)+' wpm'}</b></div>
      <div><small>Pauses / min</small><b>${s.pauses_min==null?'—':num(s.pauses_min)}</b></div>
      <div><small>Near camera</small><b>${near(s.camera)}</b></div>
    </div>
    <p class="muted">Audio and visual observations cover the recording. A person on screen may not be the speaker. Near-camera time is an estimate. Coverage measures availability, not accuracy.</p>
    ${group('What the recording shows',p.observations)}
    ${group('Strengths',p.strengths)}
    ${group('Review next',p.review)}
    <div class="profiledetail">
    ${section('Key moments',p.moments.length?
      '<table class="times"><thead><tr><th>Time</th><th>Observation</th><th>What to review</th></tr></thead><tbody>'+
      p.moments.map(m=>`<tr><td>${at(m)}</td><td>${text(m.label)}</td><td>${text(m.detail)}</td></tr>`).join('')+'</tbody></table>':
      '<p>No reliable timestamps available.</p>')}
    ${p.movements.length?section('Facial movement summary',
      '<small>Model intensities range from 0 to 1. Speech and gap columns show means during timed words and between speech spans. Intervals use provisional thresholds. Eyelid closure is the share of the usual eye opening lost and can include partial closures.</small>'+
      '<table class="moves"><thead><tr><th>Movement</th><th>Median</th><th>Peak</th><th>Speech</th><th>Gap</th><th>Events</th><th>Seconds</th></tr></thead><tbody>'+
      p.movements.map(m=>`<tr><td>${text(m.label)}</td>${[m.median,m.peak,m.speech,m.gap,m.count,m.active_sec].map(v=>'<td>'+(v==null?'—':Number(v.toFixed(3)))+'</td>').join('')}</tr>`).join('')+'</tbody></table>'):''}
    ${prior.length?section('Recording comparison',
      '<small>Speaker identity is not verified. A dash indicates a missing or incompatible score. Compare similar prompts and conditions.</small>'+
      '<table><thead><tr><th>Report date</th><th>Language</th><th>WPM</th><th>Pauses/min</th><th>Near camera</th><th>Score</th></tr></thead><tbody>'+
      [...prior,s].map(r=>`<tr><td>${r===s?'Current':esc(r.generated_at.slice(0,10))}</td><td>${esc(r.language)}</td><td>${num(r.pace)}</td><td>${num(r.pauses_min)}</td><td>${near(r.camera)}</td><td>${comparable(s,r)&&r.score!=null?r.score:'—'}</td></tr>`).join('')+'</tbody></table>'):''}
    </div>`
}

const CARD_NAMES:Record<string,[string,string]>={eye_contact:['Eye contact',''],body_language:['Body language','Body language'],
  voice:['Voice & fluency','Professional delivery'],content:['Answer content','Message clarity']}
/** The AI report card first: scores, then what to fix and what to keep, each with its time. */
function cardHtml(c:T.Scorecard,practice:boolean){
  const name=(k:string)=>CARD_NAMES[k]?.[practice?0:1]||k
  const cats=c.categories.filter(x=>practice||x.key!=='eye_contact')
  const item=(x:T.CardItem)=>`${at(x)} · <b>${esc(name(x.category))}</b> · ${text(x.label)}${x.text?' · “'+text(x.text)+'”':''}<br>${text(x.note)}${x.tip?` <i>${practice?'Try: ':''}${text(x.tip)}</i>`:''}`
  return section(practice?'Report card':'Speech review',
    `<p class="score"><b>Overall ${c.overall==null?'—':c.overall+' / 100'}</b> ${c.rated_weight==null?'':' · '+c.rated_weight+'% rated · Clarity '+(c.clarity??'—')+' / 100 · Pronunciation assessed separately'} · AI scores from the measurements and transcript text${practice?'':' of the speaker\'s turns'}. They never judge honesty, emotions or whether a claim is true.</p>
    <table><thead><tr><th>Category</th><th>Score</th><th>Summary</th></tr></thead><tbody>${
      cats.map(x=>`<tr><td>${esc(name(x.key))}</td><td>${x.score==null?'—':x.score}</td><td>${x.score==null?'Not enough evidence.':text(x.summary)}</td></tr>`).join('')}</tbody></table>
    <h3>${practice?'Fix these':'Weak moments'}</h3>${list(c.fix.map(item))}
    <h3>${practice?'Keep doing':'Strong moments'}</h3>${list(c.good.map(item))}
    ${c.dropped?`<small>${c.dropped} AI note(s) left out because their moment or quote could not be checked.</small>`:''}`)
}

export function reportHtml(r:T.Report,opts:{presetName?:string}={}):string{
  const practice=r.mode==='practice'
  const out:string[]=[]
  const title=practice?'Interview report':'Speech review report'
  out.push('<div class="brand">SPEAKLENS &nbsp; / &nbsp; '+(practice?'INTERVIEW PRACTICE':'SPEECH REVIEW')+'</div>')
  out.push(`<h1>${title}</h1><div class="meta"><span>Generated ${esc(r.generated_at.slice(0,16).replace('T',' '))} UTC</span><span>Schema ${esc(r.schema_version)}</span>
    <span>Measurements ${esc(r.measurement_version)}</span><span>Tier ${esc(r.tier)}</span><span>Duration ${clock(r.duration_sec)}</span>
    <span>Languages ${esc(r.languages.join(', '))}</span>${practice&&opts.presetName?`<span>${esc(opts.presetName)}</span>`:''}</div>`)
  out.push('<p class="note">Delivery measurements describe observable signals only. They do not show stress, fear, honesty or confidence'+(practice?'.':', and never affect claim verdicts.')+'</p>')
  if(r.scorecard)out.push(cardHtml(r.scorecard,practice))
  else out.push(section(practice?'Report card':'Speech review','<p class="muted">No AI scores in this report. Scores need Standard mode and an approved request.</p>'))
  if(r.profile)out.push(profileHtml(r.profile))
  if(r.mode==='practice'){
    out.push(section('Prompt',`<blockquote>${text(r.question)||'No prompt entered'}</blockquote>`))
    const c=r.coaching
    if(c){
      out.push(section(`Coaching · rubric ${c.preset} v${c.rubric_version}`,
        `<p><b>Score:</b> ${c.score==null?'Withheld (insufficient rubric coverage)':c.score+' / 100'} · ${c.rated_weight}% of the rubric rated. Provisional weights, a practice aid only.</p>
        <table><thead><tr><th>Dimension</th><th>Weight</th><th>Rating</th><th>Reason</th><th>Example</th></tr></thead><tbody>${
          c.ratings.map(x=>`<tr><td>${esc(x.dimension)}</td><td>${x.weight}%</td><td>${x.rating==null?'Unrated':x.rating+'/4'}</td><td>${text(x.reason)}</td><td>${x.examples.map(at).join(', ')}</td></tr>`).join('')}</tbody></table>
        <h3>Strengths</h3>${list(c.strengths.map(f=>`${at(f)} · ${text(f.observation)} — ${text(f.impact)} ${text(f.exercise)}`))}
        <h3>Improvements</h3>${list(c.improvements.map(f=>`${at(f)} · ${text(f.observation)} — ${text(f.impact)} ${text(f.exercise)}`))}
        ${c.rewrite?`<h3>Suggested rewrite</h3><blockquote>${text(c.rewrite)}</blockquote>`:''}
        ${c.follow_up?`<p><b>Follow-up question:</b> ${text(c.follow_up)}</p>`:''}`))
    }
    if(r.star_checklist?.length)out.push(section("Self-review checklist",`<p>Covered: ${esc(r.star_checklist.join(", "))}</p>`))
    if(r.practice_plan?.length)out.push(section('Practice plan','<ol>'+r.practice_plan.map(p=>
      `<li><b>${text(p.focus)}</b> · ${text(p.exercise)}<br><small>${text(p.reason)} · ${p.source==='local'?'From local measurements':'From Astra'}</small></li>`).join('')+'</ol>'))
  }
  if(r.answer_points.length)out.push(section('Answer relevance',`<table><thead><tr><th>Requested point</th><th>Coverage</th><th>Answer span</th><th>Note</th></tr></thead><tbody>${
    r.answer_points.map(p=>`<tr><td>${text(p.point)}</td><td>${p.coverage}</td><td>${p.evidence.map(at).join(', ')||'—'}</td><td>${text(p.explanation)}</td></tr>`).join('')}</tbody></table>
    <small>Relevance is not accuracy and does not explain omissions.</small>`))
  if(r.mode==='political'){
    out.push(section('Claims',r.claims.length?r.claims.map(c=>`<h3>${esc(c.id)} · ${esc(c.status.replace('_',' '))}${c.verdict?' · '+esc(c.verdict.replaceAll('_',' ')):''}</h3>
      <blockquote>${text(c.quote)}</blockquote>${c.translation?`<p><small>Translation (${esc(c.translation.language)}, ${esc(c.translation.by)}):</small> ${text(c.translation.text)}</p>`:''}
      <p><b>Proposition:</b> ${text(c.proposition)} · ${c.occurrences.map(at).join(', ')}</p>
      ${c.explanation?`<p>${text(c.explanation)}</p>`:''}
      ${c.calculations.length?'<p><b>Arithmetic:</b></p>'+list(c.calculations.map(text)):''}
      ${c.sources.length?'<p><b>Sources</b>'+(c.evidence_strength?` · ${esc(c.evidence_strength)} strength, ${text(c.strength_reason)}`:'')+'</p>'+list(c.sources.map(s=>{const u=safeUrl(s.url)
        return `${u?`<a href="${esc(u)}">${text(s.title)}</a>`:text(s.title)} · ${esc(s.publisher)} · ${esc(s.published||'undated')} · retrieved ${esc(s.retrieved_at)} · ${esc(s.stance)}<br><small>“${text(s.preview)}” · ${esc(s.locator)}${s.limitations.length?' · '+s.limitations.map(text).join('; '):''}</small>`})):''}`).join(''):'<p class="muted">No claims recorded.</p>'))
    if(r.comparisons.length)out.push(section('Consistency',list(r.comparisons.map(c=>`<b>${esc((c.category||'unresolved').replaceAll('_',' '))}</b> · ${text(c.explanation)}<br><small>${text(c.first)} ↔ ${text(c.second)}</small>`))))
    out.push(section("Speaker's own words",r.speaker_quotes.length?list(r.speaker_quotes.map(q=>`${at(q)} · “${text(q.original)}”${q.translation?` <small>(${text(q.translation.text)})</small>`:''}<br><small>${text(q.context)}${q.event_time?' · refers to '+text(q.event_time):''}</small>`)):
      '<p>No speaker quotations were recorded for this section.</p>'))
  }
  if(r.cross_checks.length)out.push(section('Audio and video cross-check',`<table><thead><tr><th>Interval</th><th>Original recognition</th><th>Suggested</th><th>Review</th><th>Reason</th></tr></thead><tbody>${
    r.cross_checks.map(c=>`<tr><td>${at(c)}<br><small>${esc(c.tracks.join(', '))}</small></td><td>${text(c.original)}</td><td>${text(c.suggested)}</td><td>${esc(c.review)}</td><td>${text(c.reason)}</td></tr>`).join('')}</tbody></table>
    <small>Only reviewer-accepted suggestions change the reviewed transcript. A second model reading is not independent evidence.</small>`))
  if(r.visual_checks.length)out.push(section('Visual claim checks',`<table><thead><tr><th>Claim</th><th>Frame</th><th>Values</th><th>Units · period</th><th>Calculation</th><th>Result</th></tr></thead><tbody>${
    r.visual_checks.map(v=>`<tr><td>${esc(v.claim_id)}</td><td>${clock(v.frame_sec)}</td><td>${text(v.values.join(', '))}<br><small>${text(v.labels.join(', '))}</small></td><td>${text(v.units)} · ${text(v.period)}</td><td>${text(v.calculation)}</td><td>${esc(v.match)}</td></tr>`).join('')}</tbody></table>
    <small>Compares the statement with the slide only. The slide itself may be wrong. Separate from the claim's verdict.</small>`))
  out.push(section('Measurements',`<table class="measurements"><thead><tr><th>Measure</th><th>Value</th><th>Unit</th><th>Coverage</th><th>Notes</th></tr></thead><tbody>${
    r.metrics.map(m=>`<tr><td>${esc(m.metric==='delivery_delivery'?'delivery continuity':m.metric.replaceAll('_',' '))}</td><td>${num(m.value)}</td><td>${esc(m.unit)}</td><td>${Math.round(m.coverage*100)}%</td><td>${esc(m.warnings.join('; '))}</td></tr>`).join('')}</tbody></table>`))
  if(r.quality.length)out.push(section('Recording quality',`<table><tbody>${r.quality.map(q=>`<tr><td>${esc(q.metric.replace('quality.','').replaceAll('_',' '))}</td><td>${num(q.value)} ${esc(q.unit)}</td><td>${esc(q.warnings.filter(Boolean).join(' · '))}</td></tr>`).join('')}</tbody></table>`))
  if(r.changes.length)out.push(section('Change markers',list(r.changes.map(c=>`${at(c)} · ${esc(c.metric.replaceAll('_',' '))}: ${num(c.value)} vs shot median ${num(c.baseline)} ${esc(c.unit)} · coverage ${Math.round(c.coverage*100)}%`))+'<small>Provisional thresholds. A coincident change never explains a statement\'s accuracy.</small>'))
  if(r.transcript.length)out.push(section('Transcript',`<table class="transcript"><tbody>${r.transcript.map(s=>`<tr><td>${at(s)}</td><td>${s.speaker?esc(s.speaker)+': ':''}${text(s.reviewed)}${s.reviewed!==s.original?`<br><small>Original recognition: ${text(s.original)}</small>`:''}</td></tr>`).join('')}</tbody></table>`))
  else if(r.transcript_omitted)out.push(section('Transcript','<p class="muted">Omitted at export.</p>'))
  out.push(section('Methodology',list(r.methodology.map(text))))
  out.push(section('Limitations',list([...r.limitations,...r.warnings,...r.skipped_checks.map(x=>'Skipped · '+x)].map(text))))
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${title}</title><style>${STYLE}</style></head><body>${out.join('\n')}</body></html>`
}

/** Open the browser's print dialog for the report; choose "Save as PDF". */
export function printReport(r:T.Report,opts:{presetName?:string}={}){
  const frame=document.createElement('iframe')
  frame.setAttribute('aria-hidden','true')
  Object.assign(frame.style,{position:'fixed',right:'0',bottom:'0',width:'0',height:'0',border:'0'})
  frame.srcdoc=reportHtml(r,opts)
  frame.onload=async()=>{
    const win=frame.contentWindow!
    await win.document.fonts?.ready
    win.addEventListener('afterprint',()=>setTimeout(()=>frame.remove(),500))
    win.focus();win.print()
    setTimeout(()=>frame.remove(),120000)
  }
  document.body.appendChild(frame)
}
