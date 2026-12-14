import { DEFAULT_CLICK_SOUND, type ClickSound, type MusicTrack, type SoundCue } from './audio'
import type { TextOverlay } from './overlay'
import { newId, type Zoom } from './zoom'

export interface Section {
  id: string
  start: number
  end: number
}

export interface SpeedSection extends Section {
  rate: number
}

// Everything is in recording time (seconds into the source video).
//   splits: where the filmstrip has been cut (⌘B). They divide it into pieces.
//   cuts:   pieces that have been deleted; playback jumps over them.
export interface EditState {
  trim: { start: number; end: number }
  splits: number[]
  cuts: Section[]
  speeds: SpeedSection[]
  zooms: Zoom[]
  // Audio. Sound effects sit at moments of the recording; music runs under the whole video.
  sounds: SoundCue[]
  music: MusicTrack | null
  clickSound: ClickSound
  // Text on the video, shown between two moments of the recording.
  overlays: TextOverlay[]
  // The recording's own sound (imported videos can have one). Follows trims, cuts and speed.
  videoSound: VideoSound
}

export interface VideoSound {
  on: boolean
  volume: number // 0 to 1
}

export const DEFAULT_VIDEO_SOUND: VideoSound = { on: true, volume: 1 }

export function emptyEdit(duration: number, zooms: Zoom[]): EditState {
  return { trim: { start: 0, end: duration }, splits: [], cuts: [], speeds: [], zooms, sounds: [], music: null, clickSound: { ...DEFAULT_CLICK_SOUND }, overlays: [], videoSound: { ...DEFAULT_VIDEO_SOUND } }
}

export const inSection = (list: Section[], t: number) => list.find((s) => t >= s.start && t < s.end)

export function rateAt(edit: EditState, t: number): number {
  return edit.speeds.find((s) => t >= s.start && t < s.end)?.rate ?? 1
}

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
      deleted: !!inSection(edit.cuts, (start + end) / 2),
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

// The kept part of the recording as stretches that each play at one speed, in order.
export function keptRuns(edit: EditState): { a: number; b: number; rate: number }[] {
  const stops = new Set<number>([edit.trim.start, edit.trim.end])
  for (const s of [...edit.cuts, ...edit.speeds]) {
    stops.add(s.start)
    stops.add(s.end)
  }
  const points = [...stops].filter((p) => p >= edit.trim.start && p <= edit.trim.end).sort((a, b) => a - b)
  const runs: { a: number; b: number; rate: number }[] = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const mid = (a + b) / 2
    if (b <= a || inSection(edit.cuts, mid)) continue
    runs.push({ a, b, rate: rateAt(edit, mid) })
  }
  return runs
}

// Walks the kept part of the recording and returns how long it plays for once
// cuts are removed and speed-ups are applied. `upTo` stops the walk early.
export function outputTime(edit: EditState, upTo = Infinity): number {
  let total = 0
  for (const r of keptRuns(edit)) {
    const b = Math.min(r.b, upTo)
    if (b <= r.a) break
    total += (b - r.a) / r.rate
  }
  return total
}

// The recording time shown in each frame of the exported video: frame i shows the moment
// that plays i/fps seconds into the finished video, jumping over cuts and stepping faster
// or slower in speed sections. It uses the same clock as outputTime, so the video is as
// long as the audio plan says and sounds land on their frames.
export function frameTimes(edit: EditState, fps: number): number[] {
  const out: number[] = []
  let start = 0 // output time where the current run begins
  for (const r of keptRuns(edit)) {
    const len = (r.b - r.a) / r.rate
    for (let i = Math.ceil(start * fps - 1e-6); i / fps < start + len - 1e-9; i++) out.push(r.a + (i / fps - start) * r.rate)
    start += len
  }
  return out
}

export function fmt(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}
