// The drawn cursor: smoothing, size, hiding when idle and the press on a click. Everything is
// a pure function of recording time, so the preview and the export (which renders frames in
// any order) draw exactly the same cursor.
import { springStep, type Point } from './spring'

export type CursorSmoothing = 'off' | 'smooth' | 'smoother'
export const SMOOTHINGS: { id: CursorSmoothing; label: string }[] = [
  { id: 'off', label: 'Off' },
  { id: 'smooth', label: 'Smooth' },
  { id: 'smoother', label: 'Smoother' },
]

// `look.cursor` in the spec.
export interface CursorSettings {
  smoothing: CursorSmoothing
  size: number // 0.5 to 3, times the normal arrow
  hideIdle: boolean // fade out after IDLE_AFTER seconds without moving
  press: boolean // shrink a little on each click
}

// New projects.
export const DEFAULT_CURSOR: CursorSettings = { smoothing: 'smooth', size: 1, hideIdle: false, press: true }
// What a left-out field means: the cursor as it was before these settings existed, so older
// projects look exactly as they did.
export const PLAIN_CURSOR: CursorSettings = { smoothing: 'off', size: 1, hideIdle: false, press: false }
export const SIZE_MIN = 0.5
export const SIZE_MAX = 3

export function cursorSettingsOf(c: Partial<CursorSettings> | null | undefined): CursorSettings {
  const v = { ...PLAIN_CURSOR, ...(c && typeof c === 'object' ? c : {}) }
  return {
    smoothing: SMOOTHINGS.some((s) => s.id === v.smoothing) ? v.smoothing : 'off',
    size: Number.isFinite(v.size) ? Math.min(SIZE_MAX, Math.max(SIZE_MIN, v.size)) : 1,
    hideIdle: v.hideIdle === true,
    press: v.press === true,
  }
}

export type Sample = { t: number; x: number; y: number; type?: string }

const smoothstep = (k: number) => {
  const c = Math.min(1, Math.max(0, k))
  return c * c * (3 - 2 * c)
}

// Straight-line position between samples (the raw cursor).
export function rawAt(s: Sample[], t: number): Point | null {
  const n = s.length
  if (!n) return null
  if (t <= s[0].t) return s[0]
  if (t >= s[n - 1].t) return s[n - 1]
  let lo = 0
  let hi = n - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (s[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  const a = s[lo]
  const b = s[lo + 1]
  if (b.t === a.t) return b
  const k = (t - a.t) / (b.t - a.t)
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}

// ---- Smoothing ------------------------------------------------------------------------------
// The cursor runs through a critically damped spring forwards and then backwards in time, so it
// loses jitter and rounds off sharp turns without lagging behind the picture. Around each press
// and release it eases back onto the real path, so a click always lands on the exact spot.

const GRID = 1 / 120
const OMEGA: Record<Exclude<CursorSmoothing, 'off'>, number> = { smooth: 24, smoother: 12 }
export const PIN_SECONDS = 0.25 // how far either side of a click the cursor is pulled onto the real path

interface Track {
  t0: number
  xs: Float64Array
  ys: Float64Array
  clicks: number[] // press and release times, sorted
}

const tracks = new WeakMap<Sample[], Map<CursorSmoothing, Track>>()

function buildTrack(s: Sample[], level: Exclude<CursorSmoothing, 'off'>): Track {
  const t0 = s[0].t
  const n = Math.max(2, Math.ceil((s[s.length - 1].t - t0) / GRID) + 2)
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const p = rawAt(s, t0 + i * GRID)!
    xs[i] = p.x
    ys[i] = p.y
  }
  const w = OMEGA[level]
  for (const a of [xs, ys]) {
    let x = a[0]
    let v = 0
    for (let i = 0; i < n; i++) {
      ;[x, v] = springStep(x, v, a[i], w, GRID)
      a[i] = x
    }
    v = 0
    for (let i = n - 1; i >= 0; i--) {
      ;[x, v] = springStep(x, v, a[i], w, GRID)
      a[i] = x
    }
  }
  const clicks = s.filter((e) => e.type === 'down' || e.type === 'up').map((e) => e.t).sort((a, b) => a - b)
  return { t0, xs, ys, clicks }
}

function trackOf(s: Sample[], level: Exclude<CursorSmoothing, 'off'>): Track {
  let m = tracks.get(s)
  if (!m) tracks.set(s, (m = new Map()))
  let tr = m.get(level)
  if (!tr) m.set(level, (tr = buildTrack(s, level)))
  return tr
}

// Distance in seconds from t to the nearest time in a sorted list.
function nearest(list: number[], t: number): number {
  let lo = 0
  let hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid] < t) lo = mid + 1
    else hi = mid
  }
  let d = Infinity
  if (lo < list.length) d = list[lo] - t
  if (lo > 0) d = Math.min(d, t - list[lo - 1])
  return d
}

