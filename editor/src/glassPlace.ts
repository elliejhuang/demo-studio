// Where the floating panel goes, and how the Glass window is divided. No page needed, so both can be tested.
export interface Rect {
  left: number
  top: number
  right: number
  bottom: number
}
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), Math.max(lo, hi))
const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))

const EDGE = 12 // between the panel and the video's edge
const MIN_H = 360 // a panel may run on past a short video, down over the timeline, before it scrolls

// `lowest`: the furthest down its top edge can be with all of it showing.
export function place(p: { video: Rect; anchor: Rect | null; width: number; height: number; window: { w: number; h: number }; avoid: Rect[] }): { left: number; top: number; max: number; lowest: number } {
  const { video: v, anchor: a, width: w } = p
  const floor = Math.min(p.window.h - EDGE, Math.max(v.bottom - EDGE, v.top + EDGE + MIN_H))
  const max = Math.max(160, floor - v.top - EDGE)
  const h = Math.min(p.height, max)
  const [x0, x1] = [v.left + EDGE, v.right - EDGE - w]
  const [y0, y1] = [v.top + EDGE, Math.max(v.top + EDGE, floor - h)]
  const mid = a ? (a.left + a.right) / 2 : v.right
  const below = !a || a.top >= v.bottom - 1
  // Beside a tool in a column, level with it; above something on the timeline, at the video's foot.
  const left = below ? clamp(mid - w / 2, x0, x1) : mid < (v.left + v.right) / 2 ? x0 : Math.max(x0, x1)
  const top = below ? y1 : clamp(a.top - 8, y0, y1)
  const spots = [{ left, top }, { left: Math.max(x0, x1), top }, { left: x0, top }, { left, top: y0 }, { left: Math.max(x0, x1), top: y0 }, { left: x0, top: y0 }]
  const cost = (s: { left: number; top: number }) => p.avoid.reduce((n, r) => n + overlap({ left: s.left, top: s.top, right: s.left + w, bottom: s.top + h }, r), 0)
  let best = spots[0]
  for (const s of spots) if (cost(s) < cost(best) - 1) best = s
  return { left: Math.round(best.left), top: Math.round(best.top), max: Math.round(max), lowest: Math.round(y1) }
}

export const GAP = 16
export const DOCK_W = 280 // Transcript or Comments, down the right
const COLUMN_H = 492 // Style and Sound, or Cut and Clean up, with everything showing
const ADD_H = 244 // the Add tools, two across
const LEAST_VIDEO = 160
const TALLEST = 0.7 // of the window, for a tall video that hasn't been resized
export const TIGHT = 240 // a column narrower than this drops its shortcuts and wraps its buttons
// Projects and Transcript (or Comments) side by side leave too little for the video in a window narrower than this: opening
// one puts the other away.
export const BOTH_SIDES = 1600

// The columns' width, and the video's. `set` is the share of the window's height you dragged the line to (null: automatic, as
// tall as the width allows once the timeline has the height it wants).
// With Transcript or Comments open in a small window, they stand in for the right column, so the video keeps its size.
export const soloColumn = (room: number, dock: boolean) => dock && room - DOCK_W < 800

export function glassSizes(p: { room: number; vh: number; aspect: number; set: number | null; timeline: number; dock: boolean }) {
  const room = p.room - (p.dock ? DOCK_W : 0)
  const col = Math.round(clamp(room * 0.22, 192, 288))
  const mid = Math.max(120, soloColumn(p.room, p.dock) ? room - col - 2 * GAP : room - 2 * col - 2 * GAP)
  const under = clamp(p.timeline, ADD_H, Math.max(ADD_H, p.vh * 0.42))
  const most = p.vh - GAP - ADD_H
  const wide = mid / p.aspect
  const auto = Math.min(wide, p.vh - GAP - under, p.vh * TALLEST)
  const h = Math.max(LEAST_VIDEO, Math.min(p.set === null ? auto : p.set * p.vh, wide, most))
  // The tools keep their room even when the video is made small, as long as the timeline has its own.
  const top = Math.max(h, Math.min(COLUMN_H, p.vh - GAP - under))
  return { col, stageW: Math.round(h * p.aspect), stageH: Math.round(h), top: Math.round(top), share: h / p.vh, most: Math.min(wide, most) / p.vh }
}
