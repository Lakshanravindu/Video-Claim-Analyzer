import {useEffect,useRef,useState,type RefObject} from 'react'
import {FaceLandmarker} from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'
import {Activity,ScanFace,AudioLines,ChartNoAxesCombined,BookOpenCheck,ChevronRight,UserRound} from 'lucide-react'
import type {Report} from './api'
import {time} from './Interview'
import {evidenceAt,type Assessment} from './assessment'
import type {PoliticalState} from './report'
import {EyelidTracker,eyelidOpening,EYELIDS,CLOSED,type Eyelid} from './eyelid'
import {SIGNALS,signalScores,headDirection,gazeDirection,type SignalKey} from './faceSignals'
import './live.css'

/**
 * Live view while the recording plays. The face mesh runs in this browser on each displayed frame
 * and is never stored or sent. Every other value is read from the local analysis at the playhead.
 * Only observable signals are shown: nothing here indicates honesty, stress or emotion.
 */
export type LiveFace={faces:number;yaw:number|null;pitch:number|null;roll:number|null
  gaze:string;quality:string;shapes:Record<string,number>;points:number
  /** Share of the usual eye opening lost (0–1) and the closed state, or null while the usual opening is learned. */
  eyelid:Eyelid|null
  /** Movement scores from 0 to 1, combined as in the recording analysis. */
  signals:Partial<Record<SignalKey,number>>}
type Span={start_sec:number;end_sec:number}
type Win=Span&{value:number|null;coverage:number}

let shared:Promise<FaceLandmarker>|null=null
export function landmarker(){
  shared??=FaceLandmarker.createFromOptions({wasmLoaderPath,wasmBinaryPath},{
    baseOptions:{modelAssetPath:'/api/vision/face-model',delegate:'CPU'},runningMode:'VIDEO',numFaces:3,minFaceDetectionConfidence:.35,
    outputFacialTransformationMatrixes:true,outputFaceBlendshapes:true})
  shared.catch(()=>{shared=null})
  return shared
}

/** Head yaw in degrees from the 4x4 transformation matrix (column-major), as on the server. */
export function yawOf(data:number[]|undefined){
  if(!data||data.length<16)return null
  const r20=data[2]
  return Math.asin(Math.max(-1,Math.min(1,-r20)))*180/Math.PI
}

function faceData(result:ReturnType<FaceLandmarker['detectForVideo']>,video:HTMLVideoElement,light:CanvasRenderingContext2D|null,
  lids?:(eyes:[number,number])=>Eyelid|null):LiveFace{
  const faces=result.faceLandmarks.length
  const empty={faces,yaw:null,pitch:null,roll:null,gaze:'Unavailable',quality:faces?'Multiple faces':'No face',shapes:{},points:0,eyelid:null,signals:{}}
  if(faces!==1)return empty
  const points=result.faceLandmarks[0],xs=points.map(p=>p.x),ys=points.map(p=>p.y)
  const size=Math.max(...xs)-Math.min(...xs)
  const clipped=Math.min(...xs,...ys)<0||Math.max(...xs,...ys)>1
  const height=Math.max(...ys)-Math.min(...ys),width=video.videoWidth
  const quality=clipped?'Partly visible':size*width<65||size<.08||size*height<.01?'Small face':'Tracking'
  if(quality!=='Tracking')return {...empty,quality}
  // Downsample just the face box. Keep no pixels after measuring brightness.
  if(!light)return {...empty,quality:'Lighting unavailable'}
  try{
    light.drawImage(video,Math.min(...xs)*width,Math.min(...ys)*video.videoHeight,
      size*width,height*video.videoHeight,0,0,12,12)
    const data=light.getImageData(0,0,12,12).data
    let sum=0
    for(let i=0;i<data.length;i+=4)sum+=data[i]*.299+data[i+1]*.587+data[i+2]*.114
    if(sum/144<35)return {...empty,quality:'Low light'}
  }catch{return {...empty,quality:'Lighting unavailable'}}
  finally{light.clearRect(0,0,12,12)}
  const m=result.facialTransformationMatrixes?.[0]?.data
  const yaw=yawOf(m),pitch=m?Math.atan2(m[6],m[10])*180/Math.PI:null,roll=m?Math.atan2(m[1],m[0])*180/Math.PI:null
  const shapes:Record<string,number>={}
  for(const c of result.faceBlendshapes?.[0]?.categories||[])shapes[c.categoryName]=Math.round(c.score*100)
  const avg=(a:string,b:string)=>(shapes[a]+shapes[b])/2
  const dirs:[string,number][]=[
    ['Up',avg('eyeLookUpLeft','eyeLookUpRight')],['Down',avg('eyeLookDownLeft','eyeLookDownRight')],
    ['Speaker left',avg('eyeLookOutLeft','eyeLookInRight')],['Speaker right',avg('eyeLookOutRight','eyeLookInLeft')]]
  const [direction,strength]=dirs.sort((a,b)=>b[1]-a[1])[0]
  const eyes=eyelidOpening(points,video.videoWidth,video.videoHeight)
  const lid=eyes&&lids?lids(eyes):null
  const gaze=yaw==null||pitch==null||!Number.isFinite(strength)?'Unavailable':
    lid?.closed?'Eyes closed':
    Math.abs(yaw)>25||Math.abs(pitch)>25?'Head turned':strength>=45?direction:
    Math.abs(yaw)<=15&&Math.abs(pitch)<=15?'Near camera':'Off axis'
  return {faces,yaw,pitch,roll,gaze,quality,shapes,points:points.length,eyelid:lid,signals:signalScores(shapes)}
}

