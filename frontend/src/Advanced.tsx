import {useEffect,useState} from 'react'
import {Check,Clapperboard,Ear,Eye,Play,ScanSearch,Sparkles,Trash2,X} from 'lucide-react'
import {post,submit,type Report,type Session} from './api'
import {time} from './Interview'
import {scriptOf} from './Language'
import type * as T from './generated-types'

/**
 * Advanced tier: the browser trims one interval of the local recording and sends only the
 * approved tracks. The server checks every frame and sample against the approved bounds and
 * prices the excerpt before anything leaves this computer. Astra's readings are proposals.
 */
const RATE=16000
const MAX_SECONDS=30
const usd=(n:number)=>'$'+n.toFixed(5)
export type Track='audio'|'video'
export type Built={start:number;end:number;tracks:Track[];frames:{t:number;data:string}[];audio:string|null;audioUrl:string;bytes:number}
export type CrossItem={id:string;segment:number;start_sec:number;end_sec:number;tracks:Track[];original:string;suggested:string;
  reason:string;source:'spoken'|'on_screen'|'caption';review:'pending'|'accepted'|'rejected'|'unclear'}
export type VisualReading={readable:boolean;frame_sec:number;kind:string;title:string;labels:string[];values:string[];units:string
  period:string;source_attribution:string;issues:string[]}
export type VisualRecord=T.VisualCheck&{explanation:string}

/** Frame times spread evenly inside [start, end), so each lies within the approved bounds. */
const spread=(start:number,end:number,n:number)=>Array.from({length:n},(_,i)=>Math.floor((start+(i+.5)*(end-start)/n)*100)/100)

async function grabFrames(url:string,times:number[]){
  const v=document.createElement('video')
  v.muted=true;v.preload='auto';v.src=url
  await new Promise((ok,fail)=>{v.onloadeddata=ok;v.onerror=()=>fail(Error('This browser could not read frames from the video.'))})
  const scale=Math.min(1,768/Math.max(v.videoWidth,v.videoHeight))
  const canvas=document.createElement('canvas')
  canvas.width=Math.max(2,Math.round(v.videoWidth*scale));canvas.height=Math.max(2,Math.round(v.videoHeight*scale))
  const g=canvas.getContext('2d')!
  const out=[]
  for(const t of times){
    await new Promise(ok=>{v.onseeked=ok;v.currentTime=t})
    g.drawImage(v,0,0,canvas.width,canvas.height)
    out.push({t,data:canvas.toDataURL('image/jpeg',.82)})
  }
  v.removeAttribute('src');v.load()
  return out
}

function wav(samples:Float32Array){
  const view=new DataView(new ArrayBuffer(44+samples.length*2))
  const text=(at:number,s:string)=>[...s].forEach((c,i)=>view.setUint8(at+i,c.charCodeAt(0)))
  text(0,'RIFF');view.setUint32(4,36+samples.length*2,true);text(8,'WAVE');text(12,'fmt ')
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true);view.setUint32(24,RATE,true)
  view.setUint32(28,RATE*2,true);view.setUint16(32,2,true);view.setUint16(34,16,true);text(36,'data');view.setUint32(40,samples.length*2,true)
  samples.forEach((s,i)=>view.setInt16(44+i*2,Math.max(-1,Math.min(1,s))*0x7fff,true))
  return new Uint8Array(view.buffer)
}
function base64(bytes:Uint8Array){
  let s='';for(let i=0;i<bytes.length;i+=0x8000)s+=String.fromCharCode(...bytes.subarray(i,i+0x8000))
  return btoa(s)
}
async function grabAudio(file:File,start:number,end:number){
  // Decoding at 16 kHz resamples the whole soundtrack on this device; only the slice is kept.
  const decoded=await new OfflineAudioContext(1,RATE,RATE).decodeAudioData(await file.arrayBuffer())
    .catch(()=>{throw Error('This browser could not decode the sound. Send frames only, or convert the video to H.264 MP4.')})
  const from=Math.round(start*RATE),n=Math.round((end-start)*RATE)
  const mono=new Float32Array(n)
  for(let c=0;c<decoded.numberOfChannels;c++){
    const data=decoded.getChannelData(c)
    for(let i=0;i<n;i++)mono[i]+=(data[from+i]||0)/decoded.numberOfChannels
  }
  const bytes=wav(mono)
  return {data:'data:audio/wav;base64,'+base64(bytes),url:URL.createObjectURL(new Blob([bytes as BlobPart],{type:'audio/wav'}))}
}

