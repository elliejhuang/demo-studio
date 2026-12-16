// Spring zooms and the camera that follows the cursor (editor/src/spring.ts, zoom.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deadZone, followFocus, springEase, springStep, FOLLOW_ZONE } from '../src/spring.ts'
import { DEFAULT_ZOOM, cameraAt, zoomSettingsOf, type Zoom, type ZoomSettings } from '../src/zoom.ts'

const SPRING: ZoomSettings = { ...DEFAULT_ZOOM, easing: 'spring', follow: false, level: 2, easeIn: 0.6, hold: 2, easeOut: 0.7 }
const Z: Zoom = { id: 'z', t: 2, x: 0.3, y: 0.4 }

test('spring easing starts at rest, rises without overshoot and lands exactly', () => {
  assert.equal(springEase(0), 0)
  assert.equal(springEase(1), 1)
  let prev = 0
  for (let k = 0.01; k <= 1; k += 0.01) {
    const v = springEase(k)
    assert.ok(v >= prev && v <= 1, `monotonic and never past 1 at ${k}`)
    prev = v
  }
  assert.ok(springEase(0.02) < 0.02, 'gentle start')
  assert.ok(springEase(0.5) > 0.8, 'most of the move happens early')
})

test('springStep is exact: two half steps equal one whole step', () => {
  const [x1, v1] = springStep(0, 0, 1, 7, 0.2)
  const [xa, va] = springStep(0, 0, 1, 7, 0.1)
  const [x2, v2] = springStep(xa, va, 1, 7, 0.1)
  assert.ok(Math.abs(x1 - x2) < 1e-12 && Math.abs(v1 - v2) < 1e-12)
  // and it settles on the target
  let x = 0
  let v = 0
  for (let i = 0; i < 300; i++) [x, v] = springStep(x, v, 1, 7, 1 / 60)
  assert.ok(Math.abs(x - 1) < 1e-6 && Math.abs(v) < 1e-4)
})

test('spring zoom: deterministic, fully in at the click, out again at the end', () => {
  const times = [0, 1.5, 1.7, 2, 2.9, 4.2, 4.5, 6]
  const a = times.map((t) => cameraAt([Z], t, SPRING))
  const b = [...times].reverse().map((t) => cameraAt([Z], t, SPRING)).reverse()
  assert.deepEqual(a, b, 'the same t gives the same camera, whatever order frames are asked in')
  const atClick = cameraAt([Z], 2, SPRING)
  assert.equal(atClick.scale, 2)
  assert.ok(Math.abs(atClick.cx - 0.3) < 1e-12 && Math.abs(atClick.cy - 0.4) < 1e-12)
  assert.deepEqual(cameraAt([Z], 4.7, SPRING), { scale: 1, cx: 0.5, cy: 0.5 }, 'settled back out after the zoom')
  assert.deepEqual(cameraAt([Z], 1.3, SPRING), { scale: 1, cx: 0.5, cy: 0.5 }, 'nothing before it starts')
  const mid = cameraAt([Z], 1.7, SPRING)
  assert.ok(mid.scale > 1.6 && mid.scale < 2, `half way in the spring is well on its way: ${mid.scale}`)
})

test('older projects keep the classic ease and a still camera; new ones get the spring and follow', () => {
  assert.deepEqual(zoomSettingsOf(undefined), DEFAULT_ZOOM)
  assert.equal(DEFAULT_ZOOM.easing, 'spring')
  assert.equal(DEFAULT_ZOOM.follow, true)
  const old = zoomSettingsOf({ enabled: true, level: 2, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth' })
  assert.equal(old.easing, 'smooth')
  assert.equal(old.follow, false)
})

test('dead-zone: the camera only moves when the cursor leaves the middle 60%', () => {
  // At 2x the view is 0.5 wide; the dead-zone's half width is 0.6 * 0.25 = 0.15.
  assert.equal(FOLLOW_ZONE, 0.6)
  assert.equal(deadZone(0.5, 0.6, 2), 0.5, 'inside: stays')
  assert.equal(deadZone(0.5, 0.35, 2), 0.5, 'inside on the other side: stays')
  assert.ok(Math.abs(deadZone(0.5, 0.9, 2) - 0.75) < 1e-12, 'past the right edge: just enough to bring it back to the edge')
  assert.ok(Math.abs(deadZone(0.5, 0.1, 2) - 0.25) < 1e-12, 'past the left edge')
  assert.ok(Math.abs(deadZone(0.5, 0.9, 3) - (0.9 - 0.1)) < 1e-12, 'a closer zoom has a smaller dead-zone')
})

test('follow: glides after the cursor, settles with it at the dead-zone edge, deterministic', () => {
  // The cursor sits at the zoom's point, then jumps right at t = 1 and stays.
  const cursor = (t: number) => (t < 1 ? { x: 0.3, y: 0.4 } : { x: 0.7, y: 0.4 })
  const base = () => ({ x: 0.3, y: 0.4 })
  const at = (t: number) => followFocus(0, 5, 2, base, cursor, t)
  assert.deepEqual(at(0.9), { x: 0.3, y: 0.4 }, 'still while the cursor is inside')
  const early = at(1.1)
  assert.ok(early.x > 0.3 && early.x < 0.55, `gliding, not jumping: ${early.x}`)
  const settled = at(3)
  assert.ok(Math.abs(settled.x - (0.7 - 0.15)) < 1e-3, `cursor ends on the dead-zone edge: ${settled.x}`)
  assert.ok(Math.abs(settled.y - 0.4) < 1e-12)
  // Same t, same answer, whatever was asked before.
  const t = 1.234
  const first = at(t)
  at(4.2)
  at(0.5)
  assert.deepEqual(at(t), first)
  // After the hold it stays where following left it.
  assert.deepEqual(followFocus(0, 2, 2, base, cursor, 4), followFocus(0, 2, 2, base, cursor, 2))
})

test('follow in the camera: keeps the cursor in view during the hold, and stays inside the frame', () => {
  const d: ZoomSettings = { ...SPRING, follow: true }
  // The cursor wanders to the far right during the hold.
  const cursor = (t: number) => ({ x: Math.min(0.99, 0.3 + Math.max(0, t - 2.2) * 0.8), y: 0.4 })
  for (let t = 2; t <= 4; t += 0.05) {
    const cam = cameraAt([Z], t, d, undefined, cursor)
    const half = 0.5 / cam.scale
    assert.ok(cam.cx - half >= -1e-9 && cam.cx + half <= 1 + 1e-9, 'the view never leaves the frame')
    const p = cursor(t)
    // A little spring lag is allowed while it chases; the cursor never leaves the view.
    assert.ok(p.x >= cam.cx - half && p.x <= cam.cx + half, `cursor in view at ${t.toFixed(2)}: ${p.x} in ${cam.cx - half}..${cam.cx + half}`)
  }
  // Without follow the same zoom holds still.
  assert.equal(cameraAt([Z], 3.5, SPRING, undefined, cursor).cx, 0.3)
  // A zoom can turn it off on its own.
  assert.equal(cameraAt([{ ...Z, follow: false }], 3.5, d, undefined, cursor).cx, 0.3)
})
