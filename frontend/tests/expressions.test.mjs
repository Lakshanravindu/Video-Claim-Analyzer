import test from 'node:test'
import assert from 'node:assert/strict'
import {moments,instant,descriptions} from '../src/expressions.ts'

const e=(metric,start_sec=0,end_sec=1)=>({metric,start_sec,end_sec})
const kinds=(...events)=>moments({events}).map(x=>x.kind)
test('distinguishes cheek involvement only during the overlap',()=>{
 assert.deepEqual(kinds(e('lip_corner'),e('cheek_raise',.25,.75)),['lips','smile','lips'])
 assert.deepEqual(kinds(e('lip_corner'),e('lip_down')),[])
})
test('compound cues require overlap, with no fallback emotion',()=>{
 assert.deepEqual(kinds(e('inner_brow'),e('lip_down',1,2)),[])
 assert.deepEqual(kinds(e('inner_brow'),e('lip_down')),['tears'])
 assert.deepEqual(kinds(e('brow_lower'),e('lip_press')),['tension'])
 assert.deepEqual(kinds(e('brow_raise'),e('eye_wide')),['wide'])
 assert.deepEqual(kinds(e('brow_lower',0,.3),e('brow_lower',.3,.6)),[])
 assert.deepEqual(kinds(e('brow_lower'),e('eye_closure',.3,.7)),['serious'])
})
test('live preview requires one usable view and both languages explain each pattern',()=>{
 const face={faces:1,quality:'Tracking',yaw:0,pitch:4,signals:{},shapes:{browInnerUp:70,mouthFrownLeft:50,mouthFrownRight:70}}
 assert.equal(instant(face),'tears')
 for(const bad of [{faces:2},{quality:'Small face'},{yaw:45},{pitch:null}])assert.equal(instant({...face,...bad}),undefined)
 for(const k of Object.keys(descriptions()))assert.match(descriptions(true)[k].note,/[අ-ෆ]/)
})
test('eye narrowing adds a smile cue while eyelid closures are excluded',()=>{
 assert.deepEqual(kinds(e('lip_corner'),e('eye_narrow')),['eyes'])
 assert.deepEqual(kinds(e('lip_corner'),e('eye_narrow'),e('eye_closure')),['lips'])
 assert.deepEqual(kinds(e('lip_corner'),e('inner_brow',.3,.6)),['lips'])
})
