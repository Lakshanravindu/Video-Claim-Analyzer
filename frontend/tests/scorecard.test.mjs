import test from 'node:test'
import assert from 'node:assert/strict'
import {runningScores,scoreSeries,recent,unclearWords,measuresSoFar,categoriesFor,captionAt} from '../src/scorecard.ts'

const card = {segments: [
  {segment: 0, start_sec: 0, end_sec: 10, eye_contact: 90, body_language: null, voice: 80, content: 70},
  {segment: 1, start_sec: 10, end_sec: 20, eye_contact: 40, body_language: null, voice: 60, content: null}]}

test('the score so far counts only what has played', () => {
  const early = runningScores(card, 5)
  assert.deepEqual(early.categories, {eye_contact: 90, body_language: null, voice: 80, content: 70})
  assert.equal(early.overall, 80)
  // Halfway through the second segment it weighs 10 s of the first and 5 s of the second.
  assert.equal(runningScores(card, 15).categories.eye_contact, 73)
  // At the end it matches the backend's duration-weighted category scores.
  assert.deepEqual(runningScores(card, 20).categories, {eye_contact: 65, body_language: null, voice: 70, content: 70})
  assert.equal(runningScores(card, 0).overall, null)
})

test('the live graph has one point per step', () => {
  const series = scoreSeries(card, 20, 5)
  assert.deepEqual(series.map(p => p.t), [5, 10, 15, 20])
  assert.equal(series[0].value, 80)
})

test('recent moments are those that started in the last few seconds', () => {
  const items = [{start_sec: 1}, {start_sec: 8}, {start_sec: 12}]
  assert.deepEqual(recent(items, 10, 4), [{start_sec: 8}])
})

const report = {
  segments: [{text: 'Um I led five teams', start_sec: 0, end_sec: 4, words: [
    {text: 'Um', start_sec: 0, end_sec: .4, probability: .2}, {text: 'I', start_sec: .5, end_sec: .6, probability: .3},
    {text: 'led', start_sec: .6, end_sec: .9, probability: .9}, {text: 'five', start_sec: .9, end_sec: 1.2, probability: .35},
    {text: 'teams', start_sec: 1.2, end_sec: 1.6, probability: .95}]}],
  delivery: {speech: {fillers: [{text: 'Um', start_sec: 0, end_sec: .4}]},
    face: {facing_series: {values: [1, 1, 0, 0.5, null, 1]}, away_spans: [{start_sec: 2, end_sec: 4.5}]}}}

test('unclear words skip fillers and one-letter words', () => {
  assert.deepEqual(unclearWords(report).map(w => w.text), ['five'])
})

test('measurements so far use the seconds already played', () => {
  const m = measuresSoFar(report, 4)
  assert.equal(m.eyeContact, .625)
  assert.equal(m.fillers, 1)
  assert.equal(m.lookAways, 1)
  assert.equal(measuresSoFar(report, 1).lookAways, 0)
})

test('speech review names its categories and never shows eye contact',()=>{
  assert.deepEqual(categoriesFor('political').map(c=>c[0]),['voice','body_language','content'])
  assert.equal(categoriesFor('practice').length,4)
})

test('captions while analysing show the text at the playhead or how far it has got',()=>{
  const parts=[{start_sec:0,end_sec:4,text:'Good morning.',fillers:[]},{start_sec:5,end_sec:9,text:'Um, thank you.',fillers:[{text:'Um',start_sec:5}]}]
  assert.equal(captionAt(parts,2).text,'Good morning.')
  assert.deepEqual(captionAt(parts,6),{text:'Um, thank you.',reached:9,fillers:1,waiting:false})
  const ahead=captionAt(parts,20)
  assert.equal(ahead.text,null);assert.equal(ahead.waiting,true);assert.equal(ahead.reached,9)
  assert.equal(captionAt([],3).waiting,true)
})
