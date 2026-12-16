// Demo extras: quiet parts, blur/spotlight boxes through zooms, the default look, GIF export and
// device frames.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quietParts, savedBy, QUIET, type QuietPointer } from '../src/quiet.ts'
import { areaToMask, maskOpacity, maskToArea, normalizeMask, type MaskBox } from '../src/masks.ts'
import { cameraTransform } from '../src/zoom.ts'
import { newClipFrame, newProjectLook, defaultFrom } from '../src/defaultLook.ts'
import { DEFAULT_LOOK, lookSettingsOf } from '../src/look.ts'
import { DEFAULT_CURSOR } from '../src/cursor.ts'
import { gifArgs, gifEstimate, gifWidth, GIF_MAX_WIDTH } from '../src/gif.ts'
import { deviceGeometry, devicePlacement, normalizeDevice } from '../src/device.ts'
import { followFootage } from '../src/sequence.js'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`)

// ---- Quiet parts ---------------------------------------------------------------------------
// A 20 s clip: the cursor moves and clicks for the first 4 s, sits still (typing) from 4 to 10,
// moves again 10 to 12, then sits still 12 to 20 with a page load (big picture change) at 15.
function demoPointer(): QuietPointer[] {
  const out: QuietPointer[] = []
  for (let t = 0; t <= 4; t += 0.05) out.push({ t, type: 'move', x: 0.2 + t * 0.05, y: 0.3 })
  out.push({ t: 3.9, type: 'down', x: 0.4, y: 0.3 }, { t: 3.95, type: 'up', x: 0.4, y: 0.3 })
  // Hand shake while typing: tiny moves, well under the threshold.
  for (let t = 4.1; t < 10; t += 0.5) out.push({ t, type: 'move', x: 0.4 + (t % 1) * 0.002, y: 0.3 })
  for (let t = 10; t <= 12; t += 0.05) out.push({ t, type: 'move', x: 0.4 + (t - 10) * 0.1, y: 0.3 + (t - 10) * 0.05 })
  return out.sort((a, b) => a.t - b.t)
}
const still = (secs: number, at: { t: number; d: number }[] = []) => {
  const diffs = Array.from({ length: Math.round(secs / 0.1) + 1 }, () => 0.1) // typing: tiny changes
  for (const x of at) diffs[Math.round(x.t / 0.1)] = x.d
  return { step: 0.1, diffs }
}

test('quiet parts: idle and typing stretches over 2 s, not clicks, moves or picture changes', () => {
  const parts = quietParts({ from: 0, to: 20, pointer: demoPointer(), motion: still(20, [{ t: 15, d: 40 }]), silences: null })
  console.log('    quiet parts:', JSON.stringify(parts))
  assert.equal(parts.length, 3)
  // 4 to 10, less the click's reach and the padding.
  assert.ok(parts[0].start >= 4.3 && parts[0].start < 4.6, `starts after the click: ${parts[0].start}`)
  assert.ok(parts[0].end > 9.5 && parts[0].end <= 10, `ends before the cursor moves: ${parts[0].end}`)
  // 12 to 20 is split by the page load at 15.
  assert.ok(parts[1].start > 12 && parts[1].end < 15)
  assert.ok(parts[2].start > 15 && parts[2].end <= 20)
  near(savedBy(parts), parts.reduce((s, p) => s + (p.end - p.start), 0) * 0.75)
})

test('quiet parts: narration is never sped up', () => {
  // Talking from 5 to 8 (the voice band is quiet everywhere else).
  const silences = [
    { start: 0, end: 5 },
    { start: 8, end: 20 },
  ]
  const parts = quietParts({ from: 0, to: 20, pointer: demoPointer(), motion: still(20, [{ t: 15, d: 40 }]), silences })
  for (const p of parts) assert.ok(p.end <= 5 - 0.3 + 1e-9 || p.start >= 8 + 0.3 - 1e-9, `overlaps talking: ${JSON.stringify(p)}`)
  // 4.5 to 4.7 is too short now; 8 to 10 too.
  assert.ok(!parts.some((p) => p.start < 10))
  // A clip with sound we couldn't read ([] silences: all talking) is left alone.
  assert.deepEqual(quietParts({ from: 0, to: 20, pointer: [], silences: [] }), [])
})

test('quiet parts: scrolls, scene changes and existing speed sections count as activity', () => {
  const scroll: QuietPointer[] = [{ t: 6, type: 'scroll', x: 0.5, y: 0.5 }]
  const a = quietParts({ from: 0, to: 12, pointer: scroll, silences: null })
  assert.equal(a.length, 2)
  assert.ok(a[0].end < 6 && a[1].start > 6)
  const b = quietParts({ from: 0, to: 12, pointer: [], scenes: [{ t: 6, score: 0.35 }], silences: null })
  assert.equal(b.length, 2)
  const c = quietParts({ from: 0, to: 12, pointer: [], silences: null, taken: [{ start: 3, end: 9 }] })
  assert.deepEqual(c.map((p) => [p.start, p.end]), [[0.15, 2.75], [9.25, 11.85]]) // around it, never on it
  // Exactly 2 s isn't "over 2 s".
  assert.deepEqual(quietParts({ from: 0, to: 2, pointer: [], silences: null }), [])
  assert.equal(QUIET.rate, 4)
})

// ---- Blur and spotlight boxes through zooms ----------------------------------------------------
// The CSS transform the preview puts on the zooming layer, applied to a point (origin 0 0).
function applyCss(css: string, p: { x: number; y: number }) {
  const m = css.match(/scale\(([-\d.e]+)\) translate\(([-\d.e]+)%, ([-\d.e]+)%\)/)!
  const s = Number(m[1])
  return { x: s * (p.x + Number(m[2]) / 100), y: s * (p.y + Number(m[3]) / 100) }
}

test('a box pinned to the recording lands where the camera puts the pixels under it', () => {
  const box: MaskBox = { id: 'b', kind: 'blur', start: 1, end: 4, x: 0.6, y: 0.2, w: 0.2, h: 0.05 }
  const rect = { x: 0.1, y: 0, w: 0.8, h: 1 } // a clip narrower than the frame, centred
  for (const cam of [
    { scale: 1, cx: 0.5, cy: 0.5 },
    { scale: 2, cx: 0.66, cy: 0.3 },
    { scale: 2.7, cx: 0.8, cy: 0.18 },
  ]) {
    const got = maskToArea(box, rect, cam)
    // Its corners on the picture, through the clip's place and the camera's CSS transform.
    const css = cameraTransform(cam)
    const tl = applyCss(css, { x: rect.x + box.x * rect.w, y: rect.y + box.y * rect.h })
    const br = applyCss(css, { x: rect.x + (box.x + box.w) * rect.w, y: rect.y + (box.y + box.h) * rect.h })
    near(got.x, tl.x)
    near(got.y, tl.y)
    near(got.x + got.w, br.x)
    near(got.y + got.h, br.y)
    // And back: a box dragged on the video turns into the same box on the picture.
    const back = areaToMask(got, rect, cam)
    near(back.x, box.x, 1e-4)
    near(back.y, box.y, 1e-4)
    near(back.w, box.w, 1e-4)
    near(back.h, box.h, 1e-4)
  }
  // Zoomed 2x on the box's centre, it shows twice as big, centred in the view.
  const c = { scale: 2, cx: rect.x + (box.x + box.w / 2) * rect.w, cy: box.y + box.h / 2 }
  const z = maskToArea(box, rect, c)
  near(z.x + z.w / 2, 0.5)
  near(z.y + z.h / 2, 0.5)
  near(z.w, box.w * rect.w * 2)
  // A main sequence moved into a box (side by side) shrinks and moves it with it.
  const main = { x: 0.5, y: 0.25, w: 0.5, h: 0.5 }
  const m = maskToArea(box, rect, { scale: 1, cx: 0.5, cy: 0.5 }, main)
  near(m.x, 0.5 + (0.1 + 0.6 * 0.8) * 0.5)
  near(m.h, 0.05 * 0.5)
})

test('a blur is fully on for its stretch; a spotlight fades; bad boxes are dropped', () => {
  const b: MaskBox = { id: 'b', kind: 'blur', start: 1, end: 4, x: 0, y: 0, w: 0.1, h: 0.1 }
  assert.equal(maskOpacity(b, 0.99), 0)
  assert.equal(maskOpacity(b, 1), 1)
  assert.equal(maskOpacity(b, 3.99), 1)
  assert.equal(maskOpacity(b, 4), 0)
  const s = { ...b, kind: 'spotlight' as const }
  near(maskOpacity(s, 1.15), 0.5)
  assert.equal(maskOpacity(s, 2.5), 1)
  assert.equal(normalizeMask({ id: 'x', start: 2, end: 1, x: 0, y: 0, w: 1, h: 1 }), null)
  assert.equal(normalizeMask({ id: 'x', start: 1, end: 2, x: 0, y: 0, w: 1, h: 1, kind: 'odd' })?.kind, 'blur')
})

test('boxes follow their footage when clips change, like text', () => {
  const edit = (dur: number) => ({ trim: { start: 0, end: dur }, cuts: [], speeds: [], splits: [], zooms: [] })
  const a = { id: 'a', media: 'A', edit: edit(10) }
  const b = { id: 'b', media: 'B', edit: edit(5) }
  const box = { id: 'm', kind: 'blur', start: 11, end: 13, x: 0.1, y: 0.1, w: 0.2, h: 0.1 }
  const from = { clips: [a, b], edit: { overlays: [], sounds: [], music: null, boxes: [box] }, comments: [] }
  const to = { clips: [b, a], edit: from.edit, comments: [] }
  const moved = followFootage(from as never, to as never)
  // It was 1 to 3 s into clip B; B now comes first.
  assert.deepEqual(moved.edit.boxes?.map((m) => [m.start, m.end]), [[1, 3]])
})

// ---- The default look ------------------------------------------------------------------------
test('new projects start with the saved default; fields it leaves out get the built-in ones', () => {
  assert.deepEqual(newProjectLook(null), DEFAULT_LOOK)
  const look = newProjectLook({ look: { kind: 'solid', solid: '#101014', padding: 3, cursor: { size: 2 } as never } })
  assert.equal(look.kind, 'solid')
  assert.equal(look.solid, '#101014')
  assert.equal(look.padding, 3)
  assert.equal(look.radius, DEFAULT_LOOK.radius)
  // The cursor fields left out are a new project's, not the plain cursor of an old file.
  assert.deepEqual(look.cursor, { ...DEFAULT_CURSOR, size: 2 })
  // A saved project's own look is untouched by any default.
  assert.equal(lookSettingsOf({ ...DEFAULT_LOOK, padding: 9 }).padding, 9)
  // Round trip: what's saved from a project is what the next one gets.
  const d = defaultFrom({ ...DEFAULT_LOOK, padding: 11 }, { enabled: true, height: 9, theme: 'dark', label: 'x', url: 'x.com' }, { kind: 'iphone', color: 'light' })
  assert.equal(newProjectLook(JSON.parse(JSON.stringify(d))).padding, 11)
  assert.deepEqual(d.cover, { theme: 'dark', height: 9 })
  // The vlog look fields (colour look strength, grain, fill, end screen colour, shortcut pills) carry over too.
  const vlog = { ...DEFAULT_LOOK, grade: 'warm' as const, gradeStrength: 40, grain: true, fill: 'bars' as const, endColor: '#223344', keys: { show: false, size: 1.5 } }
  const next = newProjectLook(JSON.parse(JSON.stringify(defaultFrom(vlog, { enabled: false, height: 9, theme: 'light', label: '', url: '' }, undefined))))
  assert.deepEqual([next.grade, next.gradeStrength, next.grain, next.fill, next.endColor, next.keys], ['warm', 40, true, 'bars', '#223344', { show: false, size: 1.5 }])
})

test("a new clip gets the default header style, and the device only where it fits", () => {
  const d = { look: {}, cover: { theme: 'dark' as const, height: 10 }, device: { kind: 'iphone' as const, color: 'light' as const } }
  assert.deepEqual(newClipFrame(d, { browser: false, aspect: 0.46 }), { cover: { theme: 'dark', height: 10 }, device: { kind: 'iphone', color: 'light' } })
  // Not on a browser recording, and an iPhone not on a wide one.
  assert.equal(newClipFrame(d, { browser: true, aspect: 0.46 }).device, undefined)
  assert.equal(newClipFrame(d, { browser: false, aspect: 16 / 9 }).device, undefined)
  assert.deepEqual(newClipFrame({ ...d, device: { kind: 'ipad', color: 'dark' } }, { browser: false, aspect: 4 / 3 }).device, { kind: 'ipad', color: 'dark' })
  assert.deepEqual(newClipFrame(null, { browser: false, aspect: 1 }), { cover: {} })
})

// ---- GIF ---------------------------------------------------------------------------------------
test('GIF export: two passes, 15 fps, at most 1080 wide, looping', () => {
  assert.equal(gifWidth(1920), GIF_MAX_WIDTH)
  assert.equal(gifWidth(1280), 1080)
  assert.equal(gifWidth(721), 722)
  const [pass1, pass2] = gifArgs('/o/a.part.mp4', '/o/p.png', '/o/a.gif', { width: 1080 })
  console.log('    pass 1: ffmpeg', pass1.join(' '))
  console.log('    pass 2: ffmpeg', pass2.join(' '))
  assert.deepEqual(pass1.slice(-2), ['fps=15,scale=1080:-2:flags=lanczos,palettegen=max_colors=256:stats_mode=diff', '/o/p.png'])
  assert.ok(pass2.includes('/o/p.png') && pass2.at(-1) === '/o/a.gif')
  assert.equal(pass2[pass2.indexOf('-loop') + 1], '0')
  assert.match(pass2[pass2.indexOf('-lavfi') + 1], /^fps=15,scale=1080:-2:flags=lanczos\[x\];\[x\]\[1:v\]paletteuse=/)
  const est = gifEstimate(1920, 16 / 9, 10)
  assert.ok(est > 1e6 && est < 2e7, `about ${est}`)
})

// ---- Device frames -----------------------------------------------------------------------------
test('a device screen keeps the recording shape and fits inside the area', () => {
  for (const [kind, aspect] of [['iphone', 1179 / 2556], ['iphone', 2556 / 1179], ['ipad', 1640 / 2360], ['ipad', 16 / 9]] as const) {
    const g = deviceGeometry(kind, aspect)
    near(g.screen.w / g.screen.h, aspect)
    for (const areaAspect of [aspect, 16 / 9, 1]) {
      const p = devicePlacement(areaAspect, g)
      near((p.screen.w * areaAspect) / p.screen.h, aspect) // in the area, still that shape: no gaps
      assert.ok(p.outer.x >= -1e-9 && p.outer.y >= -1e-9 && p.outer.x + p.outer.w <= 1 + 1e-9 && p.outer.y + p.outer.h <= 1 + 1e-9)
      assert.ok(p.screen.x > p.outer.x && p.screen.y > p.outer.y)
    }
  }
  // Landscape: the island moves to the left edge.
  const l = deviceGeometry('iphone', 2)
  assert.ok(l.island!.h > l.island!.w && l.island!.x < l.w / 2)
  assert.equal(normalizeDevice({ kind: 'pixel' }), undefined)
  assert.deepEqual(normalizeDevice({ kind: 'ipad' }), { kind: 'ipad', color: 'dark' })
})