const OVAL=FaceLandmarker.FACE_LANDMARKS_FACE_OVAL
const MESH=FaceLandmarker.FACE_LANDMARKS_TESSELATION
const REGIONS={eyes:[...FaceLandmarker.FACE_LANDMARKS_LEFT_EYE,...FaceLandmarker.FACE_LANDMARKS_RIGHT_EYE],
  brows:[...FaceLandmarker.FACE_LANDMARKS_LEFT_EYEBROW,...FaceLandmarker.FACE_LANDMARKS_RIGHT_EYEBROW],
  lips:FaceLandmarker.FACE_LANDMARKS_LIPS}
const BLUE='rgba(83,120,255,.9)',ACTIVE='#f59e0b',OPEN='#22c55e',AXIS='#22d3ee'
/** Iris centre and one rim point per eye, present in the 478-point mesh. */
const IRISES=[[473,474],[468,469]] as const
type Px=(p:{x:number;y:number})=>readonly [number,number]

function arrow(g:CanvasRenderingContext2D,x:number,y:number,dx:number,dy:number,color:string,width:number){
  const len=Math.hypot(dx,dy)
  g.strokeStyle=g.fillStyle=color;g.lineWidth=width
  if(len<3){g.beginPath();g.arc(x,y,width+1,0,Math.PI*2);g.fill();return}
  const ux=dx/len,uy=dy/len,head=Math.min(8,len*.45)
  g.beginPath();g.moveTo(x,y);g.lineTo(x+dx,y+dy);g.stroke()
  g.beginPath();g.moveTo(x+dx,y+dy)
  g.lineTo(x+dx-ux*head-uy*head*.55,y+dy-uy*head+ux*head*.55);g.lineTo(x+dx-ux*head+uy*head*.55,y+dy-uy*head-ux*head*.55)
  g.closePath();g.fill()
}

/** The landmark geometry behind the eyelid rule, the head axis and the gaze estimate. */
function drawGeometry(g:CanvasRenderingContext2D,points:{x:number;y:number}[],px:Px,reading:LiveFace,
  head:{dx:number;dy:number}|null,gaze:{dx:number;dy:number}|null,faceHeight:number){
  const lid=reading.eyelid,color=lid==null?'rgba(255,255,255,.9)':lid.closed?ACTIVE:OPEN
  const seg=(a:number,b:number)=>{const p=px(points[a]),q=px(points[b]);g.moveTo(p[0],p[1]);g.lineTo(q[0],q[1])}
  let eyeWidth=0
  for(const [inner,outer,up1,up2,low1,low2] of EYELIDS){
    g.strokeStyle=color;g.lineWidth=1;g.setLineDash([3,2]);g.beginPath();seg(inner,outer);g.stroke();g.setLineDash([])
    g.lineWidth=1.8;g.beginPath();seg(up1,low1);seg(up2,low2);g.stroke()
    g.fillStyle=color
    for(const k of [inner,outer,up1,up2,low1,low2]){const [x,y]=px(points[k]);g.beginPath();g.arc(x,y,1.8,0,Math.PI*2);g.fill()}
    const a=px(points[inner]),b=px(points[outer]);eyeWidth=Math.max(eyeWidth,Math.hypot(a[0]-b[0],a[1]-b[1]))
  }
  // The gaze arrow is hidden while the eyes are closed, as is the gaze reading.
  if(points.length>=478&&!lid?.closed)for(const [centre,rim] of IRISES){
    const [x,y]=px(points[centre]),[rx,ry]=px(points[rim])
    g.strokeStyle='rgba(255,255,255,.85)';g.lineWidth=1;g.beginPath();g.arc(x,y,Math.max(2,Math.hypot(x-rx,y-ry)),0,Math.PI*2);g.stroke()
    if(gaze)arrow(g,x,y,gaze.dx*eyeWidth*2.2,gaze.dy*eyeWidth*2.2,'#fde047',1.4)
  }
  if(head){const [x,y]=px(points[1]);arrow(g,x,y,head.dx*faceHeight*.7,head.dy*faceHeight*.7,AXIS,2.2)}
}

