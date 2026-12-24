// Edit by transcript (src/transcript.ts): tidying whisper's word times, cutting and putting back
// words as ordinary clip cuts, what each clip shows, paragraphs, repeats and the current word.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type Word } from '../src/captions.ts'
import { keptRuns, layout, outputTime } from '../src/sequence.js'
import {
  FOLD,
  buildTranscript,
  cutWords,
  editWords,
  findRepeats,
  putBackWords,
  reachOf,
  settleWords,
  wordAtTime,
  type TClip,
} from '../src/transcript.ts'

type Cut = { id: string; start: number; end: number }
const edit = (start: number, end: number, cuts: Cut[] = []) => ({ trim: { start, end }, splits: [], cuts, speeds: [] as (Cut & { rate: number })[] })
const clip = (id: string, media: string, start: number, end: number, cuts: Cut[] = []): TClip => ({ id, media, edit: edit(start, end, cuts) })
const W = (t: number, end: number, text: string): Word => ({ t, end, text })
// n words a second apart from `from`: 0.6 s of word, 0.4 s of quiet.
const run = (n: number, from = 1, text = (i: number) => `w${i}`) => Array.from({ length: n }, (_, i) => W(from + i, from + i + 0.6, text(i)))
const near = (a: number, b: number, tol = 0.0015) => assert.ok(Math.abs(a - b) <= tol, `${a} is not ${b}`)
const total = (e: ReturnType<typeof edit>) => outputTime(e)
const kept = (e: ReturnType<typeof edit>, t: number) => keptRuns(e).some((r) => t >= r.a && t < r.b)
const R = { start: 0, end: 20 }

// ---- word times --------------------------------------------------------------------------
test('settle: overlapping words share one boundary, in order, and real gaps stay', () => {
  const s = settleWords([W(0, 0.9, 'a'), W(0.4, 0.9, 'b'), W(0.7, 0.9, 'c'), W(2, 2.4, 'd')])
  for (let i = 0; i < s.length; i++) {
    assert.ok(s[i].end > s[i].t, `word ${i} has a length`)
    if (i) assert.ok(s[i].t >= s[i - 1].end - 1e-9, `word ${i} starts after the one before`)
  }
  near(s[0].end, 0.4)
  near(s[2].end, 0.9)
  near(s[3].t, 2)
})

test('settle: with the waveform, a shared boundary moves to the quiet dip beside it, never past 0.1 s', () => {
  const peaks = new Array(300).fill(0.5)
  for (let i = 104; i < 108; i++) peaks[i] = 0.01 // quiet from 1.04 to 1.08
  const s = settleWords([W(0.5, 1.4, 'a'), W(1, 1.5, 'b')], { rate: 100, peaks })
  near(s[0].end, 1.04, 0.011)
  near(s[1].t, 1.08, 0.011)
  const flat = settleWords([W(0.5, 1.4, 'a'), W(1, 1.5, 'b')], { rate: 100, peaks: new Array(300).fill(0.5) })
  near(flat[0].end, 1)
  near(flat[1].t, 1)
})

test('settle: words with no length get one, and the order never changes', () => {
  const s = settleWords([W(1, 1, 'a'), W(1, 1, 'b'), W(1, 1.3, 'c'), W(1.3, 1.3, 'd')])
  assert.equal(s.map((w) => w.text).join(''), 'abcd')
  for (let i = 0; i < s.length; i++) assert.ok(s[i].end - s[i].t > 0.005 && (!i || s[i].t >= s[i - 1].end - 1e-9))
})

// ---- cutting -----------------------------------------------------------------------------
test('cut: one ordinary cut, its edges in the quiet either side, the words around it whole', () => {
  const words = run(10)
  const e = cutWords(edit(0, 20), words, 3, 5, R)!
  assert.equal(e.cuts.length, 1)
  const [c] = e.cuts
  assert.ok(c.id)
  assert.ok(c.start >= words[2].end && c.start <= words[3].t, `starts between words 2 and 3: ${c.start}`)
  assert.ok(c.end >= words[5].end && c.end <= words[6].t, `ends between words 5 and 6: ${c.end}`)
  // The pause that was before the words stays, the one after goes: 3 words and 3 pauses.
  near(total(edit(0, 20)) - total(e), 3)
  assert.deepEqual(e.trim, { start: 0, end: 20 })
})