export async function buildExcerpt(file:File,url:string,start:number,end:number,tracks:Track[],count:number):Promise<Built>{
  const frames=tracks.includes('video')?await grabFrames(url,spread(start,end,count)):[]
  const sound=tracks.includes('audio')?await grabAudio(file,start,end):null
  const bytes=frames.reduce((n,f)=>n+f.data.length*.75,0)+(sound?sound.data.length*.75:0)
  return {start,end,tracks,frames,audio:sound?.data||null,audioUrl:sound?.url||'',bytes}
}

type Quote={quote_id:string;digest:string;estimated_usd:number;maximum_usd:number;limit_usd:number;allowed:boolean;configured:boolean
  cached:boolean;reserved_usd:number;spent_usd:number;calls:number;media:{frames:number;audio_sec:number};media_tokens_reserved:number}

/** Shared approval flow: preview the excerpt, estimate the cost, then send it once. */
export function ExcerptSender({purpose,claim,start,end,tracks,frames,file,url,session,maximum,busy,setBusy,onResult,label}:{
  purpose:'transcript'|'visual'|'pronunciation';claim?:string;start:number;end:number;tracks:Track[];frames:number;file:File;url:string
  session:Session;maximum:number;busy:boolean;setBusy:(b:boolean)=>void;onResult:(r:any)=>void;label:string}){
  const [built,setBuilt]=useState<Built>()
  const [quote,setQuote]=useState<Quote>()
  const [limit,setLimit]=useState(maximum)
  const [approved,setApproved]=useState(false)
  const [note,setNote]=useState('')
  const key=[purpose,claim,start,end,tracks.join(),frames].join('|')
  useEffect(()=>{setBuilt(b=>{if(b?.audioUrl)URL.revokeObjectURL(b.audioUrl);return undefined});setQuote(undefined);setApproved(false);setNote('')},[key])
  useEffect(()=>()=>{if(built?.audioUrl)URL.revokeObjectURL(built.audioUrl)},[built])
  const span=end-start
  const valid=tracks.length>0&&span>0&&span<=MAX_SECONDS&&(purpose!=='visual'||(tracks.includes('video')&&!!claim?.trim()))
  async function prepare(){
    setBusy(true);setNote('');setQuote(undefined);setApproved(false)
    try{setBuilt(await buildExcerpt(file,url,start,end,tracks,frames))}
    catch(e){setNote(e instanceof Error?e.message:String(e))}
    finally{setBusy(false)}
  }
  const body=()=>({purpose,start_sec:start,end_sec:end,tracks:built!.tracks,frames:built!.frames,audio:built!.audio,claim:claim||'',limit_cents:limit})
  async function estimate(){
    setBusy(true);setNote('');setApproved(false)
    try{setQuote(await submit(session,'excerpts',body()))}
    catch(e){setNote(e instanceof Error?e.message:String(e));setQuote(undefined)}
    finally{setBusy(false)}
  }
  async function send(){
    if(!quote||!built)return
    setBusy(true);setNote('')
    try{
      const r=await submit(session,'excerpts/confirm',{consent:true,quote_id:quote.quote_id,digest:quote.digest,
        start_sec:start,end_sec:end,tracks:built.tracks})
      setQuote(undefined);setApproved(false)
      setNote((r.cost_usd==null?'Cost unknown. Further requests are paused for this upload.':r.cached?'Saved reading · $0 additional cost.':
        `Usage cost ${usd(r.cost_usd)} · ${r.input_tokens} input / ${r.output_tokens} output tokens.`)+(r.error?' '+r.error:''))
      onResult(r)
    }catch(e){setNote(e instanceof Error?e.message:String(e))}
    finally{setBusy(false)}
  }
  return <div className="ax-send">
    <div className="pc-row">
      <button className="outline" disabled={busy||!valid} onClick={prepare}><Clapperboard/> Prepare excerpt on this device</button>
      <small>{time(start)}–{time(end)} · {span.toFixed(1)} s{tracks.includes('video')?` · ${frames} frames`:''}{tracks.includes('audio')?' · sound':''}</small>
    </div>
    {span>MAX_SECONDS&&<small role="alert">Select at most {MAX_SECONDS} seconds.</small>}
    {built&&<div className="ax-preview">
      <p><b>This is everything that would be sent</b> · {label}</p>
      {!!built.frames.length&&<div className="ax-frames">{built.frames.map(f=><figure key={f.t}><img src={f.data} alt={'Frame at '+time(f.t)}/><figcaption>{f.t.toFixed(2)} s</figcaption></figure>)}</div>}
      {built.audioUrl&&<audio controls src={built.audioUrl} aria-label="Excerpt sound"/>}
      <small>{built.frames.length} frame{built.frames.length===1?'':'s'} · {built.audio?(end-start).toFixed(1)+' s of mono sound':'no sound'} · about {(built.bytes/1e3).toFixed(0)} KB · nothing else from the recording</small>
      <div className="costline">
        <label>Limit for this upload (US cents)<input type="number" min={1} max={maximum} disabled={busy} value={limit||''} onChange={e=>{setLimit(Number(e.target.value));setQuote(undefined)}}/></label>
        <button className="outline" disabled={busy||!Number.isInteger(limit)||limit<1||limit>maximum} onClick={estimate}>Estimate cost</button>
      </div>
      {quote&&<>
        <p>Estimated {usd(quote.estimated_usd)} · Reserved up to {usd(quote.maximum_usd)} · Limit {usd(quote.limit_usd)} · Spent {usd(quote.spent_usd)} · {quote.calls} of 5 requests used</p>
        {!quote.allowed?<p role="alert">{quote.reserved_usd?'Previous usage unknown. Requests paused.':'Over the limit or request count. Shorten the interval, send fewer frames or one track.'}</p>:
          !quote.configured&&!quote.cached?<p>Set OPENAI_API_KEY in backend/.env and restart the server.</p>:<>
          <label className="pc-check"><input type="checkbox" disabled={busy} checked={approved} onChange={e=>setApproved(e.target.checked)}/>
            {quote.cached?'Reuse the saved reading at no charge.':`Send exactly this excerpt (${quote.media.frames} frames, ${quote.media.audio_sec} s of sound) to GPT-6.3 Astra and accept the estimated cost.`}</label>
          <button className="primary" disabled={busy||!approved} onClick={send}><Sparkles/> {busy?'Reading…':quote.cached?'Reuse reading':'Send excerpt'}</button>
        </>}
      </>}
    </div>}
    {note&&<p role="status">{note}</p>}
  </div>
}

