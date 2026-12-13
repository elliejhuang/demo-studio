import type { Zoom } from './zoom'

export interface Section {
  id: string
  start: number
  end: number
}

export interface SpeedSection extends Section {
  rate: number
}

// Everything is in recording time (seconds into the source video).
export interface EditState {
  trim: { start: number; end: number }
  cuts: Section[]
  speeds: SpeedSection[]
  zooms: Zoom[]
}

export function emptyEdit(duration: number, zooms: Zoom[]): EditState {
  return { trim: { start: 0, end: duration }, cuts: [], speeds: [], zooms }
}

export const inSection = (list: Section[], t: number) => list.find((s) => t >= s.start && t < s.end)

export function rateAt(edit: EditState, t: number): number {
  return edit.speeds.find((s) => t >= s.start && t < s.end)?.rate ?? 1
}

// Walks the kept part of the recording and returns how long it plays for once
// cuts are removed and speed-ups are applied. `upTo` stops the walk early.
export function outputTime(edit: EditState, upTo = Infinity): number {
  const stops = new Set<number>([edit.trim.start, edit.trim.end])
  for (const s of [...edit.cuts, ...edit.speeds]) {
    stops.add(s.start)
    stops.add(s.end)
  }
  const points = [...stops].filter((p) => p >= edit.trim.start && p <= edit.trim.end).sort((a, b) => a - b)
  let total = 0
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = Math.min(points[i + 1], upTo)
    if (b <= a) break
    const mid = (a + b) / 2
    if (inSection(edit.cuts, mid)) continue
    total += (b - a) / rateAt(edit, mid)
  }
  return total
}

export function fmt(t: number): string {
  const m = Math.floor(t / 60)
  const s = t - m * 60
  return `${m}:${s.toFixed(1).padStart(4, '0')}`
}
