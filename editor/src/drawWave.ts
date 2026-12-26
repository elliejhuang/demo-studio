// Draws a tile's sound wave. The same code runs in the worker (wave.worker.ts) and, in a browser that can't, on the page.
import { outputTime, recordingTimeAt } from './sequence.js'
import type { SpeedSection } from './edit'

export interface WaveJob {
  media: string
  a: number // the tile's stretch of recording time
  b: number
  speeds: SpeedSection[] | null // a clip's speeds, or null for a layer's one `rate`
  rate: number
  W: number // device pixels
  H: number
  dpr: number
}

export function drawWave(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, job: WaveJob, peaks: ArrayLike<number>, perSecond: number) {
  const { a, b, W, H, dpr, rate, speeds } = job
  ctx.clearRect(0, 0, W, H)
  const edit = { trim: { start: a, end: b }, cuts: [], speeds: speeds ?? [] }
  const len = speeds?.length ? null : (b - a) / rate
  // Output time to recording time along the tile.
  const total = len ?? outputTime(edit)
  const at = (u: number) => (len !== null ? a + u * rate : recordingTimeAt(edit, u))
  const mid = H / 2
  ctx.fillStyle = 'rgba(255,255,255,0.92)'
  const step = Math.max(1, Math.round(dpr * 1.5))
  for (let x = 0; x < W; x += step) {
    const r0 = at((x / W) * total)
    const r1 = at(Math.min(total, ((x + step) / W) * total))
    const i0 = Math.max(0, Math.floor(r0 * perSecond))
    const i1 = Math.min(peaks.length, Math.max(i0 + 1, Math.ceil(r1 * perSecond)))
    let m = 0
    for (let i = i0; i < i1; i++) if (peaks[i] > m) m = peaks[i]
    // A square root lifts quiet speech so it reads on a small strip.
    const h = Math.max(dpr * 0.5, Math.sqrt(m) * (H - dpr))
    ctx.fillRect(x, mid - h / 2, Math.max(1, step - dpr * 0.5), h)
  }
}
