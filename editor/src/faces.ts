// "Someone's face may show": in a project with blurs, footage that wasn't shown before (a clip made
// longer, a new shot, a cut put back) is looked at for faces no blur covers. It speaks up only when
// there are more of them than the rest of that clip already shows, so the person the video is about
// doesn't set it off. Pure functions; the looking is server/faces.ts, the message useFaceCheck.ts.
import type { ClipState } from './clipOps'
import { boxAt, type MaskBox } from './masks'
import { keptPieces, outputTime } from './sequence.js'

export interface Span { a: number; b: number }
export interface Face { t: number; x: number; y: number; w: number; h: number; c: number } // t: recording time; the box in fractions of the picture
export type Shown = Map<string, Span[]> // recording → what of it the main row shows

const LEAST_NEW = 0.1 // seconds
const AROUND = 10 // seconds of the rest of the clip looked at, on each side of what's new
export const FACE_LEAST = 0.06 // of the picture's shorter side: smaller ones are people in the background

const minus = (spans: Span[], known: Span[]): Span[] => {
  let out = spans
  for (const k of known) out = out.flatMap((s) => (k.b <= s.a || k.a >= s.b ? [s] : [{ a: s.a, b: k.a }, { a: k.b, b: s.b }].filter((x) => x.b - x.a > 1e-3)))
  return out
}

// Everything the main row shows, on top of what it showed before.
export function shownIn(clips: ClipState[], before: Shown = new Map()): Shown {
  const out: Shown = new Map(before)
  for (const c of clips) {
    const had = out.get(c.media) ?? []
    const more = minus(keptPieces(c.edit), had)
    if (more.length) out.set(c.media, [...had, ...more])
  }
  return out
}

export interface Fresh { id: string; media: string; added: Span[]; rest: Span[] }
// The clips showing footage that wasn't shown before: what's new in each, and the rest of it nearby.
export function freshIn(clips: ClipState[], before: Shown): Fresh[] {
  return clips.flatMap((c) => {
    const pieces = keptPieces(c.edit)
    const added = minus(pieces, before.get(c.media) ?? []).filter((s) => s.b - s.a >= LEAST_NEW)
    if (!added.length) return []
    const from = Math.min(...added.map((s) => s.a)) - AROUND
    const to = Math.max(...added.map((s) => s.b)) + AROUND
    const rest = minus(pieces, added).map((s) => ({ a: Math.max(s.a, from), b: Math.min(s.b, to) })).filter((s) => s.b - s.a >= LEAST_NEW)
    return [{ id: c.id, media: c.media, added, rest }]
  })
}

// The project time of the first new moment with more bare faces than the clip already shows, or null.
// `start` is where the clip starts; `aspect` its picture's width / height.
export function bareFace(f: Fresh, faces: Face[], clip: ClipState, start: number, boxes: MaskBox[], aspect: number): number | null {
  const within = (spans: Span[], t: number) => spans.some((s) => t >= s.a - 1e-3 && t <= s.b + 1e-3)
  const pieces = keptPieces(clip.edit)
  const looks = new Map<number, number>()
  for (const x of faces) {
    if (x.c < 0.5 || x.h / Math.min(aspect, 1) < FACE_LEAST || !within(pieces, x.t)) continue
    const T = start + outputTime(clip.edit, x.t)
    const cx = x.x + x.w / 2
    const cy = x.y + x.h / 2
    const covered = boxes.some((m) => {
      if (m.kind !== 'blur' || T < m.start - 0.05 || T > m.end + 0.05) return false
      const b = boxAt(m, T)
      return cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h
    })
    if (!covered) looks.set(x.t, (looks.get(x.t) ?? 0) + 1)
  }
  const old = [...looks].filter(([t]) => within(f.rest, t) && !within(f.added, t)).map(([, n]) => n)
  // With nothing of the clip to go by, one face is likely the person the video is about.
  const usual = f.rest.reduce((s, x) => s + x.b - x.a, 0) >= 1 ? Math.max(0, ...old) : 1
  const first = [...looks].filter(([t, n]) => within(f.added, t) && n > usual).map(([t]) => t).sort((a, b) => a - b)[0]
  return first === undefined ? null : start + outputTime(clip.edit, first)
}

// How many looks a second: 3, and fewer when there's a lot of new footage.
export const looksPerSecond = (f: Fresh) => Math.max(0.5, Math.min(3, 270 / [...f.added, ...f.rest].reduce((s, x) => s + x.b - x.a, 0)))
