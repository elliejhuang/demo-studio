// A recorder take's extras (editor/src/recorder.ts): its mic and computer sound through the
// clip's timing, the shortcut pills, the cursor's shape and the camera bubble.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audioPlan, clipGainAt, type AudioSource, type PlanClip } from '../src/audio.ts'
import { cursorTypeAt } from '../src/cursor.ts'
import { fillClipEdit, layout, normalizeLayer, openClip } from '../src/sequence.js'
import {
  KEY_SECONDS,
  bubbleBox,
  bubbleLayer,
  bubbleScale,
  followTime,
  hideKey,
  isHiddenKey,
  keyCaps,
  keyPillAt,
  keySettingsOf,
  recTracks,
  trackSound,
} from '../src/recorder.ts'
import { DEFAULT_ZOOM, cameraAt } from '../src/zoom.ts'
import type { EditState } from '../src/edit.ts'
import type { EventsFile } from '../src/types.ts'

const near = (a: number | null | undefined, b: number, eps = 1e-6) => assert.ok(a != null && Math.abs(a - b) < eps, `${a} ≈ ${b}`)

// When file time x of a source is heard in the finished video, the way the export plays it:
// the file is delayed by `start` (so its time is recording time), then the runs are played
// end to end from `at`. Null: x falls in footage that was cut or trimmed off.
function heardAt(s: AudioSource, x: number): number | null {
  const r = x + (s.start ?? 0)
  let out = s.at
  for (const run of s.runs) {
    if (r >= run.a && r < run.b) return out + (r - run.a) / run.rate
    out += (run.b - run.a) / run.rate
  }
  return null
}

const take = (extra: Partial<EventsFile> = {}): EventsFile => ({
  version: 1,
  video: { file: 'recording.mp4', width: 1920, height: 1080, fps: 60, duration: 12 },
  source: { kind: 'window' },
  stats: { clicks: 0, cursorSamples: 0, clickSource: 'event-tap', droppedFrames: 0 },
  events: [],
  ...extra,
})
const withTracks = take({
  audio: [
    { file: 'mic.wav', source: 'mic', start: 0.5, duration: 11.5 },
    { file: 'system.wav', source: 'system', start: 1.25, duration: 10 },
  ],
})

test('recTracks reads the sound files, one per source, and ignores odd entries', () => {
  const t = recTracks(take({ audio: [...withTracks.audio!, { file: '../x.wav', source: 'mic', start: 0, duration: 1 }, { file: 'm2.wav', source: 'mic', start: 0, duration: 1 }] }))
  assert.deepEqual(
    t.map((x) => [x.source, x.file, x.start]),
    [
      ['mic', 'mic.wav', 0.5],
      ['system', 'system.wav', 1.25],
    ],
  )
  assert.deepEqual(recTracks(take()), [])
})

test('mic and system sound follow the trim, cuts and speed sections, from their start offsets', () => {
  // Clip 1: 2 s of another recording. Clip 2: the take, trimmed to 1..9, 3..4 cut, 5..7 at 2x.
  const before: EditState = fillClipEdit({ trim: { start: 0, end: 2 }, zooms: [] }, 2)
  const edit: EditState = fillClipEdit({ trim: { start: 1, end: 9 }, cuts: [{ id: 'k', start: 3, end: 4 }], speeds: [{ id: 's', start: 5, end: 7, rate: 2 }], zooms: [] }, 12)
  const clips = [
    { id: 'a', edit: before },
    { id: 'b', edit },
  ]
  const lay = layout(clips)
  const plan = audioPlan(
    [
      { media: 'other', edit: before, clicks: [], hasSound: false },
      { media: 'take', edit, clicks: [], hasSound: false, tracks: recTracks(withTracks), cleanVoice: true } satisfies PlanClip,
    ],
    { overlays: [], sounds: [], music: null },
    lay,
  )
  const mic = plan.sources!.find((s) => s.track === 'mic')!
  const sys = plan.sources!.find((s) => s.track === 'system')!
  assert.equal(mic.file, 'mic.wav')
  assert.equal(mic.start, 0.5)
  assert.equal(mic.at, 2)
  assert.equal(mic.clean, true, 'Clean up voice goes on the mic')
  assert.equal(sys.clean, undefined, '…not on the computer sound')
  // Mic file time 2.0 = recording 2.5: 1.5 s into the kept footage.
  near(heardAt(mic, 2.0), 2 + 1.5)
  // Mic file time 4.0 = recording 4.5: after the 1 s cut.
  near(heardAt(mic, 4.0), 2 + 2 + 0.5)
  // Mic file time 5.5 = recording 6.0: one second into the 2x section plays in half a second.
  near(heardAt(mic, 5.5), 2 + 2 + 1 + 0.5)
  // Inside the cut, or before the trim: never heard.
  assert.equal(heardAt(mic, 2.8), null)
  assert.equal(heardAt(mic, 0.2), null)
  // The computer sound starts later in the recording, so the same file time lands later.
  near(heardAt(sys, 1.5), 2 + (2.75 - 1))
  assert.equal(heardAt(sys, 2.0), null) // recording 3.25: in the cut
  near(heardAt(sys, 4.75), 2 + 2 + 1 + 0.5) // recording 6.0 again
  // Everything stops where the clip's picture stops.
  const len = mic.runs.reduce((n, r) => n + (r.b - r.a) / r.rate, 0)
  near(mic.at + len, lay.total)
})

