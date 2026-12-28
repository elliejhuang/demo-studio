import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ClipState } from '../src/clipOps.ts'
import { PAUSE_MODES } from '../src/pauses.ts'
import { hearQuiet, joinQuiet, removePauses } from '../src/removePauses.ts'
import { fillClipEdit } from '../src/sequence.js'

const clip = (id: string, start: number, end: number): ClipState => ({ id, media: 'A', edit: { ...fillClipEdit({ zooms: [] }, 200), trim: { start, end } }, fit: 'blur', useTest: false, cover: {} as ClipState['cover'] })
let n = 0
const id = () => `n${n++}`
// Talking (with its ups and downs) at `talk`, and quieter from 4 to 4.8, over a room that is never silent.
const wave = (talk: number, room: number) => ({ rate: 100, peaks: Array.from({ length: 1200 }, (_, i) => (i >= 400 && i < 480 ? room : i % 7 < 2 ? talk * 0.6 : talk) * (1 + (i % 3) * 0.02)) })

test('a pause is heard on a phone in a room that is never silent, loud or soft', () => {
  for (const [talk, room] of [[0.3, 0.03], [0.06, 0.012], [0.9, 0.15]]) {
    const c = clip('a', 0, 12)
    const got = removePauses([c], new Set(['a']), (x) => hearQuiet(wave(talk, room), x), PAUSE_MODES.gentle, false, id)
    assert.equal(got.count, 1, `${talk} ${room}`)
    assert.ok(Math.abs(got.clips[0].edit.cuts[0].start - 4.1) < 0.03 && Math.abs(got.clips[0].edit.cuts[0].end - 4.7) < 0.03, JSON.stringify(got.clips[0].edit.cuts))
  }
})

test('in a noisy place, a dip that is not clearly quieter is left alone: it could be a soft word', () => {
  assert.deepEqual(hearQuiet(wave(0.18, 0.08), clip('a', 0, 12)), [])
})

test('nothing heard, nothing cut: no sound at all, a steady hum, no waveform', () => {
  const c = clip('a', 0, 12)
  for (const w of [null, { rate: 100, peaks: Array(1200).fill(0) }, { rate: 100, peaks: Array(1200).fill(0.2) }]) assert.equal(removePauses([c], new Set(['a']), (x) => hearQuiet(w, x), PAUSE_MODES.tight, true, id).count, 0)
})

test('the two ways of hearing are one list, in order, with no overlaps', () => {
  assert.deepEqual(joinQuiet([{ start: 5, end: 6 }], [{ start: 1, end: 2 }, { start: 5.5, end: 6.5 }]), [{ start: 1, end: 2 }, { start: 5, end: 6.5 }])
})

test('a cut never leaves a flash of a shot beside another cut', () => {
  const c = clip('a', 0, 12)
  c.edit.cuts = [{ id: 'k', start: 5, end: 7 }] // 0.2 s after the pause ends
  const quiet = () => [{ start: 4, end: 4.8 }, { start: 8.5, end: 9.2 }]
  const got = removePauses([c], new Set(['a']), quiet, PAUSE_MODES.tight, false, id)
  assert.equal(got.count, 1)
  assert.deepEqual(got.clips[0].edit.cuts.map((k) => k.start), [5, 8.575])
})
