// The Glass window's arithmetic: where the floating panel goes, how the window is divided, when the glass is light, and ramps.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { glassSizes, place } from '../src/glassPlace.ts'
import { autoTone, luminance, readable } from '../src/glassTone.ts'
import { rampPath } from '../src/ramp.ts'

const video = { left: 304, top: 16, right: 1136, bottom: 484 }
const window = { w: 1440, h: 900 }
const at = (p: Partial<Parameters<typeof place>[0]>) => place({ video, anchor: null, width: 280, height: 300, window, avoid: [], ...p })
const inside = (r: { left: number; top: number }) => r.left >= video.left && r.left + 280 <= video.right && r.top >= video.top

test('a tool on the left opens at the left of the video, level with it, and never over a column', () => {
  const p = at({ anchor: { left: 8, top: 170, right: 280, bottom: 198 } })
  assert.equal(p.left, 316)
  assert.equal(p.top, 162)
})
test('a tool on the right opens at the right of the video', () => {
  assert.equal(at({ anchor: { left: 1160, top: 330, right: 1432, bottom: 358 } }).left, 1136 - 12 - 280)
})
test('something on the timeline opens above it, at the foot of the video', () => {
  const p = at({ anchor: { left: 700, top: 690, right: 800, bottom: 712 } })
  assert.equal(p.left, 610)
  assert.ok(inside(p))
})
test('it keeps off what is being changed when there is room', () => {
  const thing = { left: 316, top: 150, right: 560, bottom: 240 }
  const p = at({ anchor: { left: 8, top: 170, right: 280, bottom: 198 }, avoid: [thing] })
  assert.ok(p.left > thing.right || p.top > thing.bottom)
})
test('a long panel scrolls instead of leaving the window', () => {
  const p = at({ height: 2000 })
  assert.ok(p.top + p.max <= window.h)
})

const sizes = (p: Partial<Parameters<typeof glassSizes>[0]>) => glassSizes({ room: 1440, vh: 900, aspect: 16 / 9, set: null, timeline: 380, dock: false, ...p })
test('the columns and the video always fit the width, with a side panel open or not', () => {
  for (const room of [720, 960, 1200, 1440, 1920, 2560])
    for (const dock of [false, true])
      for (const aspect of [16 / 9, 9 / 16, 1, 4 / 5]) {
        const s = sizes({ room, dock, aspect })
        if (room - (dock ? 280 : 0) >= 720) assert.ok(2 * s.col + 32 + s.stageW <= room - (dock ? 280 : 0) + 1, `${room} ${dock} ${aspect}`)
        assert.ok(Math.abs(s.stageW / s.stageH - aspect) < 0.02)
      }
})
test('dragging the line gives the video the height asked for, up to what fits', () => {
  assert.equal(sizes({ set: 0.3 }).stageH, 270)
  assert.ok(sizes({ set: 0.95 }).stageH <= 900 - 16 - 244)
})

const look = (o: object) => ({ kind: 'solid', solid: '#000000', padding: 8, colorA: '#000000', colorB: '#000000', ...o }) as never
test('light glass goes with a light background, dark glass with a dark one or with footage', () => {
  assert.equal(autoTone(look({ solid: '#f3c14f' }), false, null), 'light')
  assert.equal(autoTone(look({ solid: '#101418' }), false, null), 'dark')
  assert.equal(autoTone(look({ padding: 0, solid: '#ffffff' }), false, null, 0.2), 'dark')
  assert.equal(autoTone(look({ padding: 0 }), false, null, 0.6), 'light')
  assert.equal(autoTone(look({ kind: 'image' }), false, null), 'dark') // not read yet
})
test('whatever colour the video is, words on the glass can be read', () => {
  const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  for (let r = 0; r <= 255; r += 51)
    for (let g = 0; g <= 255; g += 51)
      for (let b = 0; b <= 255; b += 51) {
        // The quieter words: 80% white on dark glass, 76% ink on light glass.
        const dark = readable(r, g, b, 'dark')
        const light = readable(r, g, b, 'light')
        const dim = (bg: number[], w: number[], k: number) => luminance(...(bg.map((v, i) => v * (1 - k) + w[i] * k) as [number, number, number]))
        assert.ok(ratio(dim(dark, [255, 255, 255], 0.8), luminance(...dark)) >= 4.5, `dark ${r},${g},${b}`)
        assert.ok(ratio(dim(light, [27, 23, 18], 0.76), luminance(...light)) >= 4.5, `light ${r},${g},${b}`)
      }
})

test('a ramp goes up over one length and down over the other, and never past its own width', () => {
  assert.equal(rampPath(100, 40, 20, 30), 'M0 40C10 40 10 0 20 0H70C85 0 85 40 100 40Z')
  assert.equal(rampPath(40, 40, 60, 60), 'M0 40C20 40 20 0 40 0H40C40 0 40 40 40 40Z')
  assert.equal(rampPath(100, 40, 0, 0), 'M0 40C0 40 0 0 0 0H100C100 0 100 40 100 40Z')
})
