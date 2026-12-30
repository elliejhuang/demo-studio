// Timeline feel: split selection, whole-clip speed, detached audio, zooming out, rows, filmstrip
// slots (editor/src/clipOps.ts, detach.ts, zoom.ts, rows.ts, frames.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { clipRate, selectionAfterSplit, splitClip, wholeClipSpeed, type ClipState } from '../src/clipOps.ts'
import { clipAudioSources, detachAudio, normalizeClipAudio, volumeLabel, type ClipAudio, type SoundInfo } from '../src/detach.ts'
import { outputTime } from '../src/edit.ts'
import { fillClipEdit } from '../src/sequence.js'
import { cameraAt, cameraTransform, DEFAULT_ZOOM, shrinkBox, ZOOM_MIN } from '../src/zoom.ts'
import { raiseRow, readOrder, ROW_IDS } from '../src/rows.ts'
import { filmSlots, frameHeight, frameStep } from '../src/frames.ts'

const clip = (id: string, media: string, dur: number, extra: Partial<ClipState['edit']> = {}): ClipState => ({
  id,
  media,
  edit: { ...fillClipEdit({ zooms: [] }, dur), ...extra },
  fit: 'blur',
  useTest: false,
  cover: {} as ClipState['cover'],
})
const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`)

test('split keeps the first half selected', () => {
  const before = [clip('a', 'm', 40), clip('b', 'n', 30)]
  const next = splitClip(before, 0, 10, DEFAULT_ZOOM)!
  assert.equal(next.length, 3)
  assert.equal(next[0].id, 'a')
  const sel = selectionAfterSplit({ kind: 'clip', id: 'a#0' }, before, next, 0)
  assert.deepEqual(sel, { kind: 'clip', id: 'a#0' })
  // Something else selected stays as it was.
  assert.deepEqual(selectionAfterSplit({ kind: 'clip', id: 'b#0' }, before, next, 0), { kind: 'clip', id: 'b#0' })
  assert.equal(selectionAfterSplit(null, before, next, 0), null)
})

test('split moves a zoom selection to the half that has the zoom', () => {
  const z = { id: 'z1', t: 20, x: 0.5, y: 0.5, level: 2, easeIn: 0.5, hold: 2, easeOut: 0.5 }
  const before = [clip('a', 'm', 40, { zooms: [z] })]
  const next = splitClip(before, 0, 10, DEFAULT_ZOOM)!
  const sel = selectionAfterSplit({ kind: 'zoom', id: 'z1', clip: 'a' }, before, next, 0)!
  assert.equal(sel.clip, next[1].id)
})

test('whole-clip speed: one section over the trim, one undoable change, 1× clears it', () => {
  const e = clip('a', 'm', 30, { speeds: [{ id: 's0', start: 5, end: 8, rate: 3 }] }).edit
  const fast = wholeClipSpeed(e, 2, 'sp')
  assert.deepEqual(fast.speeds, [{ id: 'sp', start: 0, end: 30, rate: 2 }])
  assert.equal(clipRate(fast), 2)
  near(outputTime(fast, 30), 15)
  const back = wholeClipSpeed(fast, 1)
  assert.deepEqual(back.speeds, [])
  assert.equal(clipRate(back), 1)
  assert.equal(clipRate(e), null) // mixed speeds
})

const info: SoundInfo = { hasSound: true, tracks: [], duration: 40 }

test('detach audio: a block per kept stretch, placed where it plays; the clip goes quiet', () => {
  let n = 0
  const e = clip('a', 'm', 40, { trim: { start: 2, end: 30 }, cuts: [{ id: 'c', start: 10, end: 12 }] }).edit
  const r = detachAudio(e, 'm', 5, info, () => `au${n++}`)!
  assert.equal(r.edit.videoSound.on, false)
  assert.equal(r.edit.soundDetached, true)
  assert.deepEqual(
    r.audio.map((a) => [a.start, a.end, a.offset, a.rate]),
    [
      [5, 13, 2, 1],
      [13, 31, 12, 1],
    ],
  )
  // Already detached, or nothing to detach: nothing happens.
  assert.equal(detachAudio(r.edit, 'm', 5, info), null)
  assert.equal(detachAudio(e, 'm', 5, { ...info, hasSound: false }), null)
})

test('detached audio becomes export sources at its own time and volume', () => {
  const list: ClipAudio[] = [
    { id: 'x', media: 'm', start: 5, end: 20, offset: 0, rate: 1, volume: 0.5 },
    { id: 'y', media: 'm', start: 0, end: 4, offset: 0, rate: 1, volume: 1, muted: true },
    { id: 'z', media: 'm', start: 18, end: 30, offset: 35, rate: 1, volume: 1 },
  ]
  const s = clipAudioSources(list, 25, () => info)
  assert.deepEqual(
    s.map((x) => [x.id, x.at, x.volume, x.runs[0].a, x.runs[0].b]),
    [
      ['x', 5, 0.5, 0, 15],
      ['z', 18, 1, 35, 40], // stops at the recording's end
    ],
  )
})

test('normalizeClipAudio keeps only sensible blocks; volumeLabel reads in % and dB', () => {
  const ok = normalizeClipAudio([{ id: 'a', media: 'm', start: 1, end: 2, offset: 0, rate: 1, volume: 0.5 }, { id: 'b', media: 'm', start: 3, end: 2, offset: 0 }, 'junk'])
  assert.equal(ok.length, 1)
  assert.equal(volumeLabel(1), '100% · 0 dB')
  assert.equal(volumeLabel(0.5), '50% · −6.0 dB')
  assert.equal(volumeLabel(0), '0% · −∞ dB')
})

test('zooming out: below 1× the picture shrinks around the zoom point', () => {
  const z = { id: 'z', t: 4, x: 0.3, y: 0.4, level: 0.6, easeIn: 0.5, hold: 2, easeOut: 0.5 }
  const cam = cameraAt([z], 5, { ...DEFAULT_ZOOM, enabled: true })
  near(cam.scale, 0.6)
  near(cam.cx, 0.3)
  near(cam.cy, 0.4)
  const b = shrinkBox({ x: 0, y: 0, w: 1, h: 1 }, cam)
  near(b.w, 0.6)
  near(b.x, 0.3 * 0.4)
  near(b.y, 0.4 * 0.4)
  // The zoom point stays where it was on the frame.
  near(b.x + b.w * 0.3, 0.3)
  assert.match(cameraTransform(cam), /scale\(0\.6/)
  // Before and after the zoom, nothing changes.
  near(cameraAt([z], 1, { ...DEFAULT_ZOOM, enabled: true }).scale, 1)
  assert.equal(ZOOM_MIN, 0.5)
  assert.deepEqual(shrinkBox({ x: 0, y: 0, w: 1, h: 1 }, { scale: 1.5, cx: 0.5, cy: 0.5 }), { x: 0, y: 0, w: 1, h: 1 })
})

test('rows: what was added comes up under the clips, past Clip audio', () => {
  assert.deepEqual(raiseRow(ROW_IDS, 'zoom'), ['layers', 'text', 'clips', 'audio', 'zoom', 'sound', 'speed'])
  assert.deepEqual(raiseRow(ROW_IDS, 'text'), ['layers', 'clips', 'audio', 'text', 'sound', 'zoom', 'speed'])
  assert.deepEqual(raiseRow(ROW_IDS, 'audio'), ROW_IDS)
  assert.deepEqual(raiseRow(['clips', 'zoom', 'layers', 'speed', 'text', 'sound', 'audio'], 'audio'), ['clips', 'audio', 'zoom', 'layers', 'speed', 'text', 'sound'])
  // An order saved before Clip audio existed gets it after the clips.
  assert.deepEqual(readOrder(JSON.stringify(['layers', 'clips', 'text', 'zoom', 'speed', 'sound'])), ['layers', 'clips', 'audio', 'text', 'zoom', 'speed', 'sound'])
})

test('filmstrip slots: frames at their own width, only near the view, times reused across zooms', () => {
  const s = filmSlots({ a: 0, b: 10, widthPx: 1000, leftPx: 0, viewPx: 500, frameW: 100 })
  assert.equal(s[0].x, 0)
  assert.equal(s.length, 8) // 500 px in view + half a view to spare
  assert.ok(s.every((x, k) => x.x === k * 100))
  const q = frameStep(1)
  assert.equal(q, 0.5)
  assert.ok(s.every((x) => Math.abs(x.t / q - Math.round(x.t / q)) < 1e-9))
  assert.equal(filmSlots({ a: 0, b: 10, widthPx: 1000, leftPx: -5000, viewPx: 500, frameW: 100 }).length, 0)
  assert.equal(frameHeight(60, 2), 120)
  assert.equal(frameHeight(61, 2), 128)
})
