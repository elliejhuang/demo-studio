// Device frames: a clip drawn inside a clean iPhone or iPad body instead of filling the frame.
// Everything is worked out in points on the device (as Apple's specs give them), then fitted into
// the frame's recording area. The screen always takes the recording's own shape, so a phone
// recording fills it with no black gaps and the cursor and zooms stay where they were.

export type DeviceKind = 'iphone' | 'ipad'
export type DeviceColor = 'light' | 'dark'
export interface DeviceFrame {
  kind: DeviceKind
  color: DeviceColor
}

export const DEVICE_KINDS: DeviceKind[] = ['iphone', 'ipad']
export const DEVICE_COLORS: DeviceColor[] = ['light', 'dark']

export function normalizeDevice(d: unknown): DeviceFrame | undefined {
  if (!d || typeof d !== 'object') return undefined
  const v = d as Partial<DeviceFrame>
  if (!DEVICE_KINDS.includes(v.kind as DeviceKind)) return undefined
  return { kind: v.kind as DeviceKind, color: v.color === 'light' ? 'light' : 'dark' }
}

type R = { x: number; y: number; w: number; h: number }
export interface DeviceGeometry {
  w: number // the whole drawing, buttons included (points)
  h: number
  body: R & { r: number }
  bezel: R & { r: number } // the coloured ring inside the metal edge
  screen: R & { r: number }
  island?: R // iPhone's Dynamic Island
  camera?: { cx: number; cy: number; r: number } // iPad's front camera
  buttons: R[]
}

// iPhone 15 Pro: a 393 pt wide screen with 55 pt corners. iPad Pro 11": 834 pt, 18 pt corners.
const SPEC = {
  iphone: { short: 393, radius: 55, bezel: 17, edge: 4, button: 3 },
  ipad: { short: 834, radius: 18, bezel: 34, edge: 4, button: 3 },
} as const

// The device around a recording of shape `aspect` (width / height). Landscape recordings turn
// the device on its side, top to the left (buttons and island go with it).
export function deviceGeometry(kind: DeviceKind, aspect: number): DeviceGeometry {
  const s = SPEC[kind]
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 9 / 19.5
  const landscape = a > 1
  // Built upright, then turned for a landscape recording.
  const sw = s.short
  const sh = landscape ? s.short * a : s.short / a
  const p = s.button
  const bw = sw + 2 * s.bezel
  const bh = sh + 2 * s.bezel
  const W = bw + 2 * p
  const H = bh + 2 * p
  const body = { x: p, y: p, w: bw, h: bh, r: s.radius + s.bezel }
  const bezel = { x: p + s.edge, y: p + s.edge, w: bw - 2 * s.edge, h: bh - 2 * s.edge, r: s.radius + s.bezel - s.edge }
  const screen = { x: p + s.bezel, y: p + s.bezel, w: sw, h: sh, r: s.radius }
  const buttons: R[] = []
  const side = (left: boolean, at: number, len: number) => buttons.push({ x: left ? 0 : W - p - 1, y: p + bh * at, w: p + 1, h: bh * len })
  const top = (at: number, len: number) => buttons.push({ x: p + bw * at, y: 0, w: bw * len, h: p + 1 })
  let island: R | undefined
  let camera: DeviceGeometry['camera']
  if (kind === 'iphone') {
    // Action button and volume on the left, the side button on the right.
    side(true, 0.17, 0.05)
    side(true, 0.25, 0.085)
    side(true, 0.355, 0.085)
    side(false, 0.27, 0.13)
    island = { x: screen.x + (sw - 126) / 2, y: screen.y + 11, w: 126, h: 37 }
  } else {
    top(0.78, 0.07)
    side(false, 0.1, 0.06)
    side(false, 0.18, 0.06)
    camera = { cx: p + bw / 2, cy: p + s.bezel / 2, r: 4.5 }
  }
  const g: DeviceGeometry = { w: W, h: H, body, bezel, screen, island, camera, buttons }
  return landscape ? turn(g) : g
}

// The upright drawing turned a quarter anticlockwise: its top (the island) goes to the left.
function turn(g: DeviceGeometry): DeviceGeometry {
  const W = g.w
  const t = <T extends R>(r: T): T => ({ ...r, x: r.y, y: W - r.x - r.w, w: r.h, h: r.w })
  return {
    w: g.h,
    h: g.w,
    body: t(g.body),
    bezel: t(g.bezel),
    screen: t(g.screen),
    island: g.island && t(g.island),
    camera: g.camera && { cx: g.camera.cy, cy: W - g.camera.cx, r: g.camera.r },
    buttons: g.buttons.map(t),
  }
}

export const DEVICE_MARGIN = 0.06 // of the area's height (and width), left around the device

export interface Rect {
  x: number
  y: number
  w: number
  h: number
}

// Where the device sits in a recording area of shape `areaAspect`: the whole drawing (`outer`),
// its screen (where the recording goes), and the scale from points to the area's height.
// All rects are fractions of the area (0 to 1 across and down).
export function devicePlacement(areaAspect: number, g: DeviceGeometry, margin = DEVICE_MARGIN) {
  const A = areaAspect
  const s = Math.min((A * (1 - 2 * margin)) / g.w, (1 - 2 * margin) / g.h)
  const ox = (A - g.w * s) / 2
  const oy = (1 - g.h * s) / 2
  const frac = (r: R): Rect => ({ x: (ox + r.x * s) / A, y: oy + r.y * s, w: (r.w * s) / A, h: r.h * s })
  return { outer: frac({ x: 0, y: 0, w: g.w, h: g.h }), screen: frac(g.screen), body: frac(g.body), scale: s }
}

// The colours: dark is a graphite edge with a black bezel; light a silver edge with a white bezel.
export const DEVICE_PAINT: Record<DeviceColor, { edge: string; bezel: string; button: string }> = {
  dark: { edge: '#3a3a3e', bezel: '#050506', button: '#2c2c30' },
  light: { edge: '#d9dadf', bezel: '#f7f7f9', button: '#c6c7cc' },
}

// The screen's rounded corners as a CSS border-radius on an element the screen's size.
export function screenCorners(kind: DeviceKind, aspect: number) {
  const s = deviceGeometry(kind, aspect).screen
  return `${(s.r / s.w) * 100}% / ${(s.r / s.h) * 100}%`
}
