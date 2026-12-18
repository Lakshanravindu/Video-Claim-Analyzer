/**
 * Progress history: AI scores of each analysed attempt, kept in this browser's localStorage only.
 * No transcript, video, audio or face data is stored; only scores, a short title and pace numbers.
 */
import type {Scorecard} from './generated-types'
import type {CategoryKey} from './scorecard'
/** Same keys as CATEGORIES in scorecard.ts; listed here so this module has no runtime imports. */
const KEYS:CategoryKey[]=['eye_contact','body_language','voice','content']

export type Entry={id:string;at:string;mode:'practice'|'political';title:string;duration:number
  overall:number|null;categories:Record<CategoryKey,number|null>;wpm:number|null;fillers_per_min:number|null}
type Store=Pick<Storage,'getItem'|'setItem'|'removeItem'>
export const KEY='speaklens.progress.v1'
export const LIMIT=50

const valid=(e:any):e is Entry=>e&&typeof e.id==='string'&&typeof e.at==='string'&&['practice','political'].includes(e.mode)&&
  typeof e.title==='string'&&e.categories&&typeof e.categories==='object'
export function load(store:Store|undefined=globalThis.localStorage):Entry[]{
  try{const list=JSON.parse(store?.getItem(KEY)||'[]');return Array.isArray(list)?list.filter(valid):[]}catch{return []}
}
/** Adds or replaces the entry with the same id; keeps the newest LIMIT entries, oldest first. */
export function save(entry:Entry,store:Store|undefined=globalThis.localStorage):Entry[]{
  const list=[...load(store).filter(e=>e.id!==entry.id),entry].sort((a,b)=>a.at.localeCompare(b.at)).slice(-LIMIT)
  try{store?.setItem(KEY,JSON.stringify(list))}catch{/* storage full or blocked: progress just is not kept */}
  return list
}
export function clear(store:Store|undefined=globalThis.localStorage){store?.removeItem(KEY);return [] as Entry[]}

export function entryFrom(o:{id:string;mode:string;title:string;duration:number;card:Scorecard;wpm?:number|null;fillers_per_min?:number|null}):Entry{
  return {id:o.id,at:o.id,mode:o.mode==='political'?'political':'practice',title:o.title.trim().slice(0,120)||'Untitled',
    duration:Math.round(o.duration),overall:o.card.overall,
    categories:Object.fromEntries(KEYS.map(k=>[k,o.card.categories.find(c=>c.key===k)?.score??null])) as Entry['categories'],
    wpm:o.wpm==null?null:Math.round(o.wpm),fillers_per_min:o.fillers_per_min??null}
}

/** The latest earlier attempt in the same mode, to compare with. */
export function previousOf(list:Entry[],current:Entry){
  return list.filter(e=>e.mode===current.mode&&e.at<current.at).at(-1)
}
/** Change in each score since the earlier attempt; null when either side has no score. */
export function deltas(current:Entry,earlier?:Entry){
  const d=(a:number|null,b:number|null|undefined)=>a==null||b==null?null:a-b
  return {overall:d(current.overall,earlier?.overall),
    ...Object.fromEntries(KEYS.map(k=>[k,d(current.categories[k],earlier?.categories[k])])) as Record<CategoryKey,number|null>}
}
