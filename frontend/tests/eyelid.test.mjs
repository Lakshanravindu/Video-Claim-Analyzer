import test from 'node:test'
import assert from 'node:assert/strict'
import {EyelidTracker,eyelidOpening,CLOSED,REOPEN} from '../src/eyelid.ts'

// A 478-point mesh whose two eyes are 0.1 wide with lid gaps of `gap` (normalized units, square frame).
function mesh(gap=.03){
  const p=Array.from({length:478},()=>({x:.5,y:.5}))
  const eye=([inner,outer,up1,up2,low1,low2],x)=>{
    p[inner]={x,y:.4};p[outer]={x:x+.1,y:.4}
    p[up1]={x:x+.03,y:.4-gap/2};p[low1]={x:x+.03,y:.4+gap/2}
    p[up2]={x:x+.07,y:.4-gap/2};p[low2]={x:x+.07,y:.4+gap/2}
  }
  eye([362,263,385,387,380,373],.55);eye([33,133,160,158,144,153],.35)
  return p
}

test('eye aspect ratio matches the server geometry and needs a full mesh',()=>{
  const [l,r]=eyelidOpening(mesh(.03),1000,1000)
  assert.ok(Math.abs(l-.3)<1e-9&&Math.abs(r-.3)<1e-9)
  assert.equal(eyelidOpening(mesh().slice(0,100),1000,1000),null)
})

test('closure waits for the usual opening, then uses the shared thresholds with hysteresis',()=>{
  const lids=new EyelidTracker()
  for(let i=0;i<9;i++)assert.equal(lids.update(i/15,[.3,.3]),null)
  const open=lids.update(9/15,[.3,.3])
  assert.equal(open.closed,false);assert.ok(open.closure<1e-9)
  assert.equal(lids.update(10/15,[.3*(1-CLOSED)+.001,.3*(1-CLOSED)+.001]).closed,false)
  const shut=lids.update(11/15,[.03,.03])
  assert.ok(shut.closed&&shut.closure>.85)
  assert.equal(lids.update(12/15,[.3*(1-REOPEN)-.01,.3*(1-REOPEN)-.01]).closed,true)
  assert.equal(lids.update(13/15,[.3*(1-REOPEN)+.01,.3*(1-REOPEN)+.01]).closed,false)
})

test('one eye closing alone counts at half weight, and a seek keeps learned openings',()=>{
  const lids=new EyelidTracker()
  for(let i=0;i<30;i++)lids.update(i/15,[.3,.3])
  assert.equal(lids.update(31/15,[.03,.3]).closed,true)
  lids.release()
  assert.equal(lids.update(1/15,[.3,.3]).closed,false)
  assert.ok(lids.update(40,[.3,.3])===null)
})
