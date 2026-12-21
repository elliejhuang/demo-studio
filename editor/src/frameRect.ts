// Where the browser bar and the recording sit in the frame's recording area. One pure function, so the
// preview and the export (which draws the same stage) can't disagree.
// Units: the bar's height and the offset Y are in recording pixels (the recording's own width and height).
// Y = 0 puts the bar right on top of the recording, touching it. Y = -n overlaps the recording by n px,
// Y = +n leaves an n px gap. The bar and the recording are fitted together inside the area, so the stage's
// shape never changes when the bar comes or goes.
export interface FrameBox {
  x: number
  y: number
  w: number
  h: number
}

export interface FrameRects {
  media: FrameBox // fractions of the area
  bar: FrameBox | null
  scale: number // area widths per recording pixel: media.w / video width
}

export function frameRect(o: { areaAspect: number; videoW: number; videoH: number; barPx: number; y: number }): FrameRects {
  const { areaAspect, videoW, videoH } = o
  const bar = Math.max(0, o.barPx)
  const mediaTop = bar === 0 ? 0 : bar + o.y
  const top = Math.min(0, mediaTop)
  const total = (bar === 0 ? videoH : Math.max(bar, mediaTop + videoH)) - top
  const s = Math.min(areaAspect / videoW, 1 / total) // area heights per recording pixel
  const w = (s * videoW) / areaAspect
  const x = (1 - w) / 2
  const y0 = (1 - s * total) / 2
  return {
    media: { x, y: y0 + s * (mediaTop - top), w, h: s * videoH },
    bar: bar === 0 ? null : { x, y: y0 + s * -top, w, h: s * bar },
    scale: s / areaAspect,
  }
}

// The bar's height is saved as a share of the recording's height (older projects); the field shows pixels.
export const barPxOf = (heightPct: number, videoH: number) => Math.round((heightPct / 100) * videoH)
export const barPctOf = (px: number, videoH: number) => Math.round((px / videoH) * 1000) / 10
