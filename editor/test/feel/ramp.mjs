#!/usr/bin/env node
// Demo Studio "Ramp layout" test: the owner's list from 17 Dec, made measurable, with thresholds taken
// from the Ramp / Jaezen "Glass" recordings (notes not in this repo) and her
// screenshot of iMovie. FROZEN: fix the interface, not the numbers. Run: npm run test:ramp
// Starts its own Vite on a free port, makes two fixture projects (16:9 and 9:16, zz-ramp-*,
// deleted at the end) and blocks writes to real projects. Same line format as feel.mjs.

import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const EDITOR = path.resolve(HERE, '../..')
const ROOT = path.resolve(EDITOR, '..')
const REC = path.join(ROOT, 'recordings')
const PRJ = path.join(ROOT, 'projects')
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-ramp-'
const WIDE = `${PREFIX}wide`
const TALL = `${PREFIX}tall`
const RICH = `${PREFIX}rich`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  sameWidthTol: 1, // timeline and panels line up with the content area (px), for 16:9 and 9:16
  ontopMaxShare: 0.34, ontopMinPx: 20, // an On top block is a third of a clip's height or less (a title label), not a thin sliver
  dragMinPx: 30, // dragging a block 60px moves it at least this far (snapping may eat some)
  edgeRoom: 4, // timeline sits within this many px of the content area's left and right
  videoMaxShare: 0.46, // video no taller than 46% of the window (was 55%)
  gapMax: 243, // from the video's bottom edge to the top of the clips row, px (was 84; 29 Dec, Glass: the tools beside the video are taller than it, and her mockup has 243)
  clipRowMin: 80, clipRowMax: 120, // clip strip height (was 52); iMovie is about 67pt at 1x, ours has to read at a glance
  clipGapMin: 6, // between separate clips (was 12; 29 Dec, Glass: her mockup runs the clips together, 2 apart)
  radiusMin: 12, // timeline corners
  scrollMin: 100, // a wheel over the timeline moves the page by at least this
  lavender: { hue: [225, 290], sat: [0.1, 0.9], light: [0.75, 0.95] }, // "grayish purple": none as a fill
  maxHoverFills: 3, // hover colours across all controls
  maxFills: 14, fillStep: 12, // distinct chrome fills at rest (quantised)
  rowGapMin: 4, // between sidebar project rows
  alignTol: 1, // left/right edges that should line up, px
  findMs: [120, 400], findGrowth: 1.8, findShiftTol: 1,
  clickSound: 'favorite-click',
  scrollTol: 1, // selecting anything must not move the page's scroll (px)
  groupTol: 2, // text and a picture picked together move by the same amount, within this many px
  groupMinPx: 20, // and they must have moved at least this far
  shadowAlpha: 0.15, shadowMinW: 40, // the purple landing shadow: a visible fill, a box not a line
}

