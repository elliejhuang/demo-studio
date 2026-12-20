import { followFocus, springEase, type Point } from './spring'

// 'spring' is shown as Smooth (a critically damped spring); 'smooth' is the older cubic ease,
// shown as Classic, which projects saved before the spring keep.
export type EasingName = 'spring' | 'smooth' | 'snappy' | 'linear'
export const EASING_NAMES: EasingName[] = ['spring', 'smooth', 'snappy', 'linear']

// Defaults used by every zoom that hasn't been edited individually.
export interface ZoomSettings {
  enabled: boolean
  level: number
  easeIn: number
  hold: number
  easeOut: number
  easing: EasingName
  // Zooms keep the cursor in view by default (each zoom can say otherwise).
  follow: boolean
}

// A zoom's level: above 1 zooms in; below 1 zooms out, shrinking the recording inside the frame
// (around the zoom's point) with the background showing round it.
export const ZOOM_MIN = 0.5
export const ZOOM_MAX = 3

export const DEFAULT_ZOOM: ZoomSettings = {
  enabled: true,
  level: 1.8,
  easeIn: 0.6,
  hold: 1.0,
  easeOut: 0.7,
  easing: 'spring',
  follow: true,
}

// What a saved `zoom` gets for the fields it leaves out: a file from before the spring and
// follow cursor existed keeps the cubic ease and a still camera. A project with no `zoom` at
// all (new) gets DEFAULT_ZOOM.
export function zoomSettingsOf(saved: Partial<ZoomSettings> | null | undefined): ZoomSettings {
  if (!saved) return { ...DEFAULT_ZOOM }
  const z = { ...DEFAULT_ZOOM, easing: 'smooth' as EasingName, follow: false, ...saved }
  if (!EASING_NAMES.includes(z.easing)) z.easing = 'smooth'
  z.follow = z.follow === true
  return z
}

export interface ClickPoint {
  t: number
  x: number
  y: number
}

// A pan inside a zoom's hold: at the same zoom level, the camera glides from where it was
// looking to (x, y), arriving at t (recording time), then stays there. The glide takes
// `glide` seconds (default: the zoom's zoom-in time, at least MIN_GLIDE), cut short if the
// previous focus was reached later than that.
export interface PanPoint {
  id: string
  t: number
  x: number
  y: number
  glide?: number
}

// One zoom. t is the moment the zoom is fully in (the click). Fields left
// undefined follow the defaults. `pans` move the camera sideways during the hold.
export interface Zoom {
  id: string
  t: number
  x: number
  y: number
  level?: number
  easeIn?: number
  hold?: number
  easeOut?: number
  pans?: PanPoint[]
  // Follow the cursor while zoomed in (left out: the project's `zoom.follow`).
  follow?: boolean
}

export interface ResolvedZoom {
  level: number
  easeIn: number
  hold: number
  easeOut: number
  follow: boolean
}

export interface Camera {
  scale: number
  cx: number
  cy: number
}

const EASINGS: Record<EasingName, (k: number) => number> = {
  spring: springEase,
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
    follow: z.follow ?? d.follow ?? false,
  }
}

export function zoomSpan(z: Zoom, d: ZoomSettings) {
  const r = resolveZoom(z, d)
  return { start: z.t - r.easeIn, end: z.t + r.hold + r.easeOut }
}

// One zoom per spot: the free stretch around zoom z (other than itself), from where the zoom
// before it ends to where the one after it starts. Zooms are ordered by their click time.
export function zoomRoom(zooms: Zoom[], z: Zoom, d: ZoomSettings): { lo: number; hi: number } {
  let lo = -Infinity
  let hi = Infinity
  for (const x of zooms) {
    if (x.id === z.id) continue
    const s = zoomSpan(x, d)
    if (x.t <= z.t) lo = Math.max(lo, s.end)
    else hi = Math.min(hi, s.start)
  }
  return { lo, hi }
}

// Whether zoom z fits among the others without running into one (a hair of overlap allowed,
// for rounding).
export function zoomFits(zooms: Zoom[], z: Zoom, d: ZoomSettings): boolean {
  const { lo, hi } = zoomRoom(zooms, z, d)
  const s = zoomSpan(z, d)
  return s.start >= lo - 1e-3 && s.end <= hi + 1e-3
}

