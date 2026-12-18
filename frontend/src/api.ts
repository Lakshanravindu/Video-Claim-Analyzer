import type {Delivery} from './Delivery'
export interface Profile {
  role:string; level:string; language:string; reply_language:string; kind:string; preset:string; target:string
}
export interface Segment {
  text:string; start_sec:number; end_sec:number
  words?:{text:string;start_sec:number;end_sec:number;probability?:number;language?:string}[]
}
export interface Session {url:string; headers:{Authorization:string}}
export async function release(session:Session){
  await fetch(session.url,{method:'DELETE',headers:session.headers,keepalive:true}).catch(()=>{})
}
export async function submit(session:Session,path:string,body:unknown){
  const response=await fetch(session.url+'/'+path,{method:'POST',headers:{...session.headers,'Content-Type':'application/json'},body:JSON.stringify(body)})
  const json=await response.json()
  if(!response.ok) throw Error(typeof json.detail==='string'?json.detail:'Check your selected text and spending limit.')
  return json
}
export interface Report {
  profile:{role:string;level:string;kind:string;preset?:string;language:string;reply_language?:string;target_seconds:number}
  segments:Segment[];warning:string;tier:string
  mode: string; question: string; duration_sec: number; width: number; height: number;
  peak_db:number; codec: string; quiet_intervals:{start_sec:number;end_sec:number}[]
  fps?:number; delivery?:Delivery|null; language_review?:LanguageReview
  transcription?:{source:'local'|'openai';model:string;cost_usd:number;approximate_word_times:boolean}
}
export type Flag={segment:number;start_sec:number;end_sec:number;text:string;kind:string;probability:number|null;reason:string;value?:string;ambiguous?:boolean}
export interface LanguageReview {
  language:string; mix:{words:number;sinhala_share:number|null;english_share:number|null;switches:number}
  flags:Flag[]; validation:Record<string,boolean>; low_confidence:number
}

export async function analyze(file:File, mode:string, question:string, signal:AbortSignal,
                              progress:(message:string)=>void, profile:Profile,tier:string,
                              keep:(s:Session)=>void, visual=true, onPartial:(parts:any[])=>void=()=>{}, cloud=false): Promise<Report> {
  const data = new FormData()
  Object.entries({file,mode,question,consent:"true",tier,transcript:"true",visual:String(visual),cloud_transcript:String(cloud),...profile}).forEach(([k,v])=>data.append(k,v))
  const read = async(response:Response)=>{
    const json = await response.json().catch(()=>null)
    if(!response.ok || !json) throw Error(typeof json?.detail==='string'?json.detail:'Check your local server and try again.')
    return json
  }
  progress('Uploading locally…')
  // Keep the creation response available even when cancellation races the upload.
  const {job_id,token} = await read(await fetch('/api/jobs',{method:'POST',body:data}))
  const url='/api/jobs/'+job_id
  const headers={Authorization:'Bearer '+token}
  let retained=false,seen=0
  try {
    progress('Checking video and sound…')
    for(let attempt=0;attempt<7200;attempt++){
      signal.throwIfAborted()
      const state=await read(await fetch(url+'?since='+seen,{headers,signal}))
      if(state.partial?.length){seen+=state.partial.length;onPartial(state.partial)}
      if(state.status==='failed'||state.status==='cancelled') throw Error((state.error||'Analysis stopped.')+(state.stage?' · Stage: '+state.stage.replace('…',''):''))
      if(state.status==='done'){
        const report=await read(await fetch(url+'/results',{headers,signal}))
        signal.throwIfAborted()
        if(tier!=='free'||mode==='political'){keep({url,headers});retained=true}
        return report
      }
      if(state.stage) progress(state.stage)
      await new Promise(resolve=>setTimeout(resolve,1000))
    }
    throw Error('Analysis timed out. Please try a shorter video.')
  }finally{
    if(!retained) await release({url,headers})
  }
}

/** Job-free local endpoints such as report validation and question splitting. */
export async function post(path:string,body:unknown){
  const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
  const json=await response.json().catch(()=>null)
  if(!response.ok)throw Error(typeof json?.detail==='string'?json.detail:'Check your local server and try again.')
  return json
}
