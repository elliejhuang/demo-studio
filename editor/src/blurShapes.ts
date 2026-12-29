import type { MaskBox, MaskShape, Rect } from './masks'

// The shapes a blur can have. An oval and a box are soft-edged gradients (MaskLayer.tsx); the
// others are the outlines below, cut out of the blur with an SVG mask in the same page, so a frame
// is never drawn before its shape is there (a picture used as a mask loads a moment late, and the
// face under it would show).
//
// `core` is the part of a shape's box that holds the oval it has to hide. Changing the shape keeps
// that part where it is, so a star over a face is bigger than the oval it replaces and the face
// stays covered, and changing back gives the first size again.

type Pt = [number, number]
export type CutShape = Exclude<MaskShape, 'rect' | 'ellipse'>
const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 }
const TAU = Math.PI * 2

// Points around the outline, stretched to fill the box (0 to 1 across and down).
function fill(points: Pt[]): Pt[] {
  const xs = points.map((p) => p[0])
  const ys = points.map((p) => p[1])
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)]
  return points.map(([x, y]) => [(x - x0) / (x1 - x0), (y - y0) / (y1 - y0)])
}
const around = (n: number, f: (t: number) => Pt): Pt[] => Array.from({ length: n }, (_, i) => f(i / n))
const curve = (a: Pt, b: Pt, c: Pt, d: Pt, n = 16): Pt[] =>
  around(n, (t) => {
    const u = 1 - t
    const at = (k: 0 | 1) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]
    return [at(0), at(1)]
  })

const half: Pt[] = [...curve([0.5, 0.2], [0.55, 0.06], [0.63, 0], [0.73, 0]), ...curve([0.73, 0], [0.89, 0], [1, 0.13], [1, 0.31]), ...curve([1, 0.31], [1, 0.6], [0.72, 0.8], [0.5, 1])]
const HEART = fill([...half, [0.5, 1], ...half.slice(1).reverse().map(([x, y]): Pt => [1 - x, y])])

// Five points, a little plump, with every corner rounded off.
const corners = around(10, (t) => {
  const r = Math.round(t * 10) % 2 ? 0.56 : 1
  return [Math.sin(t * TAU) * r, -Math.cos(t * TAU) * r]
})
const STAR = fill(
  corners.flatMap((p, i) => {
    const to = (q: Pt): Pt => [p[0] + (q[0] - p[0]) * 0.28, p[1] + (q[1] - p[1]) * 0.28]
    const a = to(corners[(i + 9) % 10])
    const b = to(corners[(i + 1) % 10])
    return around(8, (t) => {
      const s = t * (8 / 7)
      const at = (k: 0 | 1) => (1 - s) ** 2 * a[k] + 2 * s * (1 - s) * p[k] + s * s * b[k]
      return [at(0), at(1)]
    })
  }),
)

// The outer edge of a few overlapping circles, seen from the middle.
type Circle = [x: number, y: number, r: number]
const union = (circles: Circle[], [ox, oy]: Pt): Pt[] =>
  fill(
    around(180, (t) => {
      const [dx, dy] = [Math.sin(t * TAU), -Math.cos(t * TAU)]
      let far = 0
      for (const [x, y, r] of circles) {
        const along = (x - ox) * dx + (y - oy) * dy
        const off = r * r - ((x - ox) ** 2 + (y - oy) ** 2 - along * along)
        if (off >= 0) far = Math.max(far, along + Math.sqrt(off))
      }
      return [ox + dx * far, oy + dy * far]
    }),
  )
const FLOWER = union([[0, 0, 0.6], ...around(6, (t) => [Math.sin(t * TAU) * 0.6, -Math.cos(t * TAU) * 0.6]).map(([x, y]): Circle => [x, y, 0.4])], [0, 0])
const CLOUD = union([[0.24, 0.62, 0.24], [0.43, 0.36, 0.28], [0.69, 0.44, 0.23], [0.82, 0.65, 0.21], [0.5, 0.6, 0.26]], [0.5, 0.55])

const OUTLINES: Record<Exclude<CutShape, 'pill'>, Pt[]> = { heart: HEART, star: STAR, flower: FLOWER, cloud: CLOUD }