// The zooms that z would run into.
export function zoomsHit(zooms: Zoom[], z: Zoom, d: ZoomSettings): Zoom[] {
  const s = zoomSpan(z, d)
  return zooms.filter((x) => {
    if (x.id === z.id) return false
    const o = zoomSpan(x, d)
    return o.start < s.end - 1e-3 && o.end > s.start + 1e-3
  })
}

// A new zoom at z.t, made to fit between its neighbours: its hold, then its zoom in, give way so
// it ends before the next one and starts after the one before. Null when there's no room
// (the playhead is inside another zoom, or the gap is too short to zoom in and out).
export function fitZoom(zooms: Zoom[], z: Zoom, d: ZoomSettings): Zoom | null {
  const { lo, hi } = zoomRoom(zooms, z, d)
  const r = resolveZoom(z, d)
  if (z.t <= lo || z.t >= hi) return null
  let out: Zoom = { ...z }
  if (z.t - r.easeIn < lo) out.easeIn = Math.round(Math.max(0.15, z.t - lo) * 100) / 100
  if (z.t + r.hold + r.easeOut > hi) {
    const hold = hi - z.t - r.easeOut
    if (hold >= 0.1) out.hold = Math.round(hold * 100) / 100
    else {
      out = { ...out, hold: 0, easeOut: Math.round(Math.max(0.15, hi - z.t) * 100) / 100 }
    }
  }
  return zoomFits(zooms, out, d) ? out : null
}

export const MIN_GLIDE = 0.3

// When each of a zoom's pans starts gliding (`from`) and arrives (`at`). Pans are taken in
// time order and kept inside the hold, so a hold made shorter pulls them in with it.
export function panTimes(z: Zoom, r: ResolvedZoom): { p: PanPoint; from: number; at: number }[] {
  const holdEnd = z.t + Math.max(0, r.hold)
  let prev = z.t
  return [...(z.pans ?? [])]
    .sort((a, b) => a.t - b.t)
    .map((p) => {
      const at = clamp(p.t, prev, Math.max(prev, holdEnd))
      const glide = p.glide ?? Math.max(MIN_GLIDE, r.easeIn)
      const from = Math.max(prev, at - Math.max(0, glide))
      prev = at
      return { p, from, at }
    })
}

// Where a zoom looks at recording time t: its own point, then each pan in turn.
export function focusAt(z: Zoom, r: ResolvedZoom, t: number, easing: EasingName = 'smooth'): { x: number; y: number } {
  const ease = EASINGS[easing] ?? EASINGS.smooth
  let x = z.x
  let y = z.y
  for (const { p, from, at } of panTimes(z, r)) {
    if (t >= at) {
      x = p.x
      y = p.y
      continue
    }
    if (t > from) {
      const k = ease(clamp((t - from) / Math.max(at - from, 1e-6), 0, 1))
      x += (p.x - x) * k
      y += (p.y - y) * k
    }
    break
  }
  return { x, y }
}

// Which point a drag on the video moves at recording time t: the zoom's own (null) or the
// pan the camera is heading to or resting on.
export function activeFocus(z: Zoom, d: ZoomSettings, t: number): PanPoint | null {
  let on: PanPoint | null = null
  for (const { p, from } of panTimes(z, resolveZoom(z, d))) if (t > from + 1e-3) on = p
  return on
}

// One auto zoom per click (shared with the review tool).
export { zoomsFromClicks } from './sequence.js'

