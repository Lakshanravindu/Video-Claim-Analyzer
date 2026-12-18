/**
 * Plain-language help for camera and microphone access. Browsers report why getUserMedia failed
 * through the error name; some embedded browsers (inside an IDE or another app) never show a prompt
 * and never answer, so the recorder also gives up waiting after PROMPT_WAIT_MS.
 */
export const PROMPT_WAIT_MS=8000
export const PAGE_URL=()=>globalThis.location?.origin||'http://127.0.0.1:8031'

export function cameraError(name:string|undefined):string{
  switch(name){
    case 'NotAllowedError':case 'SecurityError':
      return 'Camera or microphone access is blocked for this site. Click the camera or lock icon in the address bar, set Camera and Microphone to Allow, then reload the page.'
    case 'NotFoundError':case 'OverconstrainedError':
      return 'No camera or microphone was found. Connect one, or upload a recording instead.'
    case 'NotReadableError':case 'AbortError':
      return 'The camera or microphone is in use or turned off. Close other apps that use it (Zoom, Teams, Camera) and check Windows Settings → Privacy → Camera and Microphone.'
    case 'unsupported':
      return 'This browser cannot record here. Open '+PAGE_URL()+' in Chrome or Edge, or upload a recording.'
    default:
      return 'Camera unavailable. Check camera and microphone permissions, or upload a recording.'
  }
}

export const NO_PROMPT='No permission prompt yet? Look for a camera icon at the right of the address bar. Browsers built into an editor or another app often cannot show the prompt: open '+
  PAGE_URL()+' in Chrome or Edge instead.'

/** Permission state before asking; 'denied' means the browser will refuse without a prompt. */
export async function permissionState():Promise<'granted'|'denied'|'prompt'|'unknown'>{
  try{
    const q=(n:string)=>navigator.permissions.query({name:n as PermissionName}).then(r=>r.state)
    const states=await Promise.all([q('camera'),q('microphone')])
    return states.includes('denied')?'denied':states.every(s=>s==='granted')?'granted':'prompt'
  }catch{return 'unknown'}
}