/** Card beside the face with the live readings and this recording's thresholds. */
function drawCard(g:CanvasRenderingContext2D,face:{x0:number;x1:number;y0:number},view:{width:number;height:number},n:number,
  reading:LiveFace,head:{dx:number;dy:number}|null,thresholds:Record<string,number>){
  const scale=Math.max(.72,Math.min(1,view.width/820)),W=236,row=15,H=12+row*(4+SIGNALS.length)+4
  let x=face.x1+8
  if(x+W*scale>view.width)x=face.x0-8-W*scale
  x=Math.max(0,Math.min(view.width-W*scale,x))
  const y=Math.max(0,Math.min(view.height-H*scale,face.y0))
  g.save();g.translate(x,y);g.scale(scale,scale)
  g.fillStyle='rgba(15,23,42,.82)';g.beginPath();g.roundRect(0,0,W,H,8);g.fill()
  g.fillStyle='#335be7';g.beginPath();g.roundRect(0,0,W,22,[8,8,0,0]);g.fill()
  g.fillStyle='#fff';g.font='600 12px system-ui, sans-serif';g.fillText(`Face ${n} · live measurements`,8,15)
  let line=22+row
  const text=(label:string,value:string,color='#fff')=>{
    g.font='11px system-ui, sans-serif';g.fillStyle='#cbd5e1';g.fillText(label,8,line)
    g.fillStyle=color;g.font='600 11px system-ui, sans-serif';g.fillText(value,72,line);line+=row
  }
  // Directions come from the drawn axis so the words and the arrow agree. Left and right are the speaker's.
  const angle=(deg:number|null,v:number|null|undefined,a:string,b:string)=>{
    if(deg==null)return '—'
    const d=Math.round(Math.abs(deg))
    return d&&v?`${d}° ${v>0?a:b}`:`${d}°`
  }
  text('Head',reading.yaw==null?'—':'turn '+angle(reading.yaw,head?.dx,'their left','their right')+
    (reading.pitch==null?'':' · '+angle(reading.pitch,head&&-head.dy,'up','down')),AXIS)
  text('Gaze',reading.gaze,reading.gaze==='Eyes closed'?ACTIVE:'#fde047')
  for(const [key,label] of SIGNALS){
    const lid=key==='eye_closure'
    const value=lid?reading.eyelid?.closure??null:reading.signals[key]??null
    const limit=lid?CLOSED:thresholds[key]
    const on=lid?!!reading.eyelid?.closed:value!=null&&limit!=null&&value>=limit
    g.font='11px system-ui, sans-serif';g.fillStyle=on?ACTIVE:'#cbd5e1';g.fillText(label,8,line)
    const bx=108,bw=82,by=line-8
    g.fillStyle='rgba(255,255,255,.14)';g.fillRect(bx,by,bw,8)
    if(value!=null){g.fillStyle=on?ACTIVE:'#8ea6ff';g.fillRect(bx,by,bw*Math.min(1,value),8)}
    if(limit!=null){g.fillStyle='#fff';g.fillRect(bx+bw*Math.min(1,limit)-1,by-2,2,12)}
    g.fillStyle=on?ACTIVE:'#fff';g.font='600 11px system-ui, sans-serif'
    g.fillText(value==null?(lid?'learning':'—'):value.toFixed(2),bx+bw+6,line)
    line+=row
  }
  g.fillStyle='#94a3b8';g.font='10px system-ui, sans-serif'
  g.fillText('0–1 scale · white tick: this recording\'s threshold',8,line-2)
  g.restore()
}

