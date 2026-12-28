import type { ClickSound } from './audio'
import { keptRuns } from './sequence.js'
import { newId, type Zoom } from './zoom'

export { inSection, keptRuns, outputTime, rateAt, recordingTimeAt } from './sequence.js'
export type { ClickSound }

export interface Section {
  id: string
  start: number
  end: number
}

export interface SpeedSection extends Section {
  rate: number
  // The clip's own sound is silent in this section (a time-lapse).
  mute?: boolean
}

// One clip's own edit. Everything is in that clip's recording time (seconds into its
// recording.mp4).
//   splits: where the filmstrip has been cut (⌘B). They divide it into pieces.
//   cuts:   pieces that have been deleted; playback jumps over them.
// Text, sound effects and music belong to the whole project (ProjectEdit in types.ts).
export interface EditState {
  trim: { start: number; end: number }
  splits: number[]
  cuts: Section[]
  speeds: SpeedSection[]
  zooms: Zoom[]
  // A sound on every click of this clip.
  clickSound: ClickSound
  // The clip's own sound (imported videos can have one). Follows trims, cuts and speed.
  videoSound: VideoSound
  // Clicks taken out (recording times): no ripple, click sound or auto zoom for them.
  hiddenClicks?: number[]
  // The take's mic.wav and system.wav (left out: on, full volume). See recorder.ts.
  micSound?: VideoSound
  systemSound?: VideoSound
  // Shortcuts taken out (recording times): no pill for them.
  hiddenKeys?: number[]
  // Its sound was detached (right-click → Detach audio): it plays from blocks on the Clip audio
  // row (ProjectEdit.audio) and the clip's own sound stays off.
  soundDetached?: boolean
}

export interface VideoSound {
  on: boolean
  volume: number // 0 to 8, 1 is as recorded
}

export { DEFAULT_VIDEO_SOUND } from './sequence.js'

const inCut = (list: Section[], t: number) => list.find((s) => t >= s.start && t < s.end)

export interface Piece {
  id: string
  start: number
  end: number
  deleted: boolean
}

// The filmstrip as a row of pieces between split points.
export function piecesOf(edit: EditState, duration: number): Piece[] {
  const pts = [0, ...[...edit.splits].sort((a, b) => a - b), duration]
  return pts.slice(0, -1).map((start, i) => {
    const end = pts[i + 1]
    return {
      id: `piece-${Math.round(start * 1000)}`,
      start,
      end,
      deleted: !!inCut(edit.cuts, (start + end) / 2),
    }
  })
}

export function addSplit(edit: EditState, t: number, duration: number): EditState {
  const tooClose = (x: number) => Math.abs(x - t) < 0.1
  if (t < 0.1 || t > duration - 0.1 || tooClose(0) || edit.splits.some(tooClose)) return edit
  return { ...edit, splits: [...edit.splits, t].sort((a, b) => a - b) }
}

// Deleting a piece closes the gap. A piece at the very start or end of the video also
// pulls the trim in with it, so the playhead can't go back to footage that is gone.
export function deletePiece(edit: EditState, piece: Piece): EditState {
  if (piece.deleted) return edit
  const eps = 0.001
  const leading = piece.start <= edit.trim.start + eps
  const trailing = piece.end >= edit.trim.end - eps
  if (leading && trailing) return edit // can't delete everything that's left
  let trim = edit.trim
  if (leading) trim = { ...trim, start: Math.max(trim.start, piece.end) }
  if (trailing) trim = { ...trim, end: Math.min(trim.end, piece.start) }
  return normalizeTrim({ ...edit, trim, cuts: [...edit.cuts, { id: newId(), start: piece.start, end: piece.end }] })
}

// If the trim edge lands in (or against) deleted footage, move it to where footage that
// still exists begins, so the playhead can never rest on something that is gone.
export function normalizeTrim(e: EditState): EditState {
  let { start, end } = e.trim
  for (let pass = 0; pass < 20; pass++) {
    let moved = false
    for (const c of e.cuts) {
      if (c.start <= start + 0.001 && c.end > start + 0.001) {
        start = c.end
        moved = true
      }
      if (c.end >= end - 0.001 && c.start < end - 0.001) {
        end = c.start
        moved = true
      }
    }
    if (!moved) break
  }
  if (start === e.trim.start && end === e.trim.end) return e
  return { ...e, trim: { start, end: Math.max(end, start + 0.1) } }
}

// What each frame of the exported video shows: frame i is the moment that plays i/fps
// seconds into the finished video, as a clip and a recording time in it. It walks the clips
// in order, jumping over cuts and stepping faster or slower in speed sections, on the same
// clock as outputTime, so the video is as long as the audio plan says and sounds land on
// their frames.
export function frameTimes(edits: Pick<EditState, 'trim' | 'cuts' | 'speeds'>[], fps: number): { c: number; t: number }[] {
  const out: { c: number; t: number }[] = []
  let start = 0 // output time where the current run begins
  edits.forEach((edit, c) => {
    for (const r of keptRuns(edit)) {
      const len = (r.b - r.a) / r.rate
      for (let i = Math.ceil(start * fps - 1e-6); i / fps < start + len - 1e-9; i++) out.push({ c, t: r.a + (i / fps - start) * r.rate })
      start += len
    }
  })
  return out
}

export function fmt(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}

// How long something is: 2.25s, or 1:04.50 from a minute up.
export function lenText(t: number): string {
  const c = Math.round(t * 100)
  return c < 6000 ? `${(c / 100).toFixed(2)}s` : `${Math.floor(c / 6000)}:${((c % 6000) / 100).toFixed(2).padStart(5, '0')}`
}

// Cuts with the footage from s to e given back.
export function subtractRange(cuts: Section[], s: number, e: number): Section[] {
  const out: Section[] = []
  for (const c of cuts) {
    if (c.end <= s + 1e-3 || c.start >= e - 1e-3) {
      out.push(c)
      continue
    }
    if (s - c.start > 1e-3) out.push({ id: newId(), start: c.start, end: s })
    if (c.end - e > 1e-3) out.push({ id: newId(), start: e, end: c.end })
  }
  return out
}


// Moves the start or end of the trim to recording time `next`. Pulling it back out brings
// back everything on the way, including pieces that were deleted.
export function trimEdge(base: EditState, which: 'start' | 'end', next: number): EditState {
  const t0 = base.trim[which]
  let cuts = base.cuts
  if (which === 'start' && next < t0) cuts = subtractRange(cuts, next, t0)
  if (which === 'end' && next > t0) cuts = subtractRange(cuts, t0, next)
  return normalizeTrim({ ...base, cuts, trim: { ...base.trim, [which]: next } })
}

// The parts of a to b that aren't cut already.
export function uncut(cuts: Section[], a: number, b: number) {
  let parts = b > a ? [{ a, b }] : []
  for (const c of cuts)
    parts = parts.flatMap((p) => (c.end <= p.a || c.start >= p.b ? [p] : [...(c.start > p.a ? [{ a: p.a, b: c.start }] : []), ...(c.end < p.b ? [{ a: c.end, b: p.b }] : [])]))
  return parts
}
