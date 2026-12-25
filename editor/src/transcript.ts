// Edit by transcript: the words of every clip in timeline order, and what cutting or putting back
// some of them does to the clips. A cut is an ordinary clip cut (`edit.cuts`, recording time), so
// the timeline, preview, export and captions need nothing new. Pure logic, shared by the panel
// (TranscriptPanel.tsx) and the tests.
import type { Word } from './captions.ts'
import { keptRuns, type Layout } from './sequence.js'

type Section = { id: string; start: number; end: number }
export interface Span {
  start: number
  end: number
}
export interface TClip {
  id: string
  media: string
  edit: { trim: Span; cuts: Section[]; speeds: (Section & { rate: number })[] }
}
type Cuttable = Pick<TClip['edit'], 'trim' | 'cuts'>

export const PARA_PAUSE = 1 // a pause this long (seconds) starts a new paragraph
const PARA_WORDS = 60 // a paragraph this long ends at the next full stop…
const PARA_MOST = 110 // …or here, whatever comes
const PAD = 0.1 // quiet kept before the next word, so its start isn't clipped
const LONG = 2.5 // a gap longer than this is footage with no talking, not a pause: it stays
const SLIVER = 0.5 // a wordless piece shorter than this left between two cuts goes too
export const FOLD = 40 // more trimmed-off words than this in a row fold away behind a count
export const REPEAT_WITHIN = 40 // seconds
const REPEAT_WORDS = 4
const REPEAT_CHARS = 12

const r3 = (v: number) => Math.round(v * 1000) / 1000
const newId = () => Math.random().toString(36).slice(2, 10)
const midOf = (w: Word) => (w.t + w.end) / 2

// ---- Word times ---------------------------------------------------------------------------
// whisper's words often overlap (one's end runs on past the next one's start). Here each word gets
// a stretch of its own: a real gap stays; an overlap becomes one shared edge at the later word's
// start, or at the quiet dip within 0.1 s of it when the waveform (`peaks`) shows one.
export function settleWords(words: Word[], wave?: { rate: number; peaks: number[] }): Word[] {
  const out: Word[] = []
  for (const w of words) {
    const prev = out[out.length - 1]
    const t = Math.max(w.t, prev ? prev.t + 0.01 : 0)
    out.push({ t, end: Math.max(w.end, t + 0.01), text: w.text })
  }
  for (let i = 0; i + 1 < out.length; i++) {
    const a = out[i]
    const b = out[i + 1]
    if (b.t - a.end > 0.02) continue
    a.end = b.t
    // Never past the start of the word after it: that would put the words out of order.
    const dip = wave && dipNear(wave, b.t, a.t + 0.03, Math.min(b.end, out[i + 2]?.t ?? Infinity) - 0.03)
    if (dip) [a.end, b.t] = [dip.start, dip.end]
  }
  return out.map((w) => ({ ...w, t: r3(w.t), end: r3(w.end) }))
}

// The quietest moment within 0.1 s of `t`, when it is a lot quieter than what is around it.
function dipNear({ rate, peaks }: { rate: number; peaks: number[] }, t: number, lo: number, hi: number): Span | null {
  const from = Math.max(0, Math.ceil(Math.max(lo, t - 0.1) * rate))
  const to = Math.min(peaks.length - 1, Math.floor(Math.min(hi, t + 0.1) * rate) - 1)
  if (to <= from) return null
  let least = from
  let most = 0
  for (let k = from; k <= to; k++) {
    if (peaks[k] < peaks[least] - 1e-9) least = k
    most = Math.max(most, peaks[k])
  }
  const limit = most * 0.3
  if (peaks[least] > limit) return null
  let a = least
  let b = least
  while (a > from && peaks[a - 1] <= limit) a--
  while (b < to && peaks[b + 1] <= limit) b++
  return { start: a / rate, end: (b + 1) / rate }
}

// ---- Cutting and putting back -------------------------------------------------------------
const inCut = (cuts: Span[], t: number) => cuts.some((c) => t >= c.start && t < c.end)
export const isCutAt = (e: Cuttable, t: number) => t < e.trim.start || t >= e.trim.end || inCut(e.cuts, t)

