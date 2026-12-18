import test from 'node:test'
import assert from 'node:assert/strict'
import {cameraError,NO_PROMPT,PROMPT_WAIT_MS} from '../src/camera.ts'

test('each camera failure gets its own fix',()=>{
  assert.match(cameraError('NotAllowedError'),/address bar.*Allow/)
  assert.match(cameraError('NotFoundError'),/No camera/)
  assert.match(cameraError('NotReadableError'),/in use/)
  assert.match(cameraError('unsupported'),/Chrome or Edge/)
  assert.match(cameraError(undefined),/Camera unavailable/)
})

test('a silent browser is explained after a short wait',()=>{
  assert.ok(PROMPT_WAIT_MS>=5000&&PROMPT_WAIT_MS<=15000)
  assert.match(NO_PROMPT,/camera icon/);assert.match(NO_PROMPT,/Chrome or Edge/)
})
