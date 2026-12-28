// "Someone's face may show": what counts as new footage, and when a face in it is worth a word.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ClipState } from '../src/clipOps.ts'
import { bareFace, freshIn, looksPerSecond, shownIn, type Face } from '../src/faces.ts'
import type { MaskBox } from '../src/masks.ts'
import { fillClipEdit } from '../src/sequence.js'

const clip = (id: string, start: number, end: number, more: object = {}): ClipState => ({ id, media: 'A', edit: { ...fillClipEdit({ trim: { start, end }, zooms: [] }, 60), ...more }, fit: 'blur', useTest: false, cover: {} as ClipState['cover'] })
const face = (t: number, x: number, h = 0.2, c = 0.9): Face => ({ t, x, y: 0.3, w: h * 0.6, h, c })
const blur = (start: number, end: number, x: number): MaskBox => ({ id: 'b', kind: 'blur', start, end, x: x - 0.05, y: 0.2, w: 0.3, h: 0.5 })
const me = [10, 11, 12, 13, 14, 15, 16].map((t) => face(t, 0.4))
const was = [clip('a', 10, 14)]
const longer = clip('a', 10, 17)
const fresh = () => freshIn([longer], shownIn(was))[0]
const say = (faces: Face[], boxes: MaskBox[] = [], c = longer, f = fresh(), aspect = 16 / 9) => bareFace(f, faces, c, 100, boxes, aspect)

test('new footage: a clip made longer, a cut put back, a new shot; not a move, a split or an undo', () => {
  assert.deepEqual(fresh().added, [{ a: 14, b: 17 }])
  const cut = clip('a', 10, 14, { cuts: [{ id: 'c', start: 11, end: 12 }] })
  assert.deepEqual(freshIn(was, shownIn([cut]))[0].added, [{ a: 11, b: 12 }])
  assert.equal(freshIn([clip('b', 30, 33), ...was], shownIn(was)).length, 1)
  assert.deepEqual(freshIn([clip('x', 12, 14), clip('a', 10, 12)], shownIn(was)), [])
  assert.deepEqual(freshIn([longer], shownIn(was, shownIn([longer]))), [])
})
test('someone new beside the person already there is worth a word, at the first moment they show', () => {
  assert.equal(say(me), null)
  assert.equal(say([...me, face(16, 0.8), face(15, 0.8)]), 105)
})
test('not when a blur covers them, they are small and far away, or it may not be a face', () => {
  assert.equal(say([...me, face(15, 0.8)], [blur(104, 107, 0.8)]), null)
  assert.equal(say([...me, face(15, 0.8)], [blur(100, 104, 0.8)]), 105)
  assert.equal(say([...me, face(15, 0.8, 0.04)]), null)
  assert.equal(say([...me, face(15, 0.8, 0.2, 0.3)]), null)
})
test('someone walking into a shot with nobody in it is worth a word', () => assert.equal(say([face(16, 0.5)]), 106))
test('a whole new shot: one face is likely you, two are not', () => {
  const c = clip('n', 30, 33), f = freshIn([...was, c], shownIn(was))[0]
  assert.equal(say([face(31, 0.4)], [], c, f), null)
  assert.equal(say([face(31, 0.4), face(31, 0.8)], [], c, f), 101)
})
test('on a tall phone picture, size goes by the width', () => {
  assert.equal(say([...me, face(15, 0.8, 0.045)], [], longer, fresh(), 9 / 16), 105)
})
test('a lot of new footage is looked at more thinly', () => {
  assert.equal(looksPerSecond(fresh()), 3)
  assert.equal(looksPerSecond({ id: '', media: '', added: [{ a: 0, b: 2700 }], rest: [] }), 0.5)
})
