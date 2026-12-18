import type {LiveFace,Movement} from './Live'

export function descriptions(si=false){
 const pair=(title:string,cues:string,note:string)=>({title,cues,note})
 return si?{
  smile:pair('සතුටු පෙනුමක්','තොල් කොන් සහ කම්මුල් ඉහළට','සිනහවක් වගේ පෙනෙනවා. ඇස් අවටත් වෙනස් වුණත් සතුටක් දැනෙනවාද, සිනහව ව්‍යාජද කියන්න බැහැ.'),
  eyes:pair('සතුටු පෙනුමක්','තොල් කොන් ඉහළට, ඇස් සිහින් වී ඇත','ඇස් සිහින් වීමත් එක්ක සිනහවක් පෙනෙනවා. මේ රටාව රඟපාන්නත් පුළුවන් නිසා සිනහව අව්‍යාජද කියන්න බැහැ.'),
  lips:pair('තොල්වල සිනහවක්','තොල් කොන් ඉහළට','කම්මුල් ඉහළ යාමක් හඳුනාගත්තේ නැහැ. කතා කරන විටත් මෙහෙම පෙනෙන්න පුළුවන්. ව්‍යාජ සිනහවක් බවට සාක්ෂියක් නැහැ.'),
  tears:pair('ඇඬීමට සමාන පෙනුමක්','ඇහිබැම මැද ඉහළට, තොල් කොන් පහළට','දුක්බර පෙනුමක් විය හැකියි. කඳුළු, ඇත්තටම ඇඬීම හෝ රඟපෑම මෙයින් තහවුරු වෙන්නේ නැහැ.'),
  tension:pair('මුහුණේ තද බවක්','ඇහිබැම පහළට, තොල් තද කරලා','ආතතියක් වගේ පෙනෙන්න පුළුවන්. අවධානය යොමු කරන විටත් මේ රටාව පෙනෙන නිසා මානසික ආතතිය මනින්න බැහැ.'),
  serious:pair('බැරෑරුම් පෙනුමක්','ඇහිබැම පහළට','අවධානය යොමු කරන විට හෝ කරුණක් අවධාරණය කරන විට මෙහෙම පෙනෙන්න පුළුවන්.'),
  wide:pair('විස්මිත පෙනුමක්','ඇස් පුළුල් වී ඇහිබැම ඉහළට','කතාවේ යමක් අවධාරණය කරනවාද කියලා ඒ මොහොත නැවත බලන්න.'),
  lift:pair('ඇහිබැම එසවීමක්','ඇහිබැම පිටත කොටස ඉහළට','ප්‍රශ්නයක් අහන හෝ වැදගත් වචනයක් කියන තැනක්ද බලන්න.')
 }:{
  smile:pair('Happy-looking smile','Raised mouth corners and cheeks','This can look happy. Even movement around the eyes cannot establish enjoyment or a genuine smile.'),
  eyes:pair('Happy-looking smile','Raised mouth corners and narrowed eyes','Eye narrowing can accompany a smile, including a posed one. It cannot establish sincerity.'),
  lips:pair('Lip-led smile','Raised mouth corners','No cheek lift detected. Speech can also produce this shape. This does not establish a fake smile.'),
  tears:pair('Crying-like expression','Inner brows up, mouth corners down','This can look sad. Tears, actual crying and whether it is staged cannot be established here.'),
  tension:pair('Facial tension','Brows lowered, lips pressed','This can look like stress or concentration. Facial movements alone cannot measure stress.'),
  serious:pair('Serious look','Lowered brows','This may come across as concentration or emphasis. Listen to the phrase before interpreting it.'),
  wide:pair('Surprised look','Widened eyes and raised brows','The speaker may also be emphasizing a point. Replay the phrase for context.'),
  lift:pair('Brow lift','Raised outer brows','Listen for a question or an emphasized word at this moment.')
 }
}
type Kind=keyof ReturnType<typeof descriptions>
export type Moment={kind:Kind;start_sec:number;end_sec:number}
function match(keys:Set<string>):Kind|undefined{
 const has=(k:string)=>keys.has(k)
 if(has('lip_corner')&&has('lip_down'))return
 if(has('lip_corner'))return has('cheek_raise')?'smile':has('eye_narrow')&&!has('eye_closure')?'eyes':'lips'
 if(has('inner_brow')&&has('lip_down'))return 'tears'
 if(has('brow_lower'))return has('lip_press')?'tension':'serious'
 if(has('brow_raise'))return has('eye_wide')?'wide':'lift'
}
export function moments(m?:Movement):Moment[]{
 const edges=(m?.events||[]).flatMap(e=>[
  {t:e.start_sec,key:e.metric,on:true},{t:e.end_sec,key:e.metric,on:false}
 ]).sort((a,b)=>a.t-b.t||a.key.localeCompare(b.key)||Number(a.on)-Number(b.on))
 const active=new Set<string>(),out:Moment[]=[]
 // Adjacent intervals of the same metric can indicate a scene cut.
 let boundary=false
 for(let i=0;i<edges.length-1;i++){
  const {t,key,on}=edges[i],end=edges[i+1].t
  if(on&&edges[i-1]?.t===t&&edges[i-1].key===key)boundary=true
  if(on)active.add(key)
  else active.delete(key)
  if(end<=t)continue
  const split=boundary
  boundary=false
  const kind=match(active)
  if(!kind)continue
  const last=out.at(-1)
  if(last?.kind===kind&&last.end_sec===t&&!split)last.end_sec=end
  else out.push({kind,start_sec:t,end_sec:end})
 }
 return out.filter(x=>x.end_sec-x.start_sec+1e-6>=(x.kind==='serious'?.45:.2))
}
export function clearView(f:LiveFace){
 return f.faces===1&&f.quality==='Tracking'&&f.yaw!=null&&f.pitch!=null&&Math.abs(f.yaw)<30&&Math.abs(f.pitch)<30
}
export function instant(f:LiveFace|null){
 if(!f||!clearView(f))return
 const s=f.shapes
 const values={...f.signals,eye_closure:Math.min(s.eyeBlinkLeft,s.eyeBlinkRight)/100,inner_brow:s.browInnerUp/100,lip_down:(s.mouthFrownLeft+s.mouthFrownRight)/200}
 return match(new Set(Object.entries(values).filter(([,v])=>v>=.45).map(([k])=>k)))
}