/** Canvas over the video that draws the detected face mesh for the frame on screen. */
export function FaceOverlay({video,enabled,labels,movement,onFace,onStatus}:{video:RefObject<HTMLVideoElement|null>;enabled:boolean
  /** Draw the measurement geometry and a card of live readings beside a single face. */
  labels:boolean;movement?:Movement
  onFace:(f:LiveFace|null)=>void;onStatus:(s:string)=>void}){
  const canvas=useRef<HTMLCanvasElement>(null)
  // Read on each frame, so changing them does not reset the eyelid tracker.
  const options=useRef({labels,thresholds:{} as Record<string,number>}),redraw=useRef(()=>{})
  useEffect(()=>{
    options.current={labels,thresholds:Object.fromEntries(Object.entries(movement?.signals||{}).map(([k,s])=>[k,s.threshold]))}
    redraw.current()
  },[labels,movement])
  useEffect(()=>{
    const c=canvas.current
    onFace(null);onStatus('')
    if(!enabled||!c){if(c)c.getContext('2d')?.clearRect(0,0,c.width,c.height);return}
    let stop=false,frame=0,last=-1,lastRun=0,lastReport=-Infinity,model:FaceLandmarker|undefined,interval=50
    onStatus('Loading the face model in this browser…')
    landmarker().then(m=>{if(!stop){model=m;onStatus('')}}).catch(()=>!stop&&onStatus('Face mesh unavailable. Run backend/setup_vision.py and restart the server.'))
    const sample=document.createElement('canvas')
    sample.width=sample.height=12
    const light=sample.getContext('2d',{willReadFrequently:true})
    let lastGaze=""
    let multiAt=-Infinity
    const eyelids=new EyelidTracker()
    const invalidate=()=>{last=-1;lastReport=-Infinity;multiAt=-Infinity;eyelids.release()}
    redraw.current=()=>{last=-1;lastReport=-Infinity}
    const v0=video.current
    const resize=new ResizeObserver(invalidate)
    if(v0){resize.observe(v0);v0.addEventListener('seeking',invalidate)}
    const draw=()=>{
      if(stop)return
      frame=requestAnimationFrame(draw)
      const v=video.current
      if(!model||!v||v.readyState<2||!v.videoWidth)return
      const now=performance.now()
      // Detect once per displayed frame, backing off when inference takes longer.
      if(v.currentTime===last||now-lastRun<interval)return
      last=v.currentTime;lastRun=now
      const box=v.getBoundingClientRect(),ratio=window.devicePixelRatio||1
      if(c.width!==Math.round(box.width*ratio)||c.height!==Math.round(box.height*ratio)){c.width=Math.round(box.width*ratio);c.height=Math.round(box.height*ratio)}
      const g=c.getContext('2d')!
      g.setTransform(ratio,0,0,ratio,0,0)
      g.clearRect(0,0,box.width,box.height)
      // object-fit: contain letterboxes the picture inside the element.
      const scale=Math.min(box.width/v.videoWidth,box.height/v.videoHeight)
      const w=v.videoWidth*scale,h=v.videoHeight*scale,ox=(box.width-w)/2,oy=(box.height-h)/2
      let result
      try{result=model.detectForVideo(v,now)}catch{
        onFace(null);onStatus('Tracking interrupted. Toggle tracking to retry.');model=undefined;shared=null;return
      }
      interval=Math.min(200,Math.max(50,(performance.now()-now)*2))
      const faces=result.faceLandmarks
      if(faces.length>1)multiAt=v.currentTime
      const t=v.currentTime
      const rechecking=faces.length===1&&t-multiAt<=1
      // Eye openings are only learned from a single, usable face.
      const reading=faceData(result,v,light,rechecking?undefined:eyes=>eyelids.update(t,eyes))
      const {labels:labelled,thresholds}=options.current
      // Measurements are labelled only when the readings are: one usable face, not just after a group.
      const measured=labelled&&faces.length===1&&!rechecking&&reading.points>0
      const head=measured?headDirection(result.facialTransformationMatrixes?.[0]?.data):null
      const gaze=measured&&reading.gaze!=='Head turned'&&reading.gaze!=='Unavailable'?gazeDirection(reading.shapes):null
      const active=new Set<string>(measured?SIGNALS.flatMap(([key,,,region])=>{
        const on=key==='eye_closure'?!!reading.eyelid?.closed:(reading.signals[key]??0)>=(thresholds[key]??Infinity)
        return on?[region]:[]
      }):[])
      faces.forEach((points,i)=>{
        const px=(p:{x:number;y:number})=>[ox+p.x*w,oy+p.y*h] as const
        const lines=(set:{start:number;end:number}[],style:string,width:number)=>{
          g.strokeStyle=style;g.lineWidth=width;g.beginPath()
          for(const {start,end} of set){const a=px(points[start]),b=px(points[end]);g.moveTo(a[0],a[1]);g.lineTo(b[0],b[1])}
          g.stroke()
        }
        lines(MESH,'rgba(255,255,255,.22)',.6)
        for(const [region,set] of Object.entries(REGIONS))lines(set,active.has(region)?ACTIVE:BLUE,active.has(region)?2:1.2)
        lines(OVAL,'rgba(83,120,255,.95)',1.6)
        g.fillStyle='rgba(255,255,255,.75)'
        for(let k=0;k<points.length;k+=6){const [x,y]=px(points[k]);g.fillRect(x-.8,y-.8,1.6,1.6)}
        // Corner brackets around the face, as in a viewfinder.
        const xs=points.map(p=>ox+p.x*w),ys=points.map(p=>oy+p.y*h)
        const x0=Math.min(...xs)-12,x1=Math.max(...xs)+12,y0=Math.min(...ys)-16,y1=Math.max(...ys)+12,k=Math.min(22,(x1-x0)/4)
        g.strokeStyle='#335be7';g.lineWidth=2.5;g.beginPath()
        for(const [x,y,dx,dy] of [[x0,y0,1,1],[x1,y0,-1,1],[x0,y1,1,-1],[x1,y1,-1,-1]] as const){g.moveTo(x+dx*k,y);g.lineTo(x,y);g.lineTo(x,y+dy*k)}
        g.stroke()
        if(measured){
          drawGeometry(g,points,px,reading,head,gaze,y1-y0)
          drawCard(g,{x0,x1,y0},box,i+1,reading,head,thresholds)
          return
        }
        const yaw=rechecking?null:reading.yaw
        const tag=`Face ${i+1}${yaw==null?'':' · head turn '+Math.round(Math.abs(yaw))+'°'}`
        g.font='600 12px system-ui, sans-serif'
        const tw=g.measureText(tag).width+14,tx=Math.max(0,Math.min(box.width-tw,x1+6)),ty=Math.max(0,y0)
        g.fillStyle='#335be7';g.beginPath();g.roundRect(tx,ty,tw,22,6);g.fill()
        g.fillStyle='#fff';g.fillText(tag,tx+7,ty+15)
      })
      // Keep brief eyelid and gaze changes in sync with the on-video measurement label.
      if(now-lastReport>=160||v.paused||reading.gaze!==lastGaze||rechecking){
        lastGaze=rechecking?"":reading.gaze
        lastReport=now
        onFace(rechecking?
          {...reading,points:0,quality:'Rechecking',shapes:{},yaw:null,pitch:null,roll:null,gaze:'Unavailable',eyelid:null,signals:{}}:reading)
      }
    }
    frame=requestAnimationFrame(draw)
    return ()=>{stop=true;resize.disconnect();v0?.removeEventListener('seeking',invalidate);cancelAnimationFrame(frame);c.getContext('2d')?.clearRect(0,0,c.width,c.height)}
  },[enabled,video,onFace,onStatus])
  return <canvas ref={canvas} className="lv-overlay" aria-hidden="true"/>
}