// Where the drawn cursor is at recording time t.
export function cursorPos(s: Sample[], t: number, smoothing: CursorSmoothing): Point | null {
  const raw = rawAt(s, t)
  if (!raw || smoothing === 'off' || s.length < 2) return raw
  const tr = trackOf(s, smoothing)
  const f = Math.min(Math.max((t - tr.t0) / GRID, 0), tr.xs.length - 1)
  const i = Math.min(Math.floor(f), tr.xs.length - 2)
  const k = f - i
  const sx = tr.xs[i] + (tr.xs[i + 1] - tr.xs[i]) * k
  const sy = tr.ys[i] + (tr.ys[i + 1] - tr.ys[i]) * k
  const w = smoothstep(nearest(tr.clicks, t) / PIN_SECONDS)
  return { x: raw.x + (sx - raw.x) * w, y: raw.y + (sy - raw.y) * w }
}

// ---- Hide when idle -------------------------------------------------------------------------
export const IDLE_AFTER = 1.5 // seconds without moving before the cursor starts to fade
export const FADE_OUT = 0.3
export const FADE_IN = 0.2 // it's back in full just as it starts moving again

const idleCache = new WeakMap<Sample[], { from: number; to: number }[]>()

// Stretches when the cursor is hidden (or fading): from IDLE_AFTER after it last moved or
// clicked until it moves again. Only gaps long enough to fade out and back in count.
export function idleSpans(s: Sample[]): { from: number; to: number }[] {
  let spans = idleCache.get(s)
  if (spans) return spans
  spans = []
  let last: number | null = null
  let prev: Sample | null = null
  for (const e of s) {
    const active = !prev || e.type === 'down' || e.type === 'up' || e.x !== prev.x || e.y !== prev.y
    prev = e
    if (!active) continue
    if (last !== null && e.t - last >= IDLE_AFTER + FADE_OUT + FADE_IN) spans.push({ from: last + IDLE_AFTER, to: e.t })
    last = e.t
  }
  if (last !== null) spans.push({ from: last + IDLE_AFTER, to: Infinity })
  idleCache.set(s, spans)
  return spans
}

// How visible the cursor is at t: 1 shown, 0 hidden.
export function idleOpacity(s: Sample[], t: number): number {
  for (const sp of idleSpans(s)) {
    if (t < sp.from) break
    if (t >= sp.to) continue
    const out = 1 - smoothstep((t - sp.from) / FADE_OUT)
    const back = 1 - smoothstep((sp.to - t) / FADE_IN)
    return Math.max(out, back)
  }
  return 1
}

// ---- Press ----------------------------------------------------------------------------------
export const PRESS_SCALE = 0.85
const PRESS_DOWN = 0.06 // seconds to shrink, ending on the click
const PRESS_UP = 0.22 // seconds to grow back

export function pressScale(clickTimes: number[], t: number): number {
  let s = 1
  for (const c of clickTimes) {
    const age = t - c
    if (age < -PRESS_DOWN || age > PRESS_UP) continue
    const k = age < 0 ? smoothstep((age + PRESS_DOWN) / PRESS_DOWN) : 1 - smoothstep(age / PRESS_UP)
    s = Math.min(s, 1 - (1 - PRESS_SCALE) * k)
  }
  return s
}