function Interval({start,end,setStart,setEnd,now,duration}:{start:number;end:number;setStart:(n:number)=>void;setEnd:(n:number)=>void;now:number;duration:number}){
  const clamp=(n:number)=>Math.max(0,Math.min(duration,Math.round(n*100)/100))
  return <div className="pc-row ax-interval">
    <label>From (s)<input type="number" step=".1" min={0} max={duration} value={start} onChange={e=>setStart(clamp(Number(e.target.value)))}/></label>
    <label>To (s)<input type="number" step=".1" min={0} max={duration} value={end} onChange={e=>setEnd(clamp(Number(e.target.value)))}/></label>
    <button className="outline" onClick={()=>{setStart(clamp(now-1));setEnd(clamp(now+3))}}>Around playback position ({time(now)})</button>
  </div>
}

const FrameCount=({frames,setFrames}:{frames:number;setFrames:(n:number)=>void})=>
  <label>Frames<select value={frames} onChange={e=>setFrames(Number(e.target.value))}>{[1,2,4,6,8,12].map(n=><option key={n}>{n}</option>)}</select></label>

function Tracks({tracks,setTracks,frames,setFrames}:{tracks:Track[];setTracks:(t:Track[])=>void;frames:number;setFrames:(n:number)=>void}){
  const toggle=(t:Track)=>setTracks(tracks.includes(t)?tracks.filter(x=>x!==t):[...tracks,t].sort() as Track[])
  return <fieldset className="ax-tracks"><legend>Permission for each track</legend>
    <label className="pc-check"><input type="checkbox" checked={tracks.includes('audio')} onChange={()=>toggle('audio')}/><Ear/> Send the sound of this interval</label>
    <label className="pc-check"><input type="checkbox" checked={tracks.includes('video')} onChange={()=>toggle('video')}/><Eye/> Send still frames of this interval</label>
    {tracks.includes('video')&&<FrameCount {...{frames,setFrames}}/>}
  </fieldset>
}

