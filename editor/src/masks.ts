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
export interface MaskBox {
  id: string
  kind: MaskKind
  start: number // project time
  end: number
  x: number // fractions of the clip's picture (0 to 1 across and down)
  y: number
  w: number
  h: number
}

export const MASK_KINDS: MaskKind[] = ['blur', 'spotlight']
export const MASK_TITLES: Record<MaskKind, string> = { blur: 'Blur', spotlight: 'Spotlight' }
export const MASK_SECONDS = 3 // how long a new one lasts
export const SPOT_FADE = 0.3 // spotlight dims in and out over this long; a blur is never half on

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r4 = (v: number) => Math.round(v * 10000) / 10000

export function normalizeMask(m: unknown): MaskBox | null {
  if (!m || typeof m !== 'object') return null
  const v = m as Partial<MaskBox>
  const n = (x: unknown) => typeof x === 'number' && Number.isFinite(x)
  if (typeof v.id !== 'string' || !n(v.start) || !n(v.end) || !(v.end! > v.start!) || ![v.x, v.y, v.w, v.h].every(n) || !(v.w! > 0) || !(v.h! > 0)) return null
  return { id: v.id, kind: v.kind === 'spotlight' ? 'spotlight' : 'blur', start: v.start!, end: v.end!, x: v.x!, y: v.y!, w: v.w!, h: v.h! }
}

// How much a box shows at project time T: 0 or 1 for a blur, fading at the ends for a spotlight.
export function maskOpacity(m: MaskBox, T: number): number {
  if (T < m.start || T >= m.end) return 0
  if (m.kind === 'blur') return 1
  const f = Math.min(SPOT_FADE, (m.end - m.start) / 2)
  return clamp(Math.min((T - m.start) / f, (m.end - T) / f), 0, 1)
}

// A new box around a spot (x, y on the picture), a third of the picture wide, kept inside it.
export function maskAt(kind: MaskKind, id: string, start: number, end: number, x: number, y: number, pictureAspect: number): MaskBox {
  const w = kind === 'blur' ? 0.24 : 0.34
  const h = Math.min(0.9, (w * pictureAspect) / (kind === 'blur' ? 4 : 2.4))
  return { id, kind, start, end, x: r4(clamp(x - w / 2, 0, 1 - w)), y: r4(clamp(y - h / 2, 0, 1 - h)), w, h: r4(h) }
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
