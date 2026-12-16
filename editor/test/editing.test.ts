// Range delete, trim to playhead, nudging, frame rates and auto colour (editor/src/editing.ts,
// editor/src/vlog.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clipRangeAt, matchFps, rippleDelete, shiftPoint, shiftSpan, shiftSpeed, snapFps, trimToPlayhead, type RangeDoc } from '../src/editing.ts'
import type { ClipState } from '../src/clipOps.ts'
import { frameTimes } from '../src/edit.ts'
import { fillClipEdit, layout } from '../src/sequence.js'
import { autoColor, type FrameStats } from '../src/vlog.ts'
import { DEFAULT_ZOOM } from '../src/zoom.ts'
import type { Layer } from '../src/types.ts'

const clip = (id: string, media: string, dur: number, extra: Partial<ClipState['edit']> = {}): ClipState => ({
  id,
  media,
  edit: { ...fillClipEdit({ zooms: [] }, dur), ...extra },
  fit: 'blur',
  useTest: false,
  cover: {} as ClipState['cover'],
})
const layer = (id: string, start: number, end: number): Layer => ({
  id, media: 'L', start, end, offset: 0, rate: 1, box: { x: 0, y: 0, w: 0.3, h: 0.3 }, fit: 'fit', radius: 0, shadow: 0, opacity: 1, sound: { on: true, volume: 1 },
})
const docOf = (clips: ClipState[]): RangeDoc => ({
  clips,
  edit: { overlays: [], sounds: [], music: null },
  comments: [],
  markers: [],
  layers: [],
})
const near = (a: number, b: number, msg?: string) => assert.ok(Math.abs(a - b) < 1e-3, `${msg ?? ''} ${a} vs ${b}`)

test('range delete inside one clip splits it and closes the gap', () => {
  const doc = docOf([clip('a', 'A', 10)])
  const out = rippleDelete(doc, 3, 5, DEFAULT_ZOOM)!
  assert.ok(out)
  near(layout(out.clips).total, 8)
  assert.equal(out.clips.length, 2)
  near(out.clips[0].edit.trim.end, 3)
  near(out.clips[1].edit.trim.start, 5)
  near(out.from, 3)
  near(out.to, 5)
})

test('range delete across a join cuts from both clips', () => {
  const doc = docOf([clip('a', 'A', 4), clip('b', 'B', 6)])
  const out = rippleDelete(doc, 3, 6, DEFAULT_ZOOM)!
  near(layout(out.clips).total, 7)
  assert.deepEqual(out.clips.map((c) => c.media), ['A', 'B'])
  near(out.clips[0].edit.trim.end, 3)
  near(out.clips[1].edit.trim.start, 2)
})

test('range delete removes whole clips inside it and refuses to delete everything', () => {
  const doc = docOf([clip('a', 'A', 2), clip('b', 'B', 2), clip('c', 'C', 2)])
  const out = rippleDelete(doc, 2, 4, DEFAULT_ZOOM)!
  assert.deepEqual(out.clips.map((c) => c.media), ['A', 'C'])
  near(layout(out.clips).total, 4)
  assert.equal(rippleDelete(doc, 0, 6, DEFAULT_ZOOM), null)
  assert.equal(rippleDelete(doc, 3, 3.01, DEFAULT_ZOOM), null)
})

test('range delete respects speed sections (project time, not recording time)', () => {
  const doc = docOf([clip('a', 'A', 10, { speeds: [{ id: 's', start: 0, end: 10, rate: 2 }] })]) // 5 s long
  const out = rippleDelete(doc, 1, 2, DEFAULT_ZOOM)!
  near(layout(out.clips).total, 4)
  near(out.clips[0].edit.trim.end, 2)
  near(out.clips[1].edit.trim.start, 4)
})