test('cut: words with no gap between them are cut exactly at their shared edges', () => {
  const words = [W(1, 1.5, 'a'), W(1.5, 2, 'b'), W(2, 2.5, 'c')]
  const e = cutWords(edit(0, 10), words, 1, 1, { start: 0, end: 10 })!
  near(e.cuts[0].start, 1.5)
  near(e.cuts[0].end, 2)
})

test('cut: neighbours cut one after the other join into one cut, no sliver left between', () => {
  const words = run(10)
  let e = cutWords(edit(0, 20), words, 3, 3, R)!
  e = cutWords(e, words, 4, 4, R)!
  e = cutWords(e, words, 2, 2, R)!
  assert.equal(e.cuts.length, 1)
  near(total(edit(0, 20)) - total(e), 3)
})

test('cut: a long stretch with no talking beside the words is footage, and stays', () => {
  const words = [W(1, 1.5, 'a'), W(10, 10.5, 'b')]
  const e = cutWords(edit(0, 20), words, 0, 0, R)!
  assert.ok(total(edit(0, 20)) - total(e) < 2.5, `took ${total(edit(0, 20)) - total(e)} s`)
  const last = cutWords(edit(0, 20), words, 1, 1, R)!
  assert.ok(kept(last, 15), 'the picture after the last word stays')
})

test('cut: the first words of a clip move its start in, and still count as cut, not gone', () => {
  const words = run(10, 0.2)
  const e = cutWords(edit(0, 20), words, 0, 1, R)!
  assert.ok(!kept(e, words[0].t + 0.1) && !kept(e, 0.05) && kept(e, words[2].t))
  assert.ok(e.cuts.some((c) => c.start <= words[0].t && c.end >= words[1].end))
})

test('cut: every word of a clip gives null when nothing would be left', () => {
  const words = [W(0.1, 1, 'a'), W(1, 1.9, 'b')]
  assert.equal(cutWords(edit(0, 2), words, 0, 1, { start: 0, end: 2 }), null)
})

// ---- putting back ------------------------------------------------------------------------
test('put back: all the words of a cut gives the clip back as it was', () => {
  const words = run(10)
  const e = putBackWords(cutWords(edit(0, 20), words, 3, 5, R)!, words, 3, 5, R)
  assert.equal(e.cuts.length, 0)
  near(total(e), 20)
})

test('put back: a word in the middle of a cut leaves the words either side cut', () => {
  const words = run(10)
  const e = putBackWords(cutWords(edit(0, 20), words, 2, 6, R)!, words, 4, 4, R)
  assert.equal(e.cuts.length, 2)
  for (const i of [2, 3, 5, 6]) assert.ok(!kept(e, words[i].t + 0.3), `word ${i} stays cut`)
  for (const i of [1, 4, 7]) assert.ok(kept(e, words[i].t + 0.01) && kept(e, words[i].end - 0.01), `word ${i} plays whole`)
})

test('put back: the first words of a clip, after its start moved in', () => {
  const words = run(10, 0.2)
  const cut = cutWords(edit(0, 20), words, 0, 2, R)!
  const all = putBackWords(cut, words, 0, 2, R)
  near(total(all), 20)
  const one = putBackWords(cut, words, 1, 1, R)
  assert.ok(kept(one, words[1].t + 0.3) && !kept(one, words[0].t + 0.3) && !kept(one, words[2].t + 0.3))
})

test('put back: words trimmed off on the timeline come back by moving the trim', () => {
  const words = run(18)
  const e = putBackWords(edit(8, 15), words, 3, 4, R)
  assert.ok(kept(e, words[3].t + 0.3) && kept(e, words[4].t + 0.3))
  for (const i of [2, 5, 6]) assert.ok(!kept(e, words[i].t + 0.3), `word ${i} stays out`)
  near(e.trim.end, 15)
  const tail = putBackWords(edit(0, 8), words, 10, 10, R)
  assert.ok(kept(tail, words[10].t + 0.3) && !kept(tail, words[9].t + 0.3) && !kept(tail, words[11].t + 0.3))
})

