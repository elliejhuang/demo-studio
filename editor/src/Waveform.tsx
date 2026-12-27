import { useEffect, useRef, useState } from 'react'
import type { SpeedSection } from './edit'
import { requestWave } from './waves'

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
  const { a, b } = props
  // To half a pixel: while something is dragged, rounding alone changes every clip's width a hair.
  const widthPx = Math.round(props.widthPx * 2) / 2
  const peaks = usePeaks(props.media, props.on)
  const ref = useRef<HTMLImageElement>(null)
  const speedsKey = JSON.stringify(props.speeds ?? [])
  // Drawing and encoding a wave is slow (a worker does it, see waves.ts), and zooming or trimming asks for every clip's again at
  // each step: the one that's there stretches until the change settles, then it's drawn once.
  const drawn = useRef(false)
  useEffect(() => {
    let undo: (() => void) | void
    const id = window.setTimeout(() => {
      undo = draw()
      drawn.current = true
    }, drawn.current ? 140 : 0)
    return () => {
      window.clearTimeout(id)
      undo?.()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [peaks, a, b, widthPx, speedsKey, props.rate])
  const draw = () => {
    const img = ref.current
    if (!img || !peaks) return
    const dpr = window.devicePixelRatio || 1
    const W = Math.min(16384, Math.max(1, Math.round(widthPx * dpr)))
    const H = Math.round(18 * dpr)
    // Shown as a picture: Chrome gives every <canvas> a layer of its own, and a long project has hundreds of these,
    // all put together again for each frame while it plays (45 frames a second instead of 60).
    return requestWave({ media: props.media, a, b, speeds: props.speeds ?? null, rate: props.rate ?? 1, W, H, dpr }, peaks, (url) => {
      img.onload = img.onerror = () => URL.revokeObjectURL(url)
      img.src = url
    })
  }
  if (!peaks) return null
  return <img ref={ref} className="ptl-wave" alt="" aria-hidden />
}