/** Transcript cross-check: Astra proposes, the reviewer accepts or rejects each change. */
export function CrossCheck({report,session,file,url,now,seek,maximum,busy,setBusy,reviewed,items,setItems,apply}:{
  report:Report;session:Session;file:File;url:string;now:number;seek:(t:number)=>void;maximum:number;busy:boolean;setBusy:(b:boolean)=>void
  reviewed:string[];items:CrossItem[];setItems:(f:(i:CrossItem[])=>CrossItem[])=>void;apply:(segment:number,text:string,at:number)=>void}){
  const flags=(report.language_review?.flags||[]).slice(0,12)
  const [start,setStart]=useState(flags[0]?Math.max(0,Math.floor(flags[0].start_sec-1)):0)
  const [end,setEnd]=useState(flags[0]?Math.min(report.duration_sec,Math.ceil(flags[0].end_sec+2)):Math.min(report.duration_sec,5))
  const [tracks,setTracks]=useState<Track[]>(['audio'])
  const [frames,setFrames]=useState(2)
  const [skipped,setSkipped]=useState<string[]>([])
  const [error,setError]=useState('')
  async function decide(item:CrossItem,review:CrossItem['review']){
    setError('')
    try{
      const r=await submit(session,'corrections',{id:item.id,review,current:reviewed[item.segment]??''})
      setItems(list=>list.map(x=>x.id===item.id?{...x,review}:x))
      if(r.invalidates)apply(item.segment,r.text,item.start_sec)
    }catch(e){setError(e instanceof Error?e.message:String(e))}
  }
  return <section className="review ax">
    <h2><ScanSearch/> Audio and video cross-check</h2>
    <p>Pick one interval of up to {MAX_SECONDS} seconds, then decide separately whether its sound, its frames or both may be sent. The excerpt is cut on this device. The full recording is never sent, and the server rejects anything outside the bounds you approve.</p>
    {!!flags.length&&<div className="ax-flags"><small>Uncertain words from Language check</small>
      {flags.map((f,i)=><button key={i} className={start<=f.start_sec&&end>=f.end_sec?'on':''} onClick={()=>{setStart(Math.max(0,Math.floor(f.start_sec-1)));setEnd(Math.min(report.duration_sec,Math.ceil(f.end_sec+2)))}}>
        {time(f.start_sec)} · <span lang={scriptOf(f.text)}>{f.text}</span> · {f.kind.replace('_',' ')}</button>)}</div>}
    <Interval {...{start,end,setStart,setEnd,now}} duration={report.duration_sec}/>
    <Tracks {...{tracks,setTracks,frames,setFrames}}/>
    <small>Sound only checks spoken words. Frames help with on-screen text and captions, which are kept apart from what was said.</small>
    <ExcerptSender purpose="transcript" {...{start,end,tracks,frames,file,url,session,maximum,busy,setBusy}}
      label="for comparison with the transcript of this interval"
      onResult={r=>{const x=r['excerpt-transcript'];if(!x)return
        setItems(list=>[...list,...x.proposals]);setSkipped(x.skipped||[])}}/>
    {!!skipped.length&&<p><small>Skipped by Astra as noisy or ambiguous · {skipped.join(' · ')}</small></p>}
    {error&&<p role="alert">{error}</p>}
    <h3>Proposed corrections</h3>
    {!items.length?<p className="muted">No proposals yet. Nothing changes until you accept a proposal.</p>:
      <div className="ax-list">{items.map(item=><article key={item.id} className={'ax-item '+item.review}>
        <div className="bar"><button onClick={()=>seek(item.start_sec)}><Play/>{time(item.start_sec)}–{time(item.end_sec)}</button>
          <small>{item.source==='spoken'?'Spoken words':item.source==='on_screen'?'On-screen text':'Caption'} · read from {item.tracks.join(' and ')}</small>
          <b className="ax-status">{item.review}</b></div>
        <div className="ax-compare"><div><small>Original recognition</small><p lang={scriptOf(item.original)}>{item.original}</p></div>
          <div><small>Suggested wording</small><p lang={scriptOf(item.suggested)}>{item.suggested}</p></div></div>
        <small>{item.reason} · A second model reading is not independent evidence. Replay before deciding.</small>
        {item.review==='pending'&&<div className="pc-row">
          <button className="outline" onClick={()=>decide(item,'accepted')}><Check/> Accept and recalculate</button>
          <button className="outline" onClick={()=>decide(item,'rejected')}><X/> Keep original</button>
          <button className="outline" onClick={()=>decide(item,'unclear')}>Unclear</button></div>}
      </article>)}</div>}
    <small>Accepting replaces the words in the reviewed transcript, keeps the original recognition and timing, and marks dependent coaching, claims and calculations for a recheck.</small>
  </section>
}