const within=(t:number,s:Span,pad=0)=>t>=s.start_sec-pad&&t<=s.end_sec+pad
const at=(rows:Win[]|undefined,t:number)=>{
  if(!rows?.length)return undefined
  return rows.reduce((best,r)=>Math.abs((r.start_sec+r.end_sec)/2-t)<Math.abs((best.start_sec+best.end_sec)/2-t)?r:best)
}
const fmt=(v:number|null|undefined,d=0)=>v==null?'—':Number(v).toLocaleString(undefined,{maximumFractionDigits:d})
const median=(values:number[])=>{const s=[...values].sort((a,b)=>a-b);return s.length?(s[(s.length-1)>>1]+s[s.length>>1])/2:null}

type Context={report:Report;now:number;political?:PoliticalState}
function speechAt({report,now,political}:Context){
  const seg=report.segments.findIndex(s=>now>=s.start_sec&&now<s.end_sec)
  const role=political?.confirmed?political.turns[seg]?.role:null
  const pause=report.delivery?.speech?.pauses?.items?.find((p:Span)=>within(now,p))
  const label=pause?'Pause':seg<0?'No timed speech':role==='question'?'Interviewer speaking':
    role==='quotation'?'Quoted speech':role==='omit'?'Excluded':role==='speaker'?'Speaker talking':'Speech detected'
  return {seg,pause,label}
}
function mouth(face:LiveFace){
  const s=face.shapes
  if(!Object.keys(s).length)return '—'
  if(s.mouthPressLeft+s.mouthPressRight>80)return 'Lips pressed'
  if(s.mouthPucker>40)return 'Lips rounded'
  if(s.mouthSmileLeft+s.mouthSmileRight>90)return 'Corners raised'
  return s.jawOpen>=12?'Jaw open':'Jaw near rest'
}

