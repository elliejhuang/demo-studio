#!/usr/bin/env node
// Demo Studio "taller window" test: extra window height is split evenly between the video and the
// timeline. Run:
// npm run test:tall. Starts its own Vite on a free port, makes its own zz-tall- projects (deleted at
// the end) and blocks writes to real projects. Same line format as feel.mjs.
//
// The timeline is measured as what you can SEE of it (its box cut off at the window's bottom). At
// 900 the page already scrolls, so part of a taller window shows timeline that was below the fold:
// at 1440x1100 a 30% gain of the whole box could not fit (456 video + 608 box + 68 of bars > 1100).

import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const EDITOR = path.resolve(HERE, '../..')
const ROOT = path.resolve(EDITOR, '..')
const REC = path.join(ROOT, 'recordings')
const PRJ = path.join(ROOT, 'projects')
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-tall-'
const RICH = `${PREFIX}rich`
const SPARSE = `${PREFIX}sparse`
const VERTICAL = `${PREFIX}vertical`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const T = {
  widths: [1440, 1280, 1920],
  heights: [720, 900, 1100, 1400],
  share: 0.3, // at 1100 and 1400, video and timeline each gain at least this much of the added height
  stripMax: 24, // empty strip under the timeline, px
  sameTol: 2, // at 720 and 900, this close to the numbers from before the change
  slow: { from: 800, to: 1500, step: 20, tol: 0.5 },
}
// Measured on Glass, 29 Dec (the columns, the Add tools and the hidden empty rows changed every size): [video height, timeline box height].
const BEFORE = {"rich":{"1440x720":[360,454],"1440x900":[360,454],"1280x720":[309,454],"1280x900":[309,454],"1920x720":[402,454],"1920x900":[506,454]},"sparse":{"1440x720":[360,132],"1440x900":[360,132],"1280x720":[309,132],"1280x900":[309,132],"1920x720":[460,132],"1920x900":[603,132]},"vertical":{"1440x720":[402,454],"1440x900":[507,454],"1280x720":[402,454],"1280x900":[507,454],"1920x720":[402,454],"1920x900":[507,454]}}

// ---- Fixtures -------------------------------------------------------------------------------
const ff = (a) => execFileSync('ffmpeg', ['-nostdin', '-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
const events = (t, w, h, d) => ({ version: 1, createdAt: '2026-12-23T00:00:00Z', recorder: 'import', source: { kind: 'import', title: t, file: t + '.mp4', clip: true }, video: { file: 'recording.mp4', width: w, height: h, fps: 30, duration: d, codec: 'h264', cursorInVideo: true, hasAudio: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] })
function media(name, w, h) {
  const dir = path.join(REC, name)
  fs.mkdirSync(dir, { recursive: true })
  ff(['-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=30:duration=12`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=12', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify(events(name, w, h, 12)))
}
const ce = (start, end, more = {}) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 }, ...more })
const look = { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }
function project(m, rich) {
  const cov = { enabled: false, height: 13, theme: 'light', label: m, url: 'example.com' }
  const clip = (id, edit) => ({ id, media: m, edit, fit: 'blur', useTest: false, cover: cov })
  // Rich: several texts over the same stretch, so there are seven Text rows (a timeline about as tall
  // as a real edit's), a zoom, a speed section and a sound. Sparse: two clips and nothing else.
  const text = (i) => ({ id: `tx${i}`, start: 1 + i * 0.2, end: 6, text: `Text ${i}`, x: 0.5, y: 0.15 + i * 0.11, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0.3, fadeOut: 0.3 })
  return {
    version: 3, status: 'draft', revision: 1, updatedAt: '2026-12-23T00:00:00Z',
    clips: rich
      ? [clip('c1', ce(0, 6, { zooms: [{ id: 'zm1', t: 2, x: 0.5, y: 0.5, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7 }] })), clip('c2', ce(6, 12, { speeds: [{ id: 'sp1', start: 8, end: 10, rate: 2 }] }))]
      : [clip('c1', ce(0, 6)), clip('c2', ce(6, 12))],
    edit: { overlays: rich ? [0, 1, 2, 3, 4, 5, 6].map(text) : [], sounds: rich ? [{ id: 'sd1', t: 4, sound: 'builtin/pop', volume: 1 }] : [], music: [], boxes: [] },
    zoom: { enabled: true, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look: { ...look, ratio: m === VERTICAL ? '9:16' : '16:9' }, comments: [], markers: [], layers: [],
  }
}
function cleanup() {
  for (const d of [REC, PRJ]) {
    if (!fs.existsSync(d)) continue
    for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true })
  }
}
function setup() {
  media(RICH, 1280, 720)
  media(SPARSE, 1280, 720)
  media(VERTICAL, 720, 1280)
  fs.mkdirSync(PRJ, { recursive: true })
  for (const n of [RICH, SPARSE, VERTICAL]) fs.writeFileSync(path.join(PRJ, `${n}.json`), JSON.stringify(project(n, n !== SPARSE)))
}