type ClaimRef={id:string;quote:string;occurrences:({start_sec:number;end_sec:number}|null)[]}
const list=(s:string)=>s.split(/[,;\n]/).map(x=>x.trim()).filter(Boolean).slice(0,12)

/** Visual claim verification. Manual entry works in every tier; Advanced can ask Astra to read the frames. */
export function VisualCheck({report,session,file,url,now,seek,maximum,busy,setBusy,claims,records,setRecords}:{
  report:Report;session?:Session;file?:File;url:string;now:number;seek:(t:number)=>void;maximum:number;busy:boolean;setBusy:(b:boolean)=>void
  claims:ClaimRef[];records:VisualRecord[];setRecords:(f:(r:VisualRecord[])=>VisualRecord[])=>void}){
  const advanced=report.tier==='advanced'
  const [claim,setClaim]=useState('')
  const picked=claims.find(c=>c.id===claim)
  const [frame,setFrame]=useState(0)
  const [form,setForm]=useState({labels:'',values:'',units:'',period:'',before:'',after:'',rate:true,stated:'',stated_unit:'percent',direction:'unspecified',
    units_visible:false,axes_complete:false,labels_clear:false,same_series:false})
  const [reading,setReading]=useState<VisualReading>()
  const [frames,setFrames]=useState(4)
  const [error,setError]=useState('')
  const set=(patch:Partial<typeof form>)=>setForm(f=>({...f,...patch}))
  useEffect(()=>{if(!claim&&claims[0])setClaim(claims[0].id)},[claims,claim])
  const start=Math.max(0,Math.round((frame-1)*100)/100),end=Math.min(report.duration_sec,Math.round((frame+1)*100)/100)
  async function compare(){
    setError('')
    try{
      const r=await post('/api/visual/compare',{claim_id:claim,frame_sec:frame,labels:list(form.labels),values:list(form.values),units:form.units,period:form.period,
        before:form.before===''?null:form.before,after:form.after===''?null:form.after,rate:form.rate,stated:form.stated===''?null:form.stated,
        stated_unit:form.stated_unit,direction:form.direction,units_visible:form.units_visible,axes_complete:form.axes_complete,
        labels_clear:form.labels_clear,same_series:form.same_series})
      setRecords(list=>[...list.filter(x=>!(x.claim_id===r.claim_id&&x.frame_sec===r.frame_sec)),r])
    }catch(e){setError(e instanceof Error?e.message:String(e))}
  }
  return <section className="review ax">
    <h2><Eye/> Visual claim check</h2>
    <p>Match a spoken claim to a chart, slide, document or caption in the video. Transcribe only printed values; never estimate from bar heights. The comparison is local arithmetic and stays separate from the claim's verdict. The slide itself may be wrong.</p>
    {!claims.length?<p className="muted">Add claims under Claims &amp; sources first.</p>:<>
    <div className="pc-row">
      <label>Claim<select value={claim} onChange={e=>setClaim(e.target.value)}>{claims.map(c=><option key={c.id} value={c.id}>{c.id} · {c.quote.slice(0,70)}</option>)}</select></label>
      {picked?.occurrences[0]&&<button className="outline" onClick={()=>seek(picked.occurrences[0]!.start_sec)}><Play/> Hear the claim</button>}
    </div>
    {picked&&<blockquote lang={scriptOf(picked.quote)}>{picked.quote}</blockquote>}
    <div className="pc-row">
      <label>Frame time (s)<input type="number" step=".1" min={0} max={report.duration_sec} value={frame} onChange={e=>setFrame(Math.max(0,Math.min(report.duration_sec,Number(e.target.value))))}/></label>
      <button className="outline" onClick={()=>setFrame(Math.round(now*100)/100)}>Use current frame ({time(now)})</button>
      <button className="outline" onClick={()=>seek(frame)}><Play/> Show frame</button>
    </div>
    {advanced&&session&&file&&<details className="ax-read"><summary><Sparkles/> Ask Astra to read the frames around {time(frame)}</summary>
      <small>Only still frames from {time(start)}–{time(end)} are sent, with the claim's wording. No sound. Astra proposes labels and printed values for you to confirm.</small>
      <FrameCount {...{frames,setFrames}}/>
      <ExcerptSender purpose="visual" claim={picked?.quote} {...{start,end,frames,file,url,session,maximum,busy,setBusy}} tracks={['video']}
        label="to read the visible chart, slide or caption"
        onResult={r=>{const x=r['excerpt-visual'];if(!x)return;setReading(x)
          set({labels:x.labels.join(', '),values:x.values.join(', '),units:x.units,period:x.period})
          setFrame(x.frame_sec)}}/>
      {reading&&<div className="ax-proposal"><small>Proposed by Astra · check each field against the frame before comparing</small>
        <p>{reading.readable?`${reading.kind}${reading.title?' · '+reading.title:''}${reading.source_attribution?' · source: '+reading.source_attribution:''}`:'Nothing readable was found.'}</p>
        {!!reading.issues.length&&<p role="alert">Possible problems · {reading.issues.join(' · ')}</p>}</div>}
    </details>}
    <div className="ax-form">
      <label>Labels<input value={form.labels} placeholder="2023, 2024" onChange={e=>set({labels:e.target.value})}/></label>
      <label>Printed values<input value={form.values} placeholder="8%, 6%" onChange={e=>set({values:e.target.value})}/></label>
      <label>Units<input value={form.units} placeholder="% of labour force" onChange={e=>set({units:e.target.value})}/></label>
      <label>Period<input value={form.period} placeholder="2023–2024" onChange={e=>set({period:e.target.value})}/></label>
      <label>Before<input type="number" step="any" value={form.before} onChange={e=>set({before:e.target.value})}/></label>
      <label>After<input type="number" step="any" value={form.after} onChange={e=>set({after:e.target.value})}/></label>
      <label className="pc-check"><input type="checkbox" checked={form.rate} onChange={e=>set({rate:e.target.checked})}/>Values are rates or percentages</label>
      <label>Spoken change<input type="number" step="any" placeholder="50" value={form.stated} onChange={e=>set({stated:e.target.value})}/></label>
      <label>Unit<select value={form.stated_unit} onChange={e=>set({stated_unit:e.target.value})}><option value="percent">% (relative)</option><option value="points">percentage points</option></select></label>
      <label>Direction<select value={form.direction} onChange={e=>set({direction:e.target.value})}><option value="unspecified">Not stated</option><option value="decrease">Decrease</option><option value="increase">Increase</option></select></label>
    </div>
    <fieldset className="ax-tracks"><legend>Confirm the frame is comparable</legend>
      {([['units_visible','Units are visible'],['axes_complete','Axes are complete, not cropped'],['labels_clear','Labels are readable'],['same_series','Same series, population and period as the claim']] as const).map(([k,l])=>
        <label key={k} className="pc-check"><input type="checkbox" checked={form[k]} onChange={e=>set({[k]:e.target.checked})}/>{l}</label>)}
      <small>Anything unconfirmed makes the comparison inconclusive.</small>
    </fieldset>
    <button className="primary" disabled={!claim} onClick={compare}>Compare locally</button>
    {error&&<p role="alert">{error}</p>}</>}
    {!!records.length&&<><h3>Visual checks</h3><div className="ax-list">{records.map(r=><article key={r.claim_id+r.frame_sec} className={'ax-item '+r.match}>
      <div className="bar"><button onClick={()=>seek(r.frame_sec)}><Play/>{time(r.frame_sec)}</button><small>{r.claim_id} · {r.values.join(', ')||'no values'} · {r.units}</small>
        <b className="ax-status">{r.match}</b><button aria-label="Remove visual check" onClick={()=>setRecords(list=>list.filter(x=>x!==r))}><Trash2/></button></div>
      <small>{r.calculation}</small><p>{r.explanation}</p></article>)}</div></>}
  </section>
}
