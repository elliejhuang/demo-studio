import test from 'node:test'
import assert from 'node:assert/strict'
import { coreOf, outlineOf, pickOf, shapePath, SHAPE_PICKS, withShape } from '../src/blurShapes.ts'
import { blurLook, MASK_SHAPES, normalizeMask, type MaskBox, type Rect } from '../src/masks.ts'

const A = 16 / 9
const face: MaskBox = { id: 'b', kind: 'blur', start: 0, end: 3, x: 0.4, y: 0.3, w: 0.2, h: 0.444, shape: 'ellipse' }
const CUT = ['heart', 'star', 'flower', 'cloud'] as const
const inside = (pts: [number, number][], x: number, y: number) => {
  let hit = false
  pts.forEach(([ax, ay], i) => {
    const [bx, by] = pts[(i + 1) % pts.length]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit
  })
  return hit
}
const near = (a: Rect, b: Rect, tol = 3e-4) => (['x', 'y', 'w', 'h'] as const).every((k) => Math.abs(a[k] - b[k]) <= tol)

test('every outline fills its box and is solid over its core', () => {
  for (const s of CUT) {
    const pts = outlineOf(s)
    for (const k of [0, 1]) {
      const v = pts.map((p) => p[k])
      assert.ok(Math.abs(Math.min(...v)) < 1e-9 && Math.abs(Math.max(...v) - 1) < 1e-9, `${s} fills the box`)
    }
    const c = coreOf(s)
    assert.ok(c.w > 0.5, `${s} holds an oval more than half as wide as itself, got ${c.w}`)
    for (let i = 0; i < 72; i++) {
      const t = (i / 72) * Math.PI * 2
      assert.ok(inside(pts, c.x + c.w / 2 + Math.cos(t) * c.w * 0.499, c.y + c.h / 2 + Math.sin(t) * c.h * 0.499), `${s} covers its core at ${i * 5}°`)
    }
  }
})

test('a changed shape still covers the whole face the oval covered', () => {
  for (const s of CUT) {
    const m = withShape(face, s, A)
    for (let i = 0; i < 72; i++) {
      const t = (i / 72) * Math.PI * 2
      const [x, y] = [0.5 + Math.cos(t) * 0.0995, 0.522 + Math.sin(t) * 0.2208]
      assert.ok(inside(outlineOf(s), (x - m.x) / m.w, (y - m.y) / m.h), `${s} at ${i * 5}°`)
    }
  }
})

test('changing shape and back gives the first box again, keys included', () => {
  const moving: MaskBox = { ...face, keys: [{ t: 0, x: 0.4, y: 0.3, w: 0.2, h: 0.444 }, { t: 2, x: 0.6, y: 0.1, w: 0.1, h: 0.2 }] }
  for (const s of [...CUT, 'pill', 'rect'] as const) {
    const there = withShape(moving, s, A)
    assert.equal(there.shape, s)
    assert.ok(near(there, there.keys![0]), 'x, y, w, h stay the first key’s')
    const back = withShape(there, 'ellipse', A)
    assert.ok(near(back, face) && near(back.keys![1], moving.keys![1]), s)
    assert.deepEqual(back.keys!.map((k) => k.t), [0, 2])
  }
})

test('a circle is an oval as wide as it is tall on screen, and Oval makes it an oval again', () => {
  const c = withShape(face, 'circle', A)
  assert.equal(c.shape, 'ellipse')
  assert.ok(Math.abs((c.w * A) / c.h - 1) < 0.01)
  assert.ok(c.w >= face.w && c.h >= face.h - 1e-4)
  assert.equal(pickOf(c, A), 'circle')
  assert.equal(pickOf(face, A), 'ellipse')
  assert.equal(pickOf(withShape(c, 'ellipse', A), A), 'ellipse')
  assert.equal(pickOf(withShape(c, 'star', A), A), 'star')
})

test('shapes are kept in the file, an unknown one is a box, and old blurs look the same', () => {
  for (const s of MASK_SHAPES) assert.equal(normalizeMask({ ...face, shape: s })!.shape, s)
  assert.equal(normalizeMask({ ...face, shape: 'blob' as never })!.shape, undefined)
  assert.equal(blurLook(face, 1).feather, 0.25)
  assert.equal(blurLook({ ...face, shape: 'heart' }, 1).feather, 0.08)
  assert.equal(SHAPE_PICKS.length, MASK_SHAPES.length + 1)
  assert.match(shapePath('pill', 3), /^M0\.5,0H2\.5/)
})
