export type EasingName = 'smooth' | 'snappy' | 'linear'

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

export interface ZoomSegment {
  start: number
  end: number
  points: ClickPoint[]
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

export function buildSegments(clicks: ClickPoint[], s: ZoomSettings): ZoomSegment[] {
  const sorted = clicks
    .filter((c) => c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1)
    .sort((a, b) => a.t - b.t)
  const segments: ZoomSegment[] = []
  for (const c of sorted) {
    const last = segments[segments.length - 1]
    if (last && c.t - s.easeIn <= last.end - s.easeOut) {
      last.points.push(c)
      last.end = c.t + s.hold + s.easeOut
    } else {
      segments.push({ start: Math.max(0, c.t - s.easeIn), end: c.t + s.hold + s.easeOut, points: [c] })
    }
  }
  return segments
}

export function cameraAt(segments: ZoomSegment[], t: number, s: ZoomSettings): Camera {
  const rest: Camera = { scale: 1, cx: 0.5, cy: 0.5 }
  if (!s.enabled) return rest
  const seg = segments.find((g) => t >= g.start && t <= g.end)
  if (!seg) return rest
  const ease = EASINGS[s.easing]
  const into = ease(clamp((t - seg.start) / Math.max(s.easeIn, 1e-6), 0, 1))
  const out = 1 - ease(clamp((t - (seg.end - s.easeOut)) / Math.max(s.easeOut, 1e-6), 0, 1))
  const p = Math.min(into, out)

  let cx = seg.points[0].x
  let cy = seg.points[0].y
  for (let i = 1; i < seg.points.length; i++) {
    const pt = seg.points[i]
    const k = ease(clamp((t - (pt.t - s.easeIn)) / Math.max(s.easeIn, 1e-6), 0, 1))
    cx += (pt.x - cx) * k
    cy += (pt.y - cy) * k
  }

  const scale = 1 + (s.level - 1) * p
  const ex = 0.5 + (cx - 0.5) * p
  const ey = 0.5 + (cy - 0.5) * p
  const half = 0.5 / scale
  return { scale, cx: clamp(ex, half, 1 - half), cy: clamp(ey, half, 1 - half) }
}

export function cameraTransform(cam: Camera): string {
  const left = cam.cx - 0.5 / cam.scale
  const top = cam.cy - 0.5 / cam.scale
  return `scale(${cam.scale}) translate(${-left * 100}%, ${-top * 100}%)`
}
