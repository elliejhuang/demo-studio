// Blurs, music and detached sound stay with their footage: when a range is deleted, and when a clip is made longer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rippleDelete, type RangeDoc } from '../src/editing.ts'
import type { ClipState } from '../src/clipOps.ts'
import { fillClipEdit, followFootage } from '../src/sequence.js'
import { DEFAULT_ZOOM } from '../src/zoom.ts'

const clip = (id: string, media: string, dur: number, extra: Partial<ClipState['edit']> = {}): ClipState => ({
  id, media, edit: { ...fillClipEdit({ zooms: [] }, dur), ...extra }, fit: 'blur', useTest: false, cover: {} as ClipState['cover'],
})
const box = (id: string, start: number, end: number, keys?: { t: number; x: number }[]) => ({
  id, kind: 'blur', start, end, x: keys?.[0].x ?? 0.4, y: 0.4, w: 0.1, h: 0.1, shape: 'ellipse', amount: 12, feather: 0.1,
  ...(keys ? { keys: keys.map((k) => ({ t: k.t, x: k.x, y: 0.4, w: 0.1, h: 0.1 })) } : {}),
})
const docOf = (clips: ClipState[], edit: object): RangeDoc => ({ clips, edit: { overlays: [], sounds: [], music: null, ...edit } as RangeDoc['edit'], comments: [], markers: [], layers: [] })
const near = (a: number, b: number, msg = '') => assert.ok(Math.abs(a - b) < 0.02, `${msg} ${a} vs ${b}`)
type B = ReturnType<typeof box>

test('deleting a range moves the blurs after it, and takes out the part of a blur inside it', () => {
  const doc = docOf([clip('a', 'A', 20)], { boxes: [box('before', 1, 2), box('inside', 5.5, 6.5), box('into', 4, 6), box('across', 4, 9), box('after', 10, 11)] })
  const out = rippleDelete(doc, 5, 7, DEFAULT_ZOOM)!
  const b = Object.fromEntries((out.edit.boxes as unknown as B[]).map((x) => [x.id, x]))
  assert.equal(b.inside, undefined)
  near(b.before.start, 1); near(b.before.end, 2)
  near(b.into.start, 4); near(b.into.end, 5)
  near(b.across.start, 4); near(b.across.end, 7)
  near(b.after.start, 8); near(b.after.end, 9)
})

test('a moving blur is still over the same face after a range is deleted before it', () => {
  const doc = docOf([clip('a', 'A', 20)], { boxes: [box('m', 10, 12, [{ t: 10, x: 0.1 }, { t: 12, x: 0.5 }])] })
  const m = (rippleDelete(doc, 5, 7, DEFAULT_ZOOM)!.edit.boxes as unknown as (B & { keys: { t: number; x: number }[] })[])[0]
  assert.deepEqual(m.keys.map((k) => [Math.round(k.t * 100) / 100, k.x]), [[8, 0.1], [10, 0.5]])
})

test('deleting a range moves music after it, shortens music across it, removes music inside it', () => {
  const m = (id: string, start: number, end?: number) => ({ id, sound: 'library/x.mp3', start, ...(end === undefined ? {} : { end }), volume: 0.3, fadeIn: 1, fadeOut: 1, offset: 2 })
  const doc = docOf([clip('a', 'A', 20)], { music: [m('inside', 5.2, 6.8), m('across', 0, 10), m('starts', 6, 12), m('after', 13, 15), m('toTheEnd', 1)] })
  const r = Object.fromEntries((rippleDelete(doc, 5, 7, DEFAULT_ZOOM)!.edit.music as { id: string; start: number; end?: number; offset: number }[]).map((x) => [x.id, x]))
  assert.equal(r.inside, undefined)
  assert.deepEqual([r.across.start, r.across.end], [0, 8])
  assert.deepEqual([r.starts.start, r.starts.end, r.starts.offset], [5, 10, 3])
  assert.deepEqual([r.after.start, r.after.end], [11, 13])
  assert.deepEqual([r.toTheEnd.start, r.toTheEnd.end], [1, undefined])
})

test('deleting a range keeps detached sound with its picture, cut where the picture is cut', () => {
  const a = (id: string, start: number, end: number) => ({ id, media: 'A', offset: start, start, end, volume: 1 })
  const doc = docOf([clip('a', 'A', 20)], { audio: [a('inside', 5.2, 6.8), a('across', 2, 10), a('after', 12, 14)] })
  const out = (rippleDelete(doc, 5, 7, DEFAULT_ZOOM)!.edit.audio as { id: string; start: number; end: number; offset: number }[]).map((x) => [x.start, x.end, x.offset])
  assert.deepEqual(out, [[2, 5, 2], [5, 8, 7], [10, 12, 12]])
})

