import {test} from 'node:test'
import assert from 'node:assert/strict'
import {assess,evidenceAt,decision} from '../src/assessment.ts'

function segment(start){
  return {text:'Test clip',start_sec:start,end_sec:start+16,words:Array.from({length:32},(_,i)=>({
    text:'word',start_sec:start+i*.5,end_sec:start+i*.5+.4}))}
}
const report={mode:'political',profile:{language:'en'},segments:[segment(0),segment(20)],
  delivery:{speech:{available:true,fillers:[{start_sec:1,end_sec:2}],repetitions:[]}}}
const state={confirmed:true,turns:[{text:'Test clip',role:'question'},{text:'Test clip',role:'speaker'}]}
test('uses only selected speaker timing, ignoring interviewer and face data',()=>{
  const score=assess(report,state)
  assert.equal(score.words,32)
  assert.equal(score.kind,'timing')
  assert.equal(score.coverage,30)
  assert.equal(score.score,100)
  assert.ok(assess(report).score<score.score)
  assert.deepEqual(assess({...report,delivery:{...report.delivery,face:{camera_facing_fraction:0}}},state),score)
  assert.equal(assess({...report,segments:[]},state).score,null)
})
test('cited ratings update the rubric with weights and reset when turns reopen',()=>{
  const ratings=['clarity','structure','vocabulary','relevance','examples'].map(dimension=>({
    dimension,segment:1,quote:'Test',rating:2,reason:'Test'}))
  const full=assess(report,{...state,ratings})
  assert.equal(full.kind,'rubric')
  assert.equal(full.score,65)
  assert.equal(full.coverage,100)
  assert.equal(assess(report,{...state,ratings,confirmed:false}).kind,'timing')
  assert.equal(assess(report,{...state,ratings:ratings.slice(1)}).kind,'timing')
})
const c={status:'checked',verdict:'supported',sources:[{preview:'Retrieved source text.',url:'https://example.org',stance:'supports'}],
  occurrences:[{start_sec:0,end_sec:5}]}
test('uses cited decisions only and resolves overlaps without hiding disagreements',()=>{
  const conflict={...c,verdict:'contradicted',sources:[{...c.sources[0],stance:'conflicts'}],occurrences:[{start_sec:4,end_sec:9}]}
  assert.equal(decision({...c,sources:[]}), 'unverifiable')
  assert.equal(decision({...c,status:'pending'}),'pending')
  assert.equal(decision({...c,verdict:'contradicted'}),'unverifiable')
  const p={...state,claims:[c,conflict,{...c,status:'outside_scope'}]}
  assert.equal(evidenceAt(p,0).status,'supported')
  assert.equal(evidenceAt(p,4).status,'mixed')
  assert.equal(evidenceAt(p,5).status,'contradicted')
  assert.equal(evidenceAt(p,10).here.length,0)
  assert.equal(evidenceAt({...p,confirmed:false},0).all.length,0)
})

test('live timing excludes future words, ignores full-clip ratings and resets on rewind',()=>{
  const now=t=>assess(report,state,undefined,t)
  assert.equal(now(20).words,0)
  assert.equal(now(22).words,4)
  assert.equal(now(22).score,null)
  assert.equal(now(36).score,100)
  assert.equal(now(5).score,null)
})
