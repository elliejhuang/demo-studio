// Off-centre zooms go in a straight line, and there is only ever one zoom per spot
// (editor/src/zoom.ts, sequence.js). The owner, 20 Dec 2026: "zoom evenly … the even line from the
// center to the new center", and "I'm not gonna want two zooms on top of each other".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_ZOOM, cameraAt, fitZoom, zoomFits, type Zoom, type ZoomSettings } from '../src/zoom.ts'
import { clickZooms, openClip, spaceZooms, zoomsFromClicks } from '../src/sequence.js'

const D: ZoomSettings = { ...DEFAULT_ZOOM, easing: 'spring', follow: false, easeIn: 0.6, hold: 1, easeOut: 0.7 }

// Where a recording point lands on screen (0..1) under the camera.
const onScreen = (cam: { scale: number; cx: number; cy: number }, u: number, v: number) => ({
  x: (u - cam.cx) * cam.scale + 0.5,
  y: (v - cam.cy) * cam.scale + 0.5,
})

for (const level of [2, 2.5, 1.8]) {
  test(`an off-centre zoom at ${level}x moves in a straight line and never leaves the picture`, () => {
    const z: Zoom = { id: 'z', t: 2, x: 0.05, y: 0.95, level }
    const d = { ...D, level }
    const times: number[] = []
    for (let t = 1.3; t <= 2.0001; t += 1 / 60) times.push(t)
    for (let t = 3; t <= 3.7001; t += 1 / 60) times.push(t)
    // Every point on screen moves along one line (through the point that holds still): check a few.
    for (const [u, v] of [[0.05, 0.95], [0.5, 0.5], [0.9, 0.1], [0.2, 0.3]]) {
      const pts = times.map((t) => onScreen(cameraAt([z], t, d), u, v))
      const a = pts[0]
      const b = pts.reduce((m, p) => (Math.hypot(p.x - a.x, p.y - a.y) > Math.hypot(m.x - a.x, m.y - a.y) ? p : m), a)
      const len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len < 1e-6) continue
      for (const p of pts) {
        const off = Math.abs((b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x)) / len
        assert.ok(off < 1e-6, `point (${u}, ${v}) is ${off} off its line`)
      }
    }
    // The view stays inside the recording the whole way.
    for (const t of times) {
      const c = cameraAt([z], t, d)
      const half = 0.5 / c.scale
      assert.ok(c.cx >= half - 1e-9 && c.cx <= 1 - half + 1e-9 && c.cy >= half - 1e-9 && c.cy <= 1 - half + 1e-9, `in bounds at ${t}`)
    }
    // Zooming in, the target heads to where it ends up without turning back.
    const first = onScreen(cameraAt([z], 1.4, d), z.x, z.y)
    const last = onScreen(cameraAt([z], 2, d), z.x, z.y)
    let prev = Infinity
    for (let t = 1.4; t <= 2.0001; t += 1 / 60) {
      const p = onScreen(cameraAt([z], t, d), z.x, z.y)
      const left = Math.hypot(p.x - last.x, p.y - last.y)
      assert.ok(left <= prev + 1e-9, `no turning back at ${t}`)
      prev = left
    }
    assert.ok(Math.hypot(first.x - last.x, first.y - last.y) >= 0)
  })
}

test('a centred zoom still lands exactly on its point', () => {
  const cam = cameraAt([{ id: 'z', t: 2, x: 0.5, y: 0.5 }], 2.5, D)
  assert.ok(Math.abs(cam.cx - 0.5) < 1e-9 && Math.abs(cam.cy - 0.5) < 1e-9 && Math.abs(cam.scale - D.level) < 1e-9)
  const off = cameraAt([{ id: 'z', t: 2, x: 0.3, y: 0.4 }], 2.5, D)
  assert.ok(Math.abs(off.cx - 0.3) < 1e-9 && Math.abs(off.cy - 0.4) < 1e-9, 'held on its point during the hold')
})

test('auto zooms are spaced out: clicks close together make one zoom, the rest are left to add back', () => {
  const clicks = [
    { t: 14.38, x: 0.13, y: 0.89 },
    { t: 15.906, x: 0.05, y: 0.96 },
    { t: 20, x: 0.5, y: 0.5 },
  ]
  const all = clickZooms(clicks)
  assert.equal(all.length, 3, 'every click is a candidate')
  const kept = zoomsFromClicks(clicks, D)
  assert.deepEqual(kept.map((z) => z.t), [14.38, 20], 'the second click (2.3s zoom, 1.5s later) is left out')
  for (const z of kept) assert.ok(zoomFits(kept, z, D))
})

test('spacing keeps zooms you made and drops auto ones that run into them', () => {
  const mine: Zoom = { id: 'abc', t: 5, x: 0.5, y: 0.5 }
  const auto1: Zoom = { id: 'auto-4500', t: 4.5, x: 0.2, y: 0.2 }
  const auto2: Zoom = { id: 'auto-9000', t: 9, x: 0.2, y: 0.2 }
  assert.deepEqual(spaceZooms([auto1, mine, auto2], D).map((z) => z.id), ['abc', 'auto-9000'])
})

