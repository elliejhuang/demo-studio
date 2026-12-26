import { useEffect, useRef, useState } from 'react'
import { outputTime, recordingTimeAt } from './sequence.js'
import type { SpeedSection } from './edit'

// A recording's sound as peaks (0 to 1, `rate` a second), worked out once by the dev server
// (GET /api/recordings/<name>/peaks) and kept for the session.
export interface Peaks {
  rate: number
  peaks: number[]
}
const cache = new Map<string, Promise<Peaks | null>>()

export function loadPeaks(media: string): Promise<Peaks | null> {
  let p = cache.get(media)
  if (!p) {
    p = fetch(`/api/recordings/${encodeURIComponent(media)}/peaks`)
      .then((r) => (r.ok ? (r.json() as Promise<Peaks>) : null))
      .then((d) => (d && Array.isArray(d.peaks) && d.peaks.length ? d : null))
      .catch(() => null)
    cache.set(media, p)
  }
  return p
}

export function usePeaks(media: string, on: boolean) {
  const [peaks, setPeaks] = useState<Peaks | null>(null)
  useEffect(() => {
    if (!on) return setPeaks(null)
    let dead = false
    void loadPeaks(media).then((p) => !dead && setPeaks(p))
    return () => {
      dead = true
    }
  }, [media, on])
  return peaks
}

// The waveform along a tile: recording time a to b, played at the speeds of `speeds` (a tile
// has no cuts inside it), drawn across `widthPx`. For a layer, pass its one `rate`.
export function Waveform(props: { media: string; on: boolean; a: number; b: number; speeds?: SpeedSection[]; rate?: number; widthPx: number }) {
  const { a, b, widthPx } = props
  const peaks = usePeaks(props.media, props.on)
  const ref = useRef<HTMLImageElement>(null)
  const speedsKey = JSON.stringify(props.speeds ?? [])
  useEffect(() => {
    const img = ref.current
    if (!img || !peaks) return
    const canvas = document.createElement('canvas')
    const dpr = window.devicePixelRatio || 1
    const W = Math.max(1, Math.round(widthPx * dpr))
    const H = Math.round(18 * dpr)
    if (canvas.width !== W) canvas.width = W
    if (canvas.height !== H) canvas.height = H
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, W, H)
    const edit = { trim: { start: a, end: b }, cuts: [], speeds: props.speeds ?? [] }
    const rate = props.rate ?? 1
    const len = props.speeds ? null : (b - a) / rate
    // Output time to recording time along the tile.
    const total = len ?? outputTime(edit)
    const at = (u: number) => (len !== null ? a + u * rate : recordingTimeAt(edit, u))
    const mid = H / 2
    ctx.fillStyle = 'rgba(255,255,255,0.92)'
    const step = Math.max(1, Math.round(dpr * 1.5))
    for (let x = 0; x < W; x += step) {
      const r0 = at((x / W) * total)
      const r1 = at(Math.min(total, ((x + step) / W) * total))
      const i0 = Math.floor(r0 * peaks.rate)
      const i1 = Math.max(i0 + 1, Math.ceil(r1 * peaks.rate))
      let m = 0
      for (let i = i0; i < i1 && i < peaks.peaks.length; i++) if (peaks.peaks[i] > m) m = peaks.peaks[i]
      // A square root lifts quiet speech so it reads on a small strip.
      const h = Math.max(dpr * 0.5, Math.sqrt(m) * (H - dpr))
      ctx.fillRect(x, mid - h / 2, Math.max(1, step - dpr * 0.5), h)
    }
    // Shown as a picture: Chrome gives every <canvas> a layer of its own, and a long project has hundreds of these,
    // all put together again for each frame while it plays (45 frames a second instead of 60).
    let dead = false
    canvas.toBlob((blob) => {
      if (dead || !blob) return
      const url = URL.createObjectURL(blob)
      img.onload = img.onerror = () => URL.revokeObjectURL(url)
      img.src = url
    })
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peaks, a, b, widthPx, speedsKey, props.rate])
  if (!peaks) return null
  return <img ref={ref} className="ptl-wave" alt="" aria-hidden />
}
