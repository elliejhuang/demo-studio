// Where the browser bar and the recording sit in the frame's recording area. One pure function, so the
// preview and the export (which draws the same stage) can't disagree.
// Units: the bar's height and the offset Y are in recording pixels (the recording's own width and height).
// Y = 0 puts the bar right on top of the recording, touching it. Y = -n overlaps the recording by n px,
// Y = +n leaves an n px gap. The bar and the recording are fitted together inside the area, so the stage's
// shape never changes when the bar comes or goes.
// `cut` hides that many pixels of the recording's top (the real browser's header). `media` stays the whole
// recording's rectangle, so zooms, clicks and blur boxes keep their spots; what is above `top` is clipped away.
// Y is measured from the part that shows.
export interface FrameBox {
  x: number
  y: number
  w: number
  h: number
}

export interface FrameRects {
  media: FrameBox // fractions of the area
  bar: FrameBox | null
  top: number // where the recording starts to show
  clip: string // the CSS clip-path that hides its top, '' when nothing is hidden
  scale: number // area widths per recording pixel: media.w / video width
  // How much bigger the bar's tabs, address, text and icons are drawn than a bar of the usual height
  // (BAR_OF_WIDTH of the width): 1 up to that height, then in step with it, so a taller bar is a bigger
  // browser bar rather than the same one with empty space under it. Never below 1: shorter bars keep the
  // size they always had.
  grow: number
}

export const BAR_OF_WIDTH = 0.09 // a header's usual share of its window's width
export const MAX_BAR_GROW = 2.5

export function frameRect(o: { areaAspect: number; videoW: number; videoH: number; barPx: number; y: number; cut?: number }): FrameRects {
  const { areaAspect, videoW, videoH } = o
  const bar = Math.max(0, o.barPx)
  const cut = Math.min(Math.max(0, o.cut ?? 0), videoH * 0.9)
  const showTop = bar === 0 ? 0 : bar + o.y
  const mediaTop = showTop - cut
  const top = Math.min(0, showTop)
  const total = (bar === 0 ? videoH - cut : Math.max(bar, mediaTop + videoH)) - top
  const s = Math.min(areaAspect / videoW, 1 / total) // area heights per recording pixel
  const w = (s * videoW) / areaAspect
  const x = (1 - w) / 2
  const y0 = (1 - s * total) / 2
  return {
    media: { x, y: y0 + s * (mediaTop - top), w, h: s * videoH },
    bar: bar === 0 ? null : { x, y: y0 + s * -top, w, h: s * bar },
    top: y0 + s * (showTop - top),
    clip: cut > 0 ? `inset(${(cut / videoH) * 100}% 0 0 0)` : '',
    scale: s / areaAspect,
    grow: Math.min(MAX_BAR_GROW, Math.max(1, bar / (videoW * BAR_OF_WIDTH))),
  }
}

// The bar's height is saved as a share of the recording's height (older projects); the field shows pixels.
export const barPxOf = (heightPct: number, videoH: number) => Math.round((heightPct / 100) * videoH)
export const barPctOf = (px: number, videoH: number) => Math.round((px / videoH) * 10000) / 100
