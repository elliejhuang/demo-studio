// Audio transition, music that fades under talking, even voices (editor/src/voice.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { audioTransition, blockClip, evenVolumes, fadeMusic, quietIn, talkIn, talkTimes, voiceLevel } from '../src/voice.ts'
import type { ClipState } from '../src/clipOps.ts'
import { fillClipEdit, layout } from '../src/sequence.js'

const clip = (id: string, start: number, end: number, extra: Partial<ClipState> = {}): ClipState => ({
  id, media: 'A', edit: { ...fillClipEdit({ zooms: [] }, 100), trim: { start, end } }, fit: 'blur', useTest: false, cover: {} as ClipState['cover'], ...extra,
})
const q = (...x: [number, number][]) => x.map(([start, end]) => ({ start, end }))
const track = (id: string, start: number, end?: number) => ({ id, sound: 'library/x.mp3', start, ...(end === undefined ? {} : { end }), volume: 0.3, fadeIn: 0.4, fadeOut: 0.6, offset: 0 })

test('talking is what is left between the quiet, without clicks and knocks', () => {
  assert.deepEqual(talkIn(q([0, 2], [4, 5], [5.05, 6]), 1, 8), q([2, 4], [6, 8]))
})

test('audio transition: the first words play over the clip before, and the picture comes in at a breath', () => {
  const r = audioTransition(clip('a', 10, 20), q([9, 10.6], [11.9, 12.1], [15, 15.4]), 5)!
  // Talking starts at 10.6 (0.05 kept before it); the breath at 12.0 is 1.45 s in.
  assert.equal(r.early, 1.45)
  assert.equal(r.clip.edit.trim.start, 12)
  assert.deepEqual(r.clip.transition, { kind: 'cut', duration: 0, soundEarly: 1.45 })
})
test('audio transition: no breath, so 1.2 s; pressing it again changes nothing; never longer than the clip before', () => {
  const one = audioTransition(clip('a', 10, 20), q([9, 10.6]), 5)!
  assert.equal(one.early, 1.2)
  const two = audioTransition(one.clip, q([9, 10.6]), 5)!
  assert.deepEqual([two.early, two.clip.edit.trim.start], [one.early, one.clip.edit.trim.start])
  assert.equal(audioTransition(clip('a', 10, 20), q([9, 10.6]), 1)!.early, 0.9)
})
test('audio transition: nothing said, a very short clip or a sped-up one is left alone', () => {
  assert.equal(audioTransition(clip('a', 10, 20), q([0, 100]), 5), null)
  assert.equal(audioTransition(clip('a', 10, 11), q([9, 10]), 5), null)
  const fast = clip('a', 10, 20)
  fast.edit = { ...fast.edit, speeds: [{ id: 's', start: 10, end: 20, rate: 2 }] } as ClipState['edit']
  assert.equal(audioTransition(fast, q([9, 10]), 5), null)
})
test('audio transition keeps a dissolve that was there', () => {
  const r = audioTransition(clip('a', 10, 20, { transition: { kind: 'dissolve', duration: 0.5 } }), q([9, 10.6]), 5)!
  assert.deepEqual(r.clip.transition, { kind: 'dissolve', duration: 0.5, soundEarly: 1.2 })
})

const quietClip = (id: string, a: number, b: number) => { const c = clip(id, a, b); c.edit = { ...c.edit, videoSound: { on: false, volume: 1 } }; return c }
test('music plays in full until the first word, then fades under it; background music stays', () => {
  const clips = [quietClip('montage', 50, 60), clip('talk', 10, 20), quietClip('two', 60, 66), clip('talk2', 30, 40)]
  const lay = layout(clips) // montage 0-10, talk 10-20, two 20-26, talk2 26-36
  const talk = talkTimes(clips, lay, () => q([9, 10.5], [29, 30]))
  assert.equal(talk[0].start, 10.5)
  const r = fadeMusic([track('a', 0, 12), track('bed', 12, 19), track('b', 20)], talk, lay.total)
  assert.equal(r.changed, 1 + 1)
  assert.deepEqual([r.music[0].end, r.music[0].fadeOut], [12, 2]) // it already stopped at 12; the fade gets longer
  assert.deepEqual(r.music[1], track('bed', 12, 19))
  assert.deepEqual([r.music[2].end, r.music[2].fadeOut], [27.6, 2])
  assert.equal(fadeMusic(r.music, talk, lay.total).changed, 0)
})
test('music follows a voice that starts early, under the picture before', () => {
  const t = audioTransition(clip('talk', 10, 20), q([9, 10.6]), 10)!
  const clips = [quietClip('montage', 50, 60), t.clip]
  const talk = talkTimes(clips, layout(clips), () => q([9, 10.6]))
  assert.ok(Math.abs(talk[0].start - (10 - t.early + 0.05)) < 1e-6, String(talk[0].start))
})