// ---- Vite -----------------------------------------------------------------------------------
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, 'localhost') })
let vite = null
async function startVite() {
  let port = Number(process.env.TALL_PORT) || 5315
  while (port === 5173 || port === 5190 || !(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  const url = `http://localhost:${port}`
  for (let i = 0; i < 240; i++) { await sleep(250); try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const stopVite = () => { if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } } }

// ---- Runner ---------------------------------------------------------------------------------
let browser, page, BASE, CURRENT = RICH
const results = []
const report = (id, name, ok, measured, target) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }

const settle = () => page.evaluate(() => new Promise((res) => { let last = '', same = 0; const tick = () => { const now = ['.stage-wrap', '.timeline.ptl'].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return `${r.top},${r.height},${r.width}` }).join(); same = now === last ? same + 1 : 0; last = now; if (same >= 8) res(); else requestAnimationFrame(tick) }; requestAnimationFrame(tick) }))
async function size(w, h) {
  await page.setViewportSize({ width: w, height: h })
  await sleep(60)
  await settle()
}
async function open(name) {
  CURRENT = name
  await page.goto(BASE)
  await page.evaluate(() => localStorage.removeItem('demo-studio:viewer-height'))
  await page.reload()
  await page.waitForSelector('.ptl', { timeout: 20000 })
  await sleep(1200)
}
const measure = () => page.evaluate(() => {
  document.querySelector('main').scrollTop = 0
  const r = (s) => document.querySelector(s).getBoundingClientRect()
  const s = r('.stage-wrap'), t = r('.timeline.ptl')
  // Empty means under the last thing: with the columns above the video, the closed Auto zoom and Audio headings sit under the timeline.
  const last = Math.max(...[...document.querySelectorAll('.work > *')].map((e) => e.getBoundingClientRect()).filter((b) => b.height > 0).map((b) => b.bottom))
  const L = r('.side-col.left'), R = document.querySelector('.side-col.right')?.getBoundingClientRect()
  // Glass: the video already fills the space between the tools (full), and the clips row is at its tallest (rows).
  const full = s.width >= (R ? R.left : innerWidth) - L.right - 34, rows = r('.ptl-clips').height >= 119
  return { full, rows, video: s.height, box: t.height, seen: Math.max(0, Math.min(t.bottom, innerHeight) - t.top), strip: Math.max(0, innerHeight - last), stacked: !document.querySelector('.side-col.right') }
})

const data = {} // name -> width -> height -> numbers
async function survey(name) {
  await open(name)
  data[name] = {}
  for (const w of T.widths) {
    data[name][w] = {}
    for (const h of T.heights) {
      await size(w, h)
      data[name][w][h] = await measure()
      const m = data[name][w][h]
      console.log(`      ${name.slice(PREFIX.length).padEnd(8)} ${w}x${h}: video ${m.video.toFixed(0)}, timeline ${m.box.toFixed(0)} (${m.seen.toFixed(0)} seen), empty ${m.strip.toFixed(0)}${m.stacked ? ', column above' : ''}`)
    }
  }
}
const each = (names, hs, fn) => { const bad = []; for (const n of names) for (const w of T.widths) for (const h of hs) { const msg = fn(data[n][w][h], n, w, h); if (msg) bad.push(`${n.slice(PREFIX.length)} ${w}x${h} ${msg}`) } return bad }
const verdict = (bad, fine) => (bad.length ? `${bad.length}: ${bad.join(' | ')}` : fine)