export function LivePanel({report,now,playing,face,tracking,political,go,assessment}:Context&{
  playing:boolean;face:LiveFace|null;tracking:string;go:(id:string)=>void;assessment:Assessment}){
  const {label,seg}=speechAt({report,now,political})
  const d=report.delivery
  const pace=at(d?.windows.pace_wpm,now)
  const typical=median((d?.windows.pace_wpm||[]).flatMap(r=>r.value!=null&&r.coverage>=.5?[r.value]:[]))
  const trend=!d?.change_notes.pace_wpm?.startsWith('Needs')&&pace?.value!=null&&pace.coverage>=.5&&typical!=null&&report.duration_sec>=35?
    (pace.value>typical+25?'Faster pace':pace.value<typical-25?'Slower pace':'Usual pace'):''
  const markers=d?.changes||[],current=markers.filter(c=>within(now,c))
  const practice=report.mode==='practice'
  const evidence=evidenceAt(political,now)
  const scope=assessment.kind==='timing'?(assessment.scope==='Whole clip'?'Timing only · whole clip':'Timing only'):assessment.kind==='coaching'?'Practice rubric':'Speaking rubric'
  const title=face?.quality==='Tracking'?'1 face':face?.quality||tracking
  const details=face?.points?face.gaze+' · '+mouth(face):face?.faces&&face.faces>1?'Individual readings paused':''
  const changes=current.length?current[0].label+' '+current[0].direction:
    markers.length?markers.length+' markers to review':
    !d||!Object.values(d.windows).some(rows=>rows.filter(r=>r.coverage>=.5&&r.value!=null).length>=5)?'Limited data':
    Object.keys(d.windows).every(key=>d.change_notes[key]?.startsWith('Needs'))?'Limited data':'No marked changes'
  return <section className="lv" aria-label="Playback summary">
    <div className="lv-title"><h2><Activity/> Live analysis</h2>
      <span className={'lv-state '+(playing?'play':'')}>{playing?'Playing':now>=report.duration_sec-.1?'Ended':'Paused'}</span></div>
    <button onClick={()=>go('face')}><ScanFace/><span>Face tracking</span><strong>{title}</strong>
      {details&&<small>{details}</small>}</button>
    <button className="qa-score" onClick={()=>go('speaking')}><AudioLines/><span>Professional delivery</span>
      <strong>{assessment.score==null?'—':assessment.score+' / 100'}</strong>
      <small>{assessment.score==null?'Insufficient data':assessment.label+' · '+scope}</small></button>
    <button onClick={()=>go('delivery')}><ChartNoAxesCombined/><span>Changes</span><strong>{current.length?'Now · '+current.length:changes}</strong>
      {current.length>0?<small>{changes}</small>:!practice&&<small>{label}</small>}</button>
    {practice?<button onClick={()=>go('voice')}><UserRound/><span>Speech</span><strong>{label}</strong>
      {trend&&seg>=0&&<small>{trend} for this clip</small>}</button>:
      <button className="qa-evidence" onClick={()=>go(evidence.all.length?'overview':'claims')}><BookOpenCheck/><span>Evidence</span>
        <strong data-verdict={evidence.status}>{evidence.label}</strong><small>{evidence.detail}</small></button>}
  </section>
}