const longer = (c: ClipState, trim: { start: number; end: number }): ClipState => ({ ...c, edit: { ...c.edit, trim } })
const follow = (from: ClipState[], to: ClipState[], boxes: object[]) => {
  const e = { overlays: [], sounds: [], music: null, boxes }
  return followFootage({ clips: from, edit: e, comments: [] }, { clips: to, edit: e, comments: [] }).edit.boxes as B[]
}

test('a blur that runs to the end of its clip grows when the clip is made longer', () => {
  const a = clip('a', 'A', 20, { trim: { start: 2, end: 6 } }), b = clip('b', 'B', 5)
  const out = follow([a, b], [longer(a, { start: 2, end: 9 }), b], [box('x', 1, 4, [{ t: 1, x: 0.2 }, { t: 4, x: 0.5 }])])
  assert.equal(out.length, 1)
  near(out[0].start, 1); near(out[0].end, 7)
  const out2 = follow([a, b], [longer(a, { start: 2, end: 9 }), b], [box('x', 0, 3.99), box('next', 4, 6)])
  near(out2[0].end, 7); near(out2[1].start, 7); near(out2[1].end, 9)
})

test('a blur that starts with its clip grows when more of the start is shown', () => {
  const a = clip('a', 'A', 5), b = clip('b', 'B', 20, { trim: { start: 8, end: 12 } })
  const out = follow([a, b], [a, longer(b, { start: 6, end: 12 })], [box('x', 5, 7)])
  near(out[0].start, 5); near(out[0].end, 9)
})

test('a blur that stops before the end of its clip does not grow, and nothing grows when the clip gets shorter', () => {
  const a = clip('a', 'A', 20, { trim: { start: 0, end: 6 } })
  const out = follow([a], [longer(a, { start: 0, end: 9 })], [box('x', 1, 4)])
  near(out[0].start, 1); near(out[0].end, 4)
  const s = follow([a], [longer(a, { start: 0, end: 5 })], [box('x', 1, 6)])
  near(s[0].end, 5)
})

test('a blur grows over footage put back from a cut', () => {
  const cut = (start: number, end: number) => [{ id: 'k', start, end }]
  const a = clip('a', 'A', 10, { cuts: cut(4, 7) } as Partial<ClipState['edit']>)
  const out = follow([a], [{ ...a, edit: { ...a.edit, cuts: cut(5, 7) } } as ClipState], [box('x', 2, 4)])
  near(out[0].start, 2); near(out[0].end, 5)
})

const boxesAfter = (from: ClipState[], to: ClipState[], boxes: object[], opts = {}) =>
  followFootage({ clips: from, edit: { overlays: [], sounds: [], music: null, boxes } as never, comments: [] }, { clips: to, edit: { overlays: [], sounds: [], music: null, boxes } as never, comments: [] }, opts).edit.boxes as unknown as B[]
const covers = (boxes: B[], a: number, b: number) => { for (let t = a + 0.001; t < b; t += 1 / 120) assert.ok(boxes.some((m) => t >= m.start && t < m.end), `bare at ${t.toFixed(3)}: ${boxes.map((m) => `${m.start}-${m.end}`)}`) }

test('a blur across two clips grows where the second one now starts earlier', () => {
  const a = clip('a', 'A', 10), b = clip('b', 'B', 20, { trim: { start: 5, end: 10 } })
  covers(boxesAfter([a, b], [a, { ...b, edit: { ...b.edit, trim: { start: 3, end: 10 } } }], [box('x', 8, 12)]), 8, 14)
})

test('a blur across a cut covers all of it when the cut, or a part of it, is put back', () => {
  const c = clip('c', 'C', 20, { trim: { start: 0, end: 10 }, cuts: [{ id: 'k', start: 4, end: 6 }] })
  for (const cuts of [[], [{ id: 'k', start: 4, end: 5 }], [{ id: 'k', start: 5, end: 6 }]])
    covers(boxesAfter([c], [{ ...c, edit: { ...c.edit, cuts } }], [box('x', 2, 6)]), 2, 8 - cuts.reduce((n, k) => n + k.end - k.start, 0))
})

test('a copy pasted between two pieces of a clip does not take the blur of the second piece', () => {
  const x = clip('x', 'M', 10, { cuts: [{ id: 'k', start: 4, end: 6 }] })
  const part = (id: string, start: number, end: number) => clip(id, 'M', 10, { trim: { start, end } })
  // pieces 0-4 and 6-10; the copy goes between them, so the second piece becomes a clip of its own
  const to = [part('x', 0, 4), part('copy', 6, 10), part('rest', 6, 10)]
  const got = boxesAfter([x], to, [box('b', 4, 8)], { copies: ['copy'] })
  assert.deepEqual(got.map((m) => [m.start, m.end]), [[8, 12]])
  // put before it all, or after it all, the original keeps its own too
  assert.deepEqual(boxesAfter([x], [part('copy', 6, 10), x], [box('b', 4, 8)], { copies: ['copy'] }).map((m) => [m.start, m.end]), [[8, 12]])
})
