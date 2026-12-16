// GIF export: the export renders its frames at GIF_FPS and GIF_MAX_WIDTH at most, then ffmpeg
// makes a GIF from them in two passes: one finds the best 256 colours for the whole video
// (palettegen), the other draws every frame with them (paletteuse), so flat UI colours stay
// clean. It loops forever.

export const GIF_FPS = 15
export const GIF_MAX_WIDTH = 1080

// The GIF's width for an export `width` pixels wide: at most GIF_MAX_WIDTH, kept even.
export const gifWidth = (width: number) => Math.max(2, Math.round(Math.min(width, GIF_MAX_WIDTH) / 2) * 2)

// The two ffmpeg runs: first the palette, then the GIF.
export function gifArgs(input: string, palette: string, output: string, o: { fps?: number; width: number }): [string[], string[]] {
  const fps = o.fps ?? GIF_FPS
  const base = `fps=${fps},scale=${Math.round(o.width)}:-2:flags=lanczos`
  return [
    ['-y', '-loglevel', 'error', '-i', input, '-vf', `${base},palettegen=max_colors=256:stats_mode=diff`, palette],
    ['-y', '-loglevel', 'error', '-i', input, '-i', palette, '-lavfi', `${base}[x];[x][1:v]paletteuse=dither=sierra2_4a:diff_mode=rectangle`, '-loop', '0', output],
  ]
}

// A rough size, to show before exporting: screen recordings are mostly still, so a GIF costs
// about this many bytes per pixel per frame.
const BYTES_PER_PIXEL_FRAME = 0.045
export function gifEstimate(width: number, aspect: number, seconds: number) {
  const w = gifWidth(width)
  const h = Math.round(w / aspect)
  return w * h * Math.ceil(seconds * GIF_FPS) * BYTES_PER_PIXEL_FRAME
}

export const sizeLabel = (bytes: number) => (bytes >= 1e6 ? `${(bytes / 1e6).toFixed(bytes >= 1e7 ? 0 : 1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`)