test('a mic that is off makes no source; volume is carried; the clip gain looks at the right source', () => {
  const edit: EditState = { ...fillClipEdit({ trim: { start: 0, end: 10 }, zooms: [] }, 12), micSound: { on: false, volume: 1 }, systemSound: { on: true, volume: 0.4 } }
  const lay = layout([{ id: 'b', edit }])
  const plan = audioPlan([{ media: 'take', edit, clicks: [], hasSound: false, tracks: recTracks(withTracks) }], { overlays: [], sounds: [], music: null }, lay, [], { fades: { in: 1 } })
  assert.deepEqual(
    plan.sources!.map((s) => [s.track, s.volume]),
    [['system', 0.4]],
  )
  near(clipGainAt(plan, 0, 0.5, 'system'), 0.5) // half way through the fade in
  assert.deepEqual(trackSound({}, 'mic'), { on: true, volume: 1 })
})

test('the clip edit keeps the mic, computer sound and hidden shortcuts through open and save', () => {
  const saved = { edit: { trim: { start: 0, end: 5 }, splits: [], cuts: [], speeds: [], zooms: [], micSound: { on: false, volume: 0.5 }, hiddenKeys: [1.5] } }
  const { edit } = openClip(saved, { events: [], video: { duration: 12 } })
  assert.deepEqual(edit.micSound, { on: false, volume: 0.5 })
  assert.deepEqual(edit.hiddenKeys, [1.5])
  assert.equal(edit.systemSound, undefined, 'left out stays left out')
})

test('shortcut pill: which one shows at t, and how it fades', () => {
  const keys = [
    { t: 1.0, label: '⌘C' },
    { t: 1.5, label: '⌘V' },
    { t: 5.0, label: '⌥⇧↑' },
  ]
  assert.equal(keyPillAt(keys, 0.9), null)
  const start = keyPillAt(keys, 1.0)!
  assert.equal(start.label, '⌘C')
  assert.equal(start.alpha, 0) // fades in…
  near(start.scale, 0.9) // …and grows in
  const mid = keyPillAt(keys, 1.07)!
  assert.ok(mid.alpha > 0 && mid.alpha < 1 && mid.scale > 0.9 && mid.scale < 1)
  const full = keyPillAt(keys, 1.3)!
  assert.equal(full.alpha, 1)
  assert.equal(full.scale, 1)
  // The next shortcut replaces it at once, with a small pop rather than a fade from nothing.
  const swap = keyPillAt(keys, 1.5)!
  assert.equal(swap.label, '⌘V')
  assert.equal(swap.alpha, 1)
  near(swap.scale, 0.95)
  // It fades out over its last moment, then is gone.
  const late = keyPillAt(keys, 1.5 + KEY_SECONDS - 0.1)!
  assert.ok(late.alpha > 0 && late.alpha < 1)
  assert.equal(keyPillAt(keys, 1.5 + KEY_SECONDS + 0.01), null)
  // A shortcut on its own fades in fresh.
  assert.equal(keyPillAt(keys, 5.0)!.alpha, 0)
  assert.equal(keyPillAt(keys, 5.3)!.label, '⌥⇧↑')
})