// ---- Fixtures -------------------------------------------------------------------------------
const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
const events = (t, w, h, d) => ({ version: 1, createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), recorder: 'import', source: { kind: 'import', title: t, file: t + '.mp4', clip: true }, video: { file: 'recording.mp4', width: w, height: h, fps: 30, duration: d, codec: 'h264', cursorInVideo: true, hasAudio: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] })
function media(name, w, h, d) {
  const dir = path.join(REC, name)
  fs.mkdirSync(dir, { recursive: true })
  ff(['-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=30:duration=${d}`, '-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${d}`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-shortest', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify(events(name, w, h, d), null, 2))
}
const ce = (trim) => ({ trim, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const cov = (l) => ({ enabled: false, height: 13, theme: 'light', label: l, url: 'example.com' })
const look = { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }
const proj = (m) => ({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: m, edit: ce({ start: 0, end: 3 }), fit: 'blur', useTest: false, cover: cov(m) }, { id: 'c2', media: m, edit: ce({ start: 3, end: 6 }), fit: 'blur', useTest: false, cover: cov(m) }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, zoom: { enabled: true, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look, comments: [], markers: [], layers: [] })
function cleanup() {
  for (const d of [REC, PRJ]) {
    if (!fs.existsSync(d)) continue
    for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true })
  }
}
function setup() {
  media(WIDE, 1280, 720, 6)
  media(TALL, 720, 1280, 6)
  media(RICH, 1280, 720, 12)
  fs.mkdirSync(PRJ, { recursive: true })
  fs.writeFileSync(path.join(PRJ, `${WIDE}.json`), JSON.stringify(proj(WIDE)))
  fs.writeFileSync(path.join(PRJ, `${TALL}.json`), JSON.stringify(proj(TALL)))
  // RICH: two 6 s clips with a zoom, a 2x speed section, a text, a sound and a layer on top.
  const rich = proj(RICH)
  rich.clips = [
    { id: 'c1', media: RICH, edit: { ...ce({ start: 0, end: 6 }), zooms: [{ id: 'zm1', t: 2, x: 0.5, y: 0.5, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7 }] }, fit: 'blur', useTest: false, cover: cov(RICH) },
    { id: 'c2', media: RICH, edit: { ...ce({ start: 6, end: 12 }), speeds: [{ id: 'sp1', start: 8, end: 10, rate: 2 }] }, fit: 'blur', useTest: false, cover: cov(RICH) },
  ]
  rich.edit = { overlays: [{ id: 'tx1', start: 1, end: 3, text: 'Title', x: 0.5, y: 0.85, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0.3, fadeOut: 0.3 }, { id: 'tx2', start: 2, end: 5, text: 'After', x: 0.3, y: 0.45, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0.3, fadeOut: 0.3 }, { id: 'tx3', start: 7, end: 9, text: 'Later', x: 0.5, y: 0.85, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0.3, fadeOut: 0.3 }], sounds: [{ id: 'sd1', t: 4, sound: 'builtin/pop', volume: 1 }], music: [], boxes: [] }
  rich.layers = [{ id: 'ly1', media: RICH, start: 2, end: 6, offset: 0, rate: 1, box: { x: 0.55, y: 0.55, w: 0.4, h: 0.4 }, fit: 'fit', radius: 2, shadow: 0.5, opacity: 1, sound: { on: false, volume: 1 }, layout: 'pip-bottom-right', track: 0 }]
  // ...and a clip from another recording: that one keeps its name (Ellie, 28 Dec: no names on clips from the main recording).
  const other = { ...rich, layers: [...rich.layers, { ...rich.layers[0], id: 'ly2', media: WIDE, start: 7, end: 11, offset: 0 }] }
  fs.writeFileSync(path.join(PRJ, `${PREFIX}other.json`), JSON.stringify(other))
  fs.writeFileSync(path.join(PRJ, `${RICH}.json`), JSON.stringify(rich))
  richDoc = JSON.stringify(rich)
}

// ---- Vite -----------------------------------------------------------------------------------
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, 'localhost') })
let vite = null
async function startVite() {
  if (process.env.RAMP_URL) return process.env.RAMP_URL.replace(/\/$/, '')
  let port = Number(process.env.RAMP_PORT) || 5255
  while (port === 5173 || !(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const stopVite = () => { if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } } }

// ---- In-page helpers ------------------------------------------------------------------------
const HELPERS = () => {
  const parse = (c) => { const m = (c || '').match(/^rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
  const hsl = (c) => { const r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (!d) return { h: 0, s: 0, l }; const s = d / (1 - Math.abs(2 * l - 1)); const h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: (h * 60 + 360) % 360, s, l } }
  const SKIP = '.stage, canvas, video, img, svg, .ptl-strip, .ptl-wave, [class*="thumb"]'
  const visible = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false } return true }
  const chrome = () => [...document.querySelectorAll('body *')].filter((e) => !e.closest(SKIP) && visible(e))
  const rect = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom, cx: r.left + r.width / 2 } }
  const byText = (t, root = document) => [...root.querySelectorAll('button, [role="tab"], a, summary')].find((e) => visible(e) && e.textContent.trim().replace(/\s+/g, ' ').startsWith(t))
  window.__r = { parse, hsl, visible, chrome, rect, byText, SKIP }
}

// ---- Runner ---------------------------------------------------------------------------------
const results = []
let richDoc = ''
// Earlier checks drag blocks around and the editor saves that to the fixture, so the checks that read
// where things are on the video start from the project as it was made.
const resetRich = () => fs.writeFileSync(path.join(PRJ, `${RICH}.json`), richDoc)
let browser, ctx, page, BASE, CURRENT = WIDE
const report = (id, name, ok, measured, target) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }
const ev = (fn, a) => page.evaluate(fn, a)
async function open(name, { fresh = false } = {}) {
  CURRENT = name
  await page.goto(BASE)
  // fresh: forget the video size an earlier check left behind (the browser remembers it), so the
  // picture and text are where a first-time visitor sees them.
  if (fresh) { await page.evaluate(() => localStorage.removeItem('demo-studio:viewer-height')); await page.reload() }
  await page.waitForSelector('.ptl', { timeout: 20000 })
  await sleep(1500)
}
function pixel(buf, x, y) {
  const f = path.join(os.tmpdir(), `ramp-${process.pid}.png`)
  fs.writeFileSync(f, buf)
  const out = execFileSync('ffmpeg', ['-v', 'error', '-i', f, '-vf', `crop=1:1:${Math.round(x)}:${Math.round(y)}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
  fs.rmSync(f, { force: true })
  return [out[0], out[1], out[2]]
}
// Puts the playhead at t seconds of the finished video by clicking the clips row (both 6 s clips side by side).
async function seek(t) {
  const r = await ev(() => { const cs = [...document.querySelectorAll('.ptl-clip')].map((e) => window.__r.rect(e)); return cs })
  const total = 12
  const x0 = r[0].x, x1 = r[r.length - 1].r
  await page.mouse.click(x0 + ((x1 - x0) * t) / total, r[0].y + r[0].h / 2)
  await sleep(500)
}
const luma = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255

const checks = [
  // 29 Dec (Glass, the owner's pick): the Add tools sit beside the timeline, so it runs from them to the window's edge, 16 in from both.
  ['Timeline stretches edge to edge (16:9)', `timeline runs from the Add tools to the window's edge (±${T.edgeRoom}px)`, async () => {
    await open(WIDE)
    const r = await ev(() => ({ row: { x: window.__r.rect(document.querySelector('.g-add')).r + 16, r: innerWidth - 16 }, t: window.__r.rect(document.querySelector('.timeline.ptl')), s: window.__r.rect(document.querySelector('.stage-wrap')) }))
    return [Math.abs(r.t.x - r.row.x) <= T.edgeRoom && Math.abs(r.t.r - r.row.r) <= T.edgeRoom && r.t.w > r.s.w * 1.4, `timeline ${r.t.x.toFixed(0)}–${r.t.r.toFixed(0)} (${r.t.w.toFixed(0)}px) vs content area ${r.row.x.toFixed(0)}–${r.row.r.toFixed(0)}; video ${r.s.w.toFixed(0)}px`]
  }],
  ['Timeline stretches edge to edge (9:16)', `same for a tall video (±${T.edgeRoom}px)`, async () => {
    await open(TALL)
    const r = await ev(() => ({ row: { x: window.__r.rect(document.querySelector('.g-add')).r + 16, r: innerWidth - 16 }, t: window.__r.rect(document.querySelector('.timeline.ptl')), s: window.__r.rect(document.querySelector('.stage-wrap')) }))
    await open(WIDE)
    return [Math.abs(r.t.x - r.row.x) <= T.edgeRoom && Math.abs(r.t.r - r.row.r) <= T.edgeRoom && r.t.w > r.s.w * 1.4, `timeline ${r.t.x.toFixed(0)}–${r.t.r.toFixed(0)} (${r.t.w.toFixed(0)}px) vs content area ${r.row.x.toFixed(0)}–${r.row.r.toFixed(0)}; video ${r.s.w.toFixed(0)}px`]
  }],
  ['Video a little smaller', `16:9 video ≤${T.videoMaxShare * 100}% of window height`, async () => {
    const r = await ev(() => ({ h: window.__r.rect(document.querySelector('.stage-wrap')).h, vh: innerHeight }))
    return [r.h <= r.vh * T.videoMaxShare + 0.5, `${r.h.toFixed(0)}px of ${r.vh}px = ${((r.h / r.vh) * 100).toFixed(0)}%`]
  }],
  ['Little space between video and clips', `video bottom → clips row ≤${T.gapMax}px`, async () => {
    const r = await ev(() => ({ s: window.__r.rect(document.querySelector('.stage-wrap')), c: window.__r.rect(document.querySelector('.ptl-clips')) }))
    return [r.c.y - r.s.b <= T.gapMax, `${(r.c.y - r.s.b).toFixed(0)}px`]
  }],
  // 29 Dec (Glass): the Add tools are beside the timeline, which is where they add things; everything else is beside the video.
  ['Controls beside the video', 'every Style, Sound, Cut and Clean up tool is left or right of the video; every Add tool is beside the timeline', async () => {
    const r = await ev(() => { const { rect } = window.__r, s = rect(document.querySelector('.stage-wrap')), tl = rect(document.querySelector('.timeline.ptl')), foot = rect(document.querySelector('.g-add')).y; return [...document.querySelectorAll('[data-tool]')].filter((e) => e.closest('.g-group')).map((e) => { const q = rect(e), add = !!e.closest('.g-group[aria-label="Add"]'); return { t: e.dataset.tool, add, ok: add ? q.r <= tl.x + 1 && q.y >= foot : (q.r <= s.x + 1 || q.x >= s.r - 1) && q.y >= s.y - 8 && q.b <= foot + 1 } }) })
    const bad = r.filter((x) => !x.ok).map((x) => x.t)
    return [r.length >= 30 && !bad.length, bad.length ? `out of place: ${bad.join(', ')}` : `${r.filter((x) => !x.add).length} beside the video, ${r.filter((x) => x.add).length} beside the timeline`]
  }],
  ['Page scrolls, no inner scroller', `wheel over the timeline moves the page ≥${T.scrollMin}px; timeline is in no scroll box`, async () => {
    const r0 = await ev(() => { const m = document.querySelector('main'); const sc = (e) => e.scrollTop + (e === document.documentElement ? 0 : 0); const t = document.querySelector('.timeline.ptl'); const inner = []; for (let e = t.parentElement; e && e !== document.body; e = e.parentElement) { const cs = getComputedStyle(e); if (/(auto|scroll)/.test(cs.overflowY) && e.scrollHeight > e.clientHeight + 1 && e.tagName !== 'MAIN') inner.push(e.className || e.tagName) } return { y: window.scrollY + m.scrollTop, inner, room: Math.max(document.documentElement.scrollHeight - innerHeight, m.scrollHeight - m.clientHeight) } })
    const t = await ev(() => window.__r.rect(document.querySelector('.timeline.ptl')))
    await page.mouse.move(t.x + 200, t.y + 120)
    await page.mouse.wheel(0, 400)
    await sleep(400)
    const y1 = await ev(() => window.scrollY + document.querySelector('main').scrollTop)
    // 20 Dec (the owner): nothing sits below the timeline any more (Audio and Auto zoom moved into the
    // column), so with no room to scroll the page must simply not need to; the timeline is still in no scroll box.
    return [(r0.room <= 1 || y1 - r0.y >= T.scrollMin) && !r0.inner.length, `moved ${(y1 - r0.y).toFixed(0)}px (room ${r0.room}px); inner scrollers: ${r0.inner.join(', ') || 'none'}`]
  }],
  ['No scrollbars anywhere', 'every scrolling box hides its bar (scrollbar-width: none or ::-webkit-scrollbar 0)', async () => {
    const r = await ev(() => { const bad = []; for (const e of [document.documentElement, document.body, ...document.querySelectorAll('*')]) { const cs = getComputedStyle(e); if (!/(auto|scroll|overlay)/.test(cs.overflowY + cs.overflowX)) continue; if (e.scrollHeight <= e.clientHeight + 1 && e.scrollWidth <= e.clientWidth + 1) continue; const wk = getComputedStyle(e, '::-webkit-scrollbar'); const hidden = cs.scrollbarWidth === 'none' || wk.display === 'none' || parseFloat(wk.width) === 0; if (!hidden) bad.push(e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '')) } return bad })
    return [!r.length, r.length ? `visible: ${[...new Set(r)].slice(0, 5).join(', ')}` : 'none visible']
  }],
  // 20 Dec 2026, the owner: the light timeline "doesn't need the gray box … just stretch the whole
  // way". With no box (no fill, no outline) there are no corners to keep; nothing on it may be
  // sticky either way. The dark timeline keeps its box and this whole check.
  ['Timeline keeps its rounded corners', `radius ≥${T.radiusMin}px on all four corners (when it has a box), nothing sticky on it, corners cut at any scroll`, async () => {
    const bare = await ev(() => { const cs = getComputedStyle(document.querySelector('.timeline.ptl')); return cs.backgroundColor === 'rgba(0, 0, 0, 0)' && cs.boxShadow === 'none' })
    if (bare) {
      const sticky = await ev(() => { const t = document.querySelector('.timeline.ptl'); return [t, ...t.querySelectorAll('*')].filter((e) => getComputedStyle(e).position === 'sticky').length })
      return [sticky === 0, `no box round the light timeline (by request); sticky ${sticky}`]
    }
    const m = await ev((min) => { const t = document.querySelector('.timeline.ptl'); const cs = getComputedStyle(t); const rs = ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map((c) => parseFloat(cs[`border${c}Radius`])); const sticky = [t, ...t.querySelectorAll('*')].filter((e) => getComputedStyle(e).position === 'sticky').length; return { rs, sticky } }, T.radiusMin)
    const samples = []
    for (const target of [0, 160]) {
      await ev(() => { document.querySelector('main').scrollTop = 0; window.scrollTo(0, 0) })
      await sleep(150)
      const top = await ev(() => window.__r.rect(document.querySelector('.timeline.ptl')).y)
      const want = Math.max(0, top - (target || 400))
      await ev((y) => { document.querySelector('main').scrollTop = y; window.scrollTo(0, y) }, want)
      await sleep(300)
      const q = await ev(() => window.__r.rect(document.querySelector('.timeline.ptl')))
      const shot = await page.screenshot()
      const dpr = 2
      const corner = pixel(shot, (q.x + 1) * dpr, (q.y + 1) * dpr)
      const inside = pixel(shot, (q.x + 16) * dpr, (q.y + 16) * dpr)
      samples.push({ y: Math.round(q.y), corner: luma(corner), inside: luma(inside) })
    }
    const cut = samples.every((s) => s.corner - s.inside > 0.25)
    const ok = m.rs.every((r) => r >= T.radiusMin) && m.sticky === 0 && cut
    return [ok, `radii ${m.rs.join('/')}; sticky ${m.sticky}; corner vs inside luma ${samples.map((s) => `${s.corner.toFixed(2)}/${s.inside.toFixed(2)}@y${s.y}`).join(' ')}`]
  }],
  ['Taller clip row', `${T.clipRowMin}–${T.clipRowMax}px`, async () => {
    const h = await ev(() => window.__r.rect(document.querySelector('.ptl-clips')).h)
    return [h >= T.clipRowMin && h <= T.clipRowMax, `${h.toFixed(0)}px`]
  }],
  ['Clips visibly divided', `gap between separate clips ≥${T.clipGapMin}px`, async () => {
    const g = await ev(() => { const ts = [...document.querySelectorAll('.ptl-clip')].map((e) => window.__r.rect(e)).filter((r) => r.w > 0).sort((a, b) => a.x - b.x); let m = Infinity; for (let i = 1; i < ts.length; i++) m = Math.min(m, ts[i].x - ts[i - 1].r); return { m, n: ts.length } })
    return [g.n >= 2 && g.m >= T.clipGapMin, `${g.m.toFixed(1)}px between ${g.n} clips`]
  }],
  // 29 Dec (Glass, the owner: "i dont want the sections completely separated"): was a grey page with white panels. Now one sheet.
  ['One sheet of glass', 'the columns, the Add tools, the play row and the timeline have no fill, outline or shadow of their own', async () => {
    const r = await ev(() => ['.side-col.left', '.side-col.right', '.g-add', '.g-time', '.transport', '.timeline.ptl', '.g-group'].flatMap((q) => [...document.querySelectorAll(q)].map((e) => { const cs = getComputedStyle(e), c = window.__r.parse(cs.backgroundColor); return { q, ok: (!c || c.a === 0) && cs.boxShadow === 'none' && ['Top', 'Right', 'Bottom', 'Left'].every((s) => parseFloat(cs[`border${s}Width`]) === 0) } })))
    const bad = [...new Set(r.filter((x) => !x.ok).map((x) => x.q))]
    return [r.length >= 11 && !bad.length, bad.length ? `boxed: ${bad.join(', ')}` : `${r.length} areas, none boxed`]
  }],
  ['No grayish-purple fills', 'no light lavender background on any visible element', async () => {
    const r = await ev((L) => { const bad = []; for (const e of window.__r.chrome()) { const c = window.__r.parse(getComputedStyle(e).backgroundColor); if (!c || c.a < 0.4) continue; const h = window.__r.hsl(c); if (h.h >= L.hue[0] && h.h <= L.hue[1] && h.s >= L.sat[0] && h.s <= L.sat[1] && h.l >= L.light[0] && h.l <= L.light[1]) bad.push(`${e.tagName.toLowerCase()}.${String(e.className).split(' ')[0]} rgb(${c.r},${c.g},${c.b})`) } return bad }, T.lavender)
    return [!r.length, r.length ? `${r.length}: ${[...new Set(r)].slice(0, 4).join(', ')}` : 'none']
  }],
  ['Small, consistent colour set', `≤${T.maxFills} distinct fills at rest (step ${T.fillStep})`, async () => {
    const r = await ev((T) => { const set = {}; for (const e of window.__r.chrome()) { const c = window.__r.parse(getComputedStyle(e).backgroundColor); if (!c || c.a < 0.5) continue; const k = [c.r, c.g, c.b].map((v) => Math.round(v / T.fillStep) * T.fillStep).join(','); set[k] = (set[k] || 0) + 1 } return set }, T)
    const n = Object.keys(r).length
    return [n <= T.maxFills, `${n} fills: ${Object.entries(r).sort((a, b) => b[1] - a[1]).map(([k, c]) => `${k}×${c}`).join(' ')}`]
  }],
  ['Hover colours', `controls share ≤${T.maxHoverFills} hover fills, all neutral greys`, async () => {
    const els = await page.$$('aside button, aside a, aside summary, main button')
    const fills = {}; let n = 0; const odd = []
    for (const h of els) {
      if (n >= 30) break
      if (!(await h.isVisible())) continue
      const box = await h.boundingBox(); if (!box || box.width < 8) continue
      await page.mouse.move(2, 2); await sleep(120)
      const before = await h.evaluate((e) => getComputedStyle(e).backgroundColor)
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await sleep(380)
      const after = await h.evaluate((e) => ({ c: getComputedStyle(e).backgroundColor, cls: String(e.className).split(' ')[0] || e.tagName.toLowerCase(), prim: /(primary|import-btn|export)/i.test(String(e.className)) }))
      n++
      if (after.c === before || after.prim) continue
      const m = after.c.match(/\d+(\.\d+)?/g).map(Number)
      if (m.length > 3 && m[3] < 0.05) continue
      const key = `${Math.round(m[0] / 6) * 6},${Math.round(m[1] / 6) * 6},${Math.round(m[2] / 6) * 6}`
      fills[key] = (fills[key] || 0) + 1
      const mx = Math.max(m[0], m[1], m[2]), mn = Math.min(m[0], m[1], m[2])
      if (mx - mn > 14) odd.push(`${after.cls} rgb(${m[0]},${m[1]},${m[2]})`)
    }
    const k = Object.keys(fills).length
    return [k <= T.maxHoverFills && !odd.length, `${n} hovered, ${k} hover fills (${Object.keys(fills).join(' | ')}); coloured: ${odd.slice(0, 3).join(', ') || 'none'}`]
  }],
  ['Project rows spaced, not touching', `≥${T.rowGapMin}px between rows; selected fill neutral`, async () => {
    const r = await ev(() => { const rows = [...document.querySelectorAll('aside li > button, aside li > .pick, aside li .pick')].filter((e) => window.__r.visible(e)).map((e) => window.__r.rect(e)); rows.sort((a, b) => a.y - b.y); let g = Infinity; for (let i = 1; i < rows.length; i++) g = Math.min(g, rows[i].y - rows[i - 1].b); const sel = document.querySelector('aside li.on, aside li .on, aside .selected, aside [aria-current="true"]'); const c = sel && window.__r.parse(getComputedStyle(sel).backgroundColor); return { n: rows.length, g, c } })
    const neutral = !r.c || Math.max(r.c.r, r.c.g, r.c.b) - Math.min(r.c.r, r.c.g, r.c.b) <= 8
    return [r.n >= 1 && (r.n < 2 || r.g >= T.rowGapMin) && neutral, `${r.n} rows, smallest gap ${Number.isFinite(r.g) ? r.g.toFixed(1) + 'px' : 'n/a (one row)'}; selected fill ${r.c ? `rgb(${r.c.r},${r.c.g},${r.c.b})` : 'n/a'}`]
  }],
  // 29 Dec (Glass): there is no Projects heading or How it works here now; a picked row's fill runs 8 past the edge, its picture doesn't.
  ['Alignment: sidebar edges', `Projects, Import, folder arrows and the pictures share the left edge, New folder and the counts the right (±${T.alignTol}px)`, async () => {
    const r = await ev(() => { const { rect, visible } = window.__r; const all = (q) => [...document.querySelectorAll(`aside.projects ${q}`)].filter(visible).map(rect); const btns = all('button').filter((b) => b.y < 90); const l = [...btns.filter((b) => b.x < 60), ...all('.pick img, .pick canvas, .pick .thumb, .pick .pick-thumb')]; const rr = [btns.sort((a, b) => b.r - a.r)[0], ...all('.folder-n, .folder-count')]; return { l: l.map((q) => q.x), r: rr.map((q) => q.r) } })
    const sp = (v) => Math.max(...v) - Math.min(...v)
    return [r.l.length >= 3 && r.r.length >= 2 && sp(r.l) <= T.alignTol && sp(r.r) <= T.alignTol, `left ${[...new Set(r.l.map((v) => v.toFixed(1)))].join(' / ')} over ${r.l.length}; right ${[...new Set(r.r.map((v) => v.toFixed(1)))].join(' / ')} over ${r.r.length}`]
  }],
  ['Alignment: editor column', `timeline and panels share both edges (±${T.alignTol}px); the video sits right, next to the icon column (20 Dec, the owner: was centred); side columns start level with the video`, async () => {
    const r = await ev(() => { const q = (e) => window.__r.rect(e); const panels = [...document.querySelectorAll('section.panel, details.panel')].filter((e) => !e.closest('.side-col, .glass-panel')).map(q); /* 20 Dec (the owner): Audio and Auto zoom moved into the left column, which has its own edges (ramp 25) */ const l = document.querySelector('.side-col.left > *'), rr = document.querySelector('.side-col.right > *'); return { s: q(document.querySelector('.stage-wrap')), t: q(document.querySelector('.timeline.ptl')), panels, lt: l && q(l).y, rt: rr && q(rr).y, rc: document.querySelector('.side-col.right') && q(document.querySelector('.side-col.right')).x } })
    const xs = [r.t.x, ...r.panels.map((p) => p.x)], rs = [r.t.r, ...r.panels.map((p) => p.r)]
    const spread = Math.max(...xs) - Math.min(...xs), rspread = Math.max(...rs) - Math.min(...rs)
    const dCentre = Math.abs((r.rc ?? r.t.r) - r.s.r) > 16 || (r.rc ?? r.t.r) < r.s.r ? 99 : 0
    const dTop = Math.max(Math.abs((r.lt ?? r.s.y) - r.s.y), Math.abs((r.rt ?? r.s.y) - r.s.y))
    return [spread <= T.alignTol && rspread <= T.alignTol && dCentre <= T.alignTol && dTop <= 4, `left spread ${spread.toFixed(1)}px, right spread ${rspread.toFixed(1)}px over ${xs.length} boxes; video right edge ${r.s.r.toFixed(1)} vs icon column ${(r.rc ?? r.t.r).toFixed(1)}; side columns start ${dTop.toFixed(1)}px from the video's top`]
  }],
  ['Find sounds opens in place', `search grows out of the button in ${T.findMs[0]}–${T.findMs[1]}ms, ≥${T.findGrowth}× wider, anchored, nothing below moves`, async () => {
    await open(WIDE)
    // 29 Dec (Glass): Find sounds is in My sounds, under Sound.
    await page.evaluate(() => document.querySelector('[data-tool="sounds"]')?.click()); await sleep(300)
    const btn = await page.evaluateHandle(() => [...document.querySelectorAll('button')].find((b) => /^Find sounds/.test(b.textContent.trim())))
    const ok0 = await btn.evaluate((b) => !!b)
    if (!ok0) return [false, 'no Find sounds button']
    await btn.evaluate((b) => b.scrollIntoView({ block: 'center' })); await sleep(300)
    const before = await btn.evaluate((b) => { const r = b.getBoundingClientRect(); const row = b.closest('.audio-row, .audio-sec, section'); const next = row && row.nextElementSibling; return { w: r.width, x: r.left, rr: r.right, nextY: next ? next.getBoundingClientRect().top : null } })
    const sampler = page.evaluate(() => new Promise((res) => { const rows = []; const t0 = performance.now(); const tick = () => { const f = document.querySelector('.audio-search'); if (f) { const r = f.getBoundingClientRect(); rows.push({ t: performance.now() - t0, w: r.width, x: r.left, r: r.right, op: parseFloat(getComputedStyle(f).opacity) }) } if (performance.now() - t0 < 900) requestAnimationFrame(tick); else res(rows) }; requestAnimationFrame(tick) }))
    await sleep(50)
    await btn.click()
    const rows = await sampler
    if (!rows.length) return [false, 'search box never appeared']
    const last = rows[rows.length - 1]
    const first = rows[0]
    const settle = rows.find((q) => Math.abs(q.w - last.w) <= 1)
    const ms = settle.t - first.t
    const mono = rows.every((q, i) => i === 0 || q.w >= rows[i - 1].w - 1)
    const growth = last.w / Math.max(before.w, 1)
    const startsNear = first.w <= before.w * 1.5 + 8
    const anchored = Math.abs(last.r - before.rr) <= 2 || Math.abs(last.x - before.x) <= 2
    const shift = await page.evaluate((y) => { const f = document.querySelector('.audio-search'); const row = f.closest('.audio-row, .audio-sec, section'); const next = row && row.nextElementSibling; return next && y != null ? Math.abs(next.getBoundingClientRect().top - y) : 0 }, before.nextY)
    await page.keyboard.press('Escape').catch(() => {})
    return [ms >= T.findMs[0] && ms <= T.findMs[1] && mono && growth >= T.findGrowth && startsNear && anchored && shift <= T.findShiftTol, `starts ${first.w.toFixed(0)}px (button ${before.w.toFixed(0)}px) → ${last.w.toFixed(0)}px in ${ms.toFixed(0)}ms, ${growth.toFixed(1)}×, monotonic ${mono}, anchored ${anchored}, shift below ${shift.toFixed(1)}px`]
  }],
  ['Favorite click is a preloaded click sound', `/sounds/${T.clickSound}.wav served, <1 s, offered in the sound list`, async () => {
    const res = await fetch(`${BASE}/sounds/${T.clickSound}.wav`)
    const buf = Buffer.from(await res.arrayBuffer())
    const f = path.join(os.tmpdir(), `ramp-click-${process.pid}.wav`)
    fs.writeFileSync(f, buf)
    let dur = -1
    try { dur = parseFloat(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString()) } catch { /* not audio */ }
    fs.rmSync(f, { force: true })
    const src = fs.readFileSync(path.join(EDITOR, 'src/audio.ts'), 'utf8')
    const listed = new RegExp(`id: 'builtin/${T.clickSound}'`).test(src)
    return [res.ok && /audio|wav|octet/.test(res.headers.get('content-type') || '') && dur > 0 && dur < 1 && listed, `HTTP ${res.status} ${res.headers.get('content-type')}, ${dur.toFixed(2)}s, listed in audio.ts: ${listed}`]
  }],
  ['Alignment: left column', 'every tool in Style and Sound shares one left edge for its box and one for its name (±1px)', async () => {
    await open(WIDE)
    const r = await ev(() => {
      const col = document.querySelector('.side-col.left')
      const boxes = [...col.querySelectorAll('.g-tool')]
      const textLeft = (el) => { const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.textContent.trim()) { const g = document.createRange(); g.selectNodeContents(n); return g.getBoundingClientRect().left } } return null }
      return boxes.map((b) => ({ t: b.textContent.trim().slice(0, 12), box: b.getBoundingClientRect().left, text: textLeft(b.querySelector('.g-label')) }))
    })
    const spread = (a) => Math.max(...a) - Math.min(...a)
    const sb = spread(r.map((x) => x.box)); const st = spread(r.map((x) => x.text).filter((x) => x != null))
    // 21 Dec (the owner): the project name no longer sits above Edit/Style beside the video, so 8 items, not 9.
    return [r.length >= 8 && sb <= T.alignTol && st <= T.alignTol, `${r.length} items; box left spread ${sb.toFixed(1)}px, text left spread ${st.toFixed(1)}px`]
  }],
  ['Alignment: right column', 'every tool row in the right column shares one right edge, and so does each row of buttons (±1px)', async () => {
    await open(WIDE)
    const r = await ev(() => [...document.querySelectorAll('.side-col.right .g-tool')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => b.getBoundingClientRect().right))
    const ends = await ev(() => ['.g-three button:last-child', '.export-btn'].map((q) => document.querySelector(q).getBoundingClientRect().right))
    const sp = Math.max(Math.max(...r) - Math.min(...r), Math.abs(ends[0] - ends[1]))
    return [r.length >= 4 && sp <= T.alignTol, `${r.length} controls; right-edge spread ${sp.toFixed(1)}px`]
  }],
  ['Tall video keeps the clips on screen', 'a 9:16 project: the clips row is fully visible at load (bottom ≤ window height) and the video ≤ 70% of window height', async () => {
    await open(TALL)
    const r = await ev(() => ({ vh: innerHeight, s: window.__r.rect(document.querySelector('.stage-wrap')), c: window.__r.rect(document.querySelector('.ptl-clips')) }))
    return [r.c.b <= r.vh && r.s.h <= r.vh * 0.7 + 0.5, `video ${r.s.h.toFixed(0)}px tall (${((r.s.h / r.vh) * 100).toFixed(0)}% of ${r.vh}px), clips row ${r.c.y.toFixed(0)}–${r.c.b.toFixed(0)}px`]
  }],

  ['Scaling the video leaves the timeline alone', 'making the video smaller (divider, 3 steps; it opens as big as it fits) changes the video by ≥20px; the timeline keeps its edges (±1px)', async () => {
    await open(WIDE)
    const a = await ev(() => ({ s: window.__r.rect(document.querySelector('.stage-wrap')), t: window.__r.rect(document.querySelector('.timeline.ptl')) }))
    await page.focus('.view-divider')
    for (let i = 0; i < 3; i++) { await page.keyboard.press('ArrowUp'); await sleep(80) }
    await sleep(500)
    const b = await ev(() => ({ s: window.__r.rect(document.querySelector('.stage-wrap')), t: window.__r.rect(document.querySelector('.timeline.ptl')) }))
    const dv = Math.abs(b.s.w - a.s.w)
    return [dv >= 20 && Math.abs(b.t.x - a.t.x) <= 1 && Math.abs(b.t.w - a.t.w) <= 1, `video ${a.s.w.toFixed(0)}→${b.s.w.toFixed(0)}px; timeline ${a.t.x.toFixed(0)}/${a.t.w.toFixed(0)} → ${b.t.x.toFixed(0)}/${b.t.w.toFixed(0)}`]
  }],
  ['Zooming the timeline keeps it full width', 'after 3 steps of zoom in (clips ≥1.5× wider) the timeline keeps its edges (±1px) and the page does not scroll sideways', async () => {
    await open(RICH)
    const a = await ev(() => window.__r.rect(document.querySelector('.timeline.ptl')))
    await page.mouse.click(a.x + a.w / 2, a.y + 14)
    const clip0 = await ev(() => window.__r.rect(document.querySelector('.ptl-clip')).w)
    if (!process.env.RAMP_SKIPZOOM) for (let i = 0; i < 3; i++) { await page.keyboard.press('Equal'); await sleep(120) }
    await sleep(400)
    const b = await ev(() => ({ t: window.__r.rect(document.querySelector('.timeline.ptl')), over: Math.max(document.documentElement.scrollWidth - innerWidth, document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth) }))
    const grew = clip0 && (await ev(() => window.__r.rect(document.querySelector('.ptl-clip')).w)) / clip0 >= 1.5
    return [!!grew && Math.abs(b.t.x - a.x) <= 1 && Math.abs(b.t.w - a.w) <= 1 && b.over <= 1, `first clip ${clip0.toFixed(0)}px → ${(await ev(() => window.__r.rect(document.querySelector('.ptl-clip')).w)).toFixed(0)}px (needs ≥1.5×); timeline ${a.x.toFixed(0)}/${a.w.toFixed(0)} → ${b.t.x.toFixed(0)}/${b.t.w.toFixed(0)}px; sideways overflow ${b.over}px`]
  }],
  ['Layer lane is short, like a title label', `a layer's block is ${T.ontopMinPx}px up to ${T.ontopMaxShare * 100}% of the clip row's height; one from the main row's recording shows its frames and no name, one from another recording carries its name inside`, async () => {
    await open(`${PREFIX}other`)
    const r = await ev(() => ({ l: window.__r.rect(document.querySelector('.tl-block.layer')), c: window.__r.rect(document.querySelector('.ptl-clips')) }))
    if (!r.l) return [false, 'no layer block']
    const look = (id) => ev((id) => { const b = document.querySelector(`.tl-block.layer[data-id="${id}"]`); if (!b) return null; const n = b.querySelector('.ptl-name'), z = b.getBoundingClientRect(), q = n?.getBoundingClientRect(); return { frames: [...b.querySelectorAll('.ptl-frame')].filter((f) => f.style.backgroundImage).length, title: b.title.length, text: n?.textContent.trim() ?? '', fits: !!q && q.top >= z.top - 0.5 && q.bottom <= z.bottom + 0.5 && q.left >= z.left - 0.5 && q.right <= z.right + 0.5 } }, id)
    let same = await look('ly1')
    for (let i = 0; i < 20 && same && !same.frames; i++) { await sleep(250); same = await look('ly1') }
    const other = await look('ly2')
    const named = !!same && !same.text && same.frames > 0 && same.title > 0 && !!other && other.text.length > 0 && other.fits
    return [r.l.h >= T.ontopMinPx && r.l.h <= r.c.h * T.ontopMaxShare && named, `layer block ${r.l.h.toFixed(0)}px, clip row ${r.c.h.toFixed(0)}px (${((r.l.h / r.c.h) * 100).toFixed(0)}%); same recording: ${JSON.stringify(same)}; other recording: ${JSON.stringify(other)}`]
  }],
  // 29 Dec (Glass): text starts above the clips, so it's the one dragged; names and grips show when you point at them.
  ['Lane rows drag to reorder', 'dragging the Text label below the Speed row swaps their order, and the label shows a grip under the pointer', async () => {
    await open(RICH)
    await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' }))
    await sleep(300)
    const lab = (n) => page.evaluate((n) => { const e = [...document.querySelectorAll('.tl-lanename')].find((x) => x.textContent.trim().startsWith(n)); if (!e) return null; const r = e.getBoundingClientRect(); const g = e.querySelector('.row-grip'); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2, grip: g ? parseFloat(getComputedStyle(g).opacity) * (getComputedStyle(g).display === 'none' ? 0 : 1) : 0 } }, n)
    const sp = await lab('Speed'), tx = await lab('Text')
    if (!sp || !tx) return [false, 'no Speed/Text label']
    await page.mouse.move(tx.cx, tx.cy); await sleep(300)
    const grip = (await lab('Text')).grip
    await page.mouse.down()
    const dy = sp.cy - tx.cy + 22
    for (let i = 1; i <= 10; i++) { await page.mouse.move(tx.cx, tx.cy + (dy * i) / 10); await sleep(25) }
    await page.mouse.up()
    await sleep(600)
    const after = { sp: await lab('Speed'), tx: await lab('Text') }
    return [tx.cy < sp.cy && after.tx.cy > after.sp.cy && grip >= 0.3, `Text was above Speed (${tx.cy.toFixed(0)} < ${sp.cy.toFixed(0)}); now Speed ${after.sp.cy.toFixed(0)} / Text ${after.tx.cy.toFixed(0)}; grip opacity under the pointer ${grip.toFixed(2)}`]
  }],
  ['Lane blocks drag', `zoom, speed, text, sound and layer blocks each move ≥${T.dragMinPx}px when dragged 60px right`, async () => {
    const kinds = [['Zoom', '.tl-block.zoom'], ['Speed', '.tl-block.speed'], ['Text', '.tl-block.text:not(.tl-mask)'], ['Sound', '.tl-block.cue'], ['Layer', '.tl-block.layer']]
    const out = []
    for (const [name, sel] of kinds) {
      await open(RICH)
      await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' }))
      await sleep(300)
      const r = await ev((q) => { const e = document.querySelector(q); return e ? window.__r.rect(e) : null }, sel)
      if (!r) { out.push(`${name}: none`); continue }
      const y = r.y + r.h / 2, x = r.x + Math.min(r.w / 2, 20) + (r.w > 40 ? 0 : 0)
      await page.mouse.move(x, y)
      await page.mouse.down()
      for (let i = 1; i <= 8; i++) { await page.mouse.move(x + (60 * i) / 8, y); await sleep(25) }
      await page.mouse.up()
      await sleep(500)
      const r2 = await ev((q) => { const e = document.querySelector(q); return e ? window.__r.rect(e) : null }, sel)
      out.push(`${name} ${r2 ? (r2.x - r.x).toFixed(0) : '?'}px`)
    }
    const moved = out.map((o) => parseFloat(o.split(' ').pop()))
    return [moved.length === 5 && moved.every((m) => m >= T.dragMinPx), out.join(', ')]
  }],
  // 29 Dec (Glass, the owner's pick): this asked for the Edit / Style switch to look like a switch. There is no switch any more.
  ['Every tool is out at once', 'no Edit / Style switch; Style, Sound, Cut, Clean up and Add all show, each under its heading', async () => {
    await open(WIDE)
    const r = await ev(() => ({ tabs: document.querySelectorAll('.mode-tabs').length, groups: [...document.querySelectorAll('.g-group')].filter((g) => window.__r.visible(g)).map((g) => `${g.querySelector('h2').textContent} ${[...g.querySelectorAll('.g-tool')].filter((b) => window.__r.visible(b)).length}`) }))
    return [!r.tabs && r.groups.length === 5, r.groups.join(', ')]
  }],
  ['Selecting never moves the viewport', `selecting text or a picture on the video, or a block on the timeline, leaves the page scroll where it was (±${T.scrollTol}px) after the pop-up has opened`, async () => {
    resetRich()
    await open(RICH, { fresh: true })
    await seek(2.5)
    const scrollers = () => ev(() => ({ main: document.querySelector('main').scrollTop, win: window.scrollY, popup: !!document.querySelector('.ptl-pop, .pop, [class*="popover"]') }))
    // 1: the page is scrolled a little, then text and a picture are picked on the video.
    await ev(() => { document.querySelector('main').scrollTop = 40 })
    await sleep(300)
    const a = await scrollers()
    const tx = await ev(() => { const e = document.querySelector('.ov[data-id="tx2"]'); return e ? window.__r.rect(e) : null })
    if (!tx) return [false, 'After text is not on the video at 2.5 s']
    await page.mouse.click(tx.cx, tx.y + tx.h / 2)
    await sleep(900)
    const b = await scrollers()
    const ly = await ev(() => { const e = document.querySelector('.layer-card[data-id="ly1"]'); return e ? window.__r.rect(e) : null })
    await page.mouse.click(ly.cx, ly.y + ly.h / 2)
    await sleep(900)
    const c = await scrollers()
    // 2: scrolled down to the lanes, a text block and a zoom block are clicked.
    await ev(() => { const m = document.querySelector('main'); m.scrollTop = m.scrollHeight })
    await sleep(400)
    const d = await scrollers()
    const blk = async (q) => { const r = await ev((q) => { const e = document.querySelector(q); return e ? window.__r.rect(e) : null }, q); if (r) { await page.mouse.click(r.x + Math.min(r.w / 2, 20), r.y + r.h / 2); await sleep(900) } return !!r }
    const hadText = await blk('.tl-block.text:not(.tl-mask)')
    const e1 = await scrollers()
    const hadZoom = await blk('.tl-block.zoom')
    const e2 = await scrollers()
    const dx = [Math.abs(b.main - a.main), Math.abs(b.win - a.win), Math.abs(c.main - a.main), Math.abs(c.win - a.win), Math.abs(e1.main - d.main), Math.abs(e1.win - d.win), Math.abs(e2.main - d.main), Math.abs(e2.win - d.win)]
    return [hadText && hadZoom && dx.every((v) => v <= T.scrollTol), `scroll before/after: text on video ${a.main}→${b.main}, picture on video ${a.main}→${c.main}, text block ${d.main}→${e1.main}, zoom block ${d.main}→${e2.main} (window ${a.win}/${d.win} → ${b.win}/${c.win}/${e1.win}/${e2.win}); blocks found ${hadText && hadZoom}`]
  }],
  ['Text and a picture move together', `Shift-click "After" and the picture it labels, drag either: both move by the same amount (±${T.groupTol}px, at least ${T.groupMinPx}px)`, async () => {
    resetRich()
    await open(RICH, { fresh: true })
    await seek(2.5)
    const pos = () => ev(() => { const t = document.querySelector('.ov[data-id="tx2"]'), l = document.querySelector('.layer-card[data-id="ly1"]'); const rt = t && window.__r.rect(t), rl = l && window.__r.rect(l); return { t: rt, l: rl } })
    const p0 = await pos()
    if (!p0.t || !p0.l) return [false, 'After text or picture not on the video']
    await page.mouse.click(p0.t.cx, p0.t.y + p0.t.h / 2)
    await sleep(300)
    await page.keyboard.down('Shift')
    await page.mouse.click(p0.l.cx, p0.l.y + p0.l.h / 2)
    await page.keyboard.up('Shift')
    await sleep(300)
    const drag = async (x, y, dx, dy) => { await page.mouse.move(x, y); await page.mouse.down(); for (let i = 1; i <= 10; i++) { await page.mouse.move(x + (dx * i) / 10, y + (dy * i) / 10); await sleep(20) } await page.mouse.up(); await sleep(400) }
    await drag(p0.l.cx, p0.l.y + p0.l.h / 2, 40, 18)
    const p1 = await pos()
    const m1 = { t: [p1.t.x - p0.t.x, p1.t.y - p0.t.y], l: [p1.l.x - p0.l.x, p1.l.y - p0.l.y] }
    await drag(p1.t.cx, p1.t.y + p1.t.h / 2, -30, 12)
    const p2 = await pos()
    const m2 = { t: [p2.t.x - p1.t.x, p2.t.y - p1.t.y], l: [p2.l.x - p1.l.x, p2.l.y - p1.l.y] }
    const same = (m) => Math.abs(m.t[0] - m.l[0]) <= T.groupTol && Math.abs(m.t[1] - m.l[1]) <= T.groupTol && Math.hypot(...m.t) >= T.groupMinPx
    const f = (m) => `text ${m.t.map((v) => v.toFixed(1))} / picture ${m.l.map((v) => v.toFixed(1))}`
    return [same(m1) && same(m2), `dragging the picture: ${f(m1)}; dragging the text: ${f(m2)}`]
  }],
  ['Rows are numbered: Clips 1, Clips 2, Text 1, Text 2', 'the labels read Clips 1 and Clips 2 (a second layer is just another clips row), Text 1 and Text 2; nothing says "On top"', async () => {
    resetRich()
    await open(RICH)
    await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' }))
    await sleep(300)
    const labels = await ev(() => [...document.querySelectorAll('.tl-lanename')].map((e) => e.textContent.trim().replace(/\s+/g, ' ')))
    const has = (t) => labels.some((l) => l.startsWith(t) && !l.startsWith(t + '0'))
    const bad = labels.some((l) => /on top/i.test(l)) || (await ev(() => /on top/i.test(document.querySelector('.timeline.ptl').innerText)))
    // A project with no layers and one text: the same numbering, so "Clips 2" never shows without a "Clips 1".
    await open(WIDE)
    await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' }))
    await sleep(300)
    const plain = await ev(() => [...document.querySelectorAll('.tl-lanename')].map((e) => e.textContent.trim().replace(/\s+/g, ' ')))
    const consistent = !plain.some((l) => l.startsWith('Clips 2')) || plain.some((l) => l.startsWith('Clips 1'))
    const oneClipsRow = plain.filter((l) => l.startsWith('Clips')).length >= 1
    return [has('Clips 1') && has('Clips 2') && has('Text 1') && has('Text 2') && !bad && consistent && oneClipsRow, `labels: ${labels.join(' | ')}; "On top" anywhere: ${bad}; project with no layers: ${plain.join(' | ')}`]
  }],
  ['Overlapping text gets its own row', 'Title (1–3 s) and After (2–5 s) overlap, so they sit in different rows (≥ one lane apart) next to their Text 1 / Text 2 labels; Later (7–9 s) shares Text 1', async () => {
    resetRich()
    await open(RICH)
    await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' }))
    await sleep(300)
    const r = await ev(() => {
      const top = (t) => { const e = [...document.querySelectorAll('.tl-block.text:not(.tl-mask)')].find((x) => x.textContent.trim().startsWith(t)); return e ? e.getBoundingClientRect() : null }
      const lab = (t) => { const e = [...document.querySelectorAll('.tl-lanename')].find((x) => x.textContent.trim().startsWith(t)); return e ? e.getBoundingClientRect() : null }
      return { a: top('Title'), b: top('After'), c: top('Later'), l1: lab('Text 1'), l2: lab('Text 2') }
    })
    if (!r.a || !r.b || !r.c || !r.l1 || !r.l2) return [false, `missing: ${Object.entries(r).filter(([, v]) => !v).map(([k]) => k).join(',')}`]
    const mid = (x) => x.top + x.height / 2
    const near = (blk, lab) => Math.abs(mid(blk) - mid(lab)) <= 12
    return [Math.abs(r.b.top - r.a.top) >= 20 && /* 29 Dec (Glass): rows stack up from the clips */ Math.abs(r.c.top - r.a.top) <= 1 && near(r.a, r.l1) && near(r.b, r.l2), `Title top ${r.a.top.toFixed(0)}, After ${r.b.top.toFixed(0)}, Later ${r.c.top.toFixed(0)}; Text 1 label ${mid(r.l1).toFixed(0)} vs Title ${mid(r.a).toFixed(0)}; Text 2 label ${mid(r.l2).toFixed(0)} vs After ${mid(r.b).toFixed(0)}`]
  }],
  // 29 Dec (Glass): the one accent is white (or ink on light glass), so the box is too. It was purple.
  ['Landing spot is a filled box, not a line', `dragging a row, a clip or a layer shows a filled box (alpha ≥${T.shadowAlpha}, ≥${T.shadowMinW}px wide) at the spot it will land in, never a thin line`, async () => {
    const probe = () => ev(() => {
      const purple = (e) => { const c = window.__r.parse(getComputedStyle(e).backgroundColor); return c ? { a: c.a, blue: true } : { a: 0, blue: false } }
      const shown = (q) => [...document.querySelectorAll(q)].filter((e) => getComputedStyle(e).display !== 'none')
      const lines = shown('.row-drop, .ptl-insert').filter((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height) < 8 })
      const boxes = shown('.row-shadow, .ptl-clip.placeholder, .ptl-insert').map((e) => { const r = e.getBoundingClientRect(); return { cls: e.className, x: r.left, y: r.top, w: r.width, h: r.height, ...purple(e) } })
      return { lines: lines.length, boxes, clips: shown('.ptl-clip:not(.placeholder)').map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, w: r.width } }) }
    })
    const ok = (p, cls) => p.boxes.find((b) => b.cls.includes(cls) && b.a >= T.shadowAlpha && b.blue && b.w >= T.shadowMinW)
    const fmt = (p) => p.boxes.map((b) => `${b.cls.split(' ').pop()} ${b.w.toFixed(0)}×${b.h.toFixed(0)} α${b.a.toFixed(2)}`).join('; ') || 'no landing box'
    const scrollDown = async () => { await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' })); await sleep(300) }
    // 1. A lane row: the shadow sits where the row will land, and the row ends up there.
    resetRich()
    await open(RICH)
    await scrollDown()
    const lab = await ev(() => { const e = [...document.querySelectorAll('.tl-lanename')].find((x) => x.textContent.trim().startsWith('Speed')); const r = e.getBoundingClientRect(); return { cx: r.left + r.width / 2, cy: r.top + r.height / 2 } })
    await page.mouse.move(lab.cx, lab.cy)
    await page.mouse.down()
    for (let i = 1; i <= 12; i++) { await page.mouse.move(lab.cx, lab.cy + 15 * i); await sleep(25) }
    await sleep(350)
    const rowP = await probe()
    const rs = ok(rowP, 'row-shadow')
    await page.mouse.up()
    await sleep(700)
    const landed = await ev(() => { const e = document.querySelector('.tl-lane.speed-lane'); return e ? e.getBoundingClientRect().top : null })
    const rowAt = rs && landed !== null ? Math.abs(rs.y - landed) : 999
    // 2. A clip dragged past its neighbour's middle: the shadow is in the first slot and the neighbour has moved over.
    resetRich()
    await open(RICH)
    await scrollDown()
    const before = await ev(() => [...document.querySelectorAll('.ptl-clip')].map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, w: r.width, cx: r.left + r.width / 2, cy: r.top + r.height / 2 } }))
    const c2 = before[1]
    await page.mouse.move(c2.cx, c2.cy)
    await page.mouse.down()
    const toX = before[0].x + 20
    for (let i = 1; i <= 16; i++) { await page.mouse.move(c2.cx + ((toX - c2.cx) * i) / 16, c2.cy); await sleep(25) }
    await sleep(350)
    const clipP = await probe()
    const ph = ok(clipP, 'placeholder')
    await page.mouse.up()
    await sleep(500)
    const inFirst = !!ph && Math.abs(ph.x - before[0].x) <= 8
    // the clip it passed has made room: it now starts just after the shadow (within a gap), not under it
    const pushed = !!ph && clipP.clips.some((c) => c.w > 100 && c.x >= ph.x + ph.w - 2 && c.x - (ph.x + ph.w) <= 40)
    // 3. A layer dragged to another time: a purple box as long as the layer, where it will land.
    resetRich()
    await open(RICH)
    await scrollDown()
    const lb = await ev(() => { const e = document.querySelector('.tl-block.layer'); return e ? window.__r.rect(e) : null })
    // down into the clips row: that is where a layer lands in the sequence (and shows its shadow)
    const cr = await ev(() => window.__r.rect(document.querySelector('.ptl-clip')))
    await page.mouse.move(lb.x + 30, lb.y + lb.h / 2)
    await page.mouse.down()
    for (let i = 1; i <= 14; i++) { await page.mouse.move(lb.x + 30 + 20 * i, lb.y + lb.h / 2 + ((cr.y + cr.h / 2 - lb.y - lb.h / 2) * i) / 14); await sleep(25) }
    await sleep(350)
    const layP = await probe()
    await page.mouse.up()
    await sleep(300)
    const layBox = layP.boxes.find((b) => b.a >= T.shadowAlpha && b.blue && b.w >= T.shadowMinW)
    const lines = rowP.lines + clipP.lines + layP.lines
    return [!!rs && rowAt <= 6 && inFirst && pushed && !!layBox && lines === 0, `row drag: ${fmt(rowP)}, shadow top vs where the row landed ${rowAt === 999 ? 'n/a' : rowAt.toFixed(1) + 'px'} | clip drag: ${fmt(clipP)}, shadow in first slot ${inFirst} (at ${ph ? ph.x.toFixed(0) : 'n/a'}, first slot ${before[0].x.toFixed(0)}), other clip moved over ${pushed} (clips ${clipP.clips.map((c) => c.x.toFixed(0) + '/' + c.w.toFixed(0)).join(' ')}; shadow ends ${ph ? (ph.x + ph.w).toFixed(0) : 'n/a'}) | layer drag: ${fmt(layP)} | thin lines ${lines}`]
  }],
  ['A group move is one undo step', 'after dragging a text and a picture together, one ⌘Z puts both back (±2px)', async () => {
    resetRich()
    await open(RICH, { fresh: true })
    await seek(2.5)
    const pos = () => ev(() => { const t = document.querySelector('.ov[data-id="tx2"]'), l = document.querySelector('.layer-card[data-id="ly1"]'); return { t: window.__r.rect(t), l: window.__r.rect(l) } })
    const p0 = await pos()
    await page.mouse.click(p0.t.cx, p0.t.y + p0.t.h / 2)
    await sleep(200)
    await page.keyboard.down('Shift')
    await page.mouse.click(p0.l.cx, p0.l.y + p0.l.h / 2)
    await page.keyboard.up('Shift')
    await sleep(200)
    const x = p0.l.cx, y = p0.l.y + p0.l.h / 2
    await page.mouse.move(x, y); await page.mouse.down()
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x + 4 * i, y + 2 * i); await sleep(20) }
    await page.mouse.up()
    await sleep(400)
    const p1 = await pos()
    await page.keyboard.press('Meta+KeyZ')
    await sleep(500)
    const p2 = await pos()
    const moved = Math.hypot(p1.t.x - p0.t.x, p1.t.y - p0.t.y) >= T.groupMinPx && Math.hypot(p1.l.x - p0.l.x, p1.l.y - p0.l.y) >= T.groupMinPx
    const back = (a, b) => Math.abs(a.x - b.x) <= T.groupTol && Math.abs(a.y - b.y) <= T.groupTol
    return [moved && back(p2.t, p0.t) && back(p2.l, p0.l), `moved ${Math.hypot(p1.t.x - p0.t.x, p1.t.y - p0.t.y).toFixed(0)}px; after ⌘Z text off by ${Math.hypot(p2.t.x - p0.t.x, p2.t.y - p0.t.y).toFixed(1)}px, picture off by ${Math.hypot(p2.l.x - p0.l.x, p2.l.y - p0.l.y).toFixed(1)}px`]
  }],
]

