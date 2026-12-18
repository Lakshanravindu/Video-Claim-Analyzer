import test from 'node:test'
import assert from 'node:assert/strict'
import {SIGNALS,signalScores,headDirection,gazeDirection} from '../src/faceSignals.ts'

test('movement scores combine both sides as the recording analysis does', () => {
  const s = signalScores({browDownLeft: 30, browDownRight: 50, jawOpen: 12, mouthSmileLeft: 0, mouthSmileRight: 0, eyeBlinkLeft: 90, eyeBlinkRight: 90})
  assert.equal(s.brow_lower, .4)
  assert.equal(s.jaw_open, .12)
  assert.equal(s.lip_corner, 0)
  // Eyelid closure comes from the eyelid landmarks, never from the blink score.
  assert.equal('eye_closure' in s, false)
  // A side without its partner is not averaged with nothing.
  assert.equal('brow_raise' in signalScores({browOuterUpLeft: 40}), false)
})

test('every signal of the recording analysis has a live label', () => {
  assert.deepEqual(SIGNALS.map(([key]) => key), ['eye_closure', 'eye_narrow', 'eye_wide', 'brow_raise', 'brow_lower',
    'lip_press', 'lip_pucker', 'lip_stretch', 'lip_corner', 'jaw_open', 'cheek_raise', 'nose_wrinkle'])
})

test('head direction is the forward axis with screen y pointing down', () => {
  const m = Array(16).fill(0)
  m[8] = .3; m[9] = .2; m[10] = .93
  assert.deepEqual(headDirection(m), {dx: .3, dy: -.2})
  assert.equal(headDirection([1, 2]), null)
})

test('gaze toward the speaker\'s left points right in the picture', () => {
  const rest = {eyeLookUpLeft: 0, eyeLookUpRight: 0, eyeLookDownLeft: 0, eyeLookDownRight: 0, eyeLookInLeft: 0, eyeLookOutRight: 0}
  const g = gazeDirection({...rest, eyeLookOutLeft: 60, eyeLookInRight: 40})
  assert.equal(g.dx, .5)
  assert.equal(g.dy, 0)
  assert.equal(gazeDirection({}), null)
})
