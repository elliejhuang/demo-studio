// When the preview draws while paused (rest.ts). Run with `npm test` in editor/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { loading, Rest } from '../src/rest.ts'

const run = (r: Rest, from: number, to: number, busy: boolean, ...key: unknown[]) => {
  let n = 0
  const frames = Math.round(((to - from) * 60) / 1000)
  for (let f = 0; f < frames; f++) if (r.due(from + (f * 1000) / 60, busy, ...key)) n++
  return n
}

test('playing draws every frame', () => {
  assert.equal(run(new Rest(), 0, 1000, true, 1), 60)
})

test('paused with nothing changed, it rests at about one frame a second', () => {
  const r = new Rest()
  run(r, 0, 1000, false, 1)
  assert.ok(run(r, 1000, 11000, false, 1) <= 11)
})

test('a change is drawn on the very next frame, and the frames after it while it settles', () => {
  const r = new Rest()
  const paint = () => {}
  run(r, 0, 5000, false, 0, 1.5, paint)
  assert.equal(r.due(5001, false, 0, 1.6, paint), true)
  assert.equal(r.due(5018, false, 0, 1.6, paint), true)
  assert.equal(r.due(5900, false, 0, 1.6, paint), false)
  assert.equal(r.due(5917, false, 0, 1.6, () => {}), true)
})

test('a video on its way keeps it drawing; a broken or unused one does not', () => {
  const v = { seeking: false, currentSrc: 'a.mp4', readyState: 4, error: null }
  assert.equal(loading([v, null, undefined]), false)
  assert.equal(loading([v, { ...v, seeking: true }]), true)
  assert.equal(loading([{ ...v, readyState: 1 }]), true)
  assert.equal(loading([{ ...v, currentSrc: '', readyState: 0 }]), false)
  assert.equal(loading([{ ...v, readyState: 0, error: {} as MediaError }]), false)
})
