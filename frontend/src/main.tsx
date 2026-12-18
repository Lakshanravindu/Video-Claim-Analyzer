import {ExpressionReview,useExpressions} from './ExpressionReview'
import {Focus,Caption} from './Focus'
import {PracticeReview} from './PracticeReview'
import {useEffect,useMemo,useRef,useState} from 'react'
import {createRoot} from 'react-dom/client'
import {AudioLines,ArrowRight,Check,CircleHelp,CloudUpload,Download,FileText,FileVideo,Landmark,Mic,RotateCcw,ShieldCheck,Video,X,LoaderCircle,Shuffle,ScanLine,Circle,CircleCheck} from 'lucide-react'
import {analyze,release,type Report,type Session} from './api'
import {loadCatalog,presetName,promptsFor,type Catalog} from './presets'
import {printReport} from './pdf'
import {Interview,defaultProfile,ProfileInputs,generate,initialWork,LANGUAGE_NAMES,type Work} from './Interview'
import {Recorder} from './Recorder'
import './style.css'
import './dashboard.css'
import {assess} from './assessment'
import {Political} from './Political'
import {FaceOverlay,type LiveFace} from './Live'
import {ReportCard} from './Coach'
import {LiveWhileAnalyzing,SpeechExtras} from './Speech'
import {Progress} from './Progress'
import {load as loadHistory,save as saveHistory,entryFrom,type Entry} from './history'
import type {Partial} from './scorecard'
import type {Scorecard} from './generated-types'
import {Transcript} from './Transcript'
import {buildReport,save,validate,type PoliticalState} from './report'