test('range delete moves, trims and removes what sits on project time', () => {
  const doc = docOf([clip('a', 'A', 20)])
  doc.edit.overlays = [
    { id: 'before', start: 1, end: 2 },
    { id: 'inside', start: 5.5, end: 6.5 },
    { id: 'intoIt', start: 4, end: 6 },
    { id: 'outOf', start: 6, end: 9 },
    { id: 'across', start: 4, end: 9 },
    { id: 'after', start: 10, end: 11 },
  ].map((o) => ({ ...o, text: o.id, x: 0.5, y: 0.5 })) as RangeDoc['edit']['overlays']
  doc.edit.sounds = [
    { id: 's1', t: 6, sound: 'builtin/pop', volume: 1 },
    { id: 's2', t: 8, sound: 'builtin/pop', volume: 1 },
  ]
  doc.comments = [{ id: 'c1', t: 5.2, x: 0, y: 0, text: 'x', createdAt: '', resolved: false }]
  doc.markers = [
    { id: 'm1', t: 4.9 },
    { id: 'm2', t: 12 },
  ]
  doc.layers = [layer('lin', 5.2, 6.8), layer('lstart', 6, 10), layer('lend', 2, 6), layer('lacross', 2, 10), layer('lafter', 8, 9)]
  const out = rippleDelete(doc, 5, 7, DEFAULT_ZOOM)!
  const o = Object.fromEntries(out.edit.overlays.map((x) => [x.id, x]))
  assert.equal(o.inside, undefined)
  assert.deepEqual([o.before.start, o.before.end], [1, 2])
  assert.deepEqual([o.intoIt.start, o.intoIt.end], [4, 5])
  assert.deepEqual([o.outOf.start, o.outOf.end], [5, 7])
  assert.deepEqual([o.across.start, o.across.end], [4, 7])
  assert.deepEqual([o.after.start, o.after.end], [8, 9])
  assert.deepEqual(out.edit.sounds.map((s) => [s.id, s.t]), [['s2', 6]])
  assert.equal(out.comments.length, 0)
  assert.deepEqual(out.markers.map((m) => [m.id, m.t]), [['m1', 4.9], ['m2', 10]])
  const l = Object.fromEntries(out.layers.map((x) => [x.id, x]))
  assert.equal(l.lin, undefined)
  assert.deepEqual([l.lstart.start, l.lstart.end, l.lstart.offset], [5, 8, 1])
  assert.deepEqual([l.lend.start, l.lend.end], [2, 5])
  assert.deepEqual([l.lacross.start, l.lacross.end, l.lacross.offset], [2, 8, 0])
  assert.deepEqual([l.lafter.start, l.lafter.end], [6, 7])
})

test('X: the clip under the playhead as a range', () => {
  const clips = [clip('a', 'A', 4), clip('b', 'B', 6)]
  assert.deepEqual(clipRangeAt(clips, 1), { start: 0, end: 4 })
  assert.deepEqual(clipRangeAt(clips, 4), { start: 4, end: 10 })
  assert.deepEqual(clipRangeAt(clips, 10), { start: 4, end: 10 })
})

test('trim to playhead: start and end of the clip under it, ripple', () => {
  const dur = () => 10
  const clips = [clip('a', 'A', 4), clip('b', 'B', 10)]
  const s = trimToPlayhead(clips, 6, 'start', dur)!
  near(s.clips[1].edit.trim.start, 2)
  near(layout(s.clips).total, 12)
  assert.equal(s.index, 1)
  const e = trimToPlayhead(clips, 6, 'end', dur)!
  near(e.clips[1].edit.trim.end, 2)
  near(layout(e.clips).total, 6)
  // At a clip's very edge there's nothing to trim.
  assert.equal(trimToPlayhead(clips, 4, 'start', dur), null)
  assert.equal(trimToPlayhead(clips, 4, 'end', dur), null)
})

test('trim to playhead works on a piece of a clip with cuts', () => {
  const clips = [clip('a', 'A', 10, { cuts: [{ id: 'k', start: 4, end: 6 }] })] // pieces 0-4, 6-10
  const e = trimToPlayhead(clips, 5, 'end', () => 10)! // project 5 = recording 7
  near(e.r, 7)
  near(layout(e.clips).total, 5)
  assert.ok(e.clips[0].edit.cuts.some((c) => Math.abs(c.start - 7) < 1e-6 && Math.abs(c.end - 10) < 1e-6) || Math.abs(e.clips[0].edit.trim.end - 7) < 1e-6)
})

