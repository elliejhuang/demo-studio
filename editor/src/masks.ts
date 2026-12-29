import { keyedBox } from './sequence.js'

// Blur and spotlight boxes (`edit.boxes`): a stretch of project time, and a box pinned to the
// recording. Blur hides what's under it (an email, a client's data); Spotlight dims everything
// outside it.
//
// The box is in fractions of the clip's own picture, not of the frame, and is drawn inside the
// clip's picture, in the layer the zoom camera moves. So a zoom enlarges and moves it exactly as
// it does the pixels under it: a blurred email stays covered however far you zoom in. The
// functions below give where a box lands on the recording area for the handles drawn over the
// video (which aren't zoomed), and turn a box dragged there back into the picture's fractions.

export type MaskKind = 'blur' | 'spotlight'
export type MaskShape = 'rect' | 'ellipse' | 'pill' | 'heart' | 'star' | 'flower' | 'cloud'
export const MASK_SHAPES: MaskShape[] = ['rect', 'ellipse', 'pill', 'heart', 'star', 'flower', 'cloud']
// Where a blur is at one moment (project time t). Between keys it moves in a straight line, so
// it can follow a face; before the first key and after the last it stays put.
export interface MaskKey {
  t: number
  x: number
  y: number
  w: number
  h: number
}
export interface MaskBox {
  id: string
  kind: MaskKind
  start: number // project time
  end: number
  x: number // fractions of the clip's picture (0 to 1 across and down)
  y: number
  w: number
  h: number
  // Blur only (left out: the default). A spotlight is always a round-cornered box that stays put.
  shape?: MaskShape // left out: rect
  amount?: number // how strong: the blur radius as a percent of the box's shorter side (left out: BLUR_AMOUNT)
  feather?: number // the soft edge, outside the box, as a fraction of its shorter side (left out: BLUR_FEATHER, or CUT_FEATHER)
  keys?: MaskKey[] // sorted by t, each t inside start..end. With keys, they place the box and x, y, w, h are the first key's.
}

export const MASK_KINDS: MaskKind[] = ['blur', 'spotlight']
export const MASK_TITLES: Record<MaskKind, string> = { blur: 'Blur', spotlight: 'Spotlight' }
export const MASK_SECONDS = 3 // how long a new one lasts
export const SPOT_FADE = 0.3 // spotlight dims in and out over this long; a blur is never half on
// A blur's default strength: subtle, but a face under it can't be recognised. A label or text
// wants more (about 35); the Blur area menu item adds one at BLUR_STRONG.
export const BLUR_AMOUNT = 15
export const BLUR_STRONG = 35
export const BLUR_AMOUNT_RANGE = [1, 100] as const
export const BLUR_FEATHER = 0.25
export const CUT_FEATHER = 0.08 // a heart, star, flower or cloud: crisp enough to read as one
export const KEY_SNAP = 0.05 // seconds: a change this close to a key changes that key
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r4 = (v: number) => Math.round(v * 10000) / 10000

export function normalizeMask(m: unknown): MaskBox | null {
  if (!m || typeof m !== 'object') return null
  const v = m as Partial<MaskBox>
  const n = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
  if (typeof v.id !== 'string' || !n(v.start) || !n(v.end) || !(v.end! > v.start!) || ![v.x, v.y, v.w, v.h].every(n) || !(v.w! > 0) || !(v.h! > 0)) return null
  const out: MaskBox = { id: v.id, kind: v.kind === 'spotlight' ? 'spotlight' : 'blur', start: v.start!, end: v.end!, x: v.x!, y: v.y!, w: v.w!, h: v.h! }
  if (out.kind !== 'blur') return out
  if (MASK_SHAPES.includes(v.shape!)) out.shape = v.shape
  if (n(v.amount)) out.amount = clamp(v.amount, BLUR_AMOUNT_RANGE[0], BLUR_AMOUNT_RANGE[1])
  if (n(v.feather)) out.feather = clamp(v.feather, 0, 1)
  if (Array.isArray(v.keys)) {
    const keys = sortKeys(v.keys.filter((k): k is MaskKey => !!k && [k.t, k.x, k.y, k.w, k.h].every(n) && k.w > 0 && k.h > 0).map((k) => ({ t: k.t, x: k.x, y: k.y, w: k.w, h: k.h })))
    if (keys.length) Object.assign(out, { keys }, pick(keys[0]))
  }
  return out
}