// The biggest oval (as its box) that fits in an outline: tried on a grid, as wide as it is tall.
function holds(points: Pt[]): Rect {
  let best = { x: 0.5, y: 0.5, r: 0 }
  for (let x = 0.4; x <= 0.6001; x += 0.01)
    for (let y = 0.3; y <= 0.7001; y += 0.01) {
      let r = 1
      points.forEach(([ax, ay], i) => {
        const [bx, by] = points[(i + 1) % points.length]
        const [dx, dy] = [bx - ax, by - ay]
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
        r = Math.min(r, Math.hypot(ax + dx * t - x, ay + dy * t - y))
      })
      if (r > best.r) best = { x, y, r }
    }
  return { x: best.x - best.r, y: best.y - best.r, w: best.r * 2, h: best.r * 2 }
}
const CORES: Record<MaskShape, Rect> = { rect: FULL, ellipse: FULL, pill: FULL, heart: holds(HEART), star: holds(STAR), flower: holds(FLOWER), cloud: holds(CLOUD) }
export const coreOf = (shape: MaskShape = 'rect'): Rect => CORES[shape]
export const outlineOf = (shape: Exclude<CutShape, 'pill'>) => OUTLINES[shape]

// The outline as an SVG path for a box 1 tall and `aspect` wide.
export function shapePath(shape: CutShape, aspect: number): string {
  if (shape === 'pill') {
    const r = Math.min(aspect, 1) / 2
    return `M${r},0H${aspect - r}A${r},${r} 0 0 1 ${aspect},${r}V${1 - r}A${r},${r} 0 0 1 ${aspect - r},1H${r}A${r},${r} 0 0 1 0,${1 - r}V${r}A${r},${r} 0 0 1 ${r},0Z`
  }
  return `M${OUTLINES[shape].map(([x, y]) => `${(x * aspect).toFixed(4)},${y.toFixed(4)}`).join('L')}Z`
}

// What the pop-up offers. A circle is an oval as wide as it is tall, so it isn't a shape of its own in the file.
export type ShapePick = MaskShape | 'circle'
export const SHAPE_PICKS: { id: ShapePick; title: string }[] = [
  { id: 'ellipse', title: 'Oval' },
  { id: 'circle', title: 'Circle' },
  { id: 'rect', title: 'Box' },
  { id: 'pill', title: 'Pill' },
  { id: 'heart', title: 'Heart' },
  { id: 'star', title: 'Star' },
  { id: 'flower', title: 'Flower' },
  { id: 'cloud', title: 'Cloud' },
]
const OVAL = 0.8 // a face's oval: its width over its height, on screen
const round = (b: Rect, aspect: number) => Math.abs((b.w * aspect) / b.h - 1) < 0.03
export const pickOf = (m: MaskBox, aspect: number): ShapePick => (m.shape === 'ellipse' && round(m, aspect) ? 'circle' : (m.shape ?? 'rect'))

const r4 = (v: number) => Math.round(v * 10000) / 10000
// The blur with another shape, still over what it covered; its keys too. `aspect` is the picture's width / height.
export function withShape(m: MaskBox, pick: ShapePick, aspect: number): MaskBox {
  const was = pickOf(m, aspect)
  if (pick === was) return m
  const shape: MaskShape = pick === 'circle' ? 'ellipse' : pick
  const from = coreOf(m.shape)
  const to = coreOf(shape)
  const move = <T extends Rect>(b: T): T => {
    const c = { x: b.x + from.x * b.w, y: b.y + from.y * b.h, w: from.w * b.w, h: from.h * b.h }
    let { w, h } = c
    if (pick === 'circle') {
      const side = Math.max(w * aspect, h)
      w = side / aspect
      h = side
    } else if (pick === 'ellipse' && was === 'circle') w = (h * OVAL) / aspect
    const [bw, bh] = [w / to.w, h / to.h]
    return { ...b, x: r4(c.x + c.w / 2 - w / 2 - to.x * bw), y: r4(c.y + c.h / 2 - h / 2 - to.y * bh), w: r4(bw), h: r4(bh) }
  }
  return { ...move(m), shape, ...(m.keys ? { keys: m.keys.map(move) } : {}) }
}