async function main() {
  const t0 = Date.now()
  cleanup()
  try {
    setup()
    BASE = await startVite()
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'], ignoreDefaultArgs: ['--hide-scrollbars'] })
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    await ctx.addInitScript(HELPERS)
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name.startsWith(PREFIX)).sort((a, b) => (a.name === CURRENT ? -1 : b.name === CURRENT ? 1 : 0)) }) }
      if (m !== 'GET' && !/zz-ramp-/.test(decodeURIComponent(u.pathname + u.search))) return route.abort()
      return route.continue()
    })
    page = await ctx.newPage()
    // TIMELINE_THEME=light runs the checks on the light timeline (the owner's), dark is the default.
    if (process.env.TIMELINE_THEME) await page.addInitScript((t) => localStorage.setItem('demo-studio:timeline-theme', t), process.env.TIMELINE_THEME)
    await open(WIDE)
    if (process.env.RAMP_SHOT) await page.screenshot({ path: process.env.RAMP_SHOT })
    if (process.env.RAMP_SHOTS_DIR) {
      // Looking, not asserting. Run it with RAMP_ONLY=99: it changes the video size, which the browser remembers.
      // Looking, not asserting: the rich project (On top lane, selected), the video at its biggest, a narrower window.
      const dir = process.env.RAMP_SHOTS_DIR
      await open(RICH)
      await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' }))
      await sleep(300)
      await page.screenshot({ path: path.join(dir, 'rich-rest.png') })
      const l = await ev(() => window.__r.rect(document.querySelector('.tl-block.layer')))
      await page.mouse.click(l.x + l.w / 2, l.y + l.h / 2)
      await sleep(300)
      await page.screenshot({ path: path.join(dir, 'rich-layer-selected.png'), clip: { x: 0, y: Math.max(0, l.y - 60), width: 1440, height: 260 } })
      // Text and a picture picked together on the video, then a clip mid-drag (the purple landing shadow).
      resetRich()
      await open(RICH, { fresh: true })
      await seek(2.5)
      const t0 = await ev(() => window.__r.rect(document.querySelector('.ov[data-id="tx2"]')))
      await page.mouse.click(t0.cx, t0.y + t0.h / 2)
      await page.keyboard.down('Shift')
      const l0 = await ev(() => window.__r.rect(document.querySelector('.layer-card[data-id="ly1"]')))
      await page.mouse.click(l0.cx, l0.y + l0.h / 2)
      await page.keyboard.up('Shift')
      await sleep(400)
      await page.screenshot({ path: path.join(dir, 'group-picked.png') })
      await page.mouse.click(10, 880)
      await page.evaluate(() => document.querySelector('.timeline.ptl').scrollIntoView({ block: 'end' }))
      await sleep(300)
      await page.screenshot({ path: path.join(dir, 'rows-numbered.png') })
      const c2 = await ev(() => window.__r.rect(document.querySelectorAll('.ptl-clip')[1]))
      await page.mouse.move(c2.cx, c2.y + c2.h / 2)
      await page.mouse.down()
      for (let i = 1; i <= 12; i++) { await page.mouse.move(c2.cx - (c2.w * 0.9 * i) / 12, c2.y + c2.h / 2); await sleep(25) }
      await sleep(300)
      await page.screenshot({ path: path.join(dir, 'clip-drag-shadow.png') })
      await page.mouse.up()
      await open(WIDE)
      await page.focus('.view-divider')
      for (let i = 0; i < 12; i++) { await page.keyboard.press('ArrowDown'); await sleep(40) }
      await sleep(500)
      await page.screenshot({ path: path.join(dir, 'video-biggest.png') })
      await page.setViewportSize({ width: 1100, height: 800 })
      await open(WIDE)
      await page.screenshot({ path: path.join(dir, 'narrow-1100.png') })
      await page.setViewportSize({ width: 1440, height: 900 })
    }
    console.log(`Demo Studio Ramp layout test — ${BASE}, Chrome headless 1440x900 @2x`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.RAMP_ONLY || '').split(',').filter(Boolean).map(Number)
    for (const [i, [name, target, run]] of checks.entries()) {
      if (only.length && !only.includes(i + 1)) continue
      try { const [ok, measured] = await run(); report(i + 1, name, ok, measured, target) } catch (e) { report(i + 1, name, false, `error: ${String(e?.message ?? e).split('\n')[0]}`, target) }
    }
    await browser.close()
  } finally { stopVite(); cleanup() }
  const passed = results.filter((r) => r.ok).length
  console.log(`\n${passed}/${results.length} passed (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  process.exitCode = passed === results.length ? 0 : 1
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopVite(); cleanup(); process.exit(130) })
main().catch((e) => { console.error(e); stopVite(); cleanup(); process.exitCode = 1 })
