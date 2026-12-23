// Finds where a real browser's header ends in a recording: the first line that runs the whole width
// and is on the same row in every sampled frame. (The tab strip's own edge is broken by the open tab,
// and lines further down belong to the page.) Pure, so it is tested without a video.

export interface EdgeRange {
  min: number
  max: number
  hairline: number // how thick the header's bottom line can be
}

// Rows worth looking at. A recorder take knows its screen scale, and a browser's header is 60 to 200
// points tall; for any other video it is judged from the width.
export function headerRange(width: number, height: number, scale?: number): EdgeRange {
  const max = Math.round(height * 0.4)
  if (scale && scale > 0) return { min: Math.round(60 * scale), max: Math.min(max, Math.round(200 * scale)), hairline: Math.ceil(scale) }
  return { min: Math.max(8, Math.round(width * 0.03)), max: Math.min(max, Math.round(width * 0.18)), hairline: Math.max(1, Math.round(width / 1300)) }
}

const STEP = 3 // a change of this much (of 255) in any channel counts
const FULL = 0.98

// `frames` are RGB pictures `cols` wide. The answer is the first row below the header.
export function headerEdge(frames: Uint8Array[], cols: number, { min, max, hairline }: EdgeRange): number | null {
  if (!frames.length) return null
  const stride = cols * 3
  const rows = Math.min(...frames.map((f) => Math.floor(f.length / stride)))
  const isLine = (y: number) =>
    y > 0 &&
    y < rows &&
    frames.every((f) => {
      let n = 0
      for (let x = 0; x < stride; x += 3) {
        const a = y * stride + x
        const b = a - stride
        if (Math.max(Math.abs(f[a] - f[b]), Math.abs(f[a + 1] - f[b + 1]), Math.abs(f[a + 2] - f[b + 2])) >= STEP) n++
      }
      return n / cols >= FULL
    })
  for (let y = min; y <= Math.min(max, rows - 1); y++) {
    if (!isLine(y)) continue
    // The line itself belongs to the header: go on to where it ends.
    let end = y
    for (let k = 1; k <= hairline; k++) if (isLine(y + k)) end = y + k
    return end
  }
  return null
}
