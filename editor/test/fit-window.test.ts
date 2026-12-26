// A window too narrow for the tool list beside the video puts the controls above it, so the list never runs under the timeline.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { videoSize } from '../src/tallLayout.ts'

// The editor's width with the 260px project list open, and what's left between the two columns.
const at = (w: number, vh: number, set: number | null = null) => {
  const room = w - 260 - 56
  return videoSize({ room, beside: room - 320 - 48 - 32, sideMin: 360, vh, aspect: 16 / 9, set, auto: 0.44, max: 0.8 })
}

test('the columns sit beside the video only when it can be as tall as the tool list', () => {
  for (const [w, vh] of [[1280, 800], [1366, 768], [1440, 900], [1920, 1000]]) assert.equal(at(w, vh).sides, true, `${w}x${vh}`)
  for (const [w, vh] of [[1240, 800], [1200, 800], [1100, 760], [1024, 600], [1100, 1100]]) assert.equal(at(w, vh).sides, false, `${w}x${vh}`)
})

test('with the controls above it, the video gets more room, never less', () => {
  assert.ok(at(1100, 760).stageW > 384)
  for (const w of [640, 800, 1100, 1240]) assert.ok(at(w, 800).stageW <= w - 316)
})

test('a wide window that is short, or a line dragged up, keeps the columns', () => {
  assert.equal(at(1440, 600).sides, true)
  assert.equal(at(1440, 900, 0.25).sides, true)
})
