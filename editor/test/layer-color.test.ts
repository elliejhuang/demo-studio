import assert from 'node:assert/strict'
import { test } from 'node:test'
import { normalizeLayer } from '../src/sequence.js'

const raw = { id: 'l1', media: 'a', start: 1, end: 3, box: { x: 0, y: 0, w: 1, h: 1 } }

test("a shot on top keeps its colour, with only the four settings, each within its range", () => {
  assert.deepEqual(normalizeLayer({ ...raw, color: { brightness: -10, contrast: 140, saturation: 0, tint: 5 } })?.color, { brightness: -10, contrast: 100 })
})

test('without a colour, or one that changes nothing, a shot on top has none', () => {
  for (const color of [undefined, null, 'red', {}, { warmth: 0 }]) assert.equal('color' in normalizeLayer({ ...raw, color })!, false)
})
