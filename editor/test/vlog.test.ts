// Vlog tools: Tight vs Gentle pauses, music tracks, J/L-cut timing, chapters, presets, grain.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeCustom, pauseLengths, talkPauses, PAUSE_MODES, type Quiet } from '../src/pauses.ts'
import { addMusicAt, audioPlan, clipGainAt, duckGain, joinFadeFilters, musicAt, normalizeMusic, sourceGainAt, DUCK_LEVEL, JOIN_FADE, MUSIC_XFADE, type MusicItem, type PlanClip } from '../src/audio.ts'
import { followFootage, layout, migrateProject } from '../src/sequence.js'
import { chapters, chapterTime } from '../src/chapters.ts'
import { applyPreset, appliedPreset, presetMatches, withFill, type PresetState } from '../src/presets.ts'
import { grainPixels, grainSeed } from '../src/grain.ts'
import { normalizeTransition, pictureFilter, transitionWindows, type Transition } from '../src/vlog.ts'
import type { EditState } from '../src/edit.ts'
import type { LookSettings } from '../src/look.ts'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} should be ${b}`)

// ---- Remove pauses: Gentle and Tight ------------------------------------------------------
// Talking from 0 to 30 s with quiet gaps of several lengths, then 20 s of silent b-roll (one
// long quiet stretch), then talking again.
const quiet: Quiet[] = [
  { start: 5, end: 5.7 }, // 0.7 s: both modes
  { start: 10, end: 11.8 }, // 1.8 s: Tight only
  { start: 15, end: 17.9 }, // 2.9 s: Tight only
  { start: 20, end: 24 }, // 4 s: neither (too long)
  { start: 25, end: 25.3 }, // 0.3 s: neither (too short)
  { start: 30, end: 50 }, // silent b-roll: never
]

test('Gentle takes only 0.5 to 1 s pauses, keeping 0.1 s each side', () => {
  const p = talkPauses(quiet, 0, 60, PAUSE_MODES.gentle)!
  assert.deepEqual(p.map((x) => [x.start, x.end].map((v) => Math.round(v * 1000) / 1000)), [[5.1, 5.6]])
})

test('Tight also takes gaps up to 3 s inside talking, leaving about 0.15 s', () => {
  const p = talkPauses(quiet, 0, 60, PAUSE_MODES.tight)!
  assert.deepEqual(p.map((x) => [x.start, x.end].map((v) => Math.round(v * 1000) / 1000)), [
    [5.075, 5.625],
    [10.075, 11.725],
    [15.075, 17.825],
  ])
  for (const x of p) near(quiet.find((q) => q.start < x.start && q.end > x.end)!.end - quiet.find((q) => q.start < x.start && q.end > x.end)!.start - (x.end - x.start), 0.15)
})

test('silent stretches and silent clips are never touched, in either mode', () => {
  for (const mode of ['gentle', 'tight'] as const) {
    const p = talkPauses(quiet, 0, 60, PAUSE_MODES[mode])!
    assert.ok(p.every((x) => x.end <= 30 || x.start >= 50), 'nothing inside the silent b-roll')
    // A b-roll clip with almost no sound: no talking, nothing taken.
    assert.equal(talkPauses([{ start: 0.5, end: 9.5 }], 0, 10, PAUSE_MODES[mode]), null)
    // A 2 s gap that has silence (not talking) on one side is left alone.
    assert.deepEqual(talkPauses([{ start: 2, end: 4 }, { start: 4.3, end: 12 }], 0, 14, PAUSE_MODES[mode]), [])
  }
})

test('Custom takes the pauses between its shortest and longest, keeping 0.1 s each side', () => {
  const round = (p: Quiet[]) => p.map((x) => [x.start, x.end].map((v) => Math.round(v * 1000) / 1000))
  // 0.3 to 2 s: the 0.3 s, 0.7 s and 1.8 s gaps, not the 2.9 s or 4 s ones.
  assert.deepEqual(round(talkPauses(quiet, 0, 60, pauseLengths('custom', { shortest: 0.3, longest: 2 }))!), [
    [5.1, 5.6],
    [10.1, 11.7],
    [25.1, 25.2],
  ])
  // 1 to 3 s: only the longer gaps.
  assert.deepEqual(round(talkPauses(quiet, 0, 60, pauseLengths('custom', { shortest: 1, longest: 3 }))!), [
    [10.1, 11.7],
    [15.1, 17.8],
  ])
  // A gap measured a few ms short of the shortest still counts.
  const measured: Quiet[] = [{ start: 5, end: 5.298 }]
  assert.equal(talkPauses(measured, 0, 20, pauseLengths('custom', { shortest: 0.3, longest: 2 }))!.length, 1)
  assert.equal(talkPauses(measured, 0, 20, pauseLengths('custom', { shortest: 0.4, longest: 2 }))!.length, 0)
  assert.deepEqual(pauseLengths('gentle'), PAUSE_MODES.gentle)
  assert.deepEqual(pauseLengths('tight', { shortest: 1, longest: 2 }), PAUSE_MODES.tight)
})

test('Custom lengths stay in range, on 0.1 s steps, shortest below longest', () => {
  assert.deepEqual(normalizeCustom({ shortest: 0.04, longest: 99 }), { shortest: 0.3, longest: 5 })
  assert.deepEqual(normalizeCustom({ shortest: 1.23, longest: 1.21 }), { shortest: 1.2, longest: 1.3 })
  assert.deepEqual(normalizeCustom({ shortest: 5, longest: 5 }), { shortest: 4.9, longest: 5 })
  assert.deepEqual(normalizeCustom(null), { shortest: 0.5, longest: 2 })
  assert.deepEqual(normalizeCustom({ shortest: NaN, longest: 'x' as unknown as number }), { shortest: 0.5, longest: 2 })
})

// ---- Music ------------------------------------------------------------------------------
test('an old single music track becomes one item at 0, and plays as before', () => {
  const old = { sound: 'library/a.mp3', volume: 0.4, fadeIn: 1, fadeOut: 2, offset: 3 }
  const list = normalizeMusic(old)
  assert.deepEqual(list, [{ id: 'm1', sound: 'library/a.mp3', start: 0, volume: 0.4, fadeIn: 1, fadeOut: 2, offset: 3 }])
  assert.deepEqual(normalizeMusic(null), [])
  const spec = migrateProject({ version: 3, clips: [{ id: 'c1', media: 'x' }], edit: { overlays: [], sounds: [], music: old } }, 'x')!
  assert.equal(spec.edit.music.length, 1)
  assert.equal(spec.edit.music[0].start, 0)
  // Version 2 files too.
  const v2 = migrateProject({ version: 2, edit: { trim: { start: 0, end: 5 }, splits: [], cuts: [], speeds: [], zooms: [], music: old } }, 'x')!
  assert.equal(v2.edit.music[0].sound, 'library/a.mp3')
  // In the plan it's one looping track under the whole video, as it always was.
  const plan = audioPlan([], { overlays: [], sounds: [], music: list }, { slots: [], total: 60 } as never)
  assert.deepEqual(plan.tracks, [{ sound: 'library/a.mp3', at: 0, volume: 0.4, offset: 3, loop: true, fadeIn: 1, fadeOut: 2, music: true }])
})

test('Add at playhead crossfades over 2 s from the track playing', () => {
  const one: MusicItem[] = [{ id: 'a', sound: 'library/a.mp3', start: 0, volume: 0.3, fadeIn: 1, fadeOut: 2, offset: 0 }]
  const { list, id } = addMusicAt(one, 30, 'library/b.mp3', 120, 'b')
  assert.equal(id, 'b')
  const a = list.find((m) => m.id === 'a')!
  const b = list.find((m) => m.id === 'b')!
  assert.equal(a.end, 30 + MUSIC_XFADE)
  assert.equal(a.fadeOut, MUSIC_XFADE)
  assert.equal(b.start, 30)
  assert.equal(b.fadeIn, MUSIC_XFADE)
  assert.equal(b.end, undefined) // carries on to the end, as a did
  assert.equal(b.volume, 0.3) // keeps the level you set
  assert.equal(musicAt(list, 31, 120)?.id, 'b') // the new one is "the track at the playhead"
  assert.equal(musicAt(list, 29, 120)?.id, 'a')
  // The plan: a stops at 32 (until), b starts at 30; the fades cross over 30..32.
  const plan = audioPlan([], { overlays: [], sounds: [], music: list }, { slots: [], total: 120 } as never)
  const ta = plan.tracks.find((t) => t.sound === 'library/a.mp3')!
  const tb = plan.tracks.find((t) => t.sound === 'library/b.mp3')!
  assert.equal(ta.until, 32)
  assert.equal(tb.at, 30)
  assert.equal(tb.until, undefined)
  // Adding in a gap runs up to the next track; adding exactly on a start replaces its sound.
  const gap = addMusicAt([{ ...one[0], end: 10 }, { ...one[0], id: 'c', start: 40 }], 20, 'library/d.mp3', 120, 'd')
  assert.equal(gap.list.find((m) => m.id === 'd')!.end, 40)
  const same = addMusicAt(list, 30, 'library/e.mp3', 120)
  assert.equal(same.id, 'b')
  assert.equal(same.list.find((m) => m.id === 'b')!.sound, 'library/e.mp3')
})

test('music tracks follow their footage when clips change; one at 0 stays at 0', () => {
  const edit = (start: number, end: number): EditState => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 1 }, videoSound: { on: true, volume: 1 } })
  const from = { clips: [{ id: 'c1', media: 'a', edit: edit(0, 10) }, { id: 'c2', media: 'b', edit: edit(0, 10) }], edit: { overlays: [], sounds: [], music: [{ id: 'm0', sound: 's', start: 0, volume: 1, fadeIn: 0, fadeOut: 0, offset: 0 }, { id: 'm1', sound: 's', start: 12, end: 16, volume: 1, fadeIn: 0, fadeOut: 0, offset: 0 }] }, comments: [] }
  // Trim 3 s off the front of the first clip: the track on clip 2 moves 3 s earlier.
  const to = { ...from, clips: [{ ...from.clips[0], edit: edit(3, 10) }, from.clips[1]] }
  const moved = followFootage(from, to).edit.music
  assert.equal(moved[0].start, 0)
  assert.equal(moved[1].start, 9)
  assert.equal(moved[1].end, 13)
})

// ---- J- and L-cuts ------------------------------------------------------------------------
const clipEdit = (a: number, b: number): EditState => ({ trim: { start: a, end: b }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 1 }, videoSound: { on: true, volume: 1 } })
const two = (t?: Transition): PlanClip[] => [
  { media: 'A', edit: clipEdit(2, 12), clicks: [], hasSound: true, duration: 20 },
  { media: 'B', edit: clipEdit(5, 15), clicks: [], hasSound: true, duration: 20, transition: t },
]

test('sound starts early (J-cut): the next clip is heard early, the one before is lowered', () => {
  const clips = two({ kind: 'cut', duration: 0, soundEarly: 1.5 })
  const lay = layout(clips.map((c, i) => ({ id: `c${i}`, edit: c.edit })))
  const plan = audioPlan(clips, { overlays: [], sounds: [], music: [] }, lay)
  const [a, b] = plan.sources!
  // Join at 10 s. B's sound starts at 8.5, from 1.5 s before its trim.
  near(b.at, 8.5)
  assert.deepEqual(b.runs[0], { a: 3.5, b: 5, rate: 1 })
  assert.deepEqual(plan.overhangs, [{ clip: 1, media: 'B', at: 8.5, a: 3.5, b: 5, rate: 1 }])
  // A is lowered from 8.5 to 10 (ramping over the 0.15 s before), full before that.
  near(sourceGainAt(a, 8), 1)
  near(sourceGainAt(a, 9), DUCK_LEVEL)
  near(sourceGainAt(a, 8.5 - 0.075), (1 + DUCK_LEVEL) / 2)
  // B at full under its own picture; fading in over 0.1 s at its early start.
  near(clipGainAt(plan, 1, 11), 1)
  near(sourceGainAt(b, 8.55), 0.5)
})

test('sound runs on (L-cut): the clip before carries on, the next one lowered under it', () => {
  const clips = two({ kind: 'dissolve', duration: 0.5, soundLate: 1 })
  const lay = layout(clips.map((c, i) => ({ id: `c${i}`, edit: c.edit })))
  const plan = audioPlan(clips, { overlays: [], sounds: [], music: [] }, lay, [], { windows: transitionWindows(clips, lay) })
  const [a, b] = plan.sources!
  // A runs on from 12 to 13 in its recording, played at 10..11 in the video.
  assert.deepEqual(a.runs[a.runs.length - 1], { a: 12, b: 13, rate: 1 })
  assert.deepEqual(plan.overhangs, [{ clip: 0, media: 'A', at: 10, a: 12, b: 13, rate: 1 }])
  // The dissolve's own sound blend gives way: B starts at the cut, no fade-in.
  near(b.at, 10)
  assert.equal(b.fadeIn, undefined)
  near(sourceGainAt(b, 10.5), DUCK_LEVEL)
  near(sourceGainAt(b, 11.2), 1)
  // A fades out over its last 0.1 s, at 11.
  near(sourceGainAt(a, 10.95), 0.5)
})

test('J/L shifts are held to the footage there is and the other clip\'s length', () => {
  // B's trim starts at 0.5: only 0.5 s of sound before it.
  const clips = two({ kind: 'cut', duration: 0, soundEarly: 2 })
  clips[1].edit = clipEdit(0.5, 10)
  const lay = layout(clips.map((c, i) => ({ id: `c${i}`, edit: c.edit })))
  const plan = audioPlan(clips, { overlays: [], sounds: [], music: [] }, lay)
  near(plan.sources![1].at, 9.5)
  // A plain cut with no shift is no transition at all; shifts are clamped to 2 s.
  assert.equal(normalizeTransition({ kind: 'cut', duration: 0 }), undefined)
  assert.deepEqual(normalizeTransition({ kind: 'dip', duration: 0.5, soundEarly: 5, soundLate: 0 }), { kind: 'dip', duration: 0.5, soundEarly: 2 })
  // A cut doesn't make a picture transition.
  assert.equal(transitionWindows([{}, { transition: { kind: 'cut', duration: 0, soundLate: 1 } }], lay).length, 0)
})

test('a time-lapse section mutes the clip\'s own sound there', () => {
  const c: PlanClip = { media: 'A', edit: { ...clipEdit(0, 20), speeds: [{ id: 's', start: 4, end: 12, rate: 8, mute: true }] }, clicks: [], hasSound: true, duration: 20 }
  const lay = layout([{ id: 'c', edit: c.edit }])
  const plan = audioPlan([c], { overlays: [], sounds: [], music: [] }, lay)
  // 4 s at normal speed, then 8 s at 8x = 1 s (4..5 in the video), then normal again.
  near(clipGainAt(plan, 0, 3.9), 1)
  near(clipGainAt(plan, 0, 4.5), 0)
  near(clipGainAt(plan, 0, 5.2), 1)
  near(duckGain([{ from: 4, to: 5, level: 0, fade: 0.05 }], 5.025), 0.5)
})

// ---- Chapters -----------------------------------------------------------------------------
test('a take\'s mic sound shifts with a J/L-cut and is muted in a time-lapse, like the video\'s', () => {
  const mic = [{ source: 'mic' as const, file: 'mic.wav', start: 0.5, duration: 30 }]
  const clips: PlanClip[] = [
    { media: 'A', edit: { ...clipEdit(2, 12), speeds: [{ id: 's', start: 4, end: 12, rate: 8, mute: true }] }, clicks: [], hasSound: false, duration: 20, tracks: mic },
    { media: 'B', edit: clipEdit(5, 15), clicks: [], hasSound: false, duration: 20, tracks: mic, transition: { kind: 'cut', duration: 0, soundEarly: 1 } },
  ]
  const lay = layout(clips.map((c, i) => ({ id: `c${i}`, edit: c.edit })))
  const plan = audioPlan(clips, { overlays: [], sounds: [], music: [] }, lay)
  const [a, b] = plan.sources!
  assert.equal(a.track, 'mic')
  // A: 2 s at normal speed, then 4..12 at 8x = 1 s, so the cut is at 3. Its mic is silent in the time-lapse.
  const J = lay.slots[1].start
  near(J, 3)
  near(clipGainAt(plan, 0, 1.5, 'mic'), 1)
  near(clipGainAt(plan, 0, 2.5, 'mic'), 0)
  // B's mic starts 1 s before the cut, from its own file, and A's is lowered under it.
  near(b.at, J - 1)
  assert.deepEqual(b.runs[0], { a: 4, b: 5, rate: 1 })
  assert.deepEqual(plan.overhangs, [{ clip: 1, media: 'B', at: J - 1, a: 4, b: 5, rate: 1, file: 'mic.wav', start: 0.5, track: 'mic' }])
  assert.ok(a.ducks!.some((d) => d.level === DUCK_LEVEL && Math.abs(d.from - (J - 1)) < 1e-6 && Math.abs(d.to - J) < 1e-6))
})
test('chapters: 0:00 Intro, then each named marker, with YouTube\'s rules checked', () => {
  const ok = chapters([{ t: 75.9, label: 'Morning' }, { t: 3725, label: 'Night' }, { t: 30 }], 4000)
  assert.equal(ok.text, '0:00 Intro\n0:30 Chapter 2\n1:15 Morning\n1:02:05 Night')
  assert.deepEqual(ok.problems, [])
  assert.equal(chapterTime(59.99), '0:59')
  // A marker in the first second takes Intro's place.
  assert.equal(chapters([{ t: 0.4, label: 'Hello' }, { t: 20, label: 'B' }, { t: 40, label: 'C' }], 60).text, '0:00 Hello\n0:20 B\n0:40 C')
  // Too few, and one too short.
  const bad = chapters([{ t: 5, label: 'Quick' }], 100)
  assert.equal(bad.problems.length, 2)
  assert.match(bad.problems[0], /at least 3/)
  assert.match(bad.problems[1], /"Intro" is 5s/)
})

// ---- Presets ------------------------------------------------------------------------------
const baseLook = { kind: 'gradient', colorA: '#000000', colorB: '#ffffff', angle: 0, solid: '#000000', image: null, blur: 0, ratio: 'auto', padding: 0, radius: 0, shadow: 0 } as LookSettings
const state = (): PresetState => ({
  look: { ...baseLook },
  clips: [{ fit: 'blur' }, { fit: 'crop' }, { fit: 'blur', transition: { kind: 'cut', duration: 0, soundEarly: 1 } }],
  overlays: [{ text: 'hi' }, { text: 'cap', caption: true }],
  music: [{ id: 'm', sound: 's', start: 0, volume: 0.6, fadeIn: 1, fadeOut: 1, offset: 0 }],
  pauseMode: 'gentle',
})

test('Week in my life sets only existing controls, and shows while they hold', () => {
  const s = applyPreset('week', state())
  assert.equal(s.look.grade, 'warm')
  assert.equal(s.look.gradeStrength, 40)
  assert.equal(s.look.grain, undefined)
  assert.equal(s.look.fill, 'bars')
  assert.equal(s.look.endColor, '#f4c9cf')
  assert.equal(s.pauseMode, 'tight')
  assert.deepEqual(s.music.map((m) => [m.volume, m.fadeIn, m.fadeOut]), [[0.3, 2, 2]])
  // Clips on the old fill follow; one with its own fit keeps it.
  assert.deepEqual(s.clips.map((c) => c.fit), ['bars', 'crop', 'bars'])
  assert.equal(appliedPreset(s), 'week')
  // Change one thing it set: it no longer shows as applied.
  assert.equal(presetMatches('week', { ...s, look: { ...s.look, gradeStrength: 50 } }), false)
})

test('Cozy: soft film 60%, grain, blur, dissolves on every join, lowercase captions', () => {
  const s = applyPreset('cozy', applyPreset('week', state()))
  assert.equal(s.look.grade, 'film')
  assert.equal(s.look.gradeStrength, 60)
  assert.equal(s.look.grain, true)
  assert.equal(s.look.fill, undefined)
  assert.deepEqual(s.clips.map((c) => c.fit), ['blur', 'crop', 'blur'])
  assert.equal(s.clips[0].transition, undefined)
  assert.deepEqual(s.clips[1].transition, { kind: 'dissolve', duration: 0.5 })
  assert.deepEqual(s.clips[2].transition, { kind: 'dissolve', duration: 0.5, soundEarly: 1 }) // the J-cut stays
  assert.deepEqual(s.overlays, [{ text: 'hi' }, { text: 'cap', caption: true, lowercase: true }])
  assert.equal(appliedPreset(s), 'cozy')
  // None clears the look but leaves the rest alone.
  const n = applyPreset('none', s)
  assert.equal(n.look.grade, undefined)
  assert.equal(n.look.grain, undefined)
  assert.equal(appliedPreset(n), 'none')
  assert.deepEqual(n.clips[1].transition, { kind: 'dissolve', duration: 0.5 })
  // withFill alone.
  assert.deepEqual(withFill(state(), 'crop').clips.map((c) => c.fit), ['crop', 'crop', 'crop'])
})

test('look strength scales the look, 100% is exactly the look as before', () => {
  assert.equal(pictureFilter(undefined, 'warm'), pictureFilter(undefined, 'warm', 100))
  assert.equal(pictureFilter(undefined, 'warm', 100), 'url(#warmth-p40) contrast(1.020) saturate(1.100)')
  assert.equal(pictureFilter(undefined, 'warm', 50), 'url(#warmth-p20) contrast(1.010) saturate(1.050)')
  assert.equal(pictureFilter(undefined, 'bw', 100), 'contrast(1.060) grayscale(1)')
  assert.equal(pictureFilter(undefined, 'warm', 0), '')
})

// ---- Grain --------------------------------------------------------------------------------
test('grain is the same for the same frame time, and changes from frame to frame', () => {
  assert.equal(grainSeed(1), 24)
  assert.equal(grainSeed(1 + 1 / 30), 24) // export frames at 30 fps land on the same grain frame…
  assert.equal(grainSeed(1 + 2 / 30), 25)
  assert.equal(grainSeed(10 / 24), 10) // …and a frame boundary isn't lost to rounding
  const a = grainPixels(grainSeed(3.2), 64, 36)
  const b = grainPixels(grainSeed(3.2), 64, 36)
  const c = grainPixels(grainSeed(3.3), 64, 36)
  assert.deepEqual(a, b)
  assert.notDeepEqual(a, c)
  // Grey noise around mid-grey: R = G = B, opaque, average near 128.
  let sum = 0
  for (let i = 0; i < a.length; i += 4) {
    assert.ok(a[i] === a[i + 1] && a[i] === a[i + 2] && a[i + 3] === 255)
    sum += a[i]
  }
  near(sum / (a.length / 4), 128, 6)
})

// ---- Soften audio cuts (joinFades) ---------------------------------------------------------
test('soft joins: off by default, JOIN_FADE on the plan when asked', () => {
  const lay = { slots: [], total: 10 } as never
  const off = audioPlan([], { overlays: [], sounds: [], music: [] }, lay)
  assert.equal(off.joinFade, undefined)
  const on = audioPlan([], { overlays: [], sounds: [], music: [] }, lay, [], { joinFades: true })
  assert.equal(on.joinFade, JOIN_FADE)
})

test('soft joins: each piece fades in and out, never more than half of it', () => {
  assert.deepEqual(joinFadeFilters(2, undefined), [])
  assert.deepEqual(joinFadeFilters(2, 0.01), ['afade=t=in:st=0:d=0.0100', 'afade=t=out:st=1.9900:d=0.0100'])
  assert.deepEqual(joinFadeFilters(0.01, 0.01), ['afade=t=in:st=0:d=0.0050', 'afade=t=out:st=0.0050:d=0.0050'])
  assert.deepEqual(joinFadeFilters(0.001, 0.01), [])
})
