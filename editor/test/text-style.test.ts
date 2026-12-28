// Light weight and letter spacing on text overlays (overlay.ts), and how scripts/review.mjs checks them.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { anchorShift, fontPx, normalizeOverlay, overlayCss, realignedX, sizeOfPx, TEXT_FONTS, type TextOverlay } from '../src/overlay.ts'

const make = (more: Partial<TextOverlay>) => normalizeOverlay({ id: 'a', start: 0, end: 2, text: 'hi', size: 4, ...more })

test('normalizeOverlay keeps light, and clamps or drops tracking', () => {
  assert.equal(make({ weight: 'light' }).weight, 'light')
  // Boldness saves a number (27 Dec 2026).
  assert.deepEqual([make({ weight: 500 }).weight, make({ weight: 5 }).weight, make({ weight: 2000 }).weight, make({ weight: NaN }).weight], [500, 100, 900, 'bold'])
  assert.deepEqual([overlayCss(make({ weight: 200 })).fontWeight, overlayCss(make({ weight: 'regular' })).fontWeight], [200, 450])
  assert.equal(make({ tracking: 0.3 }).tracking, 0.3)
  assert.equal(make({ tracking: 2 }).tracking, 0.5)
  // tighter than usual is allowed since 26 Dec 2026 (titles read as too spaced out), down to -0.05
  assert.equal(make({ tracking: -0.02 }).tracking, -0.02)
  assert.equal(make({ tracking: -0.2 }).tracking, -0.05)
  for (const t of [0, NaN, '0.2' as never, undefined]) assert.ok(!('tracking' in make({ tracking: t })), String(t))
})

test('leading: kept from 0.9 to 1.6, sets the line height, and is left out otherwise', () => {
  assert.equal(make({ leading: 1.04 }).leading, 1.04)
  assert.equal(make({ leading: 3 }).leading, 1.6)
  assert.ok(!('leading' in make({})))
  assert.equal(overlayCss(make({ leading: 1.04 })).lineHeight, 1.04)
  assert.equal(overlayCss(make({})).lineHeight, undefined)
})

test('overlayCss: light is 300, and text without tracking is as before', () => {
  assert.equal(overlayCss(make({ weight: 'light' })).fontWeight, 300)
  const c = overlayCss(make({ preset: 'dark' }))
  assert.equal(c.letterSpacing, undefined)
  assert.equal(c.padding, '0.32em 0.62em')
  assert.equal(overlayCss(make({ preset: 'plain', align: 'right' })).transform, 'translate(-100%, -50%)')
})

test('overlayCss allows for the space tracking leaves after the last letter', () => {
  const at = (preset: TextOverlay['preset'], align: TextOverlay['align']) => overlayCss(make({ preset, align, tracking: 0.3 }))
  assert.equal(at('plain', 'center').letterSpacing, '0.3em')
  assert.equal(at('plain', 'center').paddingLeft, '0.3em')
  assert.equal(at('plain', 'right').transform, 'translate(calc(-100% + 0.3em), -50%)')
  assert.equal(at('plain', 'left').paddingLeft, undefined)
  for (const align of ['left', 'center', 'right'] as const) {
    assert.equal(at('dark', align).padding, '0.32em 0.32em 0.32em 0.62em')
    assert.equal(at('dark', align).paddingLeft, undefined)
  }
})

