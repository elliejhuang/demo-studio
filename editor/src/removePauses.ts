// Remove pauses, on the clips: hears each clip against its own loudness, takes the pauses out as
// ordinary cuts and, for Tight, shortens the quiet between two talking clips (see pauses.ts).
import type { ClipState } from './clipOps'
import { normalizeTrim, uncut, type Section } from './edit'
import { talkPauses, tightenJoins, type PauseLengths, type Quiet } from './pauses'
import { keptPieces, outputTime } from './sequence.js'
import { quietIn } from './voice'

type Wave = { rate: number; peaks: number[] }
const CLEAR = 0.25 // a pause is at most this share of the talking around it, or it isn't a sure one
const SHORTEST_SHOT = 0.5 // seconds
const AROUND = 1 // seconds looked at on each side

// A phone's sound is never as quiet as a screen recording's, so a clip is judged by its own talking.
// In a noisy place a dip that isn't clearly quieter could be a soft word: that one is left out.
export function hearQuiet(wave: Wave | null, c: ClipState): Quiet[] {
  if (!wave) return []
  const { start: a, end: b } = c.edit.trim
  const top = (from: number, to: number, share: number) => {
    const p = wave.peaks.slice(Math.max(0, Math.round(Math.max(a, from) * wave.rate)), Math.round(Math.min(b, to) * wave.rate)).sort((x, y) => x - y)
    return p[Math.min(p.length - 1, Math.floor(p.length * share))] ?? 0
  }
  // (0.03: a clip with hardly a pause in it still counts as talking.)
  return quietIn(wave, a, b, 0.03).filter((q) => {
    const talk = Math.max(top(q.start - AROUND, q.start, 0.9), top(q.end, q.end + AROUND, 0.9))
    return top(q.start + 0.05, q.end - 0.05, 0.95) <= talk * CLEAR
  })
}

// Both lists as one, in order.
export function joinQuiet(...lists: Quiet[][]): Quiet[] {
  const out: Quiet[] = []
  for (const q of lists.flat().sort((x, y) => x.start - y.start)) {
    const last = out[out.length - 1]
    if (last && q.start <= last.end) last.end = Math.max(last.end, q.end)
    else out.push({ ...q })
  }
  return out
}

const r3 = (v: number) => Math.round(v * 1000) / 1000
export function removePauses(clips: ClipState[], ids: ReadonlySet<string>, quietOf: (c: ClipState) => Quiet[], lengths: PauseLengths, joins: boolean, newId: () => string) {
  let count = 0
  let removed = 0
  let quietClips = 0
  const heard = new Map(clips.filter((c) => ids.has(c.id)).map((c) => [c.id, quietOf(c)]))
  const next = clips.map((c) => {
    if (!ids.has(c.id)) return c
    const e = c.edit
    // Only short pauses inside talking; a clip with no talking is left alone.
    const pauses = talkPauses(heard.get(c.id)!, e.trim.start, e.trim.end, lengths)
    if (!pauses) {
      quietClips++
      return c
    }
    const add: Section[] = []
    for (const p of pauses) for (const q of uncut(e.cuts, p.start, p.end)) if (q.b - q.a >= 0.05) add.push({ id: newId(), start: r3(q.a), end: r3(q.b) })
    // A cut that would leave a flash of a shot beside it isn't made.
    const flash = (cuts: Section[]) => keptPieces({ ...e, cuts }).filter((p) => p.b - p.a < SHORTEST_SHOT).length
    let cuts = [...e.cuts].sort((x, y) => x.start - y.start)
    let made = 0
    for (const k of add) {
      const more = [...cuts, k].sort((x, y) => x.start - y.start)
      if (flash(more) > flash(cuts)) continue
      cuts = more
      made++
    }
    if (!made) return c
    const edit = normalizeTrim({ ...e, cuts })
    count += made
    removed += outputTime(e) - outputTime(edit)
    return { ...c, edit }
  })
  if (!joins) return { clips: next, count, removed, quietClips }
  const t = tightenJoins(next, ids, (c) => heard.get(c.id) ?? [])
  return { clips: t.clips, count: count + t.count, removed: removed + t.removed, quietClips }
}
