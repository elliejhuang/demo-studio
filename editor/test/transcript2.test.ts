// Edit by transcript, second round (src/transcript.ts): word times that always run forward, cuts that always
// have a length, pause cuts that outlive the word cuts beside them, cuts that aren't at a pause, and repeats
// counted by sentence. (transcript.test.ts is locked, so these are here.)
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { type Word } from '../src/captions.ts'
import { keptRuns, layout } from '../src/sequence.js'
import { buildTranscript, cutWords, editWords, findRepeats, isCutAt, putBackWords, settleWords, type TClip } from '../src/transcript.ts'

type Cut = { id: string; start: number; end: number }
type Span = { start: number; end: number }
const edit = (start: number, end: number, cuts: Cut[] = []) => ({ trim: { start, end }, splits: [], cuts, speeds: [] as (Cut & { rate: number })[] })
const clip = (cuts: Cut[] = [], end = 20): TClip => ({ id: 'a', media: 'm', edit: edit(0, end, cuts) })
const W = (t: number, end: number, text = 'w'): Word => ({ t, end, text })
const R = { start: 0, end: 20 }
const mid = (w: Word) => (w.t + w.end) / 2
const run = (n: number, from = 1) => Array.from({ length: n }, (_, i) => W(from + i, from + i + 0.6, `w${i}`))
const build = (c: TClip, words: Word[], quiet?: Span[]) => buildTranscript([c], layout([c]), () => ({ words, duration: 20, quiet }), new Set())

// Repeatable random numbers.
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
// Speech the way whisper times it: words start 0.05 to 0.35 s apart and most run on past the next ones.
function talk(seed: number) {
  const r = dice(seed)
  const words: Word[] = []
  let t = 0.2
  for (let i = 0; i < 40; i++) {
    words.push(W(t, t + 0.05 + r() * 1.2, `w${i}`))
    t += r() < 0.1 ? 1.2 : 0.05 + r() * 0.3
  }
  const peaks = Array.from({ length: 2000 }, () => (r() < 0.25 ? 0.01 : 0.3 + r() * 0.4))
  return { words, wave: { rate: 100, peaks } }
}
const forward = (s: Word[]) => s.every((w, i) => w.end > w.t && (!i || w.t >= s[i - 1].end - 1e-9))

test('settle: with a waveform the words still run forward, whatever they overlap', () => {
  const bad = []
  for (let seed = 1; seed <= 200; seed++) {
    const { words, wave } = talk(seed)
    if (!forward(settleWords(words, wave))) bad.push(seed)
  }
  assert.equal(bad.length, 0, `${bad.length} of 200 out of order`)
})

test('cut: every word of any transcript can be cut, and every cut has a length', () => {
  let back = 0
  let still = 0
  for (let seed = 1; seed <= 60; seed++) {
    const { words, wave } = talk(seed)
    const s = settleWords(words, wave)
    s.forEach((w, i) => {
      const e = cutWords(edit(0, 20), s, i, i, R)!
      if (e.cuts.some((c) => c.end <= c.start)) back++
      if (!isCutAt(e, mid(w))) still++
    })
  }
  assert.deepEqual({ back, still }, { back: 0, still: 0 })
})

test('cut: word times that run backwards never save a backwards cut, and are not counted as cut', () => {
  const words = [W(1, 1.5), W(2.1, 2), W(2, 2.6)]
  const c = clip()
  const out = editWords([c], build(c, words), 1, 1, 'cut')
  const cuts = out ? out.clips[0].edit.cuts : []
  assert.ok(cuts.every((x) => x.end > x.start), JSON.stringify(cuts))
  if (!cuts.length) assert.ok(!out || out.count === 0, `says ${out?.count} cut`)
})

// ---- a pause cut on its own ----------------------------------------------------------------
const gappy = [W(1, 1.4, 'a'), W(1.5, 2, 'b'), W(3.5, 4, 'c'), W(4.1, 4.5, 'd')]
const pause = { id: 'p', start: 2.1, end: 3.4 }
const has = (e: { cuts: Cut[] }) => e.cuts.some((c) => c.start === pause.start && c.end === pause.end)

