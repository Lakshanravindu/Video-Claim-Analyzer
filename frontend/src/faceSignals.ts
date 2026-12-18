/**
 * Live readings for the on-video labels, combined as in backend/app/movement.py so a value on screen
 * can be compared with that recording's thresholds. Eyelid closure comes from landmark geometry
 * (eyelid.ts); the other movements are model scores from 0 to 1, not distances or emotions.
 */
export type SignalKey='eye_closure'|'eye_narrow'|'eye_wide'|'brow_raise'|'brow_lower'|'lip_press'|'lip_pucker'
  |'lip_stretch'|'lip_corner'|'jaw_open'|'cheek_raise'|'nose_wrinkle'
/** Key, short label for the video, model score name, and the face region it describes. */
export const SIGNALS:[SignalKey,string,string,'eyes'|'brows'|'lips'|'cheeks'|'nose'][]=[
  ['eye_closure','Eyelid closure','eyeBlink','eyes'],['eye_narrow','Eye narrowing','eyeSquint','eyes'],
  ['eye_wide','Eye widening','eyeWide','eyes'],['brow_raise','Outer brow raise','browOuterUp','brows'],
  ['brow_lower','Brow lowering','browDown','brows'],['lip_press','Lip press','mouthPress','lips'],
  ['lip_pucker','Lip rounding','mouthPucker','lips'],['lip_stretch','Lip stretch','mouthStretch','lips'],
  ['lip_corner','Lip corner raise','mouthSmile','lips'],['jaw_open','Jaw opening','jawOpen','lips'],
  ['cheek_raise','Cheek raise','cheekSquint','cheeks'],['nose_wrinkle','Nose wrinkle','noseSneer','nose']]

/**
 * Movement scores from 0 to 1, from model scores given in percent. Paired scores are averaged over
 * the left and right sides. Eyelid closure is left out: it comes from the eyelid tracker.
 */
export function signalScores(shapes:Record<string,number>){
  const out:Partial<Record<SignalKey,number>>={}
  for(const [key,,base] of SIGNALS){
    if(key==='eye_closure')continue
    const one=shapes[base],left=shapes[base+'Left'],right=shapes[base+'Right']
    const value=one!=null?one:left!=null&&right!=null?(left+right)/2:null
    if(value!=null&&Number.isFinite(value))out[key]=Math.max(0,Math.min(1,value/100))
  }
  return out
}

/**
 * Where the face points, on screen, from the 4x4 face transformation matrix (column-major):
 * the model's forward axis with the y axis flipped to screen coordinates. Length is 0 to 1;
 * 0 means facing the camera.
 */
export function headDirection(m:ArrayLike<number>|undefined){
  if(!m||m.length<16)return null
  const dx=m[8],dy=-m[9]
  return Number.isFinite(dx)&&Number.isFinite(dy)?{dx,dy}:null
}

/**
 * Estimated eye direction on screen from the model's look scores (percent), from the speaker's
 * view mirrored to the picture: looking to their left points right in an unmirrored video.
 */
export function gazeDirection(shapes:Record<string,number>){
  const v=(k:string)=>shapes[k]??NaN
  const right=(v('eyeLookOutLeft')+v('eyeLookInRight'))/2,left=(v('eyeLookOutRight')+v('eyeLookInLeft'))/2
  const up=(v('eyeLookUpLeft')+v('eyeLookUpRight'))/2,down=(v('eyeLookDownLeft')+v('eyeLookDownRight'))/2
  const dx=(right-left)/100,dy=(down-up)/100
  return Number.isFinite(dx)&&Number.isFinite(dy)?{dx,dy}:null
}
