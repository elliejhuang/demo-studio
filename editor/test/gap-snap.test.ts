// The playhead in a gap between two clips: first half holds the end of the clip before, second half the start of the next.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { gapSnap, GAP_FRAME } from '../src/gapSnap.ts'

test('gapSnap: before the join holds the previous clip\'s last frame', () => {
  assert.ok(Math.abs(gapSnap(5.9, 6) - (6 - GAP_FRAME)) < 1e-9)
  assert.ok(Math.abs(gapSnap(5.99, 6) - (6 - GAP_FRAME)) < 1e-9)
})
test('gapSnap: at and after the join snaps to the next clip\'s start', () => {
  assert.equal(gapSnap(6, 6), 6)
  assert.equal(gapSnap(6.2, 6), 6)
})
test('gapSnap: never goes before the previous clip\'s start', () => {
  assert.equal(gapSnap(5.99, 6, 1 / 30, 5.99), 5.99)
})