// Where a cut may start before word i, and end after word j: in the quiet between words, never in one.
const gapBefore = (words: Word[], i: number, reach: Span) => (i > 0 ? words[i].t - words[i - 1].end : words[i].t - reach.start)
const edgeBefore = (words: Word[], i: number, reach: Span) => words[i].t - Math.min(PAD, Math.max(0, gapBefore(words, i, reach)) / 2)
function edgeAfter(words: Word[], j: number, reach: Span) {
  const last = j + 1 >= words.length
  const gap = Math.max(0, (last ? reach.end : words[j + 1].t) - words[j].end)
  return last || gap > LONG ? words[j].end + Math.min(PAD, gap / 2) : edgeBefore(words, j + 1, reach)
}

// The footage that doesn't play, as pieces: the cuts, and what is trimmed off either end.
type Piece = Span & { id?: string }
const outPieces = (e: Cuttable, reach: Span): Piece[] => [
  ...(e.trim.start > reach.start ? [{ start: reach.start, end: e.trim.start }] : []),
  ...e.cuts,
  ...(e.trim.end < reach.end ? [{ start: e.trim.end, end: reach.end }] : []),
]

// The edit whose missing footage is `pieces`: the trim runs from the first moment that plays to
// the last, and everything missing in between is a cut. Null when (almost) nothing plays.
function fromPieces<E extends Cuttable>(e: E, pieces: Piece[], reach: Span): E | null {
  const sorted = [...pieces].sort((a, b) => a.start - b.start)
  let start = reach.start
  for (const p of sorted) if (p.start <= start + 0.002 && p.end > start) start = p.end
  let end = reach.end
  for (const p of [...pieces].sort((a, b) => b.end - a.end)) if (p.end >= end - 0.002 && p.start < end) end = p.start
  if (end - start < 0.1) return null
  // Real cuts stay as they are, also those now outside the trim; a trimmed-off stretch is only a cut inside it.
  const cuts = pieces.filter((p) => p.end - p.start > 0.001 && (p.id || (p.end > start + 0.002 && p.start < end - 0.002))).map((p) => ({ id: p.id ?? newId(), start: r3(p.start), end: r3(p.end) }))
  return { ...e, trim: { start: r3(start), end: r3(end) }, cuts: cuts.sort((a, b) => a.start - b.start) }
}

// Words i to j of a clip's words cut out. Cuts of other words it touches join it, and so does a
// wordless sliver left between them. A pause cut (no words in it) stays a cut of its own beside
// it, so putting the words back leaves the pause out. Null when nothing of the clip would be left.
export function cutWords<E extends Cuttable>(edit: E, words: Word[], i: number, j: number, reach: Span): E | null {
  let start = Math.max(reach.start, edgeBefore(words, i, reach))
  let end = Math.min(reach.end, edgeAfter(words, j, reach))
  const pieces = outPieces(edit, reach)
  const wordIn = (a: number, b: number) => words.some((w) => midOf(w) > a && midOf(w) < b)
  // Up to the nearest missing piece on each side, or the end of the footage itself.
  const near = (a: number, b: number) => b - a < SLIVER && !wordIn(a, b)
  for (const p of [...pieces, { start: reach.start, end: reach.start }, { start: reach.end, end: reach.end }]) {
    if (p.end <= start && near(p.end, start)) start = p.end
    if (p.start >= end && near(end, p.start)) end = p.start
  }
  const isPause = (p: Piece) => !!p.id && !wordIn(p.start, p.end)
  for (const p of pieces) {
    if (!isPause(p) || p.end <= start || p.start >= end) continue
    if (p.end <= midOf(words[i])) start = Math.max(start, Math.min(p.end, words[i].t))
    if (p.start >= midOf(words[j])) end = Math.min(end, Math.max(p.start, words[j].end))
  }
  // Word times that make no sense: nothing to cut.
  if (end - start < 0.005) return edit
  let id = newId()
  const rest: Piece[] = []
  for (const p of pieces) {
    if (!p.id || isPause(p) || p.end < start - 0.002 || p.start > end + 0.002) {
      rest.push(p)
      continue
    }
    id = p.id
    start = Math.min(start, p.start)
    end = Math.max(end, p.end)
  }
  const mine: Piece[] = []
  let from = start
  for (const p of pieces.filter((q) => isPause(q) && q.end > start && q.start < end).sort((a, b) => a.start - b.start)) {
    if (p.start - from > 0.002) mine.push({ id: mine.length ? newId() : id, start: from, end: p.start })
    from = Math.max(from, p.end)
  }
  if (end - from > 0.002) mine.push({ id: mine.length ? newId() : id, start: from, end })
  const next = fromPieces(edit, [...rest, ...mine], reach)
  return next && keptRuns({ ...next, speeds: [] }).reduce((s, r) => s + r.b - r.a, 0) >= 0.1 ? next : null
}

