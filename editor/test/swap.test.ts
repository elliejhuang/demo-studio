import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ClipState } from '../src/clipOps.ts'
import { fillClipEdit, layout } from '../src/sequence.js'
import { shotUsed, shotsToTry, swapShot, trySwap } from '../src/swap.ts'

const clip = (id: string, start: number, end: number, extra: object = {}): ClipState => ({ id, media: 'A', edit: { ...fillClipEdit({ zooms: [] }, 100), trim: { start, end }, ...extra }, fit: 'blur', useTest: false, cover: {} as ClipState['cover'] })
const box = (id: string, start: number, end: number, kind = 'blur') => ({ id, kind, start, end, x: 0, y: 0, w: 0.1, h: 0.1 })

test('the board has the shot itself on it, in order, all inside the recording', () => {
  for (const spread of ['near', 'wider'] as const)
    for (const [from, len, dur] of [[50, 1.4, 7000], [0, 2, 7000], [6998, 2, 7000], [3, 1.4, 6], [33.3, 4, 60]]) {
      const got = shotsToTry(from, len, dur, spread)
      assert.ok(got.some((t) => Math.abs(t - from) < 1e-6), `${spread} ${from} ${got}`)
      assert.ok(got.every((t, i) => t >= 0 && t <= dur - len + 0.001 && (i === 0 || t > got[i - 1])), `${got}`)
    }
  assert.equal(shotsToTry(50, 1.4, 7000, 'near').length, 12)
  assert.equal(shotsToTry(0, 1.4, 7000, 'near').length, 12)
  assert.equal(shotsToTry(6998.6, 1.4, 7000, 'wider').length, 12)
  assert.deepEqual([shotsToTry(50, 2, 7000, 'all').length, shotsToTry(50, 2, 7000, 'all').at(-1)], [12, 6998])
  assert.deepEqual(shotsToTry(0, 5, 5, 'near'), [0])
})

test('swapping keeps the length and everything else, and takes away only the blurs over that shot', () => {
  const cut = { cuts: [{ id: 'k', start: 11, end: 12 }], speeds: [{ id: 's', start: 12, end: 14, rate: 2 }], zooms: [{ id: 'z', t: 11.5, x: 0.5, y: 0.5 }] }
  const doc = { clips: [clip('a', 0, 4), clip('b', 10, 16, cut), clip('c', 30, 33)], edit: { overlays: [{ id: 't', start: 5, end: 6 }], boxes: [box('1', 1, 2), box('2', 4.5, 6), box('3', 9, 10), box('4', 5, 6, 'spotlight')] } } as never as Parameters<typeof swapShot>[0]
  const got = swapShot(doc, 'b', 50)
  assert.deepEqual(got.clips[1].edit.trim, { start: 50, end: 56 })
  assert.deepEqual([got.clips[1].edit.cuts[0].start, got.clips[1].edit.speeds[0].end, got.clips[1].edit.zooms[0].t], [51, 54, 51.5])
  assert.equal(layout(got.clips).total, layout(doc.clips).total)
  assert.deepEqual(got.edit.boxes!.map((b) => b.id), ['1', '3', '4'])
  assert.deepEqual(got.edit.overlays, doc.edit.overlays)
  assert.equal(got.clips[0], doc.clips[0])
  assert.equal(swapShot(doc, 'b', 10), doc)
})

test('a blur that also covers the clips beside it stays, or a face there would show', () => {
  const doc = { clips: [clip('a', 0, 4), clip('b', 10, 12), clip('c', 30, 34)], edit: { overlays: [], boxes: [box('all', 0, 10), box('into', 3, 6), box('on', 4.02, 6.05)] } } as never as Parameters<typeof swapShot>[0]
  assert.deepEqual(swapShot(doc, 'b', 50).edit.boxes!.map((b) => b.id), ['all', 'into'])
})

test('a shot already in the video is marked, a clip that only touches it is not', () => {
  const clips = [clip('a', 0, 4), clip('b', 10, 12)]
  assert.deepEqual([shotUsed(clips, 'b', 'A', 3, 2), shotUsed(clips, 'b', 'A', 4, 2), shotUsed(clips, 'b', 'B', 3, 2), shotUsed(clips, 'b', 'A', 10, 2)], [true, false, false, false])
})

test('the camera moves inside a zoom go with it', () => {
  const doc = { clips: [clip('a', 10, 16, { zooms: [{ id: 'z', t: 12, x: 0.5, y: 0.5, pans: [{ id: 'p', t: 13, x: 0.2, y: 0.2 }] }] })], edit: { overlays: [], boxes: [] } } as never as Parameters<typeof swapShot>[0]
  const [z] = swapShot(doc, 'a', 50).clips[0].edit.zooms
  assert.deepEqual([z.t, z.pans?.[0].t], [52, 53])
})

test('trying shots starts from the project as it was, until something else changes it', () => {
  type D = Parameters<typeof swapShot>[0] & { note?: string }
  const doc = { clips: [clip('a', 0, 4), clip('b', 10, 14)], edit: { overlays: [], boxes: [box('1', 5, 6), box('2', 6, 7)] } } as never as D
  const one = trySwap({ id: 'b', from: doc, last: doc, lost: 0 }, doc, 50)
  assert.equal(one.last.edit.boxes!.length, 0)
  assert.equal(one.lost, 2)
  const back = trySwap(one, one.last, 10) // the first shot again brings its blurs back
  assert.deepEqual([back.last.edit.boxes!.length, back.lost], [2, 0])
  // Someone else's save, or a marker, comes in while the board is open: the next try keeps it.
  const theirs = { ...one.last, note: 'new' }
  const two = trySwap(one, theirs, 70)
  assert.equal(two.last.note, 'new')
  assert.equal(two.last.clips[1].edit.trim.start, 70)
  assert.equal(two.lost, 2) // still gone, still said
})
