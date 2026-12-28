// Editing moves borrowed from iMovie and Final Cut: deleting a range of the finished video
// (I / O, then Delete), trimming a clip to the playhead (Option-[ and Option-]), nudging a
// thing by a frame (comma and period) and the export's frame rate. Pure functions on the
// editor's state, so they can be tested on their own (editor/test/editing.test.ts).
import { moveTileEdge, rearrange, segsOf, splitClip, tilesOf, type ClipState } from './clipOps'
import type { SpeedSection } from './edit'
import { followFootage, keptPieces, layout, locate } from './sequence.js'
import type { Layer, Marker, ProjectEdit, ReviewComment } from './types'
import { newId, type ZoomSettings } from './zoom'

const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)
const r6 = (v: number) => Math.round(v * 1e6) / 1e6

// ---- Range delete ---------------------------------------------------------------------------
// What a range delete changes: the clips and everything on project time.
export interface RangeDoc {
  clips: ClipState[]
  edit: ProjectEdit
  comments: ReviewComment[]
  markers: Marker[]
  layers: Layer[]
}

// Takes project time a..b out of the video and closes the gap, the way you would by hand: split
// at a (⌘B), split at b, delete the clips in between. Text, sounds, music, detached clip sound,
// blurs, comments, markers and layers entirely inside the range go; ones that run into it are cut
// short at its edge; everything after it moves up. Null when there's nothing to take out, or it would take out the whole video.
// `from` and `to` in the result are the stretch actually taken out (splits too close to a clip's
// edge land on that edge instead).
export function rippleDelete<D extends RangeDoc>(doc: D, a: number, b: number, zs: ZoomSettings): (D & { from: number; to: number }) | null {
  const total = layout(doc.clips).total
  ;[a, b] = [clamp(Math.min(a, b), 0, total), clamp(Math.max(a, b), 0, total)]
  if (b - a < 0.02) return null
  let clips = doc.clips
  for (const T of [a, b]) {
    const lay = layout(clips)
    if (T <= 1e-6 || T >= lay.total - 1e-6) continue
    const { index, r } = locate(lay, clips, T)
    const next = index >= 0 ? splitClip(clips, index, r, zs) : null
    if (next) clips = next
  }
  const tiles = tilesOf(clips, layout(clips))
  const inRange = (t: { start: number; end: number }) => {
    const m = (t.start + t.end) / 2
    return m > a && m < b
  }
  const gone = tiles.filter(inRange)
  const kept = tiles.filter((t) => !inRange(t))
  if (!gone.length || !kept.length) return null
  const A = gone[0].start
  const B = gone[gone.length - 1].end
  const D = B - A
  const map = (T: number) => (T <= A ? T : T >= B ? r6(T - D) : A)
  const inside = (s: number, e: number) => s >= A - 1e-6 && e <= B + 1e-6
  const point = (t: number) => t >= A - 1e-6 && t < B - 1e-6

  const overlays = doc.edit.overlays
    .filter((o) => !inside(o.start, o.end))
    .map((o) => ({ ...o, start: map(o.start), end: map(o.end) }))
    .filter((o) => o.end - o.start >= 0.1)
  const sounds = doc.edit.sounds.filter((s) => !point(s.t)).map((s) => ({ ...s, t: map(s.t) }))
  const comments = doc.comments.filter((c) => !point(c.t)).map((c) => ({ ...c, t: map(c.t) }))
  const markers = doc.markers.filter((m) => !point(m.t)).map((m) => ({ ...m, t: map(m.t) }))
  const layers = doc.layers
    .filter((l) => !inside(l.start, l.end))
    .map((l): Layer => {
      if (l.end <= A) return l
      if (l.start >= B) return { ...l, start: r6(l.start - D), end: r6(l.end - D) }
      // Starts inside, runs on past it: its first part goes, so it starts later in its recording.
      if (l.start >= A) return { ...l, start: A, end: r6(l.end - D), offset: r6(l.offset + (B - l.start) * l.rate) }
      // Starts before: it stops at the range, or (running right across it) ends that much sooner.
      return { ...l, end: l.end <= B ? A : r6(l.end - D) }
    })
    .filter((l) => l.end - l.start >= 0.1)

  // Music plays on across the join. It ends that much sooner, so it still stops where it did.
  const music = Array.isArray(doc.edit.music)
    ? doc.edit.music
        .filter((m) => m.end === undefined || !inside(m.start, m.end))
        .map((m) => {
          const start = map(m.start)
          const offset = m.start > A && m.start < B ? r6(m.offset + B - m.start) : m.offset
          return { ...m, start, offset, ...(m.end !== undefined ? { end: map(m.end) } : {}) }
        })
    : doc.edit.music
  // Detached sound is cut where its picture is cut.
  const audio = doc.edit.audio
    ?.filter((c) => !inside(c.start, c.end))
    .flatMap((c) => {
      const later = (T: number) => r6(c.offset + (T - c.start) * (c.rate ?? 1))
      if (c.end <= A) return [c]
      if (c.start >= B) return [{ ...c, start: map(c.start), end: map(c.end) }]
      const head = c.start < A ? [{ ...c, end: A, ...(c.end > B ? { fadeOut: undefined } : {}) }] : []
      const tail = c.end > B ? [{ ...c, id: head.length ? newId() : c.id, start: A, end: map(c.end), offset: later(B), ...(head.length ? { fadeIn: undefined } : {}) }] : []
      return [...head, ...tail]
    })
    .filter((c) => c.end - c.start >= 0.02)
  const clipsNow = rearrange(segsOf(kept), zs)
  // Blurs and spotlights are pinned to the picture, so they go wherever it goes.
  const followed = doc.edit.boxes ? followFootage({ clips: doc.clips, edit: doc.edit, comments: [] }, { clips: clipsNow, edit: doc.edit, comments: [] }).edit.boxes : undefined

  return {
    ...doc,
    clips: clipsNow,
    edit: { ...doc.edit, overlays, sounds, music, ...(audio ? { audio } : {}), ...(followed ? { boxes: followed } : {}) },
    comments,
    markers,
    layers,
    from: A,
    to: B,
  }
}

