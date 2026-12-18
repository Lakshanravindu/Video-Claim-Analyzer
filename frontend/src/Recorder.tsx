import {useEffect,useRef,useState} from 'react'
import {Video,Square} from 'lucide-react'

export function Recorder({onFile}:{onFile:(file:File)=>void}){
  const preview=useRef<HTMLVideoElement>(null)
  const recorder=useRef<MediaRecorder|null>(null)
  const [error,setError]=useState('')
  const [seconds,setSeconds]=useState(0)
  const [status,setStatus]=useState('idle')
  const [prep,setPrep]=useState(0)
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
      if(elapsed>=300 && recorder.current?.state==='recording') recorder.current.stop()
    },250)
    return ()=>clearInterval(timer)
  },[status])
  async function start(){
    setPrep(0);setSeconds(0)
    setError('');setStatus('waiting')
    let stream:MediaStream|undefined
    try{
      stream=await navigator.mediaDevices.getUserMedia({video:{width:{ideal:1280}},audio:true})
      if(!preview.current){stream.getTracks().forEach(t=>t.stop());return}
      preview.current.srcObject=stream
      const mimeType=['video/mp4;codecs=avc1.42E01E,mp4a.40.2','video/webm;codecs=vp8,opus','video/mp4'].find(t=>MediaRecorder.isTypeSupported(t))
      const rec=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:2200000})
      recorder.current=rec
      const parts:Blob[]=[]
      rec.ondataavailable=e=>{if(e.data.size) parts.push(e.data)}
      rec.onstop=()=>{
        rec.stream.getTracks().forEach(t=>t.stop())
        if(!running.current)return
        setStatus('idle')
        const type=parts[0]?.type || rec.mimeType
        onFile(new File(parts,'Answer.'+(type.includes('mp4')?'mp4':'webm'),{type}))
      }
      rec.start();setStatus('recording')
    }catch{
      stream?.getTracks().forEach(t=>t.stop())
      setStatus('idle');setError('Camera unavailable. Check camera and microphone permissions or upload a file.')
    }
  }
  return <div className="capture">
    <video hidden={status!=='recording'} ref={preview} autoPlay playsInline muted/>
    {status==='recording'?<button onClick={()=>recorder.current?.stop()}><Square size={15}/>Stop · {seconds}s</button>:
      <button disabled={status==='waiting'} onClick={start}><Video size={18}/>{status==='waiting'?'Waiting for permission…':'Start recording'}</button>}
    {status==='idle'&&<button onClick={()=>setPrep(prep?0:30)}>{prep?'Stop prep timer · '+prep+'s':'30s prep timer'}</button>}
    <small>{error||'Camera and microphone · Up to 5 minutes'}</small>
  </div>
}