test('a hidden shortcut shows no pill, and the one before it stays up', () => {
  const keys = [
    { t: 1.0, label: '⌘C' },
    { t: 1.5, label: '⌘V' },
  ]
  assert.equal(keyPillAt(keys, 1.6, [1.5])!.label, '⌘C')
  assert.equal(keyPillAt(keys, 2.3, [1.5]), null)
  assert.equal(keyPillAt(keys, 1.6, [1.0])!.alpha < 1, true, '⌘V fades in fresh when ⌘C is hidden')
  const edit = fillClipEdit({ trim: { start: 0, end: 5 }, zooms: [] }, 5)
  const hid = hideKey(edit, 1.5004, true)
  assert.deepEqual(hid.hiddenKeys, [1.5])
  assert.ok(isHiddenKey(hid, 1.5))
  assert.equal(hideKey(hid, 1.5, false).hiddenKeys, undefined)
})

test('key caps and settings', () => {
  assert.deepEqual(keyCaps('⌘C'), ['⌘', 'C'])
  assert.deepEqual(keyCaps('⇧⌘4'), ['⇧', '⌘', '4'])
  assert.deepEqual(keyCaps('⌃Space'), ['⌃', 'Space'])
  assert.deepEqual(keySettingsOf(undefined), { show: true, size: 1 })
  assert.deepEqual(keySettingsOf({ show: false, size: 9 }), { show: false, size: 2 })
})

test('cursor type lookup at time t', () => {
  const types = [
    { t: 0, type: 'arrow' },
    { t: 1.2, type: 'pointingHand' },
    { t: 2.95, type: 'iBeam' },
    { t: 4, type: 'resizeLeftRight' },
    { t: 5, type: 'other' },
  ]
  assert.equal(cursorTypeAt(types, 0.5), 'arrow')
  assert.equal(cursorTypeAt(types, 1.2), 'hand')
  assert.equal(cursorTypeAt(types, 2.9), 'hand')
  assert.equal(cursorTypeAt(types, 3), 'ibeam')
  assert.equal(cursorTypeAt(types, 4.5), 'arrow', 'shapes we do not draw stay arrows')
  assert.equal(cursorTypeAt(types, 9), 'arrow', 'other is an arrow')
  assert.equal(cursorTypeAt(undefined, 1), 'arrow')
  assert.equal(cursorTypeAt([{ t: 0.5, type: 'iBeam' }], 0.1), 'ibeam', 'before the first entry: the first')
})

test('camera bubble: a circle in the bottom-left corner, 18% of the height', () => {
  const aspect = 16 / 9
  const b = bubbleBox(aspect)
  near(b.h, 0.18)
  near(b.w * aspect, b.h) // square on screen
  assert.ok(b.x > 0 && b.x < 0.05 && b.y + b.h < 1 && b.y + b.h > 0.95)
  const l = bubbleLayer('l1', 'take camera', 'take', 0.021, 0, 8, aspect)
  assert.ok(l.radius >= (b.w * 100) / 2, 'corner radius makes it a circle')
  assert.equal(l.fit, 'crop')
  assert.deepEqual(normalizeLayer(l)!.follow, { media: 'take', start: 0.021 }, 'the file keeps follow')
})

test('camera bubble follows its take, and hides while another recording plays', () => {
  const l = { follow: { media: 'take', start: 0.25 } }
  near(followTime(l, 'take', 3), 2.75)
  assert.equal(followTime(l, 'other', 3), null)
  assert.equal(followTime({}, 'take', 3), undefined)
  near(followTime(l, 'take', 0.1), 0) // before the camera starts: its first frame
})

test('camera bubble shrinks to 70% while zoomed in, smoothly, and comes back', () => {
  assert.equal(bubbleScale(1), 1)
  near(bubbleScale(DEFAULT_ZOOM.level, DEFAULT_ZOOM.level), 0.7)
  near(bubbleScale(1.4, 1.8), 0.85)
  near(bubbleScale(3, 1.8), 0.7) // a deeper zoom: no smaller
  // Through a real zoom: full size before, 70% while held, back after.
  const zoom = { id: 'z', t: 5, x: 0.5, y: 0.5 }
  const at = (t: number) => bubbleScale(cameraAt([zoom], t, DEFAULT_ZOOM).scale, DEFAULT_ZOOM.level)
  assert.equal(at(3), 1)
  near(at(5.5), 0.7, 1e-3)
  assert.equal(at(9), 1)
  // Never jumps: small steps in time give small steps in size.
  let prev = at(4)
  for (let t = 4; t <= 8; t += 1 / 60) {
    const s = at(t)
    assert.ok(Math.abs(s - prev) < 0.05, `step at ${t.toFixed(2)}: ${prev} → ${s}`)
    assert.ok(s >= 0.7 - 1e-9 && s <= 1)
    prev = s
  }
})