const pick = (b: Rect): Rect => ({ x: b.x, y: b.y, w: b.w, h: b.h })
// Sorted by time, one key per moment (the later one wins).
function sortKeys(keys: MaskKey[]): MaskKey[] {
  const out: MaskKey[] = []
  for (const k of [...keys].sort((a, b) => a.t - b.t)) {
    if (out.length && Math.abs(out[out.length - 1].t - k.t) < 1e-6) out[out.length - 1] = k
    else out.push(k)
  }
  return out
}

// Where the box is at project time T: its keys, in a straight line between them, held before
// the first and after the last; without keys, x, y, w, h.
export function boxAt(m: MaskBox, T: number): Rect {
  return m.keys?.length ? keyedBox(m.keys, T) : pick(m)
}

// The key at T, if there is one within KEY_SNAP.
export const keyNear = (m: MaskBox, T: number): MaskKey | undefined => m.keys?.find((k) => Math.abs(k.t - T) <= KEY_SNAP)

// The box moved or resized at T: without keys, the box itself; with keys, the key at T (a new
// one if there's none close by). x, y, w, h follow the first key.
export function placeAt(m: MaskBox, T: number, b: Rect): MaskBox {
  const r = { x: r4(b.x), y: r4(b.y), w: r4(b.w), h: r4(b.h) }
  if (!m.keys?.length) return { ...m, ...r }
  const near = keyNear(m, T)
  const t = near ? near.t : r4(clamp(T, m.start, m.end))
  const keys = sortKeys([...m.keys.filter((k) => k !== near), { t, ...r }])
  return { ...m, ...pick(keys[0]), keys }
}

// Adds a key at T where the box is now (so nothing jumps), or with keys none.
export function addKey(m: MaskBox, T: number): MaskBox {
  if (keyNear(m, T)) return m
  const t = r4(clamp(T, m.start, m.end))
  const keys = sortKeys([...(m.keys ?? []), { t, ...boxAt(m, T) }])
  return { ...m, ...pick(keys[0]), keys }
}

// Takes away the key at T. The last one going leaves the box where that key had it.
export function removeKey(m: MaskBox, T: number): MaskBox {
  const near = keyNear(m, T)
  if (!near) return m
  const keys = m.keys!.filter((k) => k !== near)
  const { keys: _gone, ...rest } = m
  return keys.length ? { ...rest, ...pick(keys[0]), keys } : { ...rest, ...pick(near) }
}

// The box moved in time by dt (dragged along the timeline): its keys move with it.
export const shiftMask = (m: MaskBox, dt: number): MaskBox =>
  m.keys?.length ? { ...m, start: m.start + dt, end: m.end + dt, keys: m.keys.map((k) => ({ ...k, t: Math.round((k.t + dt) * 1e6) / 1e6 })) } : { ...m, start: m.start + dt, end: m.end + dt }

// How soft a blur's edge is: its own, or its shape's.
export const featherOf = (m: MaskBox) => m.feather ?? (!m.shape || m.shape === 'rect' || m.shape === 'ellipse' || m.shape === 'pill' ? BLUR_FEATHER : CUT_FEATHER)

// A blur's look, in the units the paint loop needs. `boxAspect` is the box's width / height on
// screen. Radius and feather are fractions of the box's shorter side; `stop` is where an oval's
// solid middle ends, as a fraction of its feathered outline, so the whole box stays fully blurred.
export function blurLook(m: MaskBox, boxAspect: number) {
  const amount = m.amount ?? BLUR_AMOUNT
  const shape = m.shape ?? 'rect'
  const feather = featherOf(m)
  // With the box's height as 1, its width is boxAspect.
  const short = Math.min(boxAspect, 1)
  const f = feather * short
  const stop = Math.max(boxAspect / (boxAspect + 2 * f), 1 / (1 + 2 * f))
  return { shape, radius: (amount / 100) * short, feather: f, stop }
}

