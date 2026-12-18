import test from 'node:test'
import assert from 'node:assert/strict'
import {makeProfile,comparable} from '../src/profile.ts'

const raw={mode:'political',duration_sec:30,profile:{language:'en'},segments:[{text:'private words'}]}
const a={score:null,coverage:0,scope:'Whole clip',parts:[],kind:'timing',words:0,seconds:0}
const make=(r=raw,rating=a,state)=>makeProfile(r,rating,state,[],[],'2026-12-18T00:00:00Z')

test('unavailable observations stay unknown and omit transcript and unconfirmed names',()=>{
  const p=make(raw,a,{confirmed:false,metadata:{speaker:'Unconfirmed name'}})
  assert.equal(p.speaker,'')
  assert.deepEqual([p.snapshot.score,p.snapshot.camera,p.snapshot.pace],[null,null,null])
  assert.equal(p.strengths.length,0)
  assert.ok(p.review.some(x=>x.includes('Insufficient single-face')))
  assert.ok(!JSON.stringify(p).includes('private words'))
})

test('profile includes cited findings and bounded, ordered moments without raw features',()=>{
  const span={start_sec:3,end_sec:5}
  const delivery={speech:{available:true,wpm:110,pauses:{count:1,items:[span]}},
    face:{valid:50,visible_fraction:1,shapes:{jawOpen:.553},movement:{signals:{},
      events:[{start_sec:29,end_sec:31,metric:'jaw_open',label:'Jaw opening',peak:.7,peak_sec:29.8}]}}}
  const p=make({...raw,delivery},a,{confirmed:true,metadata:{speaker:'Reviewer label'},
    claims:[{id:'C1',status:'checked',verdict:'supported',sources:[{}],occurrences:[{start_sec:1,end_sec:2}]},
      {id:'C2',status:'checked',verdict:'contradicted',sources:[],occurrences:[span]}]})
  assert.equal(p.speaker,'Reviewer label')
  assert.deepEqual(p.moments.map(m=>m.start_sec),[1,3,29])
  assert.equal(p.moments.at(-1).end_sec,30)
  assert.ok(p.observations.some(x=>x.includes('1 of 2 factual claims')))
  assert.ok(!JSON.stringify(p).includes('jawOpen'))
})

test('scores only compare within matching settings and scope',()=>{
  const p=make({...raw,mode:'practice',profile:{language:'en',kind:'technical',preset:'interview'}})
  const snap=p.snapshot
  assert.ok(comparable(snap,{...snap,duration:40}))
  for(const key of ['mode','version','basis','language','scope','rated_weight'])
    assert.ok(!comparable(snap,{...snap,[key]:'other'}))
  assert.ok(!comparable(snap,make({...raw,mode:'practice',profile:{language:'en',kind:'general'}}).snapshot))
})
