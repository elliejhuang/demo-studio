export type EasingName = 'smooth' | 'snappy' | 'linear'

// Defaults used by every zoom that hasn't been edited individually.
export interface ZoomSettings {
  enabled: boolean
  level: number
  easeIn: number
  hold: number
  easeOut: number
  easing: EasingName
}

export const DEFAULT_ZOOM: ZoomSettings = {
  enabled: true,
  level: 1.8,
  easeIn: 0.6,
  hold: 1.0,
  easeOut: 0.7,
  easing: 'smooth',
}

export interface ClickPoint {
  t: number
  x: number
  y: number
}

// One zoom. t is the moment the zoom is fully in (the click). Fields left
// undefined follow the defaults.
export interface Zoom {
  id: string
  t: number
  x: number
  y: number
  level?: number
  easeIn?: number
  hold?: number
  easeOut?: number
}

export interface ResolvedZoom {
  level: number
  easeIn: number
  hold: number
  easeOut: number
}

export interface Camera {
  scale: number
  cx: number
  cy: number
}

const EASINGS: Record<EasingName, (k: number) => number> = {
  smooth: (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2),
  snappy: (k) => 1 - Math.pow(1 - k, 3),
  linear: (k) => k,
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const MIN_SQUEEZE = 0.2

export const newId = () => Math.random().toString(36).slice(2, 10)

export function resolveZoom(z: Zoom, d: ZoomSettings): ResolvedZoom {
  return {
    level: z.level ?? d.level,
    easeIn: z.easeIn ?? d.easeIn,
    hold: z.hold ?? d.hold,
    easeOut: z.easeOut ?? d.easeOut,
  }
}

export function zoomSpan(z: Zoom, d: ZoomSettings) {
  const r = resolveZoom(z, d)
  return { start: z.t - r.easeIn, end: z.t + r.hold + r.easeOut }
}

export function zoomsFromClicks(clicks: ClickPoint[]): Zoom[] {
  const sorted = clicks
    .filter((c) => c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1)
    .sort((a, b) => a.t - b.t)
  const zooms: Zoom[] = []
  for (const c of sorted) {
    const last = zooms[zooms.length - 1]
    if (last && c.t - last.t < 0.6) continue
    zooms.push({ id: `auto-${Math.round(c.t * 1000)}`, t: c.t, x: c.x, y: c.y })
  }
  return zooms
}

// Overlapping zooms blend: the scale follows the strongest one, and the focus
// point glides between them weighted by how far into each zoom we are.
//
// `limit` is where the video ends (the trim end). A zoom that would still be zoomed in
// at that point is squeezed, keeping its shape, so it always finishes fully zoomed out.
export function cameraAt(zooms: Zoom[], t: number, d: ZoomSettings, limit?: number): Camera {
  const rest: Camera = { scale: 1, cx: 0.5, cy: 0.5 }
  if (!d.enabled) return rest
  const ease = EASINGS[d.easing]
  let sumP = 0
  let maxP = 0
  let boost = 0
  let wx = 0
  let wy = 0
  for (const z of zooms) {
    let r = resolveZoom(z, d)
    const start = z.t - r.easeIn
    let end = z.t + r.hold + r.easeOut
    if (limit !== undefined && end > limit && start < limit) {
      // Too close to the end to zoom in and back out again: leave it out, rather than end
      // the video part way in.
      if (limit - start < MIN_SQUEEZE) continue
      const k = (limit - start) / (end - start)
      r = { ...r, easeIn: r.easeIn * k, hold: r.hold * k, easeOut: r.easeOut * k }
      end = start + (end - start) * k
    }
    const zStart = end - (r.easeIn + r.hold + r.easeOut)
    if (t < zStart || t > end) continue
    const into = ease(clamp((t - zStart) / Math.max(r.easeIn, 1e-6), 0, 1))
    const out = 1 - ease(clamp((t - (end - r.easeOut)) / Math.max(r.easeOut, 1e-6), 0, 1))
    const p = Math.min(into, out)
    if (p <= 0) continue
    boost = Math.max(boost, (r.level - 1) * p)
    maxP = Math.max(maxP, p)
    sumP += p
    wx += p * (z.x - 0.5)
    wy += p * (z.y - 0.5)
  }
  if (sumP === 0) return rest
  const scale = 1 + boost
  const half = 0.5 / scale
  return {
    scale,
    cx: clamp(0.5 + (wx / sumP) * maxP, half, 1 - half),
    cy: clamp(0.5 + (wy / sumP) * maxP, half, 1 - half),
  }
}

export function cameraTransform(cam: Camera): string {
  const left = cam.cx - 0.5 / cam.scale
  const top = cam.cy - 0.5 / cam.scale
  return `scale(${cam.scale}) translate(${-left * 100}%, ${-top * 100}%)`
}
