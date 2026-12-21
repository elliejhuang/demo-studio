// Safe-area guides for YouTube (Y3). They show only while a text or caption is being dragged on the
// video, never at rest and never in the export: the title-safe area (a 5% inset), the strip the
// player's controls cover along the bottom (12%), and in a tall frame the strip the Shorts buttons
// cover on the right (15%). Dropping text with its bottom inside the controls strip lifts it clear.
import type { FrameArea } from './look'
import type { Box } from './types'

export const TITLE_INSET = 0.05
export const CONTROLS_FROM = 0.88 // the controls strip is the bottom 12%
export const SHORTS_FROM = 0.85 // the Shorts strip is the right 15%, in a 9:16 frame

export const isTall = (aspect: number) => aspect < 0.75

export function SafeGuides({ aspect }: { aspect: number }) {
  const inset = `${TITLE_INSET * 100}%`
  return (
    <div className="safe-guides" data-safe-guides aria-hidden>
      <span className="safe-title" data-guide="title-safe" style={{ left: inset, top: inset, right: inset, bottom: inset }} />
      <span className="safe-strip" data-guide="controls" style={{ left: 0, right: 0, bottom: 0, top: `${CONTROLS_FROM * 100}%` }} />
      {isTall(aspect) && <span className="safe-strip" data-guide="shorts" style={{ top: 0, bottom: 0, right: 0, left: `${SHORTS_FROM * 100}%` }} />}
    </div>
  )
}

// The text's middle (y, a fraction of the recording area) that puts its bottom on the controls
// strip's top edge, or null when the box (in the recording area's fractions) already ends above it.
export function liftedY(b: Box, area: FrameArea): number | null {
  const bottom = area.y + (b.y + b.h) * area.h
  if (bottom <= CONTROLS_FROM) return null
  return Math.round(((CONTROLS_FROM - area.y) / area.h - b.h / 2) * 1e4) / 1e4
}