// Everything about the cursor at t: where it is, how big (times the normal arrow) and how
// visible. null: not on the picture.
export function cursorState(s: Sample[], clickTimes: number[], t: number, c: CursorSettings): { x: number; y: number; scale: number; alpha: number } | null {
  const p = cursorPos(s, t, c.smoothing)
  if (!p || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null
  const alpha = c.hideIdle ? idleOpacity(s, t) : 1
  if (alpha <= 0.001) return null
  return { x: p.x, y: p.y, scale: c.size * (c.press ? pressScale(clickTimes, t) : 1), alpha }
}

// ---- Shape ----------------------------------------------------------------------------------
// The recorder logs the system cursor's look when it changes (events.json cursorTypes). A link
// or button shows the pointing hand, text the I-beam; everything else stays the arrow.
export type CursorShape = 'arrow' | 'hand' | 'ibeam'

export function cursorTypeAt(types: { t: number; type: string }[] | undefined, t: number): CursorShape {
  if (!types?.length) return 'arrow'
  let lo = 0
  let hi = types.length - 1
  if (t < types[0].t) return shapeOf(types[0].type)
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (types[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  return shapeOf(types[lo].type)
}
const shapeOf = (type: string): CursorShape => (type === 'pointingHand' ? 'hand' : type === 'iBeam' ? 'ibeam' : 'arrow')

// The cursor, its hot spot at (x, y) in canvas pixels; `unit` is canvas pixels per arrow unit.
// All three shapes share the arrow's outline weight and soft shadow, and scale (size, press)
// around the hot spot.
export function drawCursor(ctx: CanvasRenderingContext2D, x: number, y: number, unit: number, alpha: number, shape: CursorShape = 'arrow') {
  ctx.save()
  ctx.globalAlpha = alpha
  ctx.translate(x, y)
  ctx.scale(unit, unit)
  ctx.shadowColor = 'rgba(0,0,0,0.4)'
  ctx.shadowBlur = 8
  ctx.lineJoin = 'round'
  if (shape === 'hand') drawHand(ctx)
  else if (shape === 'ibeam') drawIBeam(ctx)
  else drawArrow(ctx)
  ctx.restore()
}

function drawArrow(ctx: CanvasRenderingContext2D) {
  ctx.beginPath()
  ctx.moveTo(0, 0)
  ctx.lineTo(0, 30)
  ctx.lineTo(7, 24)
  ctx.lineTo(13, 37)
  ctx.lineTo(19, 34)
  ctx.lineTo(13, 22)
  ctx.lineTo(22, 22)
  ctx.closePath()
  ctx.fillStyle = '#111'
  ctx.fill()
  ctx.lineWidth = 2.5
  ctx.strokeStyle = '#fff'
  ctx.stroke()
}

// The pointing hand, the tip of its finger on the hot spot: white with a dark outline, as macOS draws it.
function drawHand(ctx: CanvasRenderingContext2D) {
  ctx.beginPath()
  ctx.moveTo(-3.2, 3)
  ctx.arc(0, 3, 3.2, Math.PI, 0)
  ctx.lineTo(3.2, 12.5)
  ctx.arc(5.8, 12.5, 2.6, Math.PI, 0)
  ctx.lineTo(8.4, 14)
  ctx.arc(11, 14, 2.6, Math.PI, 0)
  ctx.lineTo(13.6, 15.8)
  ctx.arc(16, 15.8, 2.4, Math.PI, 0)
  ctx.lineTo(18.4, 23)
  ctx.quadraticCurveTo(18.4, 31.5, 11, 32)
  ctx.lineTo(2.5, 32)
  ctx.quadraticCurveTo(-1.5, 32, -3.8, 28)
  ctx.lineTo(-9.5, 20.5)
  ctx.quadraticCurveTo(-11, 17.6, -8.4, 16.8)
  ctx.quadraticCurveTo(-6.3, 16.2, -3.2, 19.6)
  ctx.closePath()
  ctx.fillStyle = '#fff'
  ctx.fill()
  ctx.lineWidth = 1.8
  ctx.strokeStyle = '#111'
  ctx.stroke()
  // The gaps between the fingers.
  ctx.shadowColor = 'transparent'
  ctx.beginPath()
  for (const fx of [3.2, 8.4, 13.6]) {
    ctx.moveTo(fx, fx === 3.2 ? 13 : fx === 8.4 ? 14.5 : 16.3)
    ctx.lineTo(fx, 19.5)
  }
  ctx.lineWidth = 1.2
  ctx.lineCap = 'round'
  ctx.stroke()
}

// The I-beam, its middle on the hot spot: a dark bar with a white edge, like the arrow.
function drawIBeam(ctx: CanvasRenderingContext2D) {
  const path = () => {
    ctx.beginPath()
    ctx.moveTo(-4.5, -12)
    ctx.quadraticCurveTo(0, -12, 0, -9)
    ctx.quadraticCurveTo(0, -12, 4.5, -12)
    ctx.moveTo(0, -9)
    ctx.lineTo(0, 9)
    ctx.moveTo(-4.5, 12)
    ctx.quadraticCurveTo(0, 12, 0, 9)
    ctx.quadraticCurveTo(0, 12, 4.5, 12)
  }
  ctx.lineCap = 'round'
  path()
  ctx.lineWidth = 5
  ctx.strokeStyle = '#fff'
  ctx.stroke()
  ctx.shadowColor = 'transparent'
  path()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#111'
  ctx.stroke()
}