test('even voices: each clip comes to the middle one, and one that is close is left alone', () => {
  const wave = { rate: 100, peaks: Array.from({ length: 10000 }, (_, i) => (i < 2000 ? 0.4 : i < 4000 ? 0.1 : 0.21)) }
  const lv = (c: ClipState) => voiceLevel(c, [], wave)!
  const list = [clip('loud', 0, 10), clip('soft', 25, 35), clip('mid', 50, 60), clip('mid2', 70, 80)].map((c) => ({ id: c.id, level: lv(c), volume: 1 }))
  const v = evenVolumes(list)
  assert.deepEqual([...v.keys()].sort(), ['loud', 'soft'])
  for (const c of list) assert.ok(Math.abs(c.level * (v.get(c.id) ?? 1) - 0.21) < 0.002)
  assert.equal(voiceLevel(clip('silent', 0, 10), q([0, 9.8]), wave), null)
})

test('quiet is judged against the clip itself: a soft voice, a noisy car, and nobody talking', () => {
  const wave = (talk: number, room: number) => ({ rate: 100, peaks: Array.from({ length: 1000 }, (_, i) => (i >= 200 && i < 600 ? talk : i >= 700 ? talk * 0.9 : room)) })
  for (const [talk, room] of [[0.5, 0.01], [0.02, 0.001], [0.5, 0.15]]) assert.deepEqual(quietIn(wave(talk, room), 0, 10), q([0, 2], [6, 7]), `${talk} ${room}`)
  assert.deepEqual(quietIn(wave(0.1, 0.09), 1, 9), q([1, 9]))
  assert.deepEqual(quietIn(wave(0.002, 0), 1, 9), q([1, 9]))
})

test('two clips meet in the middle, so a very soft one is not left behind at its loudest', () => {
  const v = evenVolumes([{ id: 'loud', level: 0.5, volume: 1 }, { id: 'soft', level: 0.05, volume: 1 }])
  assert.ok(Math.abs(20 * Math.log10((v.get('loud')! * 0.5) / (v.get('soft')! * 0.05))) < 0.1)
})

// From a real vlog: in a 1.3 s tasting shot nobody speaks, and lifting its spoon noises to a voice's loudness is wrong.
test('a short clip far below the rest is not a voice: a spoon or a bowl is never turned up', () => {
  const voices = [1, 2, 3, 4, 5].map((n) => ({ id: `v${n}`, level: 0.2, volume: 1, seconds: 4 }))
  const v = evenVolumes([...voices, { id: 'spoon', level: 0.03, volume: 1, seconds: 1.3 }, { id: 'softly spoken', level: 0.03, volume: 1, seconds: 5 }, { id: 'short word', level: 0.1, volume: 1, seconds: 1 }])
  assert.deepEqual([...v.keys()].sort(), ['short word', 'softly spoken'])
})

// Also from a real vlog: a sentence split in two after its first word came out 9 dB apart.
test('a word cut off from its sentence keeps the same loudness as the rest of it', () => {
  const others = [1, 2, 3, 4, 5].map((n) => ({ id: `v${n}`, level: 0.2, volume: 1, seconds: 4, take: { media: 'A', from: n * 100, to: n * 100 + 4 } }))
  const v = evenVolumes([...others, { id: 'I', level: 0.6, volume: 1, seconds: 0.6, take: { media: 'A', from: 700, to: 700.6 } }, { id: 'have never', level: 0.4, volume: 1, seconds: 1.7, take: { media: 'A', from: 701, to: 702.7 } }, { id: 'far away', level: 0.4, volume: 1, seconds: 1, take: { media: 'A', from: 900, to: 901 } }])
  assert.equal(v.get('I'), v.get('have never'))
  assert.ok(v.get('I')! < 0.5 && v.get('I')! > 0.33)
  assert.ok(Math.abs(v.get('far away')! - 0.5) < 0.001)
  // two whole sentences of one take are still evened one by one
  const w = evenVolumes([...others, { id: 'a', level: 0.4, volume: 1, seconds: 4, take: { media: 'A', from: 700, to: 704 } }, { id: 'b', level: 0.1, volume: 1, seconds: 4, take: { media: 'A', from: 705, to: 709 } }])
  assert.ok(w.get('a')! < 0.6 && w.get('b')! > 1.9)
})

// Detached sound (⌥⌘B) is the same voice in a block of its own.
const block = (id: string, start: number, end: number, offset: number, extra = {}) => ({ id, media: 'A', start, end, offset, rate: 1, volume: 1, ...extra })
test('music fades under a detached voice too, unless it is muted', () => {
  const clips = [quietClip('a', 0, 20)], lay = layout(clips), hear = () => q([0, 32])
  const talk = talkTimes(clips, lay, hear, [block('v', 8, 14, 30)])
  assert.deepEqual(talk, q([10, 14]))
  assert.equal(fadeMusic([track('m', 0, 20)], talk, lay.total).music[0].end, 11.6)
  assert.deepEqual(talkTimes(clips, lay, hear, [block('v', 8, 14, 30, { muted: true })]), [])
})
test('a detached voice at another speed is heard where it plays', () => {
  const clips = [quietClip('a', 0, 20)]
  assert.deepEqual(talkTimes(clips, layout(clips), () => q([0, 32]), [block('v', 8, 11, 30, { rate: 2 })]), q([9, 11]))
})
test('a detached voice has a loudness, like the clip it came from', () => {
  const wave = { rate: 100, peaks: Array.from({ length: 10000 }, (_, i) => (i < 2000 ? 0.4 : 0.1)) }
  assert.equal(voiceLevel(blockClip(block('v', 5, 9, 30)), [], wave)!.toFixed(3), '0.100')
})
