// Swap shot: the same clip, at the same place and length, showing another moment of its recording.
import type { ClipState } from './clipOps'
import type { ProjectEdit } from './types'
import { layout } from './sequence.js'

export type Spread = 'near' | 'wider' | 'all'
export const SPREADS: { id: Spread; label: string }[] = [
  { id: 'near', label: 'Close by' },
  { id: 'wider', label: 'Further' },
  { id: 'all', label: 'Anywhere' },
]
const COUNT = 12
const EDGE = 0.1 // seconds: a blur drawn a few frames past the cut is still this shot's
const r3 = (n: number) => Math.round(n * 1000) / 1000

// Twelve starts to choose from, in order. Close by: one clip length apart around `from`. Further: ten
// seconds or more apart. Anywhere: spread over the whole recording.
export function shotsToTry(from: number, len: number, duration: number, spread: Spread): number[] {
  const last = Math.max(0, duration - len)
  const fit = Math.max(1, Math.floor(last / Math.max(0.1, spread === 'near' ? Math.max(len, 0.5) : Math.max(len * 4, 10))) + 1)
  const n = Math.min(COUNT, spread === 'all' ? Math.floor(last / 0.5) + 1 : fit) // half a second apart at least: closer ones look the same
  if (last <= 0) return [0]
  if (spread === 'all' && n < 2) return [r3(Math.min(from, last))]
  if (spread === 'all') return Array.from({ length: n }, (_, i) => r3((last * i) / (n - 1)))
  const step = spread === 'near' ? Math.max(len, 0.5) : Math.max(len * 4, 10)
  // `from` itself is one of them, as near the middle as the ends of the recording allow.
  const before = Math.min(Math.floor(from / step), Math.max(Math.floor((n - 1) / 2), n - 1 - Math.floor((last - from) / step)))
  return Array.from({ length: n }, (_, i) => r3(from + (i - before) * step)).filter((t) => t >= -1e-6 && t <= last + 1e-6)
}

// Whether another clip of the project already shows some of it.
export const shotUsed = (clips: ClipState[], id: string, media: string, start: number, len: number) =>
  clips.some((c) => c.id !== id && c.media === media && c.edit.trim.start < start + len - 0.05 && c.edit.trim.end > start + 0.05)

// The clip moved to start at `start` in its recording. Its cuts, speeds and zooms keep their timing, so it stays
// as long as it was and nothing else in the project moves. Blurs over it alone go: they covered the old shot.
// One that reaches into a clip beside it stays, or what it hides there would show.
export function swapShot<D extends { clips: ClipState[]; edit: ProjectEdit }>(doc: D, id: string, start: number): D {
  const i = doc.clips.findIndex((c) => c.id === id)
  if (i < 0) return doc
  const c = doc.clips[i]
  const by = start - c.edit.trim.start
  if (Math.abs(by) < 1e-6) return doc
  const move = <T extends { start: number; end: number }>(xs: T[]) => xs.map((x) => ({ ...x, start: r3(x.start + by), end: r3(x.end + by) }))
  const edit = { ...c.edit, trim: { start: r3(start), end: r3(c.edit.trim.end + by) }, splits: c.edit.splits.map((t) => r3(t + by)), cuts: move(c.edit.cuts), speeds: move(c.edit.speeds), zooms: c.edit.zooms.map((z) => ({ ...z, t: r3(z.t + by), ...(z.pans ? { pans: z.pans.map((p) => ({ ...p, t: r3(p.t + by) })) } : {}) })) }
  const lay = layout(doc.clips)
  const { start: a, end: b } = lay.slots[i]
  const boxes = doc.edit.boxes?.filter((x) => x.kind !== 'blur' || x.start < a - EDGE || x.end > b + EDGE)
  return { ...doc, clips: doc.clips.map((x) => (x.id === id ? { ...x, edit } : x)), edit: boxes ? { ...doc.edit, boxes } : doc.edit }
}

// Trying one shot after another. Every try starts from the project as it was, so going back to the first shot brings
// its blurs back too. If anything else changed since the last try (a save from outside, a marker, an undo), it starts
// from that instead, so nothing else is lost. `lost` is how many blurs have gone so far.
export interface Try<D> { id: string; from: D; last: D; lost: number }
const blurs = (d: { edit: ProjectEdit }) => (d.edit.boxes ?? []).filter((b) => b.kind === 'blur').length
export function trySwap<D extends { clips: ClipState[]; edit: ProjectEdit }>(t: Try<D>, now: D, start: number): Try<D> {
  const same = now === t.last
  const from = same ? t.from : now
  const before = same ? t.lost - (blurs(t.from) - blurs(t.last)) : t.lost
  const last = swapShot(from, t.id, start)
  return { id: t.id, from, last, lost: before + blurs(from) - blurs(last) }
}