test('put back: a pause cut somewhere else is left alone', () => {
  const words = run(10)
  const pause = { id: 'p', start: 2.65, end: 2.95 }
  const e = putBackWords(cutWords(edit(0, 20, [pause]), words, 4, 5, R)!, words, 4, 5, R)
  assert.deepEqual(e.cuts, [pause])
})

// ---- what a clip shows -------------------------------------------------------------------
test('reach: footage deleted between two clips of one recording belongs to the later one; nothing shows twice', () => {
  const cs = [clip('a', 'm', 0, 5), clip('b', 'm', 8, 20)]
  assert.deepEqual(reachOf(cs, 0, 30), { start: 0, end: 5 })
  assert.deepEqual(reachOf(cs, 1, 30), { start: 5, end: 30 })
})

test('reach: clips of one recording in another order show only their own stretch between them', () => {
  const cs = [clip('b', 'm', 10, 12), clip('x', 'other', 0, 5), clip('a', 'm', 2, 4)]
  assert.deepEqual(reachOf(cs, 0, 30), { start: 10, end: 30 })
  assert.deepEqual(reachOf(cs, 2, 30), { start: 0, end: 4 })
})

// ---- the transcript ----------------------------------------------------------------------
const build = (cs: TClip[], words: Record<string, Word[]>, open = new Set<string>()) => buildTranscript(cs, layout(cs), (m) => ({ words: words[m] ?? [], duration: 30 }), open)

test('transcript: words in timeline order, paragraphs broken at pauses, cut words still there', () => {
  const words = [...run(3), ...run(3, 6, (i) => `x${i}`)]
  const e = cutWords(edit(0, 30), words, 1, 1, { start: 0, end: 30 })!
  const d = build([clip('b', 'n', 0, 30), { ...clip('a', 'm', 0, 30), edit: e }], { m: words, n: run(2, 1, (i) => `n${i}`) })
  assert.equal(d.items.map((i) => i.text).join(' '), 'n0 n1 w0 w1 w2 x0 x1 x2')
  assert.deepEqual(d.items.map((i) => i.cut), [false, false, false, true, false, false, false, false])
  assert.deepEqual(d.paras.map((p) => [p.from, p.to]), [[0, 2], [2, 5], [5, 8]])
  near(d.items[2].T, 31)
  near(d.items[5].T, 30 + 6 - 1)
})

test('transcript: a cut made on the timeline strikes its words, and so does a deleted stretch between clips', () => {
  const words = run(12)
  const d = build([{ ...clip('a', 'm', 0, 6), edit: edit(0, 6, [{ id: 'c', start: 2.8, end: 4.8 }]) }, clip('b', 'm', 9, 30)], { m: words })
  assert.deepEqual(d.items.map((i) => (i.cut ? 0 : 1)).join(''), '110010001111')
  assert.equal(d.items.length, 12)
})

test('transcript: many trimmed-off words fold away behind a count, and open on demand; cut words never fold', () => {
  const n = FOLD + 10
  const words = run(n).map((w) => ({ ...w, t: w.t / 5, end: w.end / 5 }))
  const at = words[n - 5].t - 0.02
  const cs = [clip('a', 'm', at, 30)]
  const d = build(cs, { m: words })
  assert.equal(d.items.length, 5)
  const fold = d.paras.find((p) => p.fold)!
  assert.equal(fold.fold, n - 5)
  assert.equal(build(cs, { m: words }, new Set([fold.key])).items.length, n)
  const cut = { ...clip('a', 'm', 0, 30), edit: cutWords(edit(0, 30), words, 0, n - 6, { start: 0, end: 30 })! }
  assert.equal(build([cut], { m: words }).items.length, n)
})

test('transcript: the word at a time is the last one begun, never a cut one, and none in a clip without words', () => {
  const words = run(5)
  const e = cutWords(edit(0, 10), words, 2, 2, { start: 0, end: 10 })!
  const d = build([{ ...clip('a', 'm', 0, 10), edit: e }, clip('b', 'n', 0, 5)], { m: words })
  assert.equal(wordAtTime(d, 0.2), -1)
  assert.equal(wordAtTime(d, 1), 0)
  assert.equal(wordAtTime(d, 2.7), 1)
  assert.equal(wordAtTime(d, 3.1), 3)
  assert.equal(wordAtTime(d, 12), -1)
})