const STAGES=['Uploading locally…','Checking video and sound…','Transcribing speech on this computer…','Measuring voice and pauses…','Checking picture and face…']
const PRACTICE_MAIN=[['card','Feedback'],['mistakes','Mistakes'],['coach','Practice'],['progress','Progress']]
const SPEECH_MAIN=[['card','Analysis'],['claims','Fact check'],['transcript','Transcript'],['export','Report']]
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
  const [tab,setTab]=useState('card')

  const [withTranscript,setWithTranscript]=useState(false)
  const [dirty,setDirty]=useState(false)
  const [exportNote,setExportNote]=useState('')
  const [stage,setStage]=useState('')
  const [session,setSession]=useState<Session>()
  const [coaching,setCoaching]=useState(false)
  const [maximum,setMaximum]=useState(30)
  const [hasKey,setHasKey]=useState(false)
  const [hasVision,setHasVision]=useState(false)
  const [visual,setVisual]=useState(true)
  const [now,setNow]=useState(0)
  useEffect(()=>{return ()=>{if(session)void release(session)}},[session])
  const [checked,setChecked]=useState(false)
  const [busy,setBusy]=useState('')
  const [ready,setReady]=useState(false)
  const [drag,setDrag]=useState(false)
  const [report,setReport]=useState<Report>()
  const [political,setPolitical]=useState<PoliticalState>()

  const player=useRef<HTMLVideoElement>(null)
  const input=useRef<HTMLInputElement>(null)
  const help=useRef<HTMLDialogElement>(null)
  const controller=useRef<AbortController|null>(null)
  const [online,setOnline]=useState(false)
  const [catalog,setCatalog]=useState<Catalog>()
  const [playing,setPlaying]=useState(false)
  const [meshOn,setMeshOn]=useState(true)
  const [labelsOn,setLabelsOn]=useState(true)
  const [card,setCard]=useState<Scorecard>()
  const [picked,setPicked]=useState<number>()
  const [job,setJob]=useState('')
  const [seconds,setSeconds]=useState(1800)
  const [parts,setParts]=useState<Partial[]>([])
  const [history,setHistory]=useState<Entry[]>(()=>loadHistory())
  const [attemptId,setAttemptId]=useState('')
  const [meshStatus,setMeshStatus]=useState('')
  const [liveFace,setLiveFace]=useState<LiveFace|null>(null)
  useEffect(()=>{if(online&&!catalog)loadCatalog().then(setCatalog).catch(()=>{})},[online,catalog])

  useEffect(()=>{
    const probe=()=>fetch('/api/health').then(r=>r.json()).then(r=>{
      setSeconds(r.max_seconds||1800);setOnline(r.status==='ok'&&r.phase===8);setMaximum(r.max_cents||30);setHasVision(!!r.vision)
      setHasKey(r.astra)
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
    setPicked(undefined);setSession(undefined);setWork(undefined);setWithTranscript(false)
    setNow(0);setMeshStatus('');setPlaying(false);setLiveFace(null);setPolitical(undefined);setTab('overview');setCard(undefined);setDirty(false);setExportNote('')
    setError('');setReady(false);setChecked(false);setReport(undefined);setFile(undefined)
    if(!next)return
    if(!/\.(mp4|mov|webm)$/i.test(next.name))return setError('Choose an MP4, MOV or WebM video.')
    if(!next.size || next.size>200_000_000)return setError('Choose a non-empty video up to 200 MB.')
    setFile(next)
  }
  async function start(){
    if(!file||!checked||!ready||busy)return
    if(player.current){player.current.currentTime=0;void player.current.play().catch(()=>{})}
    const cloudOn=false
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
        if(player.current?.ended)player.current.currentTime=0
        window.scrollTo(0,0)
      }
    }catch(e){
      if(!c.signal.aborted)setError(e instanceof Error?e.message:'Analysis failed.')
    }finally{setBusy('');controller.current=null}
  }
  useEffect(()=>{if(report)setDirty(true)},[report,work,political,withTranscript,card])
  const tabs=practice?PRACTICE_MAIN:SPEECH_MAIN
  const bank=useMemo(()=>practice?promptsFor(catalog,profile)||[]:[],[practice,catalog,profile])
  // Each scored attempt is saved to this browser's progress history (scores only).
  useEffect(()=>{
    if(!report||!practice||!card||!attemptId)return
    const title=profile.role.trim()||'Interview practice'
    setHistory(saveHistory(entryFrom({id:attemptId,mode:report.mode,title,duration:report.duration_sec,card,
      wpm:report.delivery?.speech?.wpm,fillers_per_min:report.delivery?.speech?.fillers_per_min})))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  },[card,attemptId])
  useEffect(()=>{
    if(!report||!dirty)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[report,dirty])
  const seek=(t:number)=>{const el=player.current;if(!el)return;el.currentTime=t;el.scrollIntoView({block:'center'});void el.play()}
  useEffect(()=>{
    if(!practice&&!political?.confirmed)setCard(undefined)
  },[practice,political?.confirmed])
  const assessment=useMemo(()=>report?assess(report,political,work):undefined,[report,political,work])
  const built=()=>report&&buildReport({raw:report,assessment,mode,question,work,star:[],political,points:[],responses:[],quotes:[],
    includeTranscript:withTranscript,scorecard:card})
  async function pdf(){
    setExportNote('')
    try{printReport(await validate(preview),{presetName:practice?presetName(catalog,report?.profile.preset):undefined});setExportNote('Validated. Choose “Save as PDF” in the print dialog.')}
    catch(e){setExportNote(e instanceof Error?e.message:String(e))}
  }
  const preview=useMemo(built,[report,mode,assessment,question,work,political,withTranscript,card])
  function retry(next:string){
    setQuestion(next);setRecord(true);choose();window.scrollTo(0,0)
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
    if(t==='export'&&!practice){setTab('export');setTimeout(()=>document.getElementById('downloads')?.scrollIntoView(),0);return}
    if(t==='card')player.current?.pause()
    if(t==='claims'){
      player.current?.pause()
      setPicked(report?.segments.findIndex(s=>now>=s.start_sec&&now<s.end_sec))
    }
    if(practice&&t==='export'){document.getElementById('downloads')?.scrollIntoView();return}
    if(!tabs.some(([id])=>id===t))t='card'
    setTab(t);setTimeout(()=>document.getElementById('panel-'+t)?.scrollIntoView({block:'start'}),0)}
  const step=STAGES.indexOf(stage)
  const available=visual&&hasVision
  const face=available&&meshOn?liveFace:null
  const lang=report?.profile.reply_language??profile.reply_language
  const info=useExpressions(report?.delivery?.face?.movement,face,now,lang==='si'||(lang==='auto'&&report?.language_review?.language==='si'))
  return <>
    <header><nav><strong><i><AudioLines/></i>SpeakLens <em>AI</em></strong>
      <div className="tools"><span className="connection"><b className={online?'on':''}/>{online?'Local server online':'Connecting to server'}</span>
      <button onClick={()=>help.current?.showModal()}><CircleHelp/>How it works</button></div>
    </nav></header>
    <main>
      <div className="lv-heading"><div>
      <h1>{report?(practice?'Interview report':'Speech review'):'New analysis'}</h1>
      <p>{report?(practice?'Replay your answer, review specific moments and practise again.':'Play the speech to watch delivery and claim checks appear at their moments.'):'Choose a workflow, then add your video to get started.'}</p>
      </div>
      {report&&<div className="lv-actions">
        <button className="outline" disabled={coaching} onClick={()=>{choose();window.scrollTo(0,0)}}><RotateCcw/> New analysis</button>
        <button className="outline" disabled={coaching} onClick={()=>go('export')}><Download/> Export report</button>
      </div>}
      </div>
      {!report&&<div className="choices">
        {['practice','political'].map((m,i)=><button disabled={!!busy} key={m} aria-pressed={m===mode} onClick={()=>{setMode(m);setChecked(false);setRecord(false)}}>
          <i>{i?<Landmark/>:<Mic/>}</i>
          <span><strong>{i?'Political Analysis':'Interview Coach'}</strong>
          <small>{i?'Review a public speech or interview.':'Rehearse a job interview and replay what to improve.'}</small></span>
          <b>{m===mode&&<Check/>}</b>
        </button>)}
      </div>}
      <div className={report||busy?'layout lv-layout':'layout'}>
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
              if(v.duration>seconds&&Number.isFinite(v.duration))setError('Maximum length is '+seconds/60+' minutes.')
              else if(!v.videoWidth)setError('This file has no playable video.')
              else setReady(true)
            }} onError={()=>{setError('Your browser could not play this video. Try H.264 MP4.');setReady(false)}}/>
            {(report||busy)&&available&&<FaceOverlay video={player} enabled={meshOn} labels={labelsOn} movement={report?.delivery?.face?.movement} onFace={setLiveFace} onStatus={setMeshStatus}/>}{report&&<Caption {...{report,now,political}}/>}</div>
            {!report&&<div className="filename"><FileVideo/><span>{file.name}</span>{(file.size/1e6).toFixed(1)} MB</div>}</>:
          record?<Recorder onFile={choose}/>:<>
            <input hidden type="file" ref={input} accept=".mp4,.webm,.mov" onChange={e=>{choose(e.target.files?.[0]);e.target.value=''}}/>
            <button className={'drop '+(drag?'drag':'')} onClick={()=>input.current?.click()}
              onDragOver={e=>{e.preventDefault();setDrag(true)}} onDragLeave={()=>setDrag(false)}
              onDrop={e=>{e.preventDefault();setDrag(false);choose(e.dataTransfer.files[0])}}>
              <div className="art"><span/><span/><i><FileVideo/></i><b><CloudUpload/></b></div>
              <strong>Drop your video here</strong><small>MP4, MOV or WebM · Up to 200 MB · {seconds/60} min</small>
              <span className="browse">Browse files</span>
            </button></>}
          {error&&<p role="alert">{error}</p>}
          {!report&&<div className="privacy"><ShieldCheck/>{'Initial analysis stays on this device.'}</div>}
          {!report&&practice&&record&&<p>{question}</p>}
        </section>
        {report?<Focus {...{info,report,now,playing,face,political,go,card,work}}/>:<section>
          {!busy&&<><h2>Analysis settings</h2>
          {practice&&!busy&&<><label>Job description (optional)<textarea value={job} maxLength={550} placeholder="Paste the main responsibilities" onChange={e=>setJob(e.target.value)}/></label>
            {job.trim()&&<button className="outline" onClick={()=>setQuestion('For this '+profile.level+' '+(profile.role||'position')+' role, describe a time you handled this responsibility. What was the outcome? '+job.trim().split(/\n/)[0].slice(0,350))}>Ask about this role</button>}
            <button className="outline" onClick={()=>{speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(question);u.lang=/[\u0d80-\u0dff]/.test(question)?'si-LK':'en-US';speechSynthesis.speak(u)}}>Read question aloud</button></>}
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
          {hasKey&&<label><input type="checkbox" disabled={!!busy} checked={tier!=='free'} onChange={e=>setTier(e.target.checked?'advanced':'free')}/>Optional AI review · approve each text or pronunciation excerpt and cost before sending</label>}
          <label><input type="checkbox" disabled={!!busy} checked={!visual} onChange={e=>setVisual(!e.target.checked)}/>Audio-only analysis · skip picture and face measurements</label>
          {visual&&!hasVision&&<small className="details"><ScanLine/>Face measurements need the local vision model. Picture quality still runs.</small>}
          <label><input type="checkbox" disabled={!!busy} checked={checked} onChange={e=>setChecked(e.target.checked)}/>I have permission to analyze this recording.</label></>}
          {busy?<>{visual&&face&&<p><strong>{info.title}</strong> · {info.cues}</p>}{visual&&<LiveWhileAnalyzing video={player} {...{parts,now,playing}}/>}<ol className="stages" aria-label="Processing stages">{STAGES.map((s,i)=><li key={s} className={i<step?'done':i===step?'now':''}>
              {i<step?<CircleCheck/>:i===step?<LoaderCircle/>:<Circle/>}{s.replace('…','')}{i===STAGES.length-1&&!visual?' (skipped)':''}</li>)}</ol>
            <p role="status">{busy}</p><button className="again" onClick={()=>controller.current?.abort()}>Cancel</button>
            </>:
          <button className="primary" onClick={start} disabled={!ready||!checked||!online||(practice&&!question.trim())}><ScanLine/>Analyze video<ArrowRight/></button>}
        </section>}
      </div>
      {report&&<>
        <div className="focus-tools">{available&&<><label><input type="checkbox" checked={meshOn} onChange={e=>setMeshOn(e.target.checked)}/>Face dots</label>
          <label><input type="checkbox" checked={labelsOn} onChange={e=>setLabelsOn(e.target.checked)}/>Labels</label>{meshStatus}</>}</div>
        <div className="tabs" role="tablist" aria-label="Report sections">{tabs.map(([id,label])=>
          <button key={id} role="tab" id={'tab-'+id} aria-selected={tab===id} aria-controls={'panel-'+id} tabIndex={tab===id?0:-1}
            onClick={()=>id==='claims'?go(id):setTab(id)} onKeyDown={e=>{
              const list=tabs.map(x=>x[0]);const at=list.indexOf(tab)
              const next=e.key==='ArrowRight'?list[(at+1)%list.length]:e.key==='ArrowLeft'?list[(at-1+list.length)%list.length]:null
              if(next){e.preventDefault();setTab(next);document.getElementById('tab-'+next)?.focus()}}}>{label}</button>)}
        </div>
        {tabs.map(([id])=><div key={id} role="tabpanel" id={'panel-'+id} aria-labelledby={'tab-'+id} hidden={tab!==id}>
          {id==='card'&&visual&&<ExpressionReview {...{info,seek}}/>}
          {id==='card'&&practice&&preview?.profile&&<section className="review"><h2>How did I do?</h2>
            <div className="dl-tiles">{preview.profile.strengths.map((x,i)=><div key={i}><small>Keep doing</small><p>{x}</p></div>)}
            {preview.profile.review.filter(v=>v.includes('scored')||v.includes('insufficient')).slice(0,2).map((x,i)=><div key={i}><small>Try next</small><p>{x}</p></div>)}</div>
            <button className="outline" onClick={()=>go('mistakes')}>Replay and practise</button></section>}
          {id==='card'&&<ReportCard key={practice?'practice':political?.confirmed?'confirmed':'unconfirmed'} {...{report,session,maximum,card,setCard,seek,go}} busy={coaching} setBusy={setCoaching}
            turns={practice?undefined:political?.confirmed?political.turns.filter(t=>t.role==='speaker').map(t=>t.index):null}>
            {!practice&&<SpeechExtras quotes={[]} {...{political,seek,go}}/>}</ReportCard>}
          {id==='progress'&&<Progress mode={report.mode} {...{history,setHistory,go}} currentId={card?attemptId:undefined}/>}
          {id==='mistakes'&&<PracticeReview {...{report,seek,retry,question,card,file,url,session,maximum}} busy={coaching} setBusy={setCoaching}/>}
          {id==='coach'&&<button className="primary" onClick={()=>retry(question)}>Record another answer</button>}
          {id==='coach'&&work&&<Interview {...{report,session,work,setWork,retry,maximum,seek,catalog}} points={[]} busy={coaching} setBusy={setCoaching}/>}
          {id==='claims'&&session&&<Political {...{report,session,maximum,seek,picked}} busy={coaching} setBusy={setCoaching} save={setPolitical as (d:unknown)=>void}/>}
          {id==='transcript'&&<Transcript segments={report.segments} now={now} seek={seek}
            reviewed={practice?work?.rows.map(r=>r.text):political?.turns.map(t=>t.text)} roles={practice?undefined:political?.turns.map(t=>t.role)}/>}
        </div>)}
          <section id="downloads" hidden={!practice&&tab!=='export'} className="review export">
            <h2>Export report</h2>
            <p>Download your summary, coaching notes and timestamps. Quoted passages may remain even without the transcript.</p>
            <label className="pc-check"><input type="checkbox" checked={withTranscript} onChange={e=>setWithTranscript(e.target.checked)}/>Include the transcript (original and reviewed text)</label>
            <ul className="dl-notes"><li>Never included: private practice notes, how-you-felt notes, raw video or audio, face landmarks, access tokens.</li>
              <li>{practice?'Review coaching excerpts before sharing.':'Claims keep their quoted words even without the transcript.'}</li>
              <li>Quoted passages and selected movement timestamps may identify someone even with the transcript omitted. Keep this file private.</li></ul>
            <div className="pc-row"><button className="primary" onClick={download}><Download/> Validate and download JSON</button>
              <button className="outline" onClick={pdf}><FileText/> Validate and save as PDF</button></div>
            <small>PDF uses your browser's print dialog. Sinhala text is shaped by the browser and the font is embedded in the file. Source links stay clickable.</small>
            {exportNote&&<p role="status">{exportNote}</p>}
            <small className="retention">{dirty?'You have changes that are not in a downloaded report. Closing or refreshing this tab loses them.':'Your latest changes are in the downloaded report.'}</small>
          </section>
      </>}
    </main>
    <dialog ref={help}><div className="bar"><h2>How it works</h2><button aria-label="Close" onClick={()=>help.current?.close()}><X/></button></div>
      <p>Interview Coach lets you record an answer, review it and try again. Camera direction is an estimate. Check uncertain words against the audio.</p>
      <p>In Political Analysis, play the speech and select a statement to review. Confirm the speaker and choose claims before searching. Check the source and date behind each result.</p>
      <p>Face movements cannot establish emotion, intent or honesty. API reviews need separate approval.</p>
    </dialog>
  </>
}
createRoot(document.getElementById('root')!).render(<Studio/>)
