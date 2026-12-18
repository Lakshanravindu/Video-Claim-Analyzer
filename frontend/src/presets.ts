import type {Profile} from './api'

/** Communication presets and rubrics served by the local backend (GET /api/presets). */
export type Item=[string,string]
type Prompts=Record<string,string[]>
export type Preset={name:string;audience:string;weights:Record<string,number>;checklist:Item[]|null;prompts:Prompts|Record<string,Prompts>}
export type Catalog={rubric_version:string;dimensions:Record<string,string>;checklists:Record<string,Item[]>;presets:Record<string,Preset>}
export type PlanStep={focus:string;exercise:string;reason:string;source:'local'|'astra'}
export const PRESET_ORDER=['interview','business','public_speaking','academic','news','conversation','debate','pitch']

export async function loadCatalog():Promise<Catalog>{
  const r=await fetch('/api/presets');if(!r.ok)throw Error('Presets unavailable');return r.json()
}
export function checklistFor(c:Catalog|undefined,preset:string,kind:string):Item[]{
  const p=c?.presets[preset]
  return p?.checklist||c?.checklists[kind]||c?.checklists.general||[]
}
export function promptsFor(c:Catalog|undefined,profile:Profile):string[]|null{
  const p=c?.presets[profile.preset||'interview']
  if(!p)return null
  const byLanguage=(profile.preset||'interview')==='interview'?(p.prompts as Record<string,Prompts>)[profile.kind]||(p.prompts as Record<string,Prompts>).general:p.prompts as Prompts
  const list=profile.language==='si'&&byLanguage.si?.length?byLanguage.si:byLanguage.en
  const role=profile.role.trim()||'this position'
  return list.map(x=>x.replaceAll('{role}',role))
}
export const dimensionName=(c:Catalog|undefined,key:string)=>(c?.dimensions[key]||key).split(':')[0]
export const presetName=(c:Catalog|undefined,key?:string)=>c?.presets[key||'interview']?.name||'Job interview'