type Signal={label:string;median:number;peak:number;threshold:number;count:number;active_sec:number;speech:number|null;gap:number|null}
type MovementEvent=Span&{label:string;metric:string;peak_sec:number;peak:number}
export type Movement={sample_fps:number;sampled:number;valid:number;signals:Record<string,Signal>;events:MovementEvent[]}
const angle=(x?:number|null)=>x==null?'—':fmt(x)+'°'
export function FaceDetails({face,tracking,meshOn,setMeshOn,labelsOn,setLabelsOn,available,status,movement,seek}:{
  face:LiveFace|null;tracking:string;meshOn:boolean;setMeshOn:(v:boolean)=>void;labelsOn:boolean;setLabelsOn:(v:boolean)=>void;available:boolean
  status:string;movement?:Movement;seek:(t:number)=>void}){
  const [filter,setFilter]=useState('')
  const shapes=Object.entries(face?.shapes||{})
  const events=movement?.events.filter(e=>!filter||e.metric===filter)||[]
  return <>
    <div className="bar"><h2>Live face analysis</h2>
      {available&&<div className="lv-toggles"><label className="pc-check"><input type="checkbox" checked={meshOn} onChange={e=>setMeshOn(e.target.checked)}/>Track and draw face mesh</label>
        <label className="pc-check"><input type="checkbox" checked={labelsOn} disabled={!meshOn} onChange={e=>setLabelsOn(e.target.checked)}/>Label measurements on the video</label></div>}</div>
    <small>{status||face?.quality||tracking} · Mesh and live scores stay in this browser. Looking near the lens is an estimate. Eyes count as closed when they lose 40% of this speaker's usual opening, as in the recording analysis.</small>
    {available&&meshOn&&labelsOn&&<small className="lv-legend">On the video: <b className="lv-key open"/>the six eyelid points and the two lid gaps measured against the eye width
      (amber when closed), <b className="lv-key axis"/>the direction the head points, <b className="lv-key gaze"/>an estimate of where the eyes look,
      and <b className="lv-key active"/>brow or lip outlines whose score passes this recording's threshold. Movement scores come from the face model, not from distances.</small>}
    {!!face?.points&&<div className="dl-tiles">
      <div><small>Gaze estimate</small><strong>{face.gaze}</strong></div>
      <div><small>Turn / pitch / tilt</small><strong>{[face.yaw,face.pitch,face.roll].map(angle).join(' / ')}</strong></div>
      <div><small>Mouth</small><strong>{mouth(face)}</strong></div>
      <div><small>Eyelids</small><strong>{face.eyelid==null?'Learning':face.eyelid.closed?'Closed':'Open'}</strong>
        <small>{face.eyelid==null?'Needs a few seconds of this face':Math.round(face.eyelid.closure*100)+'% of usual opening lost'}</small></div>
    </div>}
    {!!shapes.length&&<details><summary>All {shapes.length} live model scores</summary>
      <div className="lv-scores">{shapes.map(([k,v])=><div key={k}><span>{k.replace(/([A-Z])/g,' $1').replace('_','')}</span><meter value={v} max={100}/>{v}</div>)}</div>
      <small>Relative intensity from 0 to 100. These scores describe movement, not muscle strength or emotion.</small></details>}
    <h3>Facial movements across the recording</h3>
    {movement&&Object.keys(movement.signals).length?<><p>{movement.valid} usable samples out of {movement.sampled} at {movement.sample_fps} fps.
      Scores range from 0 to 1. Speech and gap columns show mean intensity during recognized words and between speech spans. A dash means there is too little timed data.</p>
      <div className="lv-table"><table className="dl-table"><thead><tr>{['Movement','Median','Peak','Speech','Gap','Threshold','Intervals','Time'].map(x=><th key={x}>{x}</th>)}</tr></thead>
        <tbody>{Object.entries(movement.signals).map(([k,s])=><tr key={k}><td>{s.label}</td>
          {[s.median,s.peak,s.speech,s.gap,s.threshold].map((v,i)=><td key={i}>{fmt(v,3)}</td>)}<td>{s.count}</td><td>{fmt(s.active_sec,2)} s</td></tr>)}</tbody>
      </table></div>
      <small>Intervals start at the provisional threshold and end when intensity drops by 0.10 below it or tracking breaks. Eyelid closure compares the eyelid landmarks with this speaker's usual eye opening, so a single frame counts and blinks appear. Its median, peak and threshold show the share of the usual opening that was lost. Other movements need at least 0.15 s. One- or two-frame landmark jumps are skipped. Partial closures can be counted, so replay before counting blinks.</small>
      <details><summary>Replay movement intervals · {movement.events.length}</summary>
        <select aria-label="Filter movements" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">All movements</option>
          {Object.entries(movement.signals).map(([k,s])=><option value={k} key={k}>{s.label}</option>)}</select>
        <div className="lv-events">{events.map((e,i)=><button key={i} onClick={()=>seek(e.start_sec)}>
          <ChevronRight/>{e.label} · {fmt(e.start_sec,2)}–{fmt(e.end_sec,2)} s · peak {fmt(e.peak,2)} at {fmt(e.peak_sec,2)} s</button>)}
          {!events.length&&<small>No intervals for this selection.</small>}</div></details></>:<p>Not enough usable single-face footage for movement analysis.</p>}
  </>
}

export function PlaybackDetails({report,now,political,reviewed,seek}:Context&{reviewed:string[];seek:(t:number)=>void}){
  const d=report.delivery
  const {seg,label}=speechAt({report,now,political})
  const b=d?.body,bin=Math.floor(now/(d?.series.step_sec||.5))
  const active=(items?:Span[])=>items?.some(x=>within(now,x))
  const filler=d?.speech?.fillers?.find((s:Span)=>within(now,s,.3))
  const repeat=d?.speech?.repetitions?.find((s:Span)=>within(now,s,.3))
  const pace=at(d?.windows.pace_wpm,now)
  const turn=political?.confirmed?political.turns[seg]:null
  const movement:Movement|undefined=d?.face?.movement
  const simultaneous=movement?.events.filter(e=>within(now,e))||[]
  const changes=d?.changes.filter(e=>within(now,e))||[]
  return <>
    <h3>{time(now)} · {label}</h3>
    {seg>=0&&<p>{reviewed[seg]}</p>}
    {turn?.role==='question'&&<small>Possible listening interval for the respondent. The interviewer turn was marked manually. The visible face has no verified speaker identity.</small>}
    <div className="dl-tiles">
      <div><small>Pace · nearest window</small><strong>{pace&&pace.coverage>=.5?fmt(pace.value):'—'} wpm</strong></div>
      <div><small>Pitch</small><strong>{fmt(d?.series.pitch_hz?.[bin])} Hz</strong></div>
      <div><small>Level</small><strong>{fmt(d?.series.level_db?.[bin],1)} dBFS</strong></div>
      <div><small>Filler or repeat</small><strong>{filler?.text||repeat?.text||'—'}</strong></div>
      <div><small>Movement now</small><strong>{[active(d?.face?.nod_spans)&&'Nod',active(b?.gesture_spans)&&'Gesture',active(b?.posture_spans)&&'Posture shift'].filter(Boolean).join(' · ')||'—'}</strong></div>
    </div>
    {!!simultaneous.length&&<small>Facial movement now · {simultaneous.map(e=>e.label).join(' · ')}</small>}
    {!!changes.length&&<small>Changes now · {changes.map(e=>e.label+' '+e.direction).join(' · ')}</small>}
    <div className="lv-lanes">
      {([
        ['Face',movement?.events],['Nods',d?.face?.nod_spans],['Pauses',d?.speech?.pauses?.items],
        ['Gestures',b?.gesture_spans],['Posture',b?.posture_spans],['Changes',d?.changes]
      ] as [string,(Span&{label?:string})[]|undefined][]).map(([name,items])=>!!items?.length&&
        <div className="lv-lane" key={name}><span>{name}</span><div>
          {items.map((item,i)=>{
            const title=(item.label||name)+' · '+fmt(item.start_sec,2)+'–'+fmt(item.end_sec,2)+' s'
            return <button key={i} aria-label={title} title={title} onClick={()=>seek(item.start_sec)}
              style={{left:item.start_sec/report.duration_sec*100+'%',width:(item.end_sec-item.start_sec)/report.duration_sec*100+'%'}}/>
          })}
          <span style={{left:now/report.duration_sec*100+'%'}}/>
        </div></div>)}
    </div>
    {political?.confirmed&&<details><summary>Speaker and interviewer turns</summary><div className="lv-events">
      {political.turns.filter(t=>['question','speaker'].includes(t.role)).map(t=><button key={t.index} onClick={()=>seek(t.start_sec)}>{time(t.start_sec)} · {t.role==='question'?'Interviewer':'Speaker'} · {t.text}</button>)}
    </div></details>}
  </>
}