test('anchorShift: a right-aligned plain box’s anchor sits the trailing space inside it', () => {
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ${b}`)
  near(anchorShift(make({ preset: 'plain', align: 'right', tracking: 0.5 }), 0.4), 0.38)
  near(anchorShift(make({ preset: 'dark', align: 'right', tracking: 0.5 }), 0.4), 0.4)
  near(anchorShift(make({ preset: 'plain', align: 'center', tracking: 0.5 }), 0.4), 0.2)
  near(anchorShift(make({ align: 'left' }), 0.4), 0)
})

test('realignedX keeps spaced words where they are, whichever way they line up', () => {
  const words = 0.3
  const t = (0.5 * 4) / 100
  // Where the words start, from x and the box each alignment draws (plain text).
  const start = (align: TextOverlay['align'], x: number) => (align === 'left' ? x : align === 'right' ? x - words : x - words / 2)
  const boxW = { left: words + t, right: words + t, center: words + 2 * t }
  for (const from of ['left', 'center', 'right'] as const)
    for (const to of ['left', 'center', 'right'] as const) {
      const o = make({ preset: 'plain', align: from, tracking: 0.5, x: 0.5 })
      const x = realignedX(o, to, boxW[from])
      assert.ok(Math.abs(start(to, x) - start(from, 0.5)) < 1e-9, `${from} to ${to}`)
    }
  assert.ok(Math.abs(realignedX(make({ preset: 'dark', align: 'center', tracking: 0.5, x: 0.5 }), 'left', 0.4) - 0.3) < 1e-9)
})

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('review.mjs apply: takes light and tracking 0 to 0.5, refuses anything else', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'text-review-'))
  try {
    fs.mkdirSync(path.join(root, 'scripts'))
    fs.copyFileSync(path.join(REPO, 'scripts/review.mjs'), path.join(root, 'scripts/review.mjs'))
    fs.symlinkSync(path.join(REPO, 'editor'), path.join(root, 'editor'))
    fs.mkdirSync(path.join(root, 'recordings/R'), { recursive: true })
    const video = { file: 'recording.mp4', width: 1920, height: 1080, fps: 30, duration: 10, codec: 'h264', cursorInVideo: true, hasAudio: false }
    fs.writeFileSync(path.join(root, 'recordings/R/events.json'), JSON.stringify({ version: 1, recorder: 'import', source: { kind: 'video', title: 'R', clip: true }, video, events: [] }))
    const proj = { version: 3, status: 'draft', revision: 1, clips: [{ id: 'c1', media: 'R', edit: { trim: { start: 0, end: 10 }, cuts: [], speeds: [], splits: [], zooms: [] } }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, comments: [], markers: [], layers: [] }
    fs.mkdirSync(path.join(root, 'projects/.review'), { recursive: true })
    fs.writeFileSync(path.join(root, 'projects/P.json'), JSON.stringify(proj))
    const run = (cmd: string) => spawnSync(process.execPath, [path.join(root, 'scripts/review.mjs'), cmd, 'P'], { encoding: 'utf8' })
    const apply = (more: object) => {
      const overlays = [{ id: 'a', start: 1, end: 3, text: 'hi', x: 0.5, y: 0.5, ...more }]
      fs.writeFileSync(path.join(root, 'projects/.review/P.json'), JSON.stringify({ ...proj, edit: { ...proj.edit, overlays } }))
      return run('apply')
    }
    for (const bad of [{ weight: 'thin' }, { weight: 50 }, { tracking: -0.1 }, { leading: 0.5 }, { leading: '1' }, { tracking: 0.6 }, { tracking: '0.2' }]) {
      const r = apply(bad)
      assert.notEqual(r.status, 0, JSON.stringify(bad))
      assert.match(r.stderr, new RegExp(`\\.${Object.keys(bad)[0]} must be`))
    }
    // A number is fine: only the other thing wrong here is named.
    assert.doesNotMatch(apply({ weight: 500, leading: 0.5 }).stderr, /\.weight must be/)
    const ok = apply({ weight: 'light', tracking: 0.3 })
    assert.equal(ok.status, 0, ok.stderr)
    const shown = run('show')
    assert.ok(shown.stdout.includes('"weight": "light"') && shown.stdout.includes('"tracking": 0.3'), shown.stderr || shown.stdout.slice(0, 400))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('font: a family name is kept and used first, anything else is dropped, and text without one is as before', () => {
  assert.equal(make({ font: 'Helvetica Neue' }).font, 'Helvetica Neue')
  assert.equal(overlayCss(make({ font: 'Helvetica Neue' })).fontFamily, '"Helvetica Neue", system-ui, sans-serif')
  assert.equal(overlayCss(make({})).fontFamily, undefined)
  for (const f of ['', ' Arial', 'Arial"; color: red', 'url(x)', 'a'.repeat(61), 4 as never, null as never]) assert.ok(!('font' in make({ font: f })), String(f))
})

test('font list: every font offered is a name the spec accepts, and none is listed twice', () => {
  assert.ok(TEXT_FONTS.includes('Helvetica'))
  assert.equal(new Set(TEXT_FONTS).size, TEXT_FONTS.length)
  for (const f of TEXT_FONTS) assert.equal(make({ font: f }).font, f)
})

test('the size reads as a font size on a 1920-wide video, and a typed one comes back the same', () => {
  assert.equal(fontPx(3), 58)
  assert.equal(sizeOfPx(48), 2.5)
  for (let px = 12; px <= 288; px++) assert.equal(fontPx(sizeOfPx(px)), px)
})
