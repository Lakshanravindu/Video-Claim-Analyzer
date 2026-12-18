import test from 'node:test'
import assert from 'node:assert/strict'
import {AudioMeter,CueEngine,cameraFacing,FAST_RATE,QUIET_SNR} from '../src/cues.ts'

// Loudness at 60 frames a second: background at -60 dBFS, speech bursts at `hz` syllables a second.
function speak(meter, from, seconds, hz, loud = -20) {
  for (let k = 0; k < seconds * 60; k++) {
    const t = from + k / 60
    const phase = (t * hz) % 1
    meter.push(t, phase < .5 ? loud - 20 * Math.abs(phase - .25) : -60)
  }
  return from + seconds
}
const quiet = (meter, from, seconds) => { for (let k = 0; k < seconds * 60; k++) meter.push(from + k / 60, -60); return from + seconds }

test('syllable-like peaks follow the speaking rate', () => {
  const slow = new AudioMeter(), fast = new AudioMeter()
  let t = quiet(slow, 0, 2); t = speak(slow, t, 12, 3)
  let u = quiet(fast, 0, 2); u = speak(fast, u, 12, 6)
  assert.ok(Math.abs(slow.rate(t) - 3) < .3, String(slow.rate(t)))
  assert.ok(fast.rate(u) > FAST_RATE)
  assert.ok(slow.rate(t) < FAST_RATE)
})

test('pace needs enough speech, and pauses lower it as in words per minute', () => {
  const m = new AudioMeter()
  let t = quiet(m, 0, 9)
  t = speak(m, t, 2, 4)
  assert.equal(m.rate(t), null)
  const n = new AudioMeter()
  let s = quiet(n, 0, 2); s = speak(n, s, 5, 6); s = quiet(n, s, 5)
  assert.ok(n.rate(s) < 3.5)
})

test('clarity is measured against the background, and silence is timed', () => {
  const m = new AudioMeter()
  let t = quiet(m, 0, 3)
  assert.equal(m.silentFor(t), null)
  t = speak(m, t, 4, 4, -20)
  assert.ok(m.clarity(t) > QUIET_SNR)
  t = quiet(m, t, 3)
  assert.ok(Math.abs(m.silentFor(t) - 3) < .6)
  const low = new AudioMeter()
  let s = quiet(low, 0, 3); s = speak(low, s, 4, 4, -52)
  assert.ok(low.clarity(s) == null || low.clarity(s) < QUIET_SNR)
})

const seen = {faces: 1, facing: true, pitch: 0, roll: 0, centre: .5, clarity: 30, silent: 0, rate: 3}

test('a cue needs its condition to last, shows the most important one, then lingers briefly', () => {
  const e = new CueEngine()
  assert.equal(e.update({...seen, t: 0, facing: false}), null)
  assert.equal(e.update({...seen, t: 1.9, facing: false}), null)
  assert.equal(e.update({...seen, t: 2.1, facing: false}), 'eyes')
  // Out of frame outranks looking away.
  assert.equal(e.update({...seen, t: 2.2, faces: 0, facing: null}), 'eyes')
  assert.equal(e.update({...seen, t: 3.8, faces: 0, facing: null}), 'frame')
  assert.equal(e.update({...seen, t: 4.0}), 'frame')
  assert.equal(e.update({...seen, t: 5.5}), null)
  assert.deepEqual(e.counts, {eyes: 1, frame: 1})
})

test('head, pace, loudness and long pauses each have a cue', () => {
  const after = (o) => { const e = new CueEngine(); e.update({...seen, ...o, t: 0}); return e.update({...seen, ...o, t: 4}) }
  assert.equal(after({pitch: 25}), 'head_down')
  assert.equal(after({roll: -20}), 'head_tilt')
  assert.equal(after({centre: .9}), 'centre')
  assert.equal(after({rate: 5}), 'slower')
  assert.equal(after({clarity: 8}), 'louder')
  assert.equal(after({silent: 6}), 'continue')
  assert.equal(after({}), null)
})

test('camera facing follows the recording rule', () => {
  const shapes = {eyeLookOutLeft: .1, eyeBlinkLeft: 0, eyeBlinkRight: 0}
  assert.equal(cameraFacing({yaw: 5, pitch: 3, shapes}), true)
  assert.equal(cameraFacing({yaw: 20, pitch: 3, shapes}), false)
  assert.equal(cameraFacing({yaw: 0, pitch: 0, shapes: {...shapes, eyeLookOutLeft: .6}}), false)
  assert.equal(cameraFacing({yaw: 0, pitch: 0, shapes: {...shapes, eyeBlinkLeft: .9, eyeBlinkRight: .9}}), null)
  assert.equal(cameraFacing({yaw: 0, pitch: 0, shapes: {}}), null)
})