// The stretch of project time a tile under T covers (X selects the clip under the playhead).
export function clipRangeAt(clips: ClipState[], T: number): { start: number; end: number } | null {
  const tiles = tilesOf(clips, layout(clips))
  const t = tiles.find((x, k) => (T >= x.start && T < x.end) || (k === tiles.length - 1 && T >= x.start))
  return t ? { start: t.start, end: t.end } : null
}

// ---- Trim to the playhead -------------------------------------------------------------------
// Option-[ trims the start of the clip (the kept piece) under the playhead to the playhead,
// Option-] its end, exactly as if you had dragged its edge there. Null when it's already there,
// or the piece would be left (nearly) empty.
export function trimToPlayhead(clips: ClipState[], T: number, which: 'start' | 'end', durationOf: (media: string) => number): { clips: ClipState[]; index: number; r: number } | null {
  const lay = layout(clips)
  if (!lay.slots.length) return null
  const { index, r } = locate(lay, clips, clamp(T, 0, lay.total))
  const c = clips[index]
  if (!c) return null
  const piece = keptPieces(c.edit).find((p) => r >= p.a - 1e-6 && r <= p.b + 1e-6)
  if (!piece) return null
  if (r - piece.a < 0.05 || piece.b - r < 0.05) return null
  const edit = moveTileEdge(c.edit, piece.a, which === 'start' ? 'l' : 'r', r, durationOf(c.media))
  if (edit === c.edit) return null
  return { clips: clips.map((x, k) => (k === index ? { ...x, edit } : x)), index, r }
}

// ---- Nudging ----------------------------------------------------------------------------------
// A stretch moved by d, keeping its length, held inside lo..hi.
export function shiftSpan(start: number, end: number, d: number, lo: number, hi: number): { start: number; end: number } {
  const len = end - start
  const s = clamp(start + d, lo, Math.max(lo, hi - len))
  return { start: r6(s), end: r6(s + len) }
}

// A moment moved by d, held inside lo..hi.
export const shiftPoint = (t: number, d: number, lo: number, hi: number) => r6(clamp(t + d, lo, hi))

// A speed section moved by d (recording time) inside the clip's trim, never onto the next one.
export function shiftSpeed(speeds: SpeedSection[], id: string, d: number, trim: { start: number; end: number }): SpeedSection[] {
  const s = speeds.find((x) => x.id === id)
  if (!s) return speeds
  const others = speeds.filter((x) => x !== s)
  const lo = Math.max(trim.start, ...others.filter((x) => x.end <= s.start + 1e-6).map((x) => x.end))
  const hi = Math.min(trim.end, ...others.filter((x) => x.start >= s.end - 1e-6).map((x) => x.start))
  const n = shiftSpan(s.start, s.end, d, lo, hi)
  return speeds.map((x) => (x === s ? { ...x, ...n } : x))
}

// ---- Frame rate -------------------------------------------------------------------------------
// The rates the export can make. "Match source" picks one from the clips' own.
export const EXPORT_RATES = [24, 30, 60] as const
const STANDARD = [24, 25, 30, 50, 60]

// The standard rate nearest a recording's own (29.97 is 30, 23.976 is 24), at most 60.
export function snapFps(fps: number): number {
  if (!(fps > 0)) return 30
  return STANDARD.reduce((best, s) => (Math.abs(s - fps) < Math.abs(best - fps) ? s : best), STANDARD[0])
}

// Match source: the highest of the clips' rates (standard, at most 60), so the smoothest clip
// stays smooth. Stills don't count (they don't move); with only stills, 30.
export function matchFps(sources: { fps?: number; still?: boolean }[]): number {
  const moving = sources.filter((s) => !s.still && (s.fps ?? 0) > 0).map((s) => snapFps(s.fps!))
  return moving.length ? Math.max(...moving) : 30
}