test('opening a clip spaces out auto zooms saved on top of each other', () => {
  const events = { events: [], video: { duration: 30 } }
  const edit = { trim: { start: 0, end: 30 }, zooms: [{ id: 'auto-14380', t: 14.38, x: 0.1, y: 0.9 }, { id: 'auto-15906', t: 15.906, x: 0.05, y: 0.95 }] }
  const { edit: e } = openClip({ edit }, events, D)
  assert.deepEqual(e.zooms.map((z) => z.id), ['auto-14380'])
})

test('a new zoom fits between its neighbours, or is not made inside one', () => {
  const zs: Zoom[] = [{ id: 'a', t: 2, x: 0.5, y: 0.5 }, { id: 'b', t: 6, x: 0.5, y: 0.5 }]
  // Between a (ends 3.7) and b (starts 5.4): at 4.4 it gets a shorter zoom-in and hold.
  const z = fitZoom(zs, { id: 'n', t: 4.4, x: 0.5, y: 0.5 }, D)
  assert.ok(z && zoomFits(zs, z, D))
  assert.equal(fitZoom(zs, { id: 'n', t: 2.5, x: 0.5, y: 0.5 }, D), null, 'inside a: no new zoom')
})

test('a zoom runs on past the end of its clip into the next one', async () => {
  const { layout, zoomsOn, zoomEnd } = await import('../src/sequence.js')
  const edit = (start: number, end: number, zooms: Zoom[] = []) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms, clickSound: { on: false, sound: 'x', volume: 1 }, videoSound: { on: true, volume: 1 } })
  // Clip A plays 0-4 of its recording; its zoom at 3 holds 1s and zooms out over 0.7s: 2.3-4.7.
  const clips = [
    { id: 'a', media: 'A', edit: edit(0, 4, [{ id: 'z', t: 3, x: 0.2, y: 0.2 }]) },
    { id: 'b', media: 'B', edit: edit(10, 15) },
  ]
  const lay = layout(clips as never)
  const onB = zoomsOn(clips as never, lay, 1, D)
  assert.equal(onB.length, 1, 'clip B gets the zoom')
  // In clip B's time: its zoom-in point is 1s before B starts (10), so t = 9.
  assert.ok(Math.abs(onB[0].t - 9) < 1e-9)
  // A's zoom is no longer squeezed to end at 4: it may run to the end of the video.
  assert.ok(zoomEnd(clips as never, lay, 0) >= 8.99)
  const camB = cameraAt(onB, 10.3, D, zoomEnd(clips as never, lay, 1))
  assert.ok(camB.scale > 1, 'still zoomed in just after the cut to B')
})

test('a zoom split into two clips (⌘B) then trimmed apart carries on, no jump at the cut', async () => {
  const { layout, zoomsOn, zoomEnd } = await import('../src/sequence.js')
  const edit = (start: number, end: number, zooms: Zoom[] = []) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms, clickSound: { on: false, sound: 'x', volume: 1 }, videoSound: { on: true, volume: 1 } })
  const z: Zoom = { id: 'auto-6490', t: 6.49, x: 0.3, y: 0.55, hold: 3.8, easeIn: 0.9, easeOut: 1.9 }
  // Same recording, the second half trimmed so it starts after the zoom's whole span (12.19).
  const clips = [
    { id: 'a', media: 'M', edit: edit(4.5, 10.88, [z]) },
    { id: 'b', media: 'M', edit: edit(12.5, 19, [{ ...z }]) },
  ]
  const lay = layout(clips as never)
  const onB = zoomsOn(clips as never, lay, 1, D)
  assert.equal(onB.filter((x) => x.id === z.id).length, 1, 'B gets the zoom once')
  const lastA = cameraAt(clips[0].edit.zooms, 10.88 - 1e-3, D, zoomEnd(clips as never, lay, 0))
  const firstB = cameraAt(onB, 12.5 + 1e-3, D, zoomEnd(clips as never, lay, 1))
  assert.ok(Math.abs(lastA.scale - firstB.scale) < 0.02, `scale ${lastA.scale} -> ${firstB.scale} across the cut`)
})

test('a zoom that follows the cursor has no jump where its hold ends', () => {
  const z: Zoom = { id: 'z', t: 2, x: 0.2, y: 0.8, level: 2 }
  const d = { ...D, follow: true }
  const cursor = (t: number) => ({ x: 0.2 + (t - 2) * 0.1, y: 0.8 })
  const holdEnd = 2 + d.hold
  const a = cameraAt([z], holdEnd - 1e-4, d, undefined, cursor)
  const b = cameraAt([z], holdEnd + 1e-4, d, undefined, cursor)
  assert.ok(Math.abs(a.cx - b.cx) < 1e-2 && Math.abs(a.cy - b.cy) < 1e-2, `(${a.cx}, ${a.cy}) -> (${b.cx}, ${b.cy})`)
})

test('an auto zoom you moved or changed is kept like one you made', () => {
  const moved: Zoom = { id: 'auto-15906', t: 13.331, x: 0.05, y: 0.95 }
  const earlier: Zoom = { id: 'auto-12800', t: 12.8, x: 0.5, y: 0.5 }
  assert.deepEqual(spaceZooms([earlier, moved], D).map((x) => x.id), ['auto-15906'])
})
