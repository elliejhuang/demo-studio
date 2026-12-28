import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ClipState } from '../src/clipOps.ts'
import { fillClipEdit, layout } from '../src/sequence.js'
import { tightenJoins, type Quiet } from '../src/pauses.ts'

const clip = (id: string, start: number, end: number, extra: object = {}, more: object = {}): ClipState => ({ id, media: 'A', edit: { ...fillClipEdit({ zooms: [] }, 200), trim: { start, end }, ...extra }, fit: 'blur', useTest: false, cover: {} as ClipState['cover'], ...more })
const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 0.002, `${a} is not ${b}`)
const all = (cs: ClipState[]) => new Set(cs.map((c) => c.id))
const run = (cs: ClipState[], quiet: Quiet[], ids = all(cs)) => tightenJoins(cs, ids, () => quiet)

// 0..10 talks until 9.4; 20..30 talks from 20.8
const Q: Quiet[] = [{ start: 9.4, end: 20.8 }, { start: 29.9, end: 41 }]

test('the quiet where one talking clip meets the next goes down to 0.3 s', () => {
  const got = run([clip('a', 0, 10), clip('b', 20, 30)], Q)
  assert.equal(got.count, 1)
  near(got.clips[0].edit.trim.end, 9.55)
  near(got.clips[1].edit.trim.start, 20.65)
  near(got.removed, 1.1)
  near(layout(got.clips).total, 18.9)
})

test('all the quiet on one side: only that side is trimmed', () => {
  const got = run([clip('a', 0, 10), clip('b', 20.8, 29)], Q)
  near(got.clips[0].edit.trim.end, 9.7) // the other side has none, so all 0.3 s stays here
  assert.equal(got.clips[1].edit.trim.start, 20.8)
})

test('a short gap, a long silence, and the ends of the video are left alone', () => {
  const cs = [clip('a', 0, 9.6), clip('b', 20.7, 30)]
  assert.deepEqual(run(cs, Q).clips, cs) // 0.3 s in all
  const long = [clip('a', 0, 12), clip('b', 19, 30)]
  assert.deepEqual(run(long, Q).clips, long) // 4.4 s: on purpose
  const one = [clip('a', 0, 10)]
  assert.deepEqual(run(one, Q).clips, one)
})

test('a clip where nobody talks, one not chosen, a muted one, one with a transition and a sped-up one are left alone', () => {
  const a = clip('a', 0, 10)
  for (const [b, ids, quiet] of [
    [clip('b', 20, 30), ['a', 'b'], [{ start: 9.4, end: 100 }]],
    [clip('b', 20, 30), ['a'], Q],
    [clip('b', 20, 30, { videoSound: { on: false, volume: 1 } }), ['a', 'b'], Q],
    [clip('b', 20, 30, {}, { transition: { kind: 'none', duration: 0, soundEarly: 0.5 } }), ['a', 'b'], Q],
    [clip('b', 20, 30, { speeds: [{ id: 's', start: 20, end: 24, rate: 2 }] }), ['a', 'b'], Q],
  ] as [ClipState, string[], Quiet[]][]) assert.deepEqual(run([a, b], quiet, new Set(ids)).clips, [a, b])
})

test('a cut at the end of a clip counts: the quiet that shows is what is trimmed', () => {
  const got = run([clip('a', 0, 15, { cuts: [{ id: 'k', start: 10, end: 15 }] }), clip('b', 20, 30)], Q)
  near(layout(got.clips).total, 18.9)
})