// Words i to j given back: the cuts (or trimmed-off ends) over them go, up to the words either
// side that stay cut. Cuts over none of these words, like a pause taken out, are left alone.
export function putBackWords<E extends Cuttable>(edit: E, words: Word[], i: number, j: number, reach: Span): E {
  const out = (k: number) => k >= 0 && k < words.length && midOf(words[k]) >= reach.start && midOf(words[k]) < reach.end && isCutAt(edit, midOf(words[k]))
  const longBefore = gapBefore(words, i, reach) > LONG
  const longAfter = (j + 1 < words.length ? words[j + 1].t : reach.end) - words[j].end > LONG
  const from = out(i - 1) || longBefore ? edgeBefore(words, i, reach) : -Infinity
  const to = out(j + 1) || longAfter ? edgeAfter(words, j, reach) : Infinity
  const mids = words.slice(i, j + 1).map(midOf)
  const pieces = outPieces(edit, reach).flatMap((p): Piece[] => {
    if (!mids.some((m) => m >= p.start && m < p.end)) return [p]
    const left = { ...p, end: Math.min(p.end, from) }
    const right = { start: Math.max(p.start, to), end: p.end, ...(p.id ? { id: left.end - left.start > 0.02 ? newId() : p.id } : {}) }
    return [left, right].filter((q) => q.end - q.start > 0.02)
  })
  return fromPieces(edit, pieces, reach) ?? edit
}

// Whether the join where the word at `t` was cut sits at real pauses: both its edges in quiet
// stretches of the sound, and not in the same one (then only quiet was taken out). The start and
// end of the recording need none.
function atPauses(e: Cuttable, t: number, reach: Span, length: number, quiet: Span[] | null | undefined): boolean {
  let start = t
  let end = t
  const pieces = outPieces(e, reach).sort((a, b) => a.start - b.start)
  for (const p of pieces) if (p.start <= end + 0.002 && p.end > end) end = p.end
  for (const p of [...pieces].reverse()) if (p.end >= start - 0.002 && p.start < start) start = p.start
  const pauseAt = (x: number) => (quiet ?? []).findIndex((q) => x >= q.start - 0.02 && x <= q.end + 0.02)
  const [a, b] = [pauseAt(start), pauseAt(end)]
  return (a >= 0 || start <= 0.002) && (b >= 0 || end >= length - 0.002) && !(a >= 0 && a === b)
}

// ---- What each clip shows -----------------------------------------------------------------
// The footage of clip i whose words it lists: its own trim, cuts at its ends, and what was trimmed
// off, unless another clip of the same recording plays there. A stretch deleted between two
// neighbouring clips of one recording belongs to the later one, so nothing is listed twice.
export function reachOf(clips: TClip[], i: number, duration: number): Span {
  const { media, edit } = clips[i]
  const { trim, cuts } = edit
  const same = (c: TClip | undefined) => (c && c.media === media ? c.edit.trim : null)
  const ends = clips.flatMap((c, k) => (k !== i && c.media === media && c.edit.trim.end <= trim.start + 1e-3 ? [c.edit.trim.end] : []))
  const starts = clips.flatMap((c, k) => (k !== i && c.media === media && c.edit.trim.start >= trim.end - 1e-3 ? [c.edit.trim.start] : []))
  const prev = same(clips[i - 1])
  const next = same(clips[i + 1])
  let start = 0
  if (prev && prev.end <= trim.start + 1e-3) start = prev.end
  else if (ends.length) start = Math.max(Math.max(...ends), Math.min(trim.start, ...cuts.filter((c) => c.end >= trim.start - 1e-3).map((c) => c.start)))
  let end = duration
  if (next && next.start >= trim.end - 1e-3) end = trim.end
  else if (starts.length) end = Math.min(Math.min(...starts), Math.max(trim.end, ...cuts.filter((c) => c.start <= trim.end + 1e-3).map((c) => c.end)))
  return { start: Math.min(start, trim.start), end: Math.max(end, trim.end) }
}

