// Smooth playback: when the editor hears the playhead's time (playClock.ts), and where the next cut lands (jump.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { nextJump } from '../src/jump.ts'

const clip = (start: number, end: number, cuts: [number, number][] = [], media = 'a') => ({ media, edit: { trim: { start, end }, cuts: cuts.map(([s, e], k) => ({ id: String(k), start: s, end: e })) } })

test('next jump: over the nearest cut still ahead, then into the next clip, then nowhere', () => {
  const clips = [clip(0, 20, [[12, 15], [4, 6]]), clip(100, 110)]
  assert.deepEqual(nextJump(clips, 0, 0), { i: 0, r: 6 })
  assert.deepEqual(nextJump(clips, 0, 6), { i: 0, r: 15 })
  assert.deepEqual(nextJump(clips, 0, 15), { i: 1, r: 100 })
  assert.equal(nextJump(clips, 1, 100), null)
  assert.equal(nextJump(clips, 5, 0), null)
})

test('next jump: a cut to the very end of a clip leads to the next clip, and a clip that opens with a cut starts after it', () => {
  const clips = [clip(0, 20, [[12, 20]]), clip(100, 110, [[100, 103]], 'b')]
  assert.deepEqual(nextJump(clips, 0, 5), { i: 1, r: 103 })
})

test('next jump: a split plays straight through; the same moment in another recording does not', () => {
  assert.equal(nextJump([clip(0, 10), clip(10, 20)], 0, 3), null)
  assert.deepEqual(nextJump([clip(0, 10), clip(10, 20, [], 'b')], 0, 3), { i: 1, r: 10 })
  // A clip whose tail is cut away does not carry on into the next one.
  assert.deepEqual(nextJump([clip(0, 10, [[8, 10]]), clip(10, 20)], 0, 3), { i: 1, r: 10 })
})
