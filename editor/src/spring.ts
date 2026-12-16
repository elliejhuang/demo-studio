// Critically damped springs: the motion behind the "Smooth" zoom style, the camera that
// follows the cursor and the cursor smoothing. Everything here is a pure function of time
// (worked out analytically, or stepped on a fixed grid from a fixed start), so the export,
// which renders frames in any order, gets exactly what the preview shows.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

// How quickly the spring easing settles inside its duration. Higher arrives sooner and
// spends longer settling; 7 leaves about 0.7% to go at the end, which is normalised away.
const SHARPNESS = 7
const springRaw = (k: number) => 1 - (1 + SHARPNESS * k) * Math.exp(-SHARPNESS * k)
const SPRING_END = springRaw(1)

// A critically damped spring released from rest at k = 0, scaled so it lands exactly at 1
// when k = 1. It starts gently, moves most of the way early and settles softly, without
// overshooting: the Screen Studio feel, inside a fixed duration (so a zoom is still fully in
// at its click).
export function springEase(k: number): number {
  if (k <= 0) return 0
  if (k >= 1) return 1
  return springRaw(k) / SPRING_END
}

// One exact step of a critically damped spring with stiffness omega (rad/s) towards a target
// that holds still for h seconds. Exact for any h, so it never blows up.
export function springStep(x: number, v: number, target: number, omega: number, h: number): [number, number] {
  const y = x - target
  const c2 = v + omega * y
  const e = Math.exp(-omega * h)
  const yh = (y + c2 * h) * e
  const vh = (c2 - omega * (y + c2 * h)) * e
  return [target + yh, vh]
}

// ---- Follow cursor ------------------------------------------------------------------------
// While zoomed in, the camera keeps the cursor inside the middle FOLLOW_ZONE of the view and
// glides after it when it gets near an edge.

export const FOLLOW_ZONE = 0.6
// However fast the cursor moves, it never gets closer to the view's edge than this: past it the
// camera is pulled along with it rather than gliding behind.
export const FOLLOW_HARD_ZONE = 0.9
export const FOLLOW_OMEGA = 7
export const FOLLOW_STEP = 1 / 120

export type Point = { x: number; y: number }

// Where the camera's centre has to be, at the least, so point p sits inside the dead-zone of a
// view 1/scale wide centred on c. A centre already keeping p inside stays where it is.
export function deadZone(c: number, p: number, scale: number, zone = FOLLOW_ZONE): number {
  const h = (zone * 0.5) / Math.max(scale, 1e-6)
  return clamp(c, p - h, p + h)
}

// The camera's focus at time t for a zoom that follows the cursor during [from, to] (its
// hold). `base(t)` is where it would look without following (its own point, or its pans);
// `cursor(t)` where the cursor is (null: not on the picture). Before `from` it's `base`; after
// `to` it stays where following left it. Stepped on a fixed grid from `from`, so the same t
// always gives the same answer.
export function followFocus(
  from: number,
  to: number,
  scale: number,
  base: (t: number) => Point,
  cursor: (t: number) => Point | null,
  t: number,
): Point {
  if (t <= from || to <= from) return base(Math.min(t, from))
  const end = Math.min(t, to)
  const half = 0.5 / Math.max(scale, 1)
  const b0 = base(from)
  let dx = b0.x
  let dy = b0.y
  let x = b0.x
  let y = b0.y
  let vx = 0
  let vy = 0
  let prev = b0
  let at = from
  while (at < end - 1e-9) {
    const h = Math.min(FOLLOW_STEP, end - at)
    at += h
    // The target moves with the zoom's own pans, then is nudged to keep the cursor inside.
    const b = base(at)
    dx += b.x - prev.x
    dy += b.y - prev.y
    prev = b
    const p = cursor(at)
    if (p) {
      dx = deadZone(dx, p.x, scale)
      dy = deadZone(dy, p.y, scale)
    }
    dx = clamp(dx, half, 1 - half)
    dy = clamp(dy, half, 1 - half)
    ;[x, vx] = springStep(x, vx, dx, FOLLOW_OMEGA, h)
    ;[y, vy] = springStep(y, vy, dy, FOLLOW_OMEGA, h)
    if (p) {
      x = clamp(deadZone(x, p.x, scale, FOLLOW_HARD_ZONE), half, 1 - half)
      y = clamp(deadZone(y, p.y, scale, FOLLOW_HARD_ZONE), half, 1 - half)
    }
  }
  return { x, y }
}