export interface Item {
  clip: number // its clip's place in the list
  k: number // its place among the clip's words
  text: string
  cut: boolean
  T: number // project time where it starts (a cut one: where the cut is)
}
export interface Para {
  key: string
  clip: number
  from: number // items from..to
  to: number
  T: number
  cut: boolean // all of it
  fold?: number // instead of words: how many trimmed-off words are folded away here
}
export interface Transcript {
  items: Item[]
  paras: Para[]
  words: (Word[] | null)[] // each clip's words (null: not known yet)
  reach: Span[]
  sound: { length: number; quiet?: Span[] | null }[] // each clip's recording: how long it is, and its pauses once known
  slots: Layout['slots']
}

const endsSentence = (w: string) => /[.!?…]["')\]]*$/.test(w)

export function buildTranscript(clips: TClip[], lay: Layout, source: (media: string) => { words: Word[] | null; duration: number; quiet?: Span[] | null }, open: Set<string>): Transcript {
  const doc: Transcript = { items: [], paras: [], words: [], reach: [], sound: [], slots: lay.slots }
  clips.forEach((c, i) => {
    const { words, duration, quiet } = source(c.media)
    const reach = reachOf(clips, i, duration)
    doc.words.push(words)
    doc.reach.push(reach)
    doc.sound.push({ length: duration, quiet })
    if (!words) return
    const { trim } = c.edit
    const cuts = [...c.edit.cuts].sort((a, b) => a.start - b.start)
    const runs = keptRuns(c.edit)
    let run = 0
    let at = lay.slots[i]?.start ?? 0
    let first = 0
    while (first < words.length && midOf(words[first]) < reach.start) first++
    let last = first
    while (last < words.length && midOf(words[last]) < reach.end) last++
    const trimmed = (k: number) => {
      const m = midOf(words[k])
      return (m < trim.start || m >= trim.end) && !inCut(cuts, m)
    }
    let para: Para | null = null
    for (let k = first; k < last; k++) {
      if (trimmed(k)) {
        let n = k
        while (n < last && trimmed(n)) n++
        const key = `${c.id}:${midOf(words[k]) < trim.start ? 'before' : 'after'}`
        if (n - k > FOLD && !open.has(key) && (k === first || !trimmed(k - 1))) {
          doc.paras.push({ key, clip: i, from: doc.items.length, to: doc.items.length, T: 0, cut: true, fold: n - k })
          para = null
          k = n - 1
          continue
        }
      }
      const w = words[k]
      const m = midOf(w)
      while (run < runs.length && runs[run].b <= m) {
        at += (runs[run].b - runs[run].a) / runs[run].rate
        run++
      }
      const r = runs[run]
      const cut = !r || m < r.a
      const T = r && !cut ? at + Math.max(0, w.t - r.a) / r.rate : at
      const size = para ? para.to - para.from : 0
      if (!para || w.t - words[k - 1].end > PARA_PAUSE || (size >= PARA_WORDS && endsSentence(words[k - 1].text)) || size >= PARA_MOST) {
        para = { key: `${c.id}:${k}`, clip: i, from: doc.items.length, to: doc.items.length, T, cut: true }
        doc.paras.push(para)
      }
      if (para.cut && !cut) [para.cut, para.T] = [false, T]
      para.to = doc.items.push({ clip: i, k, text: w.text, cut, T })
    }
  })
  return doc
}

// The word being said at project time T: the last one begun that plays, or -1.
export function wordAtTime(doc: Transcript, T: number): number {
  const { items, slots } = doc
  let lo = 0
  let hi = items.length - 1
  let at = -1
  while (lo <= hi) {
    const m = (lo + hi) >> 1
    if (items[m].T <= T + 0.002) {
      at = m
      lo = m + 1
    } else hi = m - 1
  }
  while (at >= 0 && items[at].cut) at--
  return at >= 0 && T < (slots[items[at].clip]?.end ?? 0) + 1e-6 ? at : -1
}

// Cuts (or puts back) items a..b, whichever clips they are in. A clip with nothing left goes, as
// when its tile is deleted. `count` is the words that really changed, `rough` the first word of a
// cut that isn't at a pause (-1: none). Null when nothing changes or the whole video would go.
export function editWords<C extends TClip>(clips: C[], doc: Transcript, a: number, b: number, what: 'cut' | 'back'): { clips: C[]; count: number; removed: number; rough: number } | null {
  const runs: { clip: number; i: number; j: number; n: number }[] = []
  for (let n = a; n <= b; n++) {
    const it = doc.items[n]
    if (!it || it.cut === (what === 'cut')) continue
    const last = runs[runs.length - 1]
    if (last && last.clip === it.clip && last.j === it.k - 1) last.j = it.k
    else runs.push({ clip: it.clip, i: it.k, j: it.k, n })
  }
  if (!runs.length) return null
  const next: (C | null)[] = [...clips]
  for (const r of runs) {
    const c = next[r.clip]
    const words = doc.words[r.clip]
    if (!c || !words) continue
    const edit = (what === 'cut' ? cutWords : putBackWords)(c.edit, words, r.i, r.j, doc.reach[r.clip])
    next[r.clip] = edit && { ...c, edit }
  }
  const left = next.filter((c): c is C => !!c)
  if (!left.length) return null
  let count = 0
  let rough = -1
  for (const r of runs) {
    const e = next[r.clip]?.edit
    const { length, quiet } = doc.sound[r.clip]
    for (let k = r.i; k <= r.j; k++) {
      const t = midOf(doc.words[r.clip]![k])
      if (e && isCutAt(e, t) !== (what === 'cut')) continue
      count++
      if (e && what === 'cut' && rough < 0 && k === r.i && !atPauses(e, t, doc.reach[r.clip], length, quiet)) rough = r.n
    }
  }
  return { clips: left, count, removed: clips.length - left.length, rough }
}

// ---- Repeats ------------------------------------------------------------------------------
// The same four or more words said again within 40 seconds of finished video: both times, as far
// as they agree (a word heard differently in between doesn't end it). Cut words don't count, so
// cutting one copy clears the mark on the other. Every time one sentence is said has its `group`.
export function findRepeats(items: Item[]): { from: number; to: number; group: number }[] {
  const at: number[] = []
  const say: string[] = []
  items.forEach((it, i) => {
    const s = it.cut ? '' : it.text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')
    if (s) [at[at.length], say[say.length]] = [i, s]
  })
  const n = say.length
  const seen = new Map<string, number>()
  const mark = new Uint8Array(n + 1) // 1: in a repeat, 2: starts one
  const group = new Int32Array(n + 1)
  let groups = 0
  let done = 0 // words before this are in a repeat already
  for (let i = 0; i + REPEAT_WORDS <= n; i++) {
    const key = say.slice(i, i + REPEAT_WORDS).join(' ')
    const j = seen.get(key)
    seen.set(key, i)
    if (j === undefined || i < done || i - j < REPEAT_WORDS || key.length < REPEAT_CHARS || items[at[i]].T - items[at[j]].T > REPEAT_WITHIN) continue
    let a = j + REPEAT_WORDS
    let b = i + REPEAT_WORDS
    const agree = (x: number, y: number) => x + 1 < i && y + 1 < n && say[x] === say[y] && say[x + 1] === say[y + 1]
    while (a < i && b < n) {
      if (say[a] === say[b]) [a, b] = [a + 1, b + 1]
      else {
        // One or two words heard differently, then the same again.
        const skip = [[1, 1], [0, 1], [1, 0], [1, 2], [2, 1], [2, 2]].find(([x, y]) => agree(a + x, b + y))
        if (!skip) break
        ;[a, b] = [a + skip[0], b + skip[1]]
      }
    }
    const g = mark[j] ? group[j] : groups++
    for (const [s, e] of [[j, a], [i, b]]) {
      if (!mark[s]) [mark[s], group[s]] = [2, g]
      for (let k = s + 1; k < e; k++) if (!mark[k]) [mark[k], group[k]] = [1, g]
    }
    done = b
  }
  const out: { from: number; to: number; group: number }[] = []
  for (let k = 0; k < n; k++) {
    if (!mark[k]) continue
    if (mark[k] === 2 || !mark[k - 1]) out.push({ from: at[k], to: at[k], group: group[k] })
    else out[out.length - 1].to = at[k]
  }
  return out
}