for (const [name, i, j] of [['before', 1, 1], ['after', 2, 2], ['between', 1, 2]] as const) {
  test(`put back: a pause cut stays when the word ${name === 'between' ? 'either side of it' : `${name} it`} is cut and put back`, () => {
    const cut = cutWords(edit(0, 20, [pause]), gappy, i, j, R)!
    for (let k = i; k <= j; k++) assert.ok(isCutAt(cut, mid(gappy[k])), `word ${k} is cut`)
    assert.equal(keptRuns(cut).length, 2, 'one join, nothing left playing inside it')
    const e = putBackWords(cut, gappy, i, j, R)
    assert.deepEqual(e.cuts, [pause])
  })
}

test('put back: one of the words either side of a pause cut leaves the pause and the other word cut', () => {
  const e = putBackWords(cutWords(edit(0, 20, [pause]), gappy, 1, 2, R)!, gappy, 1, 1, R)
  assert.ok(has(e), JSON.stringify(e.cuts))
  assert.ok(!isCutAt(e, mid(gappy[1])) && isCutAt(e, mid(gappy[2])))
})

test('put back: a pause cut that takes only part of the pause leaves nothing else cut', () => {
  const short = { id: 'p', start: 2.4, end: 2.9 }
  for (const [i, j] of [[1, 1], [2, 2]]) assert.deepEqual(putBackWords(cutWords(edit(0, 20, [short]), gappy, i, j, R)!, gappy, i, j, R).cuts, [short])
})

// ---- cuts that aren't at a pause -------------------------------------------------------------
const words = run(8)
const rough = (quiet: Span[] | undefined, a: number, b: number, cuts: Cut[] = [], w = words) => {
  const c = clip(cuts)
  return editWords([c], build(c, w, quiet), a, b, 'cut')!.rough
}
test('cut: says which cut is not at a pause, by either edge', () => {
  const q = [{ start: 3.6, end: 4 }, { start: 5.6, end: 6 }] // after w2 and after w4
  assert.equal(rough(q, 3, 4), -1, 'both edges in a pause')
  assert.equal(rough(q, 2, 4), 2, 'starts in the talking')
  assert.equal(rough(q, 3, 5), 3, 'ends in the talking')
  assert.equal(rough(undefined, 3, 4), 3, 'pauses not known: it does not claim one')
})
test('cut: a word whose cut is all inside one pause is not a clean cut either', () => {
  assert.equal(rough([{ start: 2.5, end: 3.9 }], 2, 2), 2)
})
test('cut: the very start and end of a recording need no pause', () => {
  assert.equal(rough([{ start: 2.6, end: 3 }], 0, 1, [], run(8, 0.1)), 0, 'ends in the talking')
  const near = run(8, 0.1)
  assert.equal(rough([{ start: near[1].end, end: near[2].t }], 0, 1, [], near), -1)
})

// ---- repeats ---------------------------------------------------------------------------------
test('repeats: each stretch knows its sentence, so three takes of one are one repeat', () => {
  const say = (s: string, from: number) => s.split(' ').map((x, i) => W(from + i * 0.3, from + i * 0.3 + 0.25, x))
  const one = 'First we sand the legs'
  const two = 'Then paint goes on thinly'
  const w = [...say(one, 0), ...say(one, 2), ...say('red green blue black', 4), ...say(two, 6), ...say('up down left right', 8), ...say(one, 10), ...say('north south east west', 12), ...say(two, 14)]
  const r = findRepeats(build(clip(), w).items) as { from: number; to: number; group: number }[]
  assert.equal(r.length, 5)
  assert.equal(new Set(r.map((x) => x.group)).size, 2)
  assert.deepEqual(r.map((x) => x.group), [0, 0, 1, 0, 1])
})