// How much a box shows at project time T: 0 or 1 for a blur, fading at the ends for a spotlight.
export function maskOpacity(m: MaskBox, T: number): number {
  if (T < m.start || T >= m.end) return 0
  if (m.kind === 'blur') return 1
  const f = Math.min(SPOT_FADE, (m.end - m.start) / 2)
  return clamp(Math.min((T - m.start) / f, (m.end - T) / f), 0, 1)
}

// A blur that starts or stops within a frame or so of a cut reaches the cut. Without this, a clip's last frame can
// flash what the blur is there to hide. Only for drawing: the box itself isn't changed. The last answer is kept, as
// it's asked for on every frame.
export const CUT_REACH = 0.05
let reached: { boxes: MaskBox[]; slots: readonly { start: number; end: number }[]; out: MaskBox[] } | null = null
export function reachCuts(boxes: MaskBox[], slots: readonly { start: number; end: number }[]): MaskBox[] {
  if (reached && reached.boxes === boxes && reached.slots === slots) return reached.out
  const out = boxes.map((m) => {
    if (m.kind !== 'blur') return m
    const first = slots.find((s) => m.start >= s.start && m.start < s.end)
    const last = slots.find((s) => m.end > s.start && m.end <= s.end)
    const start = first && m.start - first.start < CUT_REACH ? first.start : m.start
    const end = last && last.end - m.end < CUT_REACH ? last.end : m.end
    return start === m.start && end === m.end ? m : { ...m, start, end }
  })
  reached = { boxes, slots, out }
  return out
}

// A new box around a spot (x, y on the picture), a third of the picture wide, kept inside it.
// A blur can be an oval for a face (a little taller than it is wide on screen) and stronger or
// weaker than the default (`look`).
export function maskAt(kind: MaskKind, id: string, start: number, end: number, x: number, y: number, pictureAspect: number, look?: { shape?: MaskShape; amount?: number }): MaskBox {
  const oval = kind === 'blur' && look?.shape === 'ellipse'
  const w = oval ? 0.2 : kind === 'blur' ? 0.24 : 0.34
  const h = Math.min(0.9, oval ? (w * pictureAspect) / 0.8 : (w * pictureAspect) / (kind === 'blur' ? 4 : 2.4))
  const m: MaskBox = { id, kind, start, end, x: r4(clamp(x - w / 2, 0, 1 - w)), y: r4(clamp(y - h / 2, 0, 1 - h)), w, h: r4(h) }
  if (oval) m.shape = 'ellipse'
  if (kind === 'blur' && look?.amount !== undefined) m.amount = look.amount
  return m
}

// The chain from the picture to the recording area:
//   picture → the clip's place in the zooming layer (`rect`, fractions of that layer)
//   → the camera (`cam`: scale about its top-left, looking at cx, cy; see cameraTransform)
//   → the main sequence's box in the recording area (`main`, the whole area unless moved).
export type Rect = { x: number; y: number; w: number; h: number }
export type Cam = { scale: number; cx: number; cy: number }
const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 }

export function maskToArea(m: Rect, rect: Rect, cam: Cam, main: Rect = FULL): Rect {
  const s = cam.scale
  const left = cam.cx - 0.5 / s
  const top = cam.cy - 0.5 / s
  const px = rect.x + m.x * rect.w
  const py = rect.y + m.y * rect.h
  return {
    x: main.x + (px - left) * s * main.w,
    y: main.y + (py - top) * s * main.h,
    w: m.w * rect.w * s * main.w,
    h: m.h * rect.h * s * main.h,
  }
}

export function areaToMask(b: Rect, rect: Rect, cam: Cam, main: Rect = FULL): Rect {
  const s = cam.scale
  const left = cam.cx - 0.5 / s
  const top = cam.cy - 0.5 / s
  const px = (b.x - main.x) / (s * main.w) + left
  const py = (b.y - main.y) / (s * main.h) + top
  return { x: r4((px - rect.x) / rect.w), y: r4((py - rect.y) / rect.h), w: r4(b.w / (rect.w * s * main.w)), h: r4(b.h / (rect.h * s * main.h)) }
}
