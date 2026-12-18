import {useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {AudioLines,ArrowRight,Check,CircleHelp,CloudUpload,Download,FileText,FileVideo,Landmark,Mic,Monitor,RotateCcw,ShieldCheck,Video,X,LoaderCircle,Shuffle,ScanLine,Circle,CircleCheck} from 'lucide-react'
import {analyze,post,release,type Report,type Session} from './api'
import {checklistFor,loadCatalog,presetName,promptsFor,type Catalog,type PlanStep} from './presets'
import {printReport} from './pdf'
import {Interview,defaultProfile,ProfileInputs,generate,initialWork,LANGUAGE_NAMES,type Work} from './Interview'
import {LanguageCheck} from './Language'
import {Recorder} from './Recorder'
import {Review,type Notes} from './Review'
import './style.css'
import './dashboard.css'
import {assess} from './assessment'
import {SpeakingQuality,EvidenceSummary} from './AssessmentPanels'
import {Political,type Correction} from './Political'
import {FaceOverlay,LivePanel,FaceDetails,PlaybackDetails,type LiveFace} from './Live'
import {LiveCoach,ReportCard} from './Coach'
import {LiveWhileAnalyzing,SpeechExtras,claimMoments} from './Speech'
import {Progress} from './Progress'
import {load as loadHistory,save as saveHistory,entryFrom,type Entry} from './history'
import type {Partial} from './scorecard'
import type {Scorecard} from './generated-types'
import {CrossCheck,VisualCheck,type CrossItem,type VisualRecord} from './Advanced'
import {DeliveryPanel} from './Delivery'
import {AnswerRelevance,type Proposal,type Question} from './Coverage'
import {SpeakerWords} from './Quotes'
import {Transcript,Waveform} from './Transcript'
import {PracticeOverview,PoliticalOverview} from './Overview'
import {attempt,buildReport,save,validate,type Attempt,type PointState,type PoliticalState,type Response} from './report'
import {ProfilePanel} from './ProfilePanel'
import type {ProfileSnapshot,SpeakerQuote} from './generated-types'

const STAGES=['Uploading locally…','Checking video and sound…','Transcribing speech on this computer…','Measuring voice and pauses…','Checking picture and face…']
// Interview practice shows the report card first; measurement tabs appear only with the details toggle.
const PRACTICE_MAIN=[['card','Report card'],['transcript','Transcript'],['star','Self-review'],['progress','Progress'],['export','Export']]
const PRACTICE_DETAILS=[['profile','Profile & compare'],['speaking','Speaking quality'],['face','Face'],['voice','Voice'],['body','Body'],['delivery','Timeline'],
  ['coach','Answer coaching'],['relevance','Answer relevance'],['language','Language check'],['technical','Technical details']]
const SPEECH_MAIN=[['card','Speech review'],['claims','Fact-check'],['words','Quotes'],['transcript','Transcript'],['progress','Progress'],['export','Export']]
const SPEECH_DETAILS=[['overview','Overview'],['profile','Profile & compare'],['speaking','Speaking quality'],['face','Face'],['voice','Voice'],['body','Body'],['delivery','Timeline'],
  ['visual','Visual check'],['relevance','Answer relevance'],['language','Language check'],['technical','Technical details']]
/** gpt-transcribe is billed per minute of audio; the server checks the spending limit as well. */
const CLOUD_USD_PER_MINUTE=.0045
const cloudCost=(seconds?:number)=>seconds&&Number.isFinite(seconds)?'About $'+(seconds/60*CLOUD_USD_PER_MINUTE).toFixed(3):'About $0.0045 a minute'
const tabsFor=(practice:boolean,tier?:string,details=false)=>[...(practice?PRACTICE_MAIN:SPEECH_MAIN),
  ...(details?[...(practice?PRACTICE_DETAILS:SPEECH_DETAILS),...(tier==='advanced'?[['cross','Cross-check']]:[])]:[])]

const clock=(time:number)=>Math.floor(time/60)+':'+String(Math.floor(time%60)).padStart(2,'0')

function Studio(){
  const [mode,setMode]=useState('practice')
  const practice=mode==='practice'
  const [record,setRecord]=useState(false)
  const [file,setFile]=useState<File>()
  const [url,setUrl]=useState('')
  const [error,setError]=useState('')
  const [profile,setProfile]=useState(defaultProfile)
  const [index,setIndex]=useState(0)
  const [question,setQuestion]=useState(generate(defaultProfile,0))
  const [tier,setTier]=useState('free')
  const [work,setWork]=useState<Work>()
  const [earlier,setEarlier]=useState<ProfileSnapshot[]>([])
  const [previous,setPrevious]=useState<Attempt>()
  const [tab,setTab]=useState('overview')
  const [points,setPoints]=useState<PointState[]>([])
  const [quotes,setQuotes]=useState<SpeakerQuote[]>([])
  const [withTranscript,setWithTranscript]=useState(false)
  const [dirty,setDirty]=useState(false)
  const [exportNote,setExportNote]=useState('')
  const [stage,setStage]=useState('')
  const [session,setSession]=useState<Session>()
  const [coaching,setCoaching]=useState(false)
  const [maximum,setMaximum]=useState(30)
  const [offlineSpeech,setOfflineSpeech]=useState(false)
  const [hasKey,setHasKey]=useState(false)
  const [hasVision,setHasVision]=useState(false)
  const [visual,setVisual]=useState(true)
  // OpenAI transcription sends the audio, so it is off until the user ticks it for each analysis.
  const [cloud,setCloud]=useState(false)
  const [now,setNow]=useState(0)
  useEffect(()=>{return ()=>{if(session)void release(session)}},[session])
  const [checked,setChecked]=useState(false)
  const [busy,setBusy]=useState('')
  const [ready,setReady]=useState(false)
  const [drag,setDrag]=useState(false)
  const [report,setReport]=useState<Report>()
  const [political,setPolitical]=useState<PoliticalState>()
  const [notes,setNotes]=useState<Notes>({})
  const player=useRef<HTMLVideoElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const help=useRef<HTMLDialogElement>(null)
  const controller=useRef<AbortController|null>(null)
  const [online,setOnline]=useState(false)
  const [catalog,setCatalog]=useState<Catalog>()
  const [plan,setPlan]=useState<PlanStep[]>([])
  const [planNote,setPlanNote]=useState('')
  const [cross,setCross]=useState<CrossItem[]>([])
  const [visualChecks,setVisualChecks]=useState<VisualRecord[]>([])
  const [correction,setCorrection]=useState<Correction>()
  const [playing,setPlaying]=useState(false)
  const [meshOn,setMeshOn]=useState(true)
  const [labelsOn,setLabelsOn]=useState(true)
  const [card,setCard]=useState<Scorecard>()
  const [details,setDetails]=useState(false)
  const [parts,setParts]=useState<Partial[]>([])
  const [history,setHistory]=useState<Entry[]>(()=>loadHistory())
  const [attemptId,setAttemptId]=useState('')
  const [meshStatus,setMeshStatus]=useState('')
  const [liveFace,setLiveFace]=useState<LiveFace|null>(null)
  useEffect(()=>{if(online&&!catalog)loadCatalog().then(setCatalog).catch(()=>{})},[online,catalog])

  useEffect(()=>{
    const probe=()=>fetch('/api/health').then(r=>r.json()).then(r=>{
      setOnline(r.status==='ok'&&r.phase===8);setMaximum(r.max_cents||30);setHasVision(!!r.vision)
      setOfflineSpeech(r.speech);setHasKey(r.astra)
    }).catch(()=>setOnline(false))
    probe()
    const timer=setInterval(probe,15000)
    return ()=>clearInterval(timer)
  },[])
  useEffect(()=>{
    if(!file){setUrl('');return}
    const link=URL.createObjectURL(file)
    setUrl(link)
    return ()=>URL.revokeObjectURL(link)
  },[file])

  function choose(next?:File){
    setSession(undefined);setWork(undefined);setEarlier([]);setWithTranscript(false)
    setNotes({});setPlan([]);setPlanNote('');setNow(0);setMeshStatus('');setPlaying(false);setLiveFace(null);setCross([]);setVisualChecks([]);setCorrection(undefined);setPolitical(undefined);setPoints([]);setQuotes([]);setTab('overview');setCard(undefined);setDirty(false);setExportNote('')
    setError('');setReady(false);setChecked(false);setReport(undefined);setFile(undefined)
    if(!next)return
    if(!/\.(mp4|mov|webm)$/i.test(next.name))return setError('Choose an MP4, MOV or WebM video.')
    if(!next.size || next.size>200_000_000)return setError('Choose a non-empty video up to 200 MB.')
    setFile(next)
  }
  async function start(){
    if(!file||!checked||!ready||busy)return
    const cloudOn=cloudAllowed&&cloud
    const c=new AbortController()
    controller.current=c
    setError('');setParts([]);setAttemptId(new Date().toISOString())
    try{
      const result=await analyze(file,mode,practice?question:'',c.signal,m=>{setBusy(m);setStage(m)},
        practice?profile:{...defaultProfile,language:profile.language,reply_language:profile.reply_language},tier,setSession,visual,p=>setParts(x=>[...x,...p]),cloudOn)
      if(!c.signal.aborted){
        if(result.delivery?.error){
          result.delivery={...result.delivery,quality:[],voice:{},speech:{},face:null,changes:[],change_notes:{},windows:{},series:{},skipped:[],warnings:[]}
        }
        setReport(result);setWork(initialWork(result,Math.min(20,maximum)));setTab('card')
        window.scrollTo(0,0)
      }
    }catch(e){
      if(!c.signal.aborted)setError(e instanceof Error?e.message:'Analysis failed.')
    }finally{setBusy('');controller.current=null}
  }
  useEffect(()=>{if(report)setDirty(true)},[report,work,political,notes,points,quotes,plan,cross,visualChecks,earlier,withTranscript])
  const tabs=tabsFor(practice,report?.tier,details)
  const bank=useMemo(()=>practice?promptsFor(catalog,profile)||[]:[],[practice,catalog,profile])
  const cloudAllowed=!practice&&tier!=='free'&&hasKey&&['si','mixed'].includes(profile.language)
  // Each scored attempt is saved to this browser's progress history (scores only).
  useEffect(()=>{
    if(!report||!card||!attemptId)return
    const title=practice?question:(political?.metadata.speaker.trim()||file?.name||'Speech')
    setHistory(saveHistory(entryFrom({id:attemptId,mode:report.mode,title,duration:report.duration_sec,card,
      wpm:report.delivery?.speech?.wpm,fillers_per_min:report.delivery?.speech?.fillers_per_min})))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[card,attemptId])
  const moments=useMemo(()=>practice?undefined:claimMoments(political),[practice,political])
  useEffect(()=>{if(!details&&(practice?PRACTICE_DETAILS:SPEECH_DETAILS).some(([id])=>id===tab||tab==='cross'))setTab('card')},[practice,details,tab])
  const reviewedText=(practice?work?.rows.map(r=>r.text):political?.turns.map(t=>t.text))||report?.segments.map(x=>x.text)||[]
  function applyCorrection(segment:number,text:string,at:number){
    if(practice&&work){
      setWork({...work,rows:work.rows.map((r,i)=>i===segment?{...r,text}:r),
        stale:work.receipt?.feedback?`Coaching used the wording before the correction accepted at ${clock(at)}. Request feedback again; it is left out of the report until then.`:work.stale})
    }else setCorrection({id:crypto.randomUUID(),index:segment,text,at})
  }
  useEffect(()=>{
    if(!report||!dirty)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[report,dirty])
  const seek=(t:number)=>{const el=player.current;if(!el)return;el.currentTime=t;el.scrollIntoView({block:'center'});void el.play()}
  const responses:Response[]=practice?(work?.rows||[]).map((r,index)=>({index,text:r.text,start_sec:r.start_sec,end_sec:r.end_sec})):
    (political?.confirmed?political.turns.filter(t=>t.role==='speaker'):[])
  const questions:Question[]=!report?[]:practice?(report.question.trim()?[{key:'q',text:report.question}]:[]):
    (political?.confirmed?political.turns.filter(t=>t.role==='question'&&t.text.trim()).map(t=>({key:'t'+t.index,text:t.text,span:{start_sec:t.start_sec,end_sec:t.end_sec}})):[])
  const proposals:Proposal[]=practice?(work?.receipt?.feedback?.points||[]).map(p=>({key:'q',point:p.point,coverage:p.coverage,evidence:p.segment>=0?[p.segment]:[],explanation:p.explanation})):
    (political?.answers||[]).map(a=>({key:'t'+a.question,point:political!.turns[a.question]?.text||'',coverage:a.coverage,evidence:[a.response],explanation:a.explanation}))
  const items=checklistFor(catalog,report?.profile.preset||profile.preset,report?.profile.kind||profile.kind)
  const reviewTitle=(report?.profile.preset||profile.preset)==='interview'&&(report?.profile.kind||profile.kind)==='behavioral'?'STAR self-review':
    presetName(catalog,report?.profile.preset||profile.preset)+' self-review'
  const assessment=useMemo(()=>report?assess(report,political,work):undefined,[report,political,work])
  const built=()=>report&&buildReport({raw:report,assessment,earlier,mode,question,work,star:notes.steps||[],political,points,responses,quotes,
    includeTranscript:withTranscript,checklist:items.map(([label])=>label),plan,cross,visual:visualChecks,
    reads:cross.length+visualChecks.length,scorecard:card})
  async function makePlan(){
    if(!report)return
    const s=report.delivery?.speech||{}
    setPlanNote('')
    try{
      const r=await post('/api/practice/plan',{preset:report.profile.preset||'interview',kind:report.profile.kind,
        language:s.language||report.profile.language,checklist_reviewed:!!notes.steps?.length,checklist_met:notes.steps||[],
        points:points.filter(p=>p.point.trim()).map(p=>({point:p.point.slice(0,300),coverage:p.coverage})),
        duration_sec:report.duration_sec,target_seconds:report.profile.target_seconds,speech_available:!!s.available,
        wpm:s.wpm??null,fillers_per_min:s.fillers_per_min??null,longest_pause_sec:s.pauses?.longest_sec??null,repetitions:(s.repetitions||[]).length})
      setPlan(r.steps);setPlanNote(r.note+(r.omitted?` ${r.omitted} more suggestion${r.omitted>1?'s':''} left out to keep the plan short.`:''))
    }catch(e){setPlanNote(e instanceof Error?e.message:String(e))}
  }
  async function pdf(){
    setExportNote('')
    try{printReport(await validate(preview),{presetName:practice?presetName(catalog,report?.profile.preset):undefined});setExportNote('Validated. Choose “Save as PDF” in the print dialog.')}
    catch(e){setExportNote(e instanceof Error?e.message:String(e))}
  }
  const preview=useMemo(built,[report,mode,assessment,earlier,question,work,notes,political,points,quotes,withTranscript,plan,cross,visualChecks,catalog,card])
  const current=preview&&practice?attempt(preview):undefined
  function retry(next:string){
    setPrevious(current);setQuestion(next);setRecord(true);choose();window.scrollTo(0,0)
  }
  async function download(){
    setExportNote('')
    try{
      const checked=await validate(preview)
      save(checked,'speaklens-'+mode+'-report.json')
      setDirty(false);setExportNote('Validated against schema 1.1 and downloaded.')
    }catch(e){setExportNote(e instanceof Error?e.message:String(e))}
  }
  const go=(t:string)=>{
    // Links to a detail tab open Measurement details first, so the tab exists.
    if((practice?PRACTICE_DETAILS:SPEECH_DETAILS).some(([id])=>id===t)||t==='cross')setDetails(true)
    setTab(t);setTimeout(()=>document.getElementById('panel-'+t)?.scrollIntoView({block:'start'}),0)}
  const step=STAGES.indexOf(stage)
  const available=visual&&hasVision
  const face=available&&meshOn?liveFace:null
  const tracking=!visual?'Audio only':!hasVision?'Unavailable':!meshOn?'Off':meshStatus.startsWith('Loading')?'Loading…':meshStatus?'Unavailable':'Waiting for frame'
  return <>
    <header><nav><strong><i><AudioLines/></i>SpeakLens <em>AI</em></strong>
      <div className="tools"><span className="connection"><b className={online?'on':''}/>{online?'Local server online':'Connecting to server'}</span>
      <button onClick={()=>help.current?.showModal()}><CircleHelp/>How it works</button></div>
    </nav></header>
    <main>
      <div className="lv-heading"><div>
      <h1>{report?(practice?'Interview report':'Speech review'):'New analysis'}</h1>
      <p>{report?(practice?'Play your answer to watch your score build up. Every note links to its moment in the video.':'Play the speech to watch delivery and claim checks appear at their moments.'):'Choose a workflow, then add your video to get started.'}</p>
      </div>
      {report&&<div className="lv-actions">
        <button className="outline" disabled={coaching} onClick={()=>{setPrevious(undefined);choose();window.scrollTo(0,0)}}><RotateCcw/> New analysis</button>
        <button className="outline" disabled={coaching} onClick={()=>go('export')}><Download/> Export report</button>
      </div>}
      </div>
      {!report&&<div className="choices">
        {['practice','political'].map((m,i)=><button disabled={!!busy} key={m} aria-pressed={m===mode} onClick={()=>{setMode(m);setChecked(false);setRecord(false)}}>
          <i>{i?<Landmark/>:<Mic/>}</i>
          <span><strong>{i?'Political statement':'Speaking practice'}</strong>
          <small>{i?'Review a public speech or interview.':'Interviews, presentations, pitches, debates and more.'}</small></span>
          <b>{m===mode&&<Check/>}</b>
        </button>)}
      </div>}
      <div className={report?'layout lv-layout':'layout'}>
        <section>
          {!report&&<div className="bar"><h2>Your video</h2>
          {!file&&<div className="switch">
            <button aria-pressed={!record} onClick={()=>setRecord(false)}><CloudUpload/> Upload</button>
            <button aria-pressed={record} onClick={()=>setRecord(true)}><Video/> Record</button>
          </div>}
          {file&&!busy&&!report&&<button onClick={()=>choose()}><X/> Remove</button>}</div>}
          {file&&url?<><div className="lv-stage"><video key={url} ref={player} controls preload="metadata" playsInline src={url} onTimeUpdate={e=>setNow(e.currentTarget.currentTime)}
            onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)} onEnded={()=>setPlaying(false)}
            onLoadedMetadata={e=>{
              const v=e.currentTarget
              if(v.duration>300&&Number.isFinite(v.duration))setError('This recording exceeds 5 minutes.')
              else if(!v.videoWidth)setError('This file has no playable video.')
              else setReady(true)
            }} onError={()=>{setError('Your browser could not play this video. Try H.264 MP4.');setReady(false)}}/>
            {report&&available&&<FaceOverlay video={player} enabled={meshOn&&details} labels={labelsOn} movement={report.delivery?.face?.movement} onFace={setLiveFace} onStatus={setMeshStatus}/>}</div>
            {!report&&<div className="filename"><FileVideo/><span>{file.name}</span>{(file.size/1e6).toFixed(1)} MB</div>}</>:
          record?<Recorder onFile={choose}/>:<>
            <input hidden type="file" ref={input} accept=".mp4,.webm,.mov" onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
            <button className={'drop '+(drag?'drag':'')} onClick={()=>input.current?.click()}
              onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)}
              onDrop={e=>{e.preventDefault();setDrag(false);choose(e.dataTransfer.files[0])}}>
              <div className="art"><span/><span/><i><FileVideo/></i><b><CloudUpload/></b></div>
              <strong>Drop your video here</strong><small>MP4, MOV or WebM · Up to 200 MB · 5 min</small>
              <span className="browse">Browse files</span>
            </button></>}
          {error&&<p role="alert">{error}</p>}
          {!report&&<div className="privacy"><ShieldCheck/>{cloudAllowed&&cloud?'Your video stays on this device. The audio is sent to OpenAI for transcription.':'Your video and audio stay on this device.'}</div>}
          {!report&&practice&&record&&<p>{question}</p>}
        </section>
        {report?(practice||!details?<LiveCoach {...{report,now,playing,card,go}} extra={moments}/>:<LivePanel {...{report,now,playing,face,tracking,political,go}} assessment={assessment!}/>):<section>
          <h2>Analysis settings</h2>
          {practice&&!busy&&<ProfileInputs profile={profile} catalog={catalog} change={p=>{
            if(question===generate(profile,index,catalog)||question===generate(profile,index))setQuestion(generate(p,index,catalog))
            setProfile(p)
          }}/>}
          <div className="label">{practice?(profile.preset==='interview'?'Interview question':'Prompt or topic'):'Review focus'}{practice&&<button disabled={!!busy} onClick={()=>{setIndex(index+1);setQuestion(generate(profile,index+1,catalog))}}><Shuffle/> Next prompt</button>}</div>
          {practice&&!!bank.length&&<select className="qb" aria-label="Question bank" disabled={!!busy} value={bank.includes(question)?question:''}
            onChange={e=>{if(e.target.value){setQuestion(e.target.value);setIndex(bank.indexOf(e.target.value))}}}>
            <option value="">Choose from the question bank ({bank.length})…</option>
            {bank.map(q=><option key={q} value={q}>{q}</option>)}</select>}
          {practice?<textarea aria-label="Interview question" disabled={!!busy} value={question} maxLength={1000} onChange={e=>setQuestion(e.target.value)}/>:<>
            <small>Check public statements against records, verify numbers and compare earlier quotes.</small>
            <div className="pc-languages">
              <label className="pc-language">Speech language
                <select disabled={!!busy} value={profile.language} onChange={e=>setProfile({...profile,language:e.target.value})}>
                  {['auto','en','si','mixed'].map(v=><option key={v} value={v}>{LANGUAGE_NAMES[v]}</option>)}
                </select></label>
              <label className="pc-language">Explanations in
                <select disabled={!!busy} value={profile.reply_language} onChange={e=>setProfile({...profile,reply_language:e.target.value})}>
                  {['auto','en','si'].map(v=><option key={v} value={v}>{v==='auto'?'Same as speech':LANGUAGE_NAMES[v]}</option>)}
                </select></label></div></>}
          <div className="label">Analysis mode</div>
          <div className="tiers"><button disabled={!!busy} aria-pressed={tier==='free'} onClick={()=>setTier('free')}>Free</button>
            <button disabled={!!busy} aria-pressed={tier==='standard'} onClick={()=>setTier('standard')}>Standard</button>
            <button disabled={!!busy} aria-pressed={tier==='advanced'} onClick={()=>setTier('advanced')}>Advanced</button></div>
          <small className="details"><Monitor/>{tier==='advanced'?
            'Standard text checks, plus approved excerpts of sound or frames for cross-checks'+(hasKey?'':' · Key required'):
            tier==='standard'?
            'Review cost before Astra '+(practice?'coaching':'speaking review and verification')+' · No audio or video sent'+(hasKey?'':' · Key required'):
            (!practice?'Local speaking estimate · Claim suggestions · Optional Tavily search':offlineSpeech?'Offline transcription · No API key':'Local checks · Manual transcript')}</small>
          {cloudAllowed&&<><label><input type="checkbox" disabled={!!busy} checked={cloud} onChange={e=>setCloud(e.target.checked)}/>Transcribe the Sinhala speech with OpenAI · sends the audio</label>
            <small className="details"><Monitor/>{cloudCost(player.current?.duration)} with gpt-transcribe. Much more accurate for Sinhala than the offline model. Word times inside each phrase are estimates.</small></>}
          <label><input type="checkbox" disabled={!!busy} checked={!visual} onChange={e=>setVisual(!e.target.checked)}/>Audio-only analysis · skip picture and face measurements</label>
          {visual&&!hasVision&&<small className="details"><ScanLine/>Face measurements need the local vision model. Picture quality still runs.</small>}
          <label><input type="checkbox" disabled={!!busy} checked={checked} onChange={e=>setChecked(e.target.checked)}/>I have permission to analyze this recording.</label>
          {busy?<><ol className="stages" aria-label="Processing stages">{STAGES.map((s,i)=><li key={s} className={i<step?'done':i===step?'now':''}>
              {i<step?<CircleCheck/>:i===step?<LoaderCircle/>:<Circle/>}{s.replace('…','')}{i===STAGES.length-1&&!visual?' (skipped)':''}</li>)}</ol>
            <p role="status">{busy}</p><button className="again" onClick={()=>controller.current?.abort()}>Cancel</button>
            {visual&&<LiveWhileAnalyzing video={player} {...{parts,now,playing}}/>}</>:
          <button className="primary" onClick={start} disabled={!ready||!checked||!online||(practice&&!question.trim())}><ScanLine/>Analyze video<ArrowRight/></button>}
        </section>}
      </div>
      {report&&<>
        <div className="tabs" role="tablist" aria-label="Report sections">{tabs.map(([id,label])=>
          <button key={id} role="tab" id={'tab-'+id} aria-selected={tab===id} aria-controls={'panel-'+id} tabIndex={tab===id?0:-1}
            onClick={()=>setTab(id)} onKeyDown={e=>{
              const list=tabs.map(x=>x[0]);const at=list.indexOf(tab)
              const next=e.key==='ArrowRight'?list[(at+1)%list.length]:e.key==='ArrowLeft'?list[(at-1+list.length)%list.length]:null
              if(next){e.preventDefault();setTab(next);document.getElementById('tab-'+next)?.focus()}}}>{label}</button>)}
          {<label className="details-toggle"><input type="checkbox" checked={details} onChange={e=>setDetails(e.target.checked)}/>Measurement details</label>}</div>
        {tabs.map(([id])=><div key={id} role="tabpanel" id={'panel-'+id} aria-labelledby={'tab-'+id} hidden={tab!==id}>
          {id==='card'&&<ReportCard {...{report,session,maximum,card,setCard,seek,go}} busy={coaching} setBusy={setCoaching}
            turns={practice?undefined:political?.confirmed?political.turns.filter(t=>t.role==='speaker').map(t=>t.index):null}>
            {!practice&&<SpeechExtras {...{political,quotes,seek,go}}/>}</ReportCard>}
          {id==='progress'&&<Progress mode={report.mode} {...{history,setHistory,go}} currentId={card?attemptId:undefined}/>}
          {id==='profile'&&preview?.profile&&<ProfilePanel profile={preview.profile} seek={seek} go={go} setEarlier={setEarlier}/>}
          {id==='speaking'&&assessment&&<SpeakingQuality {...{assessment,go,seek,practice}} standard={report.tier!=='free'}/>}
          {id==='overview'&&!practice&&<EvidenceSummary {...{political,now,seek,go}}/>}
          {id==='overview'&&(practice?<PracticeOverview {...{question,work,points,retry,go,previous,catalog,plan,makePlan,planNote}} delivery={report.delivery} current={current!}/>:
            <PoliticalOverview state={political} {...{quotes,points,go}} delivery={report.delivery}/>)}
          {id==='coach'&&work&&<Interview {...{report,session,work,setWork,retry,maximum,seek,catalog}} points={points.filter(p=>p.key==='q').map(p=>p.point)} busy={coaching} setBusy={setCoaching}/>}
          {id==='claims'&&session&&<Political {...{report,session,maximum,seek}} busy={coaching} setBusy={setCoaching} save={setPolitical as (d:unknown)=>void} correction={correction}/>}
          {id==='visual'&&<VisualCheck {...{report,session,file,url,now,seek,maximum}} busy={coaching} setBusy={setCoaching}
            claims={(political?.claims||[]).map(c=>({id:c.id,quote:c.quote,occurrences:c.occurrences}))} records={visualChecks} setRecords={setVisualChecks}/>}
          {id==='cross'&&session&&file&&<CrossCheck {...{report,session,file,url,now,seek,maximum}} busy={coaching} setBusy={setCoaching}
            reviewed={reviewedText} items={cross} setItems={setCross} apply={applyCorrection}/>}
          {id==='relevance'&&<AnswerRelevance {...{questions,responses,points,setPoints,proposals,seek}} political={!practice}/>}
          {id==='words'&&session&&<SpeakerWords {...{session,quotes,setQuotes,seek}} turns={political?.turns||[]} ready={!!political?.confirmed}
            speaker={political?.metadata.speaker||''} language={report.profile.language} delivery={report.delivery} showDelivery={t=>{go('delivery');seek(t)}}/>}
          {(tab===id||id==='voice')&&['face','voice','body','technical','delivery'].includes(id)&&(report.delivery?
            <DeliveryPanel delivery={report.delivery} duration={report.duration_sec} {...{now,seek}} view={id}>
              {id==='face'&&<FaceDetails {...{face,tracking,meshOn,setMeshOn,labelsOn,setLabelsOn,available,seek}} status={meshStatus} movement={report.delivery.face?.movement}/>}
              {id==='delivery'&&<>
                <h2>Playback & changes</h2>
                <Waveform delivery={report.delivery} quiet={report.quiet_intervals} duration={report.duration_sec} now={now} seek={t=>{if(player.current)player.current.currentTime=t}}/>
                <PlaybackDetails {...{report,now,political,seek}} reviewed={reviewedText}/>
              </>}
              {id==='technical'&&<>
                <h2>Recording details</h2>
                <div className="filename"><FileVideo/><span>{file?.name}</span>{((file?.size||0)/1e6).toFixed(1)} MB</div>
                <div className="dl-tiles">
                  <div><small>Duration</small><strong>{clock(report.duration_sec)}</strong></div>
                  <div><small>Resolution</small><strong>{report.width} × {report.height}</strong></div>
                  <div><small>Video format</small><strong>{report.codec} · {report.fps||'—'} fps</strong></div>
                  <div><small>Peak level</small><strong>{report.peak_db} dBFS</strong></div>
                  {report.delivery.voice?.active_sec!=null&&<div><small>Sound above noise floor</small><strong>{Math.round(100*report.delivery.voice.active_sec/report.duration_sec)}%</strong></div>}
                </div>
              </>}
            </DeliveryPanel>:
            <section className="review"><h2>Delivery</h2><p>No delivery measurements for this recording.</p></section>)}
          {id==='transcript'&&<Transcript segments={report.segments} now={now} seek={seek}
            reviewed={practice?work?.rows.map(r=>r.text):political?.turns.map(t=>t.text)} roles={practice?undefined:political?.turns.map(t=>t.role)}/>}
          {id==='language'&&<LanguageCheck report={report} now={now} seek={seek}
            reviewed={practice?work?.rows.map(r=>r.text):political?.turns.map(t=>t.text)}/>}
          {id==='star'&&<Review question={question} notes={notes} update={setNotes} items={items} title={reviewTitle}/>}
          {id==='export'&&<section className="review export">
            <h2>Export report</h2>
            <div className="pc-row"><button className="outline" onClick={()=>go('progress')}>See your progress</button>
              <button className="outline" onClick={()=>go('profile')}>Profile &amp; compare videos</button></div>
            <p>The report follows schema 1.1 and is checked by the local server before download. Both formats start with the {practice?'report card':'speech review'} and include the profile, strengths, review points, movement summaries, comparisons, timestamps, sources{practice?', the rubric version':''} and summary measurements. The report includes selected movement timestamps. The full event list and live model scores stay in this view.</p>
            <label className="pc-check"><input type="checkbox" checked={withTranscript} onChange={e=>setWithTranscript(e.target.checked)}/>Include the transcript (original and reviewed text)</label>
            <ul className="dl-notes"><li>Never included: private practice notes, how-you-felt notes, raw video or audio, face landmarks, access tokens.</li>
              <li>{practice?'Self-review checks and the practice plan are included.':'Claims keep their quoted words even without the transcript.'}</li>
              <li>Quoted passages and selected movement timestamps may identify someone even with the transcript omitted. Keep this file private.</li></ul>
            <div className="pc-row"><button className="primary" onClick={download}><Download/> Validate and download JSON</button>
              <button className="outline" onClick={pdf}><FileText/> Validate and save as PDF</button></div>
            <small>PDF uses your browser's print dialog. Sinhala text is shaped by the browser and the font is embedded in the file. Source links stay clickable.</small>
            {exportNote&&<p role="status">{exportNote}</p>}
            <small className="retention">{dirty?'You have changes that are not in a downloaded report. Closing or refreshing this tab loses them.':'Your latest changes are in the downloaded report.'}</small>
          </section>}
        </div>)}
      </>}
    </main>
    <dialog ref={help}><div className="bar"><h2>How it works</h2><button aria-label="Close" onClick={()=>help.current?.close()}><X/></button></div>
      <p>1. Choose <b>Speaking practice</b> to rehearse interview answers, or <b>Political statement</b> to review a public speech. Upload a short video, or record an answer with live cues from your camera and microphone.</p>
      <p>2. Confirm permission and analyze. The video can play while it is analyzed; the measurements run on this computer.</p>
      <p>3. Open the report card. In Standard mode, approve the cost to get AI scores, what to fix and what to keep, each with a moment to replay. For speeches, mark the speaker's turns and check claims in Fact-check.</p>
      <p>4. Track your scores in Progress and export the report as JSON or PDF before closing this tab. Measurement details shows every underlying measurement.</p>
      <small>Standard and Advanced requests require approval after transcript review. Standard sends only reviewed text. Advanced can also send one approved excerpt at a time: up to 30 seconds of sound and/or up to 12 still frames, cut on this device. Political review and Standard interview jobs expire after 30 minutes of inactivity. Delivery measurements and quiet intervals do not establish honesty, stress or mental state.</small>
    </dialog>
  </>
}
createRoot(document.getElementById('root')!).render(<Studio/>)
