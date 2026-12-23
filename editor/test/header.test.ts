// Replacing the browser in a recording: hiding its top (frameRect), finding the header's end
// (headerEdge) and what a clip starts with (cover).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { barPctOf, barPxOf, frameRect } from '../src/frameRect.ts'
import { headerEdge, headerRange } from '../src/headerEdge.ts'
import { autoBarPct, coverOf, defaultCover, withCut } from '../src/cover.ts'

const near = (a: number, b: number, t = 1e-9) => assert.ok(Math.abs(a - b) <= t, `${a} is not ${b}`)
const shapes = [[2558, 1780], [1920, 1080], [1024, 768], [1080, 1920], [2670, 780]] as const

test('what is hidden is above the bar’s bottom edge, and the rest fits, for every shape', () => {
  for (const [videoW, videoH] of shapes)
    for (const cut of [0, 60, 242]) {
      const barPx = Math.round(videoW * 0.09)
      const r = frameRect({ areaAspect: videoW / videoH, videoW, videoH, barPx, y: 0, cut })
      near(r.top, r.bar!.y + r.bar!.h)
      near(r.media.y + (cut / videoH) * r.media.h, r.top)
      assert.ok(r.bar!.y >= -1e-9 && r.media.y + r.media.h <= 1 + 1e-9)
      near((r.media.w * (videoW / videoH)) / r.media.h, videoW / videoH) // never stretched
      assert.equal(r.clip === '', cut === 0)
    }
})

test('Y still counts from the part that shows', () => {
  const o = { areaAspect: 16 / 9, videoW: 1280, videoH: 720, barPx: 94, cut: 80 }
  const r = frameRect({ ...o, y: 10 })
  near((r.top - r.bar!.y - r.bar!.h) / r.scale / o.areaAspect, 10, 1e-6)
})

test('a height typed in pixels comes back as the same pixels', () => {
  for (const h of [720, 1080, 1708, 2038, 4320]) for (let px = 40; px < 500; px++) assert.equal(barPxOf(barPctOf(px, h), h), px)
})

// A 40-column picture: rows of a flat colour, with a full-width line where asked and a broken one.
const picture = (lines: number[], broken: number[] = []) => {
  const f = new Uint8Array(40 * 300 * 3).fill(200)
  for (const y of lines) f.fill(150, y * 120, (y + 1) * 120)
  for (const y of broken) f.fill(150, y * 120, y * 120 + 90)
  return f
}
test('the header ends after the first full line that stays put', () => {
  const range = { min: 60, max: 280, hairline: 2 }
  assert.equal(headerEdge([picture([121, 200], [80]), picture([121, 240], [80])], 40, range), 122)
  assert.equal(headerEdge([picture([121]), picture([180])], 40, range), null) // moves: not a header
  assert.equal(headerEdge([picture([], [80])], 40, range), null)
  assert.deepEqual(headerRange(2558, 1780, 2), { min: 120, max: 400, hairline: 2 })
})

const rec = (o: object) => ({ video: { file: 'a', width: 2558, height: 1780, fps: 60, duration: 5 }, source: { kind: 'window', app: 'Google Chrome', title: 'Joy Cards' }, events: [], ...o }) as never
test('a browser recorded here gets the clean header in place of its own', () => {
  const c = defaultCover(rec({ header: 242 }))
  assert.deepEqual([c.enabled, c.cut, c.url], [true, 242, 'joycards.com'])
  assert.equal(barPxOf(c.height, 1780), 230)
  assert.equal(defaultCover(rec({ header: null })).enabled, false) // not found: never two headers
})
test('an import starts with no header, no made-up address, and a bar sized from its width', () => {
  const c = defaultCover(rec({ source: { kind: 'import', title: 'Screen Recording 3' } }))
  assert.deepEqual([c.enabled, c.cut, c.label, c.url], [false, undefined, '', ''])
  assert.equal(barPxOf(autoBarPct({ width: 1080, height: 1920 }), 1920), 97)
  assert.equal(barPxOf(autoBarPct({ width: 2670, height: 780 }), 780), 240)
})
test('older projects: a double header is fixed, a bar placed by hand is left alone', () => {
  const old = { enabled: true, height: 13, theme: 'light' as const, label: 'x', url: 'x' }
  assert.deepEqual(coverOf(rec({ header: 242 }), undefined, old), { ...old, cut: 242 })
  assert.deepEqual(coverOf(rec({ header: 242 }), undefined, { ...old, y: -216 }), { ...old, y: -216 })
  assert.equal(coverOf(rec({ header: 242 }), undefined, { ...old, cut: 0 }).cut, 0)
})
test('hiding the top covers every clip of that recording, except one placed by hand', () => {
  const clip = (id: string, media: string, y?: number) => ({ id, media, cover: { height: 13, ...(y ? { y } : {}) } }) as never
  const out = withCut([clip('a', 'r'), clip('b', 'r'), clip('c', 'r', -200), clip('d', 'other')], 'a', 90)
  assert.deepEqual(out.map((c) => c.cover.cut), [90, 90, undefined, undefined])
  const own = withCut([clip('c', 'r', -200)], 'c', 90)[0].cover
  assert.deepEqual([own.cut, own.y], [90, undefined])
})