// ---- edits across clips ------------------------------------------------------------------
test('edit: a selection over several clips cuts in each, and a clip with nothing left goes', () => {
  const cs = [clip('a', 'm', 0, 10), clip('b', 'n', 0, 2), clip('c', 'o', 0, 10)]
  const d = build(cs, { m: run(5), n: [W(0.1, 1, 'q'), W(1, 1.9, 'r')], o: run(5) })
  const r = editWords(cs, d, 3, 8, 'cut')!
  assert.deepEqual(r.clips.map((c) => c.id), ['a', 'c'])
  assert.equal(r.removed, 1)
  assert.equal(r.count, 6)
  assert.ok(r.clips[0].edit.cuts.length === 1 && r.clips[1].edit.cuts.length === 1)
  assert.equal(editWords([cs[1]], build([cs[1]], { n: [W(0.1, 1, 'q'), W(1, 1.9, 'r')] }), 0, 1, 'cut'), null)
})

test('edit: put back only touches the cut words in the selection', () => {
  const words = run(8)
  const cs = [{ ...clip('a', 'm', 0, 30), edit: cutWords(edit(0, 30), words, 2, 3, { start: 0, end: 30 })! }]
  const r = editWords(cs, build(cs, { m: words }), 0, 7, 'back')!
  assert.equal(r.count, 2)
  assert.equal(r.clips[0].edit.cuts.length, 0)
})

// ---- repeats -----------------------------------------------------------------------------
const say = (s: string, from: number, gap = 0.4) => s.split(' ').map((x, i) => W(from + i * gap, from + i * gap + gap * 0.9, x))
const rep = (words: Word[]) => { const d = build([clip('a', 'm', 0, 100)], { m: words }); return findRepeats(d.items).map((r) => d.items.slice(r.from, r.to + 1).map((i) => i.text).join(' ')) }

test('repeats: the same sentence twice within 40 s marks both, whole, whatever the punctuation', () => {
  const r = rep([...say('Hello there everyone.', 0), ...say('First we sand the legs until smooth.', 3), ...say('First, we sand the legs until smooth and then wipe.', 9)])
  assert.deepEqual(r, ['First we sand the legs until smooth.', 'First, we sand the legs until smooth'])
})

test('repeats: a word heard differently in the middle does not break one repeat into two', () => {
  const r = rep([...say('so today we are going to paint the little chair blue', 0), ...say('so today we are gonna paint the little chair blue', 8)])
  assert.equal(r.length, 2)
  assert.ok(r[0].startsWith('so today') && r[0].endsWith('blue'))
})

test('repeats: over 40 s apart, or under four words, is not a repeat', () => {
  assert.deepEqual(rep([...say('First we sand the legs', 0), ...say('First we sand the legs', 45)]), [])
  assert.deepEqual(rep([...say('I think so one two', 0), ...say('I think so three four', 6)]), [])
})

test('repeats: cutting one copy clears the mark on both', () => {
  const words = [...say('First we sand the legs', 1), ...say('First we sand the legs', 6)]
  const cs = [{ ...clip('a', 'm', 0, 100), edit: cutWords(edit(0, 100), words, 0, 4, { start: 0, end: 100 })! }]
  assert.deepEqual(findRepeats(build(cs, { m: words }).items), [])
})

test('speed: a 45-minute transcript (7,000 words) builds, with its repeats, in under 150 ms', () => {
  const words = Array.from({ length: 7000 }, (_, i) => W(i * 0.385, i * 0.385 + 0.3, `word${(i * 7919) % 900}`))
  const cs = [{ ...clip('a', 'm', 0, 2700), edit: edit(0, 2700, Array.from({ length: 200 }, (_, i) => ({ id: `${i}`, start: i * 13, end: i * 13 + 2 }))) }]
  const lay = layout(cs)
  buildTranscript(cs, lay, () => ({ words, duration: 2700 }), new Set())
  const t0 = performance.now()
  const d = buildTranscript(cs, lay, () => ({ words, duration: 2700 }), new Set())
  findRepeats(d.items)
  const ms = performance.now() - t0
  assert.ok(ms < 150, `${ms.toFixed(0)} ms`)
})
