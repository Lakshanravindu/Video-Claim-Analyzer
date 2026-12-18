import {useEffect,useRef,useState} from 'react'
import {Video,Square} from 'lucide-react'
import {useLiveCues,CueOverlay,CueStrip} from './LiveCues'
import {cameraError,permissionState,NO_PROMPT,PROMPT_WAIT_MS} from './camera'
import './cues.css'

export function Recorder({onFile}:{onFile:(file:File)=>void}){
  const preview=useRef<HTMLVideoElement>(null)
  const recorder=useRef<MediaRecorder|null>(null)
  const [error,setError]=useState('')
  const [seconds,setSeconds]=useState(0)
  const [status,setStatus]=useState('idle')
  const [prep,setPrep]=useState(0)
  const [stream,setStream]=useState<MediaStream|null>(null)
  const [cuesOn,setCuesOn]=useState(true)
  const [hint,setHint]=useState('')
  // Each request gets a number; a cancelled or replaced request is ignored when it finally answers.
  const attempt=useRef(0)
  const cues=useLiveCues(preview,status==='recording'?stream:null,cuesOn)
  useEffect(()=>{
    if(prep<=0)return
    const id=setTimeout(()=>setPrep(n=>n-1),1000)
    return ()=>clearTimeout(id)
  },[prep])
  const running=useRef(true)
  useEffect(()=>()=>{running.current=false;recorder.current?.stream.getTracks().forEach(t=>t.stop())},[])
  useEffect(()=>{
    if(status!=='recording') return
    const start=Date.now()
    const timer=setInterval(()=>{
      const elapsed=Math.floor((Date.now()-start)/1000)
      setSeconds(elapsed)
      if(elapsed>=1800 && recorder.current?.state==='recording') recorder.current.stop()
    },250)
    return ()=>clearInterval(timer)
  },[status])
  async function start(){
    setPrep(0);setSeconds(0);setError('');setHint('')
    if(!navigator.mediaDevices?.getUserMedia||typeof MediaRecorder==='undefined'){setError(cameraError('unsupported'));return}
    // A blocked site gets no prompt at all, so say how to unblock it instead of waiting.
    if(await permissionState()==='denied'){setError(cameraError('NotAllowedError'));return}
    const id=++attempt.current
    setStatus('waiting')
    const slow=setTimeout(()=>{if(attempt.current===id)setHint(NO_PROMPT)},PROMPT_WAIT_MS)
    let stream:MediaStream|undefined
    try{
      stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280}},audio:true})
      clearTimeout(slow)
      if(attempt.current!==id||!preview.current){stream.getTracks().forEach(t=>t.stop());return}
      setHint('')
      preview.current.srcObject=stream
      const mimeType=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/webm;codecs=vp8,opus','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t))
      const rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2200000})
      recorder.current=rec
      const parts:Blob[]=[]
      rec.ondataavailable=e=>{if(e.data.size) parts.push(e.data)}
      rec.onstop=()=>{
        rec.stream.getTracks().forEach(t=>t.stop());setStream(null)
        if(!running.current)return
        setStatus('idle')
        const type=parts[0]?.type || rec.mimeType
        onFile(new File(parts,'Answer.'+(type.includes('mp4')?'mp4':'webm'),{type}))
      }
      rec.start();setStream(stream);setStatus('recording')
    }catch(e){
      clearTimeout(slow)
      stream?.getTracks().forEach(t=>t.stop())
      if(attempt.current!==id)return
      setStatus('idle');setHint('');setError(cameraError((e as {name?:string})?.name))
    }
  }
  function cancel(){attempt.current++;setStatus('idle');setHint('')}
  return <div className="capture">
    <div className="cue-stage" hidden={status!=='recording'}>
      <video ref={preview} autoPlay playsInline muted/>
      {cuesOn&&<CueOverlay stats={cues}/>}
    </div>
    {status==='recording'&&cuesOn&&<CueStrip stats={cues}/>}
    {status==='recording'?<button onClick={()=>recorder.current?.stop()}><Square size={15}/>Stop · {seconds}s</button>:
      <button disabled={status==='waiting'} onClick={start}><Video size={18}/>{status==='waiting'?'Waiting for permission…':'Start recording'}</button>}
    {status==='waiting'&&<button onClick={cancel}>Cancel</button>}
    {hint&&<p className="cam-hint" role="status">{hint}</p>}
    {status==='idle'&&<button onClick={()=>setPrep(prep?0:30)}>{prep?'Stop prep timer · '+prep+'s':'30s prep timer'}</button>}
    <label className="cue-toggle"><input type="checkbox" checked={cuesOn} onChange={e=>setCuesOn(e.target.checked)}/>Live cues while recording</label>
    <small role={error?'alert':undefined}>{error||(cuesOn?'Camera and microphone · Up to 30 minutes · Cues are worked out in this browser, nothing is sent':'Camera and microphone · Up to 30 minutes')}</small>
  </div>
}
