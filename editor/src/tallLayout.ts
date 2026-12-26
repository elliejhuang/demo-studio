// A window taller than 900px: the extra height is shared between the video and the timeline.
// At 900 and below everything is as it always was. (The timeline's side of it is in tall.css.)
import { useEffect, useState } from 'react'

export const TALL_FROM = 900
export const tallBy = (vh: number) => Math.max(0, vh - TALL_FROM)

const BAR_H = 48 // the bar that goes above the video when the columns beside it move up
// The tool list beside the video is about this tall. In a window too narrow for a video this tall
// between the columns, the controls go above it instead, so the list never runs under the timeline.
// (.preview.sides > .stage-row has the same floor, for a short window or a line dragged up.)
export const COLUMN_H = 300
const MOVE_GAIN = 12 // they only move up if that makes the video at least this much taller

// The video's width, and whether the columns sit beside it. `set` is the share of the window you
// dragged the line under the video to (null: automatic), and it always wins.
export function videoSize(p: {
  room: number // the editor's width
  beside: number // what's left of it between the side columns
  sideMin: number // a video narrower than this has its controls above instead
  vh: number
  aspect: number
  set: number | null
  auto: number // the video's share of the window when nothing was dragged
  max: number
  busy?: boolean // an export is running or just ended: its message needs room too
}): { sides: boolean; slim: boolean; stageW: number; share: number } {
  const { room, beside, vh, aspect, set, auto } = p
  const sideMin = beside / aspect < COLUMN_H ? Infinity : p.sideMin
  // Icons instead of words for the save and export controls: beside the video, or in a bar too short for the words.
  const slim = (s: boolean) => s || room < (p.busy ? 860 : 580)
  const grow = tallBy(vh)
  if (!grow) {
    const share = set ?? auto
    const ideal = share * vh * aspect
    const sides = room > 0 && Math.min(ideal, beside) >= sideMin
    return { sides, slim: slim(sides), stageW: sides ? Math.min(ideal, beside) : Math.min(room, ideal), share }
  }
  // Automatic: the height the video has at 900, plus half of what the window has beyond that.
  const at900 = auto * TALL_FROM * aspect
  const sidesAt900 = Math.min(at900, beside) >= sideMin
  const base = Math.min(at900, sidesAt900 ? beside : room) / aspect
  // Moving the columns up costs a bar, taken from both halves (a video that had it there already pays nothing).
  const want = (bar: number) => (set === null ? base + Math.max(0, grow - bar) / 2 : set * vh)
  const next = Math.min(want(0), p.max * vh) * aspect
  const up = Math.min(Math.min(want(sidesAt900 ? BAR_H : 0), p.max * vh) * aspect, room)
  const narrow = Math.min(next, beside)
  const sides = room > 0 && narrow >= sideMin && up / aspect <= narrow / aspect + MOVE_GAIN
  const stageW = sides ? narrow : up
  return { sides, slim: slim(sides), stageW, share: stageW / aspect / vh }
}

// The timeline's clips row and lanes: taller in a tall window, up to a limit.
export const rowHeights = (vh: number) => ({
  MAIN_H: 88 + Math.round(Math.min(32, tallBy(vh) * 0.16)),
  LANE_H: 36 + Math.round(Math.min(12, tallBy(vh) * 0.04)),
})

export function useRowHeights() {
  const [vh, setVh] = useState(() => window.innerHeight)
  useEffect(() => {
    const on = () => setVh(window.innerHeight)
    window.addEventListener('resize', on)
    return () => window.removeEventListener('resize', on)
  }, [])
  return rowHeights(vh)
}