test('nudging clamps inside its bounds and keeps lengths', () => {
  assert.deepEqual(shiftSpan(1, 3, 1 / 30, 0, 10), { start: 1.033333, end: 3.033333 })
  assert.deepEqual(shiftSpan(0.01, 2, -1, 0, 10), { start: 0, end: 1.99 })
  assert.deepEqual(shiftSpan(8, 10, 1, 0, 10), { start: 8, end: 10 })
  assert.equal(shiftPoint(0.02, -10 / 30, 0, 5), 0)
  assert.equal(shiftPoint(4.99, 1, 0, 5), 5)
  const sp = [
    { id: 'a', start: 1, end: 2, rate: 2 },
    { id: 'b', start: 2.5, end: 3, rate: 2 },
  ]
  const moved = shiftSpeed(sp, 'a', 1, { start: 0, end: 10 })
  assert.deepEqual([moved[0].start, moved[0].end], [1.5, 2.5]) // stops at b
  const back = shiftSpeed(sp, 'a', -5, { start: 0.5, end: 10 })
  assert.deepEqual([back[0].start, back[0].end], [0.5, 1.5]) // stops at the trim
})

test('frame rates: snapping and match source', () => {
  assert.equal(snapFps(29.97), 30)
  assert.equal(snapFps(23.976), 24)
  assert.equal(snapFps(59.94), 60)
  assert.equal(snapFps(120), 60)
  assert.equal(snapFps(0), 30)
  assert.equal(matchFps([{ fps: 60 }, { fps: 29.97 }]), 60)
  assert.equal(matchFps([{ fps: 24 }, { fps: 30, still: true }]), 24)
  assert.equal(matchFps([{ fps: 30, still: true }]), 30)
  assert.equal(matchFps([]), 30)
})

test('frame times: frame count and timing follow the rate', () => {
  const e = fillClipEdit({ zooms: [], speeds: [{ id: 's', start: 2, end: 4, rate: 2 }] }, 4) // 2 + 1 = 3 s
  for (const fps of [24, 30, 60]) {
    const f = frameTimes([e], fps)
    assert.equal(f.length, 3 * fps, `${fps} fps`)
    near(f[fps].t, 1) // one second in
    near(f[2 * fps + fps / 2].t, 3) // the sped-up part: 2.5 s in shows recording 3 s
  }
})

test('auto colour: dark, flat and blue footage is evened out gently; good footage untouched', () => {
  const good: FrameStats = { yavg: 120, ylow: 40, yhigh: 190, satavg: 30, uavg: 128, vavg: 128 }
  assert.equal(autoColor([good, good]), undefined)
  const dark = autoColor([{ ...good, yavg: 50, ylow: 20, yhigh: 110 }])!
  assert.ok(dark.brightness! > 0 && dark.brightness! <= 30, `brightness ${dark.brightness}`)
  assert.ok(dark.contrast! > 0 && dark.contrast! <= 30, `contrast ${dark.contrast}`)
  const blue = autoColor([{ ...good, uavg: 138, vavg: 122 }])!
  assert.ok(blue.warmth! > 0 && blue.warmth! <= 30, `warmth ${blue.warmth}`)
  const orange = autoColor([{ ...good, uavg: 120, vavg: 136 }])!
  assert.ok(orange.warmth! < 0)
  const washed = autoColor([{ ...good, satavg: 5 }])!
  assert.ok(washed.saturation! > 0 && washed.saturation! <= 20)
  // Everyday phone footage (a grey day, a near-neutral cast) is left alone.
  assert.equal(autoColor([{ yavg: 120, ylow: 58, yhigh: 215, satavg: 9.7, uavg: 125.9, vavg: 129.6 }]), undefined)
  // Black and white stays black and white; a flat white page gets no contrast boost.
  assert.equal(autoColor([{ ...good, satavg: 1 }]), undefined)
  assert.equal(autoColor([{ ...good, ylow: 200, yhigh: 230, yavg: 150 }])?.contrast, undefined)
  // Every value is a multiple of 5 within the steppers' range.
  for (const c of [dark, blue, orange, washed]) for (const v of Object.values(c)) assert.ok(v % 5 === 0 && Math.abs(v) <= 30)
  assert.equal(autoColor([]), undefined)
})
