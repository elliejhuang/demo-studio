// Browser Y offset (editor/src/frameRect.ts). The owner, 20 Dec 2026: Y = 0 puts the bar right on top of the
// recording, -1 overlaps it by 1 px, -2 by 2 px; positive leaves a gap. The preview and the export share this.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BAR_OF_WIDTH, MAX_BAR_GROW, frameRect } from '../src/frameRect.ts'

const base = { areaAspect: 16 / 9, videoW: 1280, videoH: 720, barPx: 94 }
// How far the bar's bottom is below the recording's top, in recording pixels.
const overlap = (y: number) => {
  const r = frameRect({ ...base, y })
  return (r.bar!.y + r.bar!.h - r.media.y) / r.scale / base.areaAspect
}

test('Browser Y offset 0: the bar touches the top of the recording', () => {
  const r = frameRect({ ...base, y: 0 })
  assert.ok(Math.abs(r.bar!.y + r.bar!.h - r.media.y) < 1e-9)
  assert.ok(r.bar!.y >= 0 && r.media.y + r.media.h <= 1 + 1e-9)
})

test('Browser Y offset -1 and -2: the bar overlaps the recording by that many pixels', () => {
  assert.ok(Math.abs(overlap(-1) - 1) < 1e-6, `got ${overlap(-1)}`)
  assert.ok(Math.abs(overlap(-2) - 2) < 1e-6, `got ${overlap(-2)}`)
})

test('Browser Y offset +3: a 3 px gap, bar above the recording', () => {
  assert.ok(Math.abs(overlap(3) + 3) < 1e-6, `got ${overlap(3)}`)
})

test('the bar and the recording stay inside the area and share one width', () => {
  for (const y of [-30, -2, -1, 0, 3, 40]) {
    const r = frameRect({ ...base, y })
    assert.equal(r.bar!.w, r.media.w)
    assert.ok(Math.min(r.bar!.y, r.media.y) >= -1e-9 && Math.max(r.bar!.y + r.bar!.h, r.media.y + r.media.h) <= 1 + 1e-9)
  }
})

test('no bar: the recording is just fitted', () => {
  const r = frameRect({ ...base, barPx: 0, y: 0 })
  assert.equal(r.bar, null)
  assert.ok(Math.abs(r.media.w - 1) < 1e-9 && Math.abs(r.media.h - 1) < 1e-9)
})

// A taller bar is a bigger browser bar: its contents grow with it past the usual height.
test('bar contents: same size up to the usual height, then grow with it', () => {
  const at = (barPx: number) => frameRect({ areaAspect: 16 / 9, videoW: 2944, videoH: 1656, barPx, y: 0 }).grow
  assert.equal(at(120), 1)
  assert.equal(at(216), 1) // the Markbot film's bar keeps its look
  assert.ok(Math.abs(at(2944 * BAR_OF_WIDTH) - 1) < 1e-9)
  assert.ok(Math.abs(at(496) - 496 / (2944 * BAR_OF_WIDTH)) < 1e-9)
  assert.equal(at(100000), MAX_BAR_GROW)
})