const checks = [
  ['Unchanged at 720 and 900', `video and timeline within ${T.sameTol}px of Glass as it was first drawn`, async () => {
    const bad = each([RICH, SPARSE, VERTICAL], [720, 900], (m, n, w, h) => {
      const b = BEFORE[n.slice(PREFIX.length)]?.[`${w}x${h}`]
      if (!b) return 'no baseline'
      return Math.abs(m.video - b[0]) > T.sameTol || Math.abs(m.box - b[1]) > T.sameTol ? `video ${m.video.toFixed(0)} (was ${b[0]}), timeline ${m.box.toFixed(0)} (was ${b[1]})` : ''
    })
    return [bad.length === 0, verdict(bad, 'all the same')]
  }],
  ['Video gains its share', `at 1100 and 1400, ≥${T.share * 100}% of the height added over 900, or as wide as fits between the tools`, async () => {
    const bad = each([RICH, SPARSE, VERTICAL], [1100, 1400], (m, n, w, h) => { const g = m.video - data[n][w][900].video, need = T.share * (h - 900); return g < need && !m.full ? `+${g.toFixed(0)} < ${need.toFixed(0)}` : '' })
    return [bad.length === 0, verdict(bad, 'every size')]
  }],
  ['Timeline gains its share', `at 1100 and 1400, what you see of it grows ≥${T.share * 100}% of the added height, or its rows are as tall as they get`, async () => {
    const bad = each([RICH, SPARSE, VERTICAL], [1100, 1400], (m, n, w, h) => { const g = m.seen - data[n][w][900].seen, need = T.share * (h - 900); return g < need && !m.rows ? `+${g.toFixed(0)} < ${need.toFixed(0)}` : '' })
    return [bad.length === 0, verdict(bad, 'every size')]
  }],
  // 29 Dec (Glass): with both at their biggest, what's left is plain glass under the timeline. The layout keeps the tools beside the video at any height.
  ['No dead strip', `at 1100 and 1400, ≤${T.stripMax}px empty at the bottom, unless the video and the rows are at their biggest`, async () => {
    const bad = each([RICH, SPARSE, VERTICAL], [1100, 1400], (m) => (m.strip > T.stripMax && !(m.full && m.rows) ? `${m.strip.toFixed(0)}px` : ''))
    return [bad.length === 0, verdict(bad, 'none')]
  }],
  ['Slow resize', `${T.slow.from}→${T.slow.to} in ${T.slow.step}px steps: the video never shrinks`, async () => {
    const bad = []
    for (const name of [RICH, VERTICAL]) {
      await open(name)
      for (const w of T.widths) {
        let prev = 0
        for (let h = T.slow.from; h <= T.slow.to; h += T.slow.step) {
          await size(w, h)
          const m = await measure()
          if (m.video < prev - T.slow.tol) bad.push(`${name.slice(PREFIX.length)} ${w}x${h} ${prev.toFixed(0)}→${m.video.toFixed(0)}`)
          prev = m.video
        }
      }
    }
    return [bad.length === 0, verdict(bad, 'never')]
  }],
  ['Divider wins, and resets', 'at 1440x1400 dragging the line up makes the video smaller, it is remembered after a reload, double-click goes back to the automatic size', async () => {
    await open(RICH); await size(1440, 1400)
    const auto = (await measure()).video
    const d = await page.evaluate(() => { const r = document.querySelector('.view-divider').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })
    await page.mouse.move(d.x, d.y); await page.mouse.down()
    for (let i = 1; i <= 10; i++) await page.mouse.move(d.x, d.y - i * 18)
    await page.mouse.up(); await settle()
    const set = (await measure()).video
    await page.reload(); await page.waitForSelector('.ptl'); await sleep(1200); await settle()
    const kept = (await measure()).video
    await page.locator('.view-divider').dblclick(); await sleep(100); await settle()
    const back = (await measure()).video
    return [set < auto - 100 && Math.abs(kept - set) <= 2 && Math.abs(back - auto) <= 2, `auto ${auto.toFixed(0)}, dragged ${set.toFixed(0)}, reloaded ${kept.toFixed(0)}, reset ${back.toFixed(0)}`]
  }],
  ['Style and Audio stay in sight when tall', 'at 1440x1400 and 1440x1100: Style and the Music panel show on screen without scrolling; the video is the same size with settings open', async () => {
    const bad = [], said = []
    for (const h of [1100, 1400]) {
      await open(RICH); await size(1440, h)
      const edit = (await measure()).video
      await page.locator('[data-tool="color"]').click(); await sleep(200); await settle()
      const style = (await measure()).video
      const seen = (sel) => page.evaluate((s) => { const e = [...document.querySelectorAll(s)].find((x) => x.getBoundingClientRect().height > 1); return !!e && e.getBoundingClientRect().top < innerHeight - 40 }, sel)
      const styleSeen = await seen('.glass-panel')
      await page.keyboard.press('Escape'); await sleep(200)
      await page.locator('[data-tool="add-music"]').click(); await sleep(500); await settle()
      const audioSeen = await seen('.glass-panel[data-panel="music"]')
      said.push(`${h}: video ${edit.toFixed(0)}/${style.toFixed(0)}, style ${styleSeen}, audio ${audioSeen}`)
      if (Math.abs(edit - style) > 2 || !styleSeen || !audioSeen) bad.push(h)
    }
    return [bad.length === 0, said.join(' | ')]
  }],
]

async function main() {
  const t0 = Date.now()
  cleanup()
  try {
    setup()
    BASE = await startVite()
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'] })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name.startsWith(PREFIX)).sort((a, b) => (a.name === CURRENT ? -1 : b.name === CURRENT ? 1 : 0)) }) }
      if (m !== 'GET' && !/zz-tall-/.test(decodeURIComponent(u.pathname + u.search))) return route.abort()
      return route.continue()
    })
    page = await ctx.newPage()
    console.log(`Demo Studio taller-window test — ${BASE}, Chrome headless @1x`)
    console.log(`Thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.TALL_ONLY || '').split(',').filter(Boolean).map(Number)
    if (!only.length || only.some((i) => i <= 4)) for (const n of [RICH, SPARSE, VERTICAL]) await survey(n)
    if (process.env.TALL_DUMP) {
      const out = {}
      for (const n of Object.keys(data)) { out[n.slice(PREFIX.length)] = {}; for (const w of T.widths) for (const h of [720, 900]) out[n.slice(PREFIX.length)][`${w}x${h}`] = [Math.round(data[n][w][h].video), Math.round(data[n][w][h].box)] }
      console.log(`BEFORE = ${JSON.stringify(out)}`)
    }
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
