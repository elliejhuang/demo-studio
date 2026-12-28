// A copied clip, and a held frame, keep the blurs that were over them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxesFrom, boxesHeld, boxesOver } from '../src/carryBlurs.ts'
import { boxAt, reachCuts, type MaskBox } from '../src/masks.ts'

const box = (id: string, start: number, end: number, keys?: [number, number][]): MaskBox => ({
  id, kind: 'blur', start, end, x: keys?.[0][1] ?? 0.4, y: 0.4, w: 0.1, h: 0.1, shape: 'ellipse', amount: 12,
  ...(keys ? { keys: keys.map(([t, x]) => ({ t, x, y: 0.4, w: 0.1, h: 0.1 })) } : {}),
})
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-3, `${a} vs ${b}`)

test('a copy takes the part of each blur over it, look and all', () => {
  const b = boxesOver([box('in', 5, 6), box('across', 2, 9), box('before', 1, 4), box('after', 8, 9)], 4, 8)
  assert.deepEqual(b.map((m) => [m.id, m.start, m.end]), [['in', 1, 2], ['across', 0, 4]])
  assert.equal(b[0].shape, 'ellipse'); assert.equal(b[0].amount, 12)
})

test("a neighbour's blur that runs a frame over the join isn't taken", () => {
  assert.deepEqual(boxesOver([box('n', 1, 4.03)], 4, 8), [])
})

test('a moving blur is over the same spot in the copy, all the way through', () => {
  const m = box('m', 2, 10, [[3, 0.1], [9, 0.7]])
  const [c] = boxesFrom(boxesOver([m], 4, 8), 20, () => 'new')
  assert.equal(c.id, 'new')
  for (let t = 4; t <= 8; t += 0.1) near(boxAt(c, t + 16).x, boxAt(m, t).x)
  assert.ok(c.keys!.every((k) => k.t >= c.start && k.t <= c.end))
})

test('nothing over the clip, nothing copied', () => {
  assert.deepEqual(boxesOver([], 0, 4), []); assert.deepEqual(boxesOver(undefined, 0, 4), [])
})

test('a held frame keeps its blur over the still and after it, as one blur', () => {
  const was = [box('b', 1, 5), box('later', 6, 7)]
  const now = [box('b', 1, 3), box('b-2', 5, 7), box('later', 8, 9)]
  const out = boxesHeld(was, now, 3, 3, 2)
  assert.deepEqual(out.map((m) => [m.id, m.start, m.end]).sort(), [['b', 1, 7], ['later', 8, 9]])
})

test('a moving blur stands still over the still, then carries on', () => {
  const m = box('m', 0, 6, [[0, 0.1], [6, 0.7]])
  const [h] = boxesHeld([m], [], 3, 3, 2)
  for (const t of [0, 1, 2, 2.9]) near(boxAt(h, t).x, boxAt(m, t).x)
  for (const t of [3, 4, 5]) near(boxAt(h, t).x, boxAt(m, 3).x)
  for (const t of [5.1, 6, 8]) near(boxAt(h, t).x, boxAt(m, t - 2).x)
})

test('a still in a place with no blur changes nothing', () => {
  const now = [box('b', 1, 2)]
  assert.equal(boxesHeld([box('b', 1, 2)], now, 4, 4, 2), now)
})

test('a held frame made longer is blurred to its new end', async () => {
  const { fillClipEdit, followFootage } = await import('../src/sequence.js')
  const clip = (id: string, media: string, start: number, end: number, dur: number) => ({ id, media, edit: fillClipEdit({ trim: { start, end }, zooms: [] }, dur) })
  const doc = (hold: number, boxes: MaskBox[]) => ({ clips: [clip('a', 'A', 0, 3, 20), clip('s', 'S', 0, hold, 10), clip('b', 'A', 3, 6, 20)], edit: { overlays: [], sounds: [], boxes }, comments: [] })
  const held = boxesHeld([box('m', 1, 5, [[1, 0.1], [5, 0.5]])], [], 3, 3, 2)
  const out = (followFootage as (a: object, b: object) => { edit: { boxes: MaskBox[] } })(doc(2, held), doc(6, held)).edit.boxes.sort((a, b) => a.start - b.start)
  const covered = (t: number) => out.find((m) => t >= m.start && t < m.end)
  for (let t = 1.02; t < 10.98; t += 0.1) assert.ok(covered(t), `bare at ${t.toFixed(2)}: ${JSON.stringify(out.map((m) => [m.start, m.end]))}`)
  for (const t of [3.5, 5, 7, 8.9]) near(boxAt(covered(t)!, t).x, 0.3)
})

test('a copied moving blur keeps its last spot when its last key is right on the end of the clip', () => {
  const m = box('m', 0, 6, [[2, 0.1], [4, 0.5]])
  const [c] = boxesOver([m], 0, 4)
  for (let t = 0; t < 4; t += 0.1) near(boxAt(c, t).x, boxAt(m, t).x)
})

test("a frame held at a clip's first or last frame has the blur that is drawn there, and not its neighbour's", () => {
  const slots = [{ start: 0, end: 4 }, { start: 4, end: 8 }]
  // drawn from the cut, as it starts less than a frame or two after it
  assert.ok(boxesHeld(reachCuts([box('f', 4.03, 8)], slots), [box('f', 6.03, 10)], 4, 4, 2, slots[1]).some((b) => b.start <= 4 && b.end >= 6))
  assert.ok(boxesHeld(reachCuts([box('f', 4, 7.97)], slots), [box('f', 4, 7.97)], 7.98, 8, 2, slots[1]).some((b) => b.start <= 8 && b.end >= 10))
  const before = [box('n', 1, 3.98)]
  assert.deepEqual(boxesHeld(reachCuts(before, slots), before, 4, 4, 2, slots[1]), before)
})