// Overlapping zooms blend: the scale follows the strongest one, and the focus
// point glides between them weighted by how far into each zoom we are.
//
// `limit` is where the video ends (the trim end). A zoom that would still be zoomed in
// at that point is squeezed, keeping its shape, so it always finishes fully zoomed out.
//
// `cursor` (same space as the zooms' points) lets a zoom with `follow` keep the cursor in view
// during its hold; without it every zoom holds still.
export function cameraAt(zooms: Zoom[], t: number, d: ZoomSettings, limit?: number, cursor?: (t: number) => Point | null): Camera {
  const rest: Camera = { scale: 1, cx: 0.5, cy: 0.5 }
  if (!d.enabled) return rest
  const ease = EASINGS[d.easing] ?? EASINGS.smooth
  let sumP = 0
  let maxP = 0
  let boost = 0
  let shrink = 0 // zooms below 1 (zooming out): the deepest one
  let wx = 0
  let wy = 0
  let active = 0
  // The one zoom in play (the usual case): its full level and where it looks, for a straight zoom.
  let one: { level: number; fx: number; fy: number } | null = null
  for (const z of zooms) {
    const r0 = resolveZoom(z, d)
    let r = r0
    const start = z.t - r.easeIn
    let end = z.t + r.hold + r.easeOut
    let k = 1
    if (limit !== undefined && end > limit && start < limit) {
      // Too close to the end to zoom in and back out again: leave it out, rather than end
      // the video part way in.
      if (limit - start < MIN_SQUEEZE) continue
      k = (limit - start) / (end - start)
      r = { ...r, easeIn: r.easeIn * k, hold: r.hold * k, easeOut: r.easeOut * k }
      end = start + (end - start) * k
    }
    const zStart = end - (r.easeIn + r.hold + r.easeOut)
    if (t < zStart || t > end) continue
    const into = ease(clamp((t - zStart) / Math.max(r.easeIn, 1e-6), 0, 1))
    const out = 1 - ease(clamp((t - (end - r.easeOut)) / Math.max(r.easeOut, 1e-6), 0, 1))
    const p = Math.min(into, out)
    if (p <= 0) continue
    if (r.level >= 1) boost = Math.max(boost, (r.level - 1) * p)
    else shrink = Math.min(shrink, (r.level - 1) * p)
    maxP = Math.max(maxP, p)
    sumP += p
    // Pans move the focus during the hold (on the zoom's own clock, if it was squeezed).
    const base = (u: number) => (z.pans?.length ? focusAt(z, r0, start + (u - zStart) / k, d.easing) : z)
    const holdFrom = zStart + r.easeIn
    const f = r0.follow && cursor && r.level > 1 ? followFocus(holdFrom, holdFrom + r.hold, r.level, base, cursor, t) : base(t)
    wx += p * (f.x - 0.5)
    wy += p * (f.y - 0.5)
    active++
    one = { level: r.level, fx: f.x, fy: f.y }
  }
  if (sumP === 0) return rest
  const scale = 1 + boost + shrink
  // One zoom zooming in: a straight zoom about one still point. Where the view will be at full
  // level (kept inside the picture) fixes the point that holds still on screen; every step of the
  // zoom in or out scales about it, so everything moves along straight lines out from it, at an
  // even pace, instead of the view sliding sideways on its own curve (and bending where it hits
  // an edge). During the hold this is exactly the full-level view.
  if (active === 1 && one && one.level > 1 + 1e-6 && scale >= 1) {
    const L = one.level
    const hf = 0.5 / L
    const still = (f: number) => (clamp(f, hf, 1 - hf) - hf) / (1 - 1 / L)
    const ax = still(one.fx)
    const ay = still(one.fy)
    const k = 1 - 1 / scale
    return { scale, cx: ax * k + 0.5 / scale, cy: ay * k + 0.5 / scale }
  }
  // Zoomed out: the point stays where it is on the frame while the picture shrinks around it,
  // so the whole picture stays inside the frame.
  if (scale < 1)
    return {
      scale,
      cx: clamp(0.5 + (wx / sumP) * maxP, 0, 1),
      cy: clamp(0.5 + (wy / sumP) * maxP, 0, 1),
    }
  const half = 0.5 / scale
  return {
    scale,
    cx: clamp(0.5 + (wx / sumP) * maxP, half, 1 - half),
    cy: clamp(0.5 + (wy / sumP) * maxP, half, 1 - half),
  }
}

// Below 1 (zoomed out) cx, cy is the point that holds still: the picture is scale wide, from
// cx (1 - scale) across. The editor draws that by shrinking the main video's box instead (see
// shrinkBox), so its corners and shadow come along; this is for anything else on the camera.
export function cameraTransform(cam: Camera): string {
  if (cam.scale < 1) return `translate(${cam.cx * (1 - cam.scale) * 100}%, ${cam.cy * (1 - cam.scale) * 100}%) scale(${cam.scale})`
  const left = cam.cx - 0.5 / cam.scale
  const top = cam.cy - 0.5 / cam.scale
  return `scale(${cam.scale}) translate(${-left * 100}%, ${-top * 100}%)`
}

// Where a box (fractions of the recording area) goes when the camera is zoomed out to `cam`:
// scale of its size, with the camera's point holding still. Zoomed in or at rest: unchanged.
export function shrinkBox(b: { x: number; y: number; w: number; h: number }, cam: Camera) {
  if (!(cam.scale < 1)) return b
  const s = cam.scale
  return { x: b.x + b.w * cam.cx * (1 - s), y: b.y + b.h * cam.cy * (1 - s), w: b.w * s, h: b.h * s }
}
