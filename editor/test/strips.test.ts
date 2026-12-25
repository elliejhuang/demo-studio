// Which of the server's bulk pictures stands for a moment on the timeline (stripFrames.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pickStrip, recordingOf } from '../src/stripFrames.ts'

const every = Array.from({ length: 20 }, (_, k) => k)

test('the nearest picture inside the tile, never one from past its edges (another shot)', () => {
  assert.deepEqual(pickStrip(every, 5.4, 208, { a: 3, b: 9, step: 1 }), { at: 5, final: true })
  assert.deepEqual(pickStrip(every, 5.4, 208, { a: 5.2, b: 9, step: 1 }), { at: 6, final: true })
  assert.equal(pickStrip(every, 5.4, 208, { a: 5.2, b: 5.8, step: 1 }), null)
})

test('zoomed in, or on a bigger row, it only shows until the exact one is made', () => {
  assert.equal(pickStrip(every, 5.4, 208, { a: 0, b: 9, step: 0.25 })!.final, false)
  assert.equal(pickStrip(every, 5.4, 300, { a: 0, b: 9, step: 1 })!.final, false)
})

test('a recording with few keyframes: a picture from far off is never the last word', () => {
  assert.deepEqual(pickStrip([0, 10], 5, 208, { a: 0, b: 20, step: 1 }), { at: 0, final: false })
})

test('only recordings have them', () => {
  assert.equal(recordingOf('/recordings/My%20clip/recording.mp4'), 'My%20clip')
  assert.equal(recordingOf('blob:http://x/1'), null)
})
