import test from 'node:test'
import assert from 'node:assert/strict'
import {load,save,clear,entryFrom,previousOf,deltas,KEY,LIMIT} from '../src/history.ts'

const memory=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k),m}}
const card=(overall,eye,voice)=>({overall,categories:[{key:'eye_contact',score:eye,summary:''},{key:'voice',score:voice,summary:''}],segments:[],good:[],fix:[],dropped:0})

test('entries keep scores only and replace by id, newest last',()=>{
  const s=memory()
  const a=entryFrom({id:'2026-12-01T10:00:00Z',mode:'practice',title:'  Tell me about yourself  ',duration:61.4,card:card(60,50,70),wpm:141.6,fillers_per_min:2})
  assert.deepEqual(a.categories,{eye_contact:50,body_language:null,voice:70,content:null})
  assert.equal(a.title,'Tell me about yourself');assert.equal(a.duration,61);assert.equal(a.wpm,142)
  save(a,s)
  save(entryFrom({id:'2026-12-03T10:00:00Z',mode:'practice',title:'Why us?',duration:40,card:card(72,65,75)}),s)
  save({...a,overall:61},s)
  const list=load(s)
  assert.deepEqual(list.map(e=>e.overall),[61,72])
  assert.ok(!JSON.stringify(list).includes('segments'))
  clear(s);assert.deepEqual(load(s),[])
})

test('history is capped and bad storage is ignored',()=>{
  const s=memory()
  for(let i=0;i<LIMIT+5;i++)save(entryFrom({id:new Date(Date.UTC(2026,0,1,0,i)).toISOString(),mode:'practice',title:'q',duration:10,card:card(i,null,null)}),s)
  assert.equal(load(s).length,LIMIT);assert.equal(load(s)[0].overall,5)
  s.setItem(KEY,'not json');assert.deepEqual(load(s),[])
  s.setItem(KEY,JSON.stringify([{id:1},{}]));assert.deepEqual(load(s),[])
})

test('changes compare with the latest earlier attempt in the same mode',()=>{
  const mk=(id,mode,o,eye)=>entryFrom({id,mode,title:'t',duration:5,card:card(o,eye,null)})
  const list=[mk('2026-12-01','practice',50,40),mk('2026-12-02','political',90,null),mk('2026-12-03','practice',62,55)]
  const prev=previousOf(list,list[2])
  assert.equal(prev.at,'2026-12-01')
  const d=deltas(list[2],prev)
  assert.equal(d.overall,12);assert.equal(d.eye_contact,15);assert.equal(d.voice,null)
  assert.equal(previousOf(list,list[0]),undefined);assert.equal(deltas(list[0]).overall,null)
})
