#!/usr/bin/env node
// Demo Studio timeline "feel" test: does the timeline meet an iMovie / Final Cut Pro standard,
// plus the owner's own requests? It drives the real editor in headless Chrome and measures DOM
// geometry, cursors, pointer drags, keyboard shortcuts, frame timing and the saved project.
// See README.md next to this file. Run: npm run test:feel (from editor/).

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
const RECORDINGS = path.join(ROOT, 'recordings')
const PROJECTS = path.join(ROOT, 'projects')
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-feel-'
const NAME = `${PREFIX}project`
const PROJ_FILE = path.join(PROJECTS, `${NAME}.json`)
const DPR = 2
const FPS = 30
const MAIN = `${PREFIX}main`
const SHORT = `${PREFIX}short`
const STILL = `${PREFIX}still`

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const r2 = (v) => (typeof v === 'number' ? Math.round(v * 100) / 100 : v)
const fmtPx = (v) => `${r2(v)}px`

// ---- Fixtures ---------------------------------------------------------------------------------
let tmpDir = null
function ff(args) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
}
function events(kind, title, width, height, duration, hasAudio) {
  return {
    version: 1,
    createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    recorder: 'import',
    source: { kind, title, file: `${title}.${kind === 'image' ? 'png' : 'mp4'}`, clip: true },
    video: { file: 'recording.mp4', width, height, fps: FPS, duration, codec: 'h264', cursorInVideo: true, hasAudio },
    stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 },
    events: [],
  }
}
function makeFixtures() {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'feel-'))
  const mk = (name) => {
    const d = path.join(RECORDINGS, name)
    fs.mkdirSync(d, { recursive: true })
    return d
  }
  // 20 s 1280x720 test pattern with a 440 Hz tone that goes quiet for 0.8 s every 4 s.
  let d = mk(MAIN)
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=20', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=20',
    '-af', "volume='if(between(mod(t,4),3,3.8),0,0.5)':eval=frame", '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-shortest', '-movflags', '+faststart', path.join(d, 'recording.mp4')])
  fs.writeFileSync(path.join(d, 'events.json'), JSON.stringify(events('import', MAIN, 1280, 720, 20, true), null, 2))
  // A 4 s second clip (a counting test pattern) with its own tone.
  d = mk(SHORT)
  ff(['-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30:duration=4', '-f', 'lavfi', '-i', 'sine=frequency=660:sample_rate=48000:duration=4',
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-shortest', '-movflags', '+faststart', path.join(d, 'recording.mp4')])
  fs.writeFileSync(path.join(d, 'events.json'), JSON.stringify(events('import', SHORT, 1280, 720, 4, true), null, 2))
  // A still PNG (1600x900), and the same as a 10 s still recording.
  const png = path.join(tmpDir, `${PREFIX}import.png`)
  const jpg = path.join(tmpDir, `${PREFIX}import-jpg.jpg`)
  ff(['-f', 'lavfi', '-i', 'testsrc=size=1600x900:rate=1', '-frames:v', '1', png])
  ff(['-f', 'lavfi', '-i', 'mandelbrot=size=1600x900:rate=1', '-frames:v', '1', jpg])
  d = mk(STILL)
  ff(['-loop', '1', '-i', png, '-t', '10', '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(d, 'recording.mp4')])
  fs.writeFileSync(path.join(d, 'events.json'), JSON.stringify(events('image', STILL, 1600, 900, 10, false), null, 2))
  return { png, jpg }
}

const clipEdit = (trim, extra = {}) => ({
  trim,
  splits: [],
  cuts: [],
  speeds: [],
  zooms: [],
  clickSound: { on: false, sound: 'builtin/click', volume: 0.6 },
  videoSound: { on: true, volume: 1 },
  ...extra,
})
const cover = (label) => ({ enabled: false, height: 13, theme: 'light', label, url: 'example.com' })
// c1 0-8 s (a zoom at 4 s), c2 8-14 s (a cut at 10-10.5, 2x speed 11-12.5), c3 the 4 s clip
// trimmed to 3 s, c4 a 0.3 s sliver, c5 2 s of the still. Text, a sound, a marker and a layer.
const FIXTURE = {
  version: 3,
  status: 'draft',
  clips: [
    { id: 'c1', media: MAIN, edit: clipEdit({ start: 0, end: 8 }, { zooms: [{ id: 'zm1', t: 4, x: 0.5, y: 0.5, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7 }] }), fit: 'blur', useTest: false, cover: cover(MAIN) },
    { id: 'c2', media: MAIN, edit: clipEdit({ start: 8, end: 14 }, { cuts: [{ id: 'ct1', start: 10, end: 10.5 }], speeds: [{ id: 'sp1', start: 11, end: 12.5, rate: 2 }] }), fit: 'blur', useTest: false, cover: cover(MAIN) },
    { id: 'c3', media: SHORT, edit: clipEdit({ start: 0, end: 3 }), fit: 'blur', useTest: false, cover: cover(SHORT) },
    { id: 'c4', media: MAIN, edit: clipEdit({ start: 15, end: 15.3 }), fit: 'blur', useTest: false, cover: cover(MAIN) },
    { id: 'c5', media: STILL, edit: clipEdit({ start: 0, end: 2 }, { videoSound: { on: false, volume: 1 } }), fit: 'blur', useTest: false, cover: cover(STILL) },
  ],
  edit: {
    overlays: [{ id: 'tx1', start: 1, end: 3, text: 'Feel test', x: 0.5, y: 0.85, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0.3, fadeOut: 0.3 }],
    sounds: [{ id: 'sd1', t: 2.5, sound: 'builtin/pop', volume: 1 }],
    music: [],
    boxes: [],
  },
  zoom: { enabled: true, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false },
  look: { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } },
  comments: [],
  markers: [{ id: 'mk1', t: 5, label: 'Intro' }],
  layers: [{ id: 'ly1', media: SHORT, start: 9, end: 12, offset: 0, rate: 1, box: { x: 0.55, y: 0.55, w: 0.4, h: 0.4 }, fit: 'fit', radius: 2, shadow: 0.5, opacity: 1, sound: { on: false, volume: 1 }, layout: 'pip-bottom-right', track: 0 }],
}

function writeProject() {
  let rev = 0
  try {
    rev = JSON.parse(fs.readFileSync(PROJ_FILE, 'utf8')).revision ?? 0
  } catch {
    // first write
  }
  fs.mkdirSync(PROJECTS, { recursive: true })
  fs.writeFileSync(PROJ_FILE, JSON.stringify({ ...FIXTURE, revision: rev + 1, updatedAt: new Date().toISOString() }))
}

function cleanup() {
  for (const dir of [RECORDINGS, PROJECTS]) {
    if (!fs.existsSync(dir)) continue
    for (const n of fs.readdirSync(dir)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(dir, n), { recursive: true, force: true })
  }
  if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true })
  tmpDir = null
}

// ---- Vite ---------------------------------------------------------------------------------------
const portFree = (port) =>
  new Promise((res) => {
    const s = net.createServer()
    s.once('error', () => res(false))
    s.once('listening', () => s.close(() => res(true)))
    s.listen(port, 'localhost')
  })
let vite = null
async function startVite() {
  if (process.env.FEEL_URL) return process.env.FEEL_URL.replace(/\/$/, '')
  let port = Number(process.env.FEEL_PORT) || 5195
  while (port === 5173 || !(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let log = ''
  vite.stdout.on('data', (b) => (log += b))
  vite.stderr.on('data', (b) => (log += b))
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) {
    await sleep(250)
    if (vite.exitCode !== null) throw new Error(`Vite exited: ${log.slice(-600)}`)
    try {
      const r = await fetch(`${url}/api/projects`)
      if (r.ok) return url
    } catch {
      // not up yet
    }
  }
  throw new Error(`Vite didn't start on ${port}: ${log.slice(-600)}`)
}
function stopVite() {
  if (!vite || vite.exitCode !== null) return
  try {
    process.kill(-vite.pid, 'SIGTERM')
  } catch {
    try {
      vite.kill('SIGTERM')
    } catch {
      // gone
    }
  }
}

// ---- In-page helpers (installed before the app loads) --------------------------------------------
const PAGE_HELPERS = () => {
  try {
    // A fresh view each load: skimming off (check 22 turns it on), the usual row order.
    localStorage.setItem('demo-studio:skimming', 'off')
    localStorage.removeItem('demo-studio:timeline-rows')
  } catch {
    // ignore
  }
  const alpha = (c) => {
    if (!c || c === 'transparent') return 0
    const m = c.match(/rgba?\(([^)]+)\)/)
    if (!m) return 1
    const p = m[1].split(/[ ,/]+/).filter(Boolean)
    return p.length > 3 ? parseFloat(p[3]) : 1
  }
  const painted = (cs) => {
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false
    const bg = alpha(cs.backgroundColor) > 0.05 || (cs.backgroundImage && cs.backgroundImage !== 'none')
    const bd = ['Left', 'Right', 'Top', 'Bottom'].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none' && alpha(cs[`border${s}Color`]) > 0.05)
    const sh = cs.boxShadow && cs.boxShadow !== 'none'
    return bg || bd || sh
  }
  const pseudoWidth = (el, which) => {
    const ps = getComputedStyle(el, which)
    if (!ps.content || ps.content === 'none' || ps.content === 'normal' || !painted(ps)) return 0
    const w = parseFloat(ps.width) || 0
    if (ps.boxSizing === 'border-box') return w
    return w + (parseFloat(ps.borderLeftWidth) || 0) + (parseFloat(ps.borderRightWidth) || 0) + (parseFloat(ps.paddingLeft) || 0) + (parseFloat(ps.paddingRight) || 0)
  }
  // How wide the painted part of an element is: itself if it paints, its ::before / ::after, its children.
  const paintedWidth = (el) => {
    const cs = getComputedStyle(el)
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return 0
    let w = painted(cs) ? el.getBoundingClientRect().width : 0
    w = Math.max(w, pseudoWidth(el, '::before'), pseudoWidth(el, '::after'))
    for (const c of el.children) w = Math.max(w, paintedWidth(c))
    return w
  }
  const rect = (el) => {
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left, y: r.top, w: r.width, h: r.height, right: r.right, bottom: r.bottom, cx: r.left + r.width / 2, cy: r.top + r.height / 2 }
  }
  const isOn = (el) => el.classList.contains('on') || el.getAttribute('aria-selected') === 'true' || el.dataset.selected === 'true'
  // Edge handles of a tile: narrow, tall-ish things hugging its left or right edge.
  const edgeHandles = (tile) => {
    const t = tile.getBoundingClientRect()
    const out = []
    for (const el of tile.querySelectorAll('*')) {
      if (el.closest('.ptl-strip, .ptl-wave, svg, canvas') && !el.matches('.edge, [class*="handle"], [class*="trim"]')) continue
      const r = el.getBoundingClientRect()
      if (r.height < t.height * 0.4 || r.width > Math.max(24, t.width * 0.45) || r.width <= 0) continue
      const nearL = Math.abs(r.left - t.left) <= 3
      const nearR = Math.abs(r.right - t.right) <= 3
      if (!nearL && !nearR) continue
      out.push({ side: nearL ? 'l' : 'r', cls: String(el.className), painted: paintedWidth(el), box: r.width })
    }
    for (const which of ['::before', '::after']) {
      const pw = pseudoWidth(tile, which)
      const ps = getComputedStyle(tile, which)
      const h = parseFloat(ps.height) || 0
      if (pw > 0 && pw <= 24 && (h >= t.height * 0.4 || ps.height === 'auto') && (ps.left === '0px' || ps.right === '0px')) out.push({ side: ps.left === '0px' ? 'l' : 'r', cls: `tile${which}`, painted: pw, box: pw })
    }
    return out
  }
  const textsSnapshot = (exclude) => {
    const out = []
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (w.nextNode()) {
      const n = w.currentNode
      const s = (n.textContent || '').trim()
      if (!s) continue
      const p = n.parentElement
      if (!p || (exclude && p.closest(exclude))) continue
      const r = p.getBoundingClientRect()
      if (!r.width || !r.height) continue
      const cs = getComputedStyle(p)
      if (cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) continue
      out.push(s)
    }
    return out
  }
  const tiles = () => [...document.querySelectorAll('.ptl-clip')].map((el) => ({ key: el.dataset.key, on: isOn(el), ...rect(el) }))
  const cursorAt = (x, y) => {
    const el = document.elementFromPoint(x, y)
    if (!el) return { cursor: '', el: 'nothing' }
    return { cursor: getComputedStyle(el).cursor, el: `${el.tagName.toLowerCase()}${el.classList.length ? `.${[...el.classList].join('.')}` : ''}` }
  }
  const activeVideo = () => [...document.querySelectorAll('.stage .content video')].find((v) => getComputedStyle(v).visibility !== 'hidden') || null
  window.__feel = { alpha, painted, paintedWidth, rect, isOn, edgeHandles, textsSnapshot, tiles, cursorAt, activeVideo }
}

// ---- Runner -------------------------------------------------------------------------------------
const results = []
function report(id, name, status, measured, target) {
  results.push({ id, status })
  console.log(`${status.padEnd(4)}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`)
}

let page, context, browser, BASE
const ev = (fn, arg) => page.evaluate(fn, arg)
const tilesNow = () => ev(() => window.__feel.tiles())
const tileByKey = async (key) => (await tilesNow()).find((t) => t.key === key)
const rectOf = (sel) => ev((s) => window.__feel.rect(document.querySelector(s)), sel)
// A rect once it stops moving (the panel under the video scrolls smoothly to show pop-ups).
async function stableRect(sel, ms = 1500) {
  let last = null
  const end = Date.now() + ms
  while (Date.now() < end) {
    const r = await rectOf(sel)
    if (r && last && Math.abs(r.x - last.x) < 0.5 && Math.abs(r.y - last.y) < 0.5) return r
    last = r
    await sleep(60)
  }
  return last
}
const blur = () => ev(() => document.activeElement && document.activeElement !== document.body && document.activeElement.blur())
const away = () => page.mouse.move(3, 3)
async function frames(n = 2) {
  await ev((k) => new Promise((res) => {
    let i = 0
    const f = () => (++i >= k ? res() : requestAnimationFrame(f))
    requestAnimationFrame(f)
  }), n)
}
async function saved() {
  try {
    await ev(() => window.__studioSave?.())
  } catch {
    // no save hook
  }
  const r = await fetch(`${BASE}/api/projects/${encodeURIComponent(NAME)}`)
  return r.json()
}
async function ready({ thumbs = false } = {}) {
  await page.waitForSelector('.ptl-clip[data-key="c1#0"]', { timeout: 20000 })
  await page.waitForFunction(() => [...document.querySelectorAll('.stage .content video')].some((v) => v.readyState >= 2), null, { timeout: 15000 }).catch(() => {})
  if (thumbs) await waitThumbs()
  await sleep(250)
}
async function waitThumbs(ms = 12000) {
  await page
    .waitForFunction(() => {
      const tl = document.querySelector('.ptl .tl')?.getBoundingClientRect()
      const th = [...document.querySelectorAll('.ptl-clip .ptl-strip > *, .ptl-clip .ptl-thumb, .ptl-clip .ptl-strip img, .ptl-clip .ptl-strip canvas')].filter((e) => {
        const r = e.getBoundingClientRect()
        return tl && r.right > tl.left && r.left < tl.right && r.width > 0
      })
      return th.length > 0 && th.every((e) => e.tagName === 'IMG' || e.tagName === 'CANVAS' || getComputedStyle(e).backgroundImage.startsWith('url('))
    }, null, { timeout: ms })
    .catch(() => {})
}
async function reset(opts) {
  try {
    await ev(() => window.__studioSave?.())
  } catch {
    // ignore
  }
  writeProject()
  await page.reload()
  await ready(opts)
}
async function drag(x0, y0, x1, y1, steps = 8, onStep) {
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  for (let k = 1; k <= steps; k++) {
    await page.mouse.move(x0 + ((x1 - x0) * k) / steps, y0 + ((y1 - y0) * k) / steps)
    await sleep(20)
    if (onStep) await onStep(k)
  }
  await page.mouse.up()
}
// Seconds of project time per CSS pixel, from two ruler labels ("m:ss.s").
async function pxPerSec() {
  return ev(() => {
    const ls = [...document.querySelectorAll('.tl-ruler .tl-label')].map((e) => {
      const m = e.textContent.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/)
      return m ? { t: Number(m[1] || 0) * 60 + Number(m[2]), x: e.getBoundingClientRect().left } : null
    }).filter(Boolean)
    if (ls.length < 2) return null
    const a = ls[0]
    const b = ls[ls.length - 1]
    return (b.x - a.x) / (b.t - a.t)
  })
}
const isResize = (c) => /resize|trim/i.test(c || '')
async function cursorAfterHover(x, y) {
  await page.mouse.move(x, y)
  await sleep(15)
  return ev(([a, b]) => window.__feel.cursorAt(a, b), [x, y])
}
const showCur = (c) => (isResize(c.cursor) || /ptl-clip|edge/.test(c.el) ? c.cursor : `${c.cursor} (on ${c.el})`)
// Width (px) of the trim zone at one edge of a tile, scanning inward from the edge.
async function zoneWidth(tile, side, maxPx) {
  const y = tile.cy
  let n = 0
  let started = false
  for (let d = 0.5; d < maxPx; d += 1) {
    const x = side === 'l' ? tile.x + d : tile.right - d
    const c = (await cursorAfterHover(x, y)).cursor
    if (isResize(c)) {
      started = true
      n++
    } else if (started || d > 2.5) break
  }
  return n
}
async function menuItems() {
  return ev(() => [...document.querySelectorAll('.ctx-menu [role^="menuitem"], [role="menu"] [role^="menuitem"]')].map((b) => ({ text: b.textContent.trim(), disabled: b.disabled, ...window.__feel.rect(b) })))
}
async function openClipMenu(key) {
  const t = await tileByKey(key)
  await page.mouse.click(t.cx, t.cy, { button: 'right' })
  await page.waitForSelector('.ctx-menu', { timeout: 2000 }).catch(() => {})
  await sleep(100)
  return menuItems()
}
async function closeMenu() {
  if (await page.$('.ctx-menu')) await page.keyboard.press('Escape')
  await sleep(80)
}
// The lane right under the clips row.
async function firstLane() {
  return ev(() => {
    const clips = document.querySelector('.ptl-clips')?.getBoundingClientRect()
    const lanes = [...document.querySelectorAll('.tl-lane')].map((el) => {
      const c = el.className
      const name = /zoom/.test(c) ? 'zoom' : /speed/.test(c) ? 'speed' : /\btext\b/.test(c) ? 'text' : /sound/.test(c) ? 'sound' : c
      return { name, top: el.getBoundingClientRect().top, h: el.getBoundingClientRect().height }
    }).filter((l) => l.h > 0 && clips && l.top >= clips.bottom - 1)
    lanes.sort((a, b) => a.top - b.top)
    return lanes.map((l) => l.name)
  })
}
function allIds(obj, out = new Map(), at = '') {
  if (Array.isArray(obj)) obj.forEach((x, i) => allIds(x, out, `${at}[${i}]`))
  else if (obj && typeof obj === 'object') {
    if (typeof obj.id === 'string') out.set(obj.id, { at, obj })
    for (const [k, v] of Object.entries(obj)) allIds(v, out, at ? `${at}.${k}` : k)
  }
  return out
}
const clipOf = (spec, id) => spec.clips.find((c) => c.id === id)
const zoomLen = (z, d) => (z.easeIn ?? d.easeIn) + (z.hold ?? d.hold) + (z.easeOut ?? d.easeOut)

// ---- The checks ---------------------------------------------------------------------------------
const checks = []
const check = (id, name, target, run, opts = {}) => checks.push({ id, name, target, run, ...opts })

// Group A: a fresh project, nothing changes.
check(4, 'Row heights and label sizes', 'clips row 80-120px (taller since 17 Dec, like iMovie); lanes <=44px (was 40; 29 Dec, Glass: the zoom ramp is 44 in the mockup); labels >=11px', async () => {
  const m = await ev(() => {
    const clips = document.querySelector('.ptl-clips')?.getBoundingClientRect().height ?? null
    const lanes = [...document.querySelectorAll('.tl-lane')].map((e) => ({ c: e.className.split(' ').slice(1, 2).join(''), h: e.getBoundingClientRect().height })).filter((l) => l.h > 0)
    const fonts = []
    for (const el of document.querySelectorAll('.ptl .tl *')) {
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      if (!r.width || !r.height || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05 || cs.fontSize === '0px') continue // Glass: row names are tooltips
      fonts.push({ c: String(el.className).split(' ')[0] || el.tagName.toLowerCase(), f: parseFloat(cs.fontSize) })
    }
    fonts.sort((a, b) => a.f - b.f)
    return { clips, lanes, minFont: fonts[0] ?? null }
  })
  const maxLane = Math.max(...m.lanes.map((l) => l.h))
  const ok = m.clips >= 80 && m.clips <= 120 && maxLane <= 44 && (m.minFont?.f ?? 99) >= 11
  return [ok, `clips row ${fmtPx(m.clips)}; lanes ${m.lanes.map((l) => `${l.c} ${r2(l.h)}`).join(', ')}px; smallest label ${m.minFont ? `${m.minFont.f}px (.${m.minFont.c})` : 'n/a'}`]
})

check(5, 'Gaps between clips and at cuts', 'gap between separate clips >=6px; gap at a cut >=6px', async () => {
  const ts = (await tilesNow()).filter((t) => t.w > 0).sort((a, b) => a.x - b.x)
  let sep = Infinity
  let cut = Infinity
  for (let k = 1; k < ts.length; k++) {
    const g = ts[k].x - ts[k - 1].right
    const same = ts[k].key.split('#')[0] === ts[k - 1].key.split('#')[0]
    if (same) cut = Math.min(cut, g)
    else sep = Math.min(sep, g)
  }
  return [sep >= 6 && cut >= 6, `smallest gap between clips ${fmtPx(sep)}, at a cut ${fmtPx(cut)}`]
})

check(1, 'No persistent edge handles; thin handles when selected', 'unselected: no handle >2px; selected: edge bars <=4px', async () => {
  await page.keyboard.press('Escape')
  await away()
  await sleep(150)
  const idle = await ev(() => [...document.querySelectorAll('.ptl-clip')].flatMap((t) => window.__feel.edgeHandles(t).filter((h) => h.painted > 2).map((h) => `${t.dataset.key}:${h.side}:${r2(h.painted)}`)))
  const t = await tileByKey('c1#0')
  await page.mouse.click(t.cx, t.cy)
  await away()
  await sleep(200)
  const sel = await ev(() => window.__feel.edgeHandles(document.querySelector('.ptl-clip[data-key="c1#0"]')))
  const selW = sel.length ? Math.max(...sel.map((h) => h.painted)) : 0
  await page.keyboard.press('Escape')
  const ok = idle.length === 0 && sel.length > 0 && selW <= 4
  return [ok, `unselected handles >2px: ${idle.length ? idle.slice(0, 4).join(', ') : 'none'}; selected edge bars ${sel.length ? `${r2(selW)}px wide (${sel.length} found)` : 'none found'}`]
})

check(6, 'Selection outline and playhead thickness', 'selection outline <=2px; playhead 1-2px', async () => {
  const t = await tileByKey('c3#0')
  const before = await ev(() => getComputedStyle(document.querySelector('.ptl-clip[data-key="c3#0"]')).borderLeftWidth)
  await page.mouse.click(t.cx, t.cy)
  await away()
  await sleep(150)
  const m = await ev((b0) => {
    const el = document.querySelector('.ptl-clip[data-key="c3#0"]')
    const cs = getComputedStyle(el)
    let w = cs.outlineStyle !== 'none' ? parseFloat(cs.outlineWidth) || 0 : 0
    // box-shadow rings: "color x y blur spread" with no blur.
    for (const part of (cs.boxShadow || '').split(/,(?![^(]*\))/)) {
      const nums = (part.replace(/rgba?\([^)]*\)/, '').match(/-?\d+(\.\d+)?px/g) || []).map(parseFloat)
      if (nums.length >= 4 && nums[2] === 0) w = Math.max(w, Math.abs(nums[3]))
    }
    w = Math.max(w, (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(b0) || 0))
    for (const p of ['::before', '::after']) {
      const ps = getComputedStyle(el, p)
      if (ps.content && ps.content !== 'none') w = Math.max(w, parseFloat(ps.borderLeftWidth) || 0, ps.outlineStyle !== 'none' ? parseFloat(ps.outlineWidth) || 0 : 0)
    }
    const ph = document.querySelector('.tl-playhead')
    return { ring: w, ph: ph ? ph.getBoundingClientRect().width : null }
  }, before)
  await page.keyboard.press('Escape')
  const ok = m.ring <= 2 && m.ring > 0 && m.ph >= 1 && m.ph <= 2
  return [ok, `selection outline ${fmtPx(m.ring)}; playhead ${m.ph === null ? 'not found' : fmtPx(m.ph)}`]
})

check(3, 'Trim cursor on edges, not on the body', 'edge hover: ew/col-resize or trim cursor (selected and unselected clip); body: not', async () => {
  const sel = await tileByKey('c1#0')
  await page.mouse.click(sel.cx, sel.cy)
  await away()
  await sleep(150)
  const s = await tileByKey('c1#0')
  const u = await tileByKey('c3#0')
  const cur = {
    selL: await cursorAfterHover(s.x + 2, s.cy),
    selR: await cursorAfterHover(s.right - 2, s.cy),
    selBody: await cursorAfterHover(s.cx, s.cy),
    unselL: await cursorAfterHover(u.x + 2, u.cy),
    unselR: await cursorAfterHover(u.right - 2, u.cy),
    unselBody: await cursorAfterHover(u.cx, u.cy),
  }
  await away()
  await page.keyboard.press('Escape')
  const R = (k) => isResize(cur[k].cursor)
  const ok = R('selL') && R('selR') && R('unselL') && R('unselR') && !R('selBody') && !R('unselBody')
  return [ok, Object.entries(cur).map(([k, v]) => `${k}=${showCur(v)}`).join(' ')]
})

// Thumbnail sharpness: natural pixels per CSS pixel of every visible filmstrip frame.
async function thumbStats() {
  return ev(async (src) => {
    const tl = document.querySelector('.ptl .tl').getBoundingClientRect()
    const els = [...new Set(document.querySelectorAll('.ptl-clip .ptl-strip > *, .ptl-clip .ptl-thumb, .ptl-clip .ptl-strip img, .ptl-clip .ptl-strip canvas'))].filter((e) => {
      const r = e.getBoundingClientRect()
      return r.right > tl.left && r.left < tl.right && r.width > 1 && !e.closest('.ptl-wave') && !(e.matches('.ptl-strip > *') && e.children.length && !getComputedStyle(e).backgroundImage.startsWith('url('))
    })
    const out = { n: els.length, missing: 0, minDensity: Infinity, worstAspect: 0, worstStretch: 0, frames: 0 }
    const sizes = (spec, cw, ch, nw, nh) => {
      const s = spec.trim()
      if (s === 'cover') {
        const k = Math.max(cw / nw, ch / nh)
        return [k, k]
      }
      if (s === 'contain') {
        const k = Math.min(cw / nw, ch / nh)
        return [k, k]
      }
      const [a, b = 'auto'] = s.split(/\s+/)
      const len = (v, box) => (v.endsWith('%') ? (parseFloat(v) / 100) * box : v.endsWith('px') ? parseFloat(v) : null)
      let w = len(a, cw)
      let h = len(b, ch)
      if (w === null && h === null) return [1, 1]
      if (w === null) w = (h / nh) * nw
      if (h === null) h = (w / nw) * nh
      return [w / nw, h / nh]
    }
    for (const e of els) {
      const r = e.getBoundingClientRect()
      const cs = getComputedStyle(e)
      let nw
      let nh
      let fit
      if (e.tagName === 'CANVAS') {
        nw = e.width
        nh = e.height
        fit = cs.objectFit
      } else if (e.tagName === 'IMG') {
        nw = e.naturalWidth
        nh = e.naturalHeight
        fit = cs.objectFit
      } else {
        const m = cs.backgroundImage.match(/url\("?(.*?)"?\)/)
        if (!m) {
          out.missing++
          continue
        }
        const img = new Image()
        img.src = m[1]
        try {
          await img.decode()
        } catch {
          out.missing++
          continue
        }
        nw = img.naturalWidth
        nh = img.naturalHeight
        fit = cs.backgroundSize.split(',')[0]
      }
      if (!nw || !nh) {
        out.missing++
        continue
      }
      out.frames++
      const [sx, sy] = fit === 'fill' || fit === undefined ? [r.width / nw, r.height / nh] : sizes(fit === 'none' ? '1px 1px' : fit, r.width, r.height, nw, nh)
      out.minDensity = Math.min(out.minDensity, 1 / sx, 1 / sy)
      out.worstAspect = Math.max(out.worstAspect, Math.abs(nw / nh / src - 1))
      out.worstStretch = Math.max(out.worstStretch, Math.abs(sx / sy - 1))
    }
    return out
  }, 1280 / 720)
}
check(7, 'Sharp filmstrip thumbnails', `each frame >= CSS size x ${DPR} x 0.95 natural px; aspect +-2%, not stretched; zoomed 4x: density doesn't drop`, async () => {
  const a = await thumbStats()
  await blur()
  for (let k = 0; k < 3; k++) await page.keyboard.press('Equal')
  await sleep(400)
  await waitThumbs(10000)
  await sleep(300)
  const b = await thumbStats()
  await page.keyboard.press('Digit0')
  const need = DPR * 0.95
  const okA = a.frames > 0 && a.minDensity >= need && a.worstAspect <= 0.02 && a.worstStretch <= 0.02
  const okB = b.frames > 0 && b.minDensity >= a.minDensity * 0.95 && b.minDensity >= need && b.worstStretch <= 0.02
  const d = (s) => `${s.frames} frames${s.missing ? ` (+${s.missing} not loaded)` : ''}, min ${r2(s.minDensity)} natural px per CSS px, aspect err ${r2(s.worstAspect * 100)}%, stretch ${r2(s.worstStretch * 100)}%`
  return [okA && okB, `fitted: ${d(a)}; zoomed 4x: ${d(b)}`]
})

// Group B
// The owner, 20 Dec: "I need a slightly bigger touch point" for clip edges: the zone inside each edge
// went from 6-8px to 10-14px (the gap just outside the edge grabs it too).
check(2, 'Edge hit zones, narrow clips stay deletable', '10-14px zone inside each edge; on a <24px clip each zone <=25% of it; middle click selects, Delete removes', async () => {
  const c1 = await tileByKey('c1#0')
  await page.mouse.click(c1.cx, c1.cy)
  await sleep(150)
  const s1 = await tileByKey('c1#0')
  const zl = await zoneWidth(s1, 'l', 20)
  const zr = await zoneWidth(s1, 'r', 20)
  await away()
  await page.keyboard.press('Escape')
  await sleep(450)
  const n0 = (await tilesNow()).length
  let nt = await tileByKey('c4#0')
  if (!nt) return [false, 'the 0.3 s clip (c4) is not on the timeline']
  const narrow = nt.w
  const mid = await cursorAfterHover(nt.cx, nt.cy)
  await page.mouse.click(nt.cx, nt.cy)
  await away()
  await sleep(200)
  nt = await tileByKey('c4#0')
  const selected1 = nt.on
  const nzl = await zoneWidth(nt, 'l', Math.max(2, nt.w))
  const nzr = await zoneWidth(nt, 'r', Math.max(2, nt.w))
  await away()
  await sleep(450)
  // Click its middle again while selected: it must stay selected (not start a trim).
  await page.mouse.click(nt.cx, nt.cy)
  await away()
  await sleep(200)
  const again = await tileByKey('c4#0')
  const selected2 = !!again?.on && Math.abs((again?.w ?? 0) - nt.w) < 1
  await blur()
  await page.keyboard.press('Delete')
  await sleep(400)
  const after = await tilesNow()
  const removed = !after.some((t) => t.key === 'c4#0') && after.length === n0 - 1
  const lim = narrow * 0.25
  const ok = zl >= 10 && zl <= 14 && zr >= 10 && zr <= 14 && narrow < 24 && nzl <= lim && nzr <= lim && selected1 && selected2 && removed
  return [ok, `c1 zones L ${zl}px R ${zr}px; narrow clip ${r2(narrow)}px wide (its middle is ${/ptl-clip/.test(mid.el) ? 'the clip' : mid.el}): zones L ${nzl}px R ${nzr}px (limit ${r2(lim)}px), selected on click ${selected1}, still selected on 2nd middle click ${selected2}, Delete removed it ${removed}`]
}, { reset: true })

// Group C: one trim drag gives 8, 9 and 10.
let trimSession = null
// Pointermove -> paint: from the event to the first animation frame after the DOM changed for it.
// base: a handler of our own writes an attribute on <html> (what an instant handler would get).
const latStart = (base) =>
  ev((b) => {
    const L = (window.__lat = { samples: [], pending: null, misses: 0, stop: false })
    const mo = new MutationObserver(() => {
      if (L.pending && L.pending.mut == null) L.pending.mut = performance.now()
    })
    if (b) mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-feel'] })
    else mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true })
    L.mo = mo
    window.addEventListener('pointermove', (L.h = () => {
      if (L.pending && L.pending.mut == null) L.misses++
      L.pending = { t0: performance.now(), mut: null }
      if (b) document.documentElement.dataset.feel = String(performance.now())
    }), { capture: true })
    const loop = () => {
      if (L.stop) return
      const p = L.pending
      const now = performance.now()
      if (p && p.mut != null) {
        L.samples.push(now - p.t0)
        L.pending = null
      } else if (p && now - p.t0 > 250) L.pending = null
      requestAnimationFrame(loop)
    }
    requestAnimationFrame(loop)
  }, base)
const latStop = () =>
  ev(() => {
    const L = window.__lat
    L.stop = true
    L.mo.disconnect()
    window.removeEventListener('pointermove', L.h, { capture: true })
    delete document.documentElement.dataset.feel
    return { samples: L.samples, misses: L.misses }
  })
const median = (a) => {
  const s = [...a].sort((x, y) => x - y)
  return s.length ? s[Math.floor(s.length / 2)] : Infinity
}
async function runTrimSession() {
  const c1 = await tileByKey('c1#0')
  await page.mouse.click(c1.cx, c1.cy)
  await away()
  await sleep(200)
  const t = await tileByKey('c1#0')
  const next0 = await tileByKey('c2#0')
  const lanes = () => ev(() => [...document.querySelectorAll('.tl-ruler, .ov-tracks, .ptl-clips, .tl-lane')].map((e) => Math.round(e.getBoundingClientRect().top * 10) / 10))
  const lanes0 = await lanes()
  const exclude = '.ptl-head, .ptl-clock, .tl-label, .side, .sidebar, aside, nav'
  // Baseline: the same measurement for a pointermove handler that writes the DOM directly.
  await latStart(true)
  for (let k = 0; k < 12; k++) {
    await page.mouse.move(400 + k * 7, 300)
    await sleep(30)
  }
  const base = await latStop()
  await page.mouse.move(t.right - 3, t.cy)
  await sleep(100)
  const texts0 = await ev((x) => window.__feel.textsSnapshot(x), exclude)
  await latStart(false)
  const x0 = t.right - 3
  const y0 = t.cy
  const snaps = {}
  await page.mouse.move(x0, y0)
  await page.mouse.down()
  const steps = 12
  for (let k = 1; k <= steps; k++) {
    await page.mouse.move(x0 - k * 7, y0)
    await sleep(30)
    if (k === 6 || k === steps) {
      await frames(2)
      snaps[k] = { texts: await ev((x) => window.__feel.textsSnapshot(x), exclude), lanes: await lanes(), next: await tileByKey('c2#0') }
    }
  }
  const lat = await latStop()
  await page.mouse.up()
  await sleep(300)
  trimSession = { lanes0, texts0, snaps, next0, lat, base, steps }
}
check(8, 'No layout shift and fast paint while trimming', 'other rows keep their y (+-0.5px); pointermove->paint median <16ms', async () => {
  if (!trimSession) await runTrimSession()
  const { lanes0, snaps, lat, base, steps } = trimSession
  let shift = 0
  for (const s of [snaps[6], snaps[steps]]) for (let i = 0; i < Math.max(lanes0.length, s.lanes.length); i++) shift = Math.max(shift, Math.abs((s.lanes[i] ?? 9999) - (lanes0[i] ?? 0)))
  const sm = [...lat.samples].sort((a, b) => a - b)
  const med = sm.length ? sm[Math.floor(sm.length / 2)] : Infinity
  const ok = shift <= 0.5 && med < 16
  return [ok, `max row shift ${fmtPx(shift)}; pointermove->paint median ${r2(med)}ms over ${sm.length} moves (p90 ${r2(sm[Math.floor(sm.length * 0.9)] ?? NaN)}ms, ${lat.misses} moves with no repaint; a direct DOM write in this browser: ${r2(median(base.samples))}ms)`]
}, { reset: true })
check(9, 'Trim readout while dragging an edge', 'a new length/delta readout shows during the drag and updates', async () => {
  const { texts0, snaps, steps } = trimSession
  const re = /(\d+:\d{2}(\.\d+)?|[+\-−]\s?\d+(\.\d+)?\s?s?\b|\b\d+(\.\d+)?\s?s\b)/
  const fresh = (list) => list.filter((s) => !texts0.includes(s) && re.test(s))
  const a = fresh(snaps[6].texts)
  const b = fresh(snaps[steps].texts)
  const updates = b.some((s) => !a.includes(s))
  return [a.length > 0 && updates, a.length ? `readout "${a.slice(0, 2).join(' | ')}" -> "${b.slice(0, 2).join(' | ')}" (updates: ${updates})` : 'no readout appeared during the drag']
})
check(10, 'Trimming ripples later clips live', 'the next clip moves before pointerup', async () => {
  const { next0, snaps, steps } = trimSession
  const dx = snaps[steps].next.x - next0.x
  return [dx < -1, `next clip moved ${fmtPx(dx)} during the drag (edge dragged ${steps * 7}px left)`]
})

check(11, 'Snapping to the playhead, N toggles it', 'edge released within 6px of the playhead lands on it (<=1.5px); with N off it does not; N flips the Snapping switch', async () => {
  const ruler = await rectOf('.tl-ruler')
  const trimTo = async (frac, offset) => {
    let c1 = await tileByKey('c1#0')
    // Playhead first (a ruler click also clears the selection), then ⌘-click the clip to select it without moving the playhead.
    await page.mouse.click(c1.x + c1.w * frac, ruler.cy)
    await sleep(200)
    const ph = await rectOf('.tl-playhead')
    await page.keyboard.down('Meta')
    await page.mouse.click(c1.x + c1.w * 0.3, c1.cy)
    await page.keyboard.up('Meta')
    await away()
    await sleep(200)
    c1 = await tileByKey('c1#0')
    const c2 = await tileByKey('c2#0')
    const phX = ph.cx
    const edge0 = (c1.right + c2.x) / 2
    const press = c1.right - 3
    // The pointer moves by as much as the edge should: the edge ends `offset` px past the playhead.
    await drag(press, c1.cy, press + (phX + offset - edge0), c1.cy, 10)
    await away()
    await sleep(400)
    const a = await tileByKey('c1#0')
    const b = await tileByKey('c2#0')
    const boundary = (a.right + b.x) / 2
    await page.keyboard.press('Escape')
    return { phX, boundary, off: boundary - phX }
  }
  const pressed = () => ev(() => document.querySelector('[aria-label="Snapping"]')?.getAttribute('aria-pressed'))
  const p0 = await pressed()
  const on = await trimTo(0.78, 6)
  await blur()
  await page.keyboard.press('n')
  await sleep(150)
  const p1 = await pressed()
  const off = await trimTo(0.6, 6)
  await page.keyboard.press('n')
  await sleep(100)
  const ok = Math.abs(on.off) <= 1.5 && Math.abs(off.off) >= 4 && p0 !== p1 && p0 !== null
  return [ok, `snapping on: edge ${fmtPx(on.off)} from playhead; after N (switch ${p0}->${p1}): edge ${fmtPx(off.off)} from playhead`]
}, { reset: true })

check(12, 'Comma / period nudge one frame (Shift: 10)', `. +1 frame (${r2(1 / FPS)}s), Shift+. +10 frames, , -1 frame (+-0.006s)`, async () => {
  await page.keyboard.press('Escape')
  const ruler = await rectOf('.tl-ruler')
  const c1 = await tileByKey('c1#0')
  await page.mouse.click(c1.x + c1.w * 0.25, ruler.cy)
  await away()
  await sleep(400)
  await blur()
  const vt = () => ev(() => window.__feel.activeVideo()?.currentTime ?? null)
  const t0 = await vt()
  await page.keyboard.press('Period')
  await sleep(250)
  const t1 = await vt()
  await page.keyboard.press('Shift+Period')
  await sleep(250)
  const t2 = await vt()
  await page.keyboard.press('Comma')
  await sleep(250)
  const t3 = await vt()
  if (t0 === null) return [false, 'no visible preview video to read the time from']
  const d1 = t1 - t0
  const d10 = t2 - t1
  const dc = t3 - t2
  const ok = Math.abs(d1 - 1 / FPS) < 0.006 && Math.abs(d10 - 10 / FPS) < 0.02 && Math.abs(dc + 1 / FPS) < 0.006
  const fr = (d) => `${d >= 0 ? '+' : ''}${r2(d * FPS)} frames`
  return [ok, `. ${fr(d1)}, Shift+. ${fr(d10)}, , ${fr(dc)}`]
}, { reset: true })

check(13, 'After ⌘B the left piece stays selected', 'left piece selected, right piece not', async () => {
  const c1 = await tileByKey('c1#0')
  await page.mouse.click(c1.cx, c1.cy)
  await away()
  await sleep(250)
  await blur()
  await page.keyboard.press('Meta+b')
  await sleep(500)
  const ts = (await tilesNow()).sort((a, b) => a.x - b.x)
  const k = ts.findIndex((t) => Math.abs(t.x - c1.x) < 2)
  const left = ts[k]
  const right = ts[k + 1]
  if (!left || !right || Math.abs(left.w - c1.w) < 2) return [false, 'the clip did not split']
  return [left.on && !right.on, `left piece selected ${left.on}, right piece selected ${right.on} (selected: ${ts.filter((t) => t.on).map((t) => t.key).join(', ') || 'none'})`]
})

check(14, 'Bare Z does not add a zoom; ⌘Z still undoes', 'zooms unchanged after Z; ⌘Z removes a just-added zoom', async () => {
  await page.keyboard.press('Escape')
  const count = () => ev(() => document.querySelectorAll('.tl-block.zoom').length)
  const n0 = await count()
  const j0 = (await saved()).clips.reduce((s, c) => s + (c.edit?.zooms?.length ?? 0), 0)
  await blur()
  await page.keyboard.press('z')
  await sleep(400)
  const n1 = await count()
  const j1 = (await saved()).clips.reduce((s, c) => s + (c.edit?.zooms?.length ?? 0), 0)
  await page.keyboard.press('Escape')
  const btn = page.locator('[data-tool="zoom"]')
  await btn.click()
  await sleep(300)
  const n2 = await count()
  await away()
  await blur()
  await page.keyboard.press('Meta+z')
  await sleep(400)
  const n3 = await count()
  const ok = n1 === n0 && j1 === j0 && n2 === n1 + 1 && n3 === n1
  return [ok, `zooms: before ${n0} (saved ${j0}), after Z ${n1} (saved ${j1}), after toolbar Zoom ${n2}, after ⌘Z ${n3}`]
}, { reset: true })

check(15, 'Move a zoom by its middle; resize by its edge', 'middle drag: length unchanged (+-1 frame) and moved; edge drag: length changes', async () => {
  const d = FIXTURE.zoom
  const z0 = clipOf(await saved(), 'c1').edit.zooms[0]
  const b0 = await rectOf('.tl-block.zoom')
  await drag(b0.cx, b0.cy, b0.cx + 40, b0.cy, 8)
  await away()
  await sleep(400)
  const z1 = clipOf(await saved(), 'c1').edit.zooms.find((z) => z.id === z0.id) ?? clipOf(await saved(), 'c1').edit.zooms[0]
  const b1 = await rectOf('.tl-block.zoom')
  const edgeR = await ev(() => window.__feel.rect(document.querySelector('.tl-block.zoom .edge.r')))
  const ex = edgeR && edgeR.w > 0 ? edgeR.cx : b1.right - 3
  await sleep(500)
  await drag(ex, b1.cy, ex + 30, b1.cy, 6)
  await away()
  await sleep(400)
  const z2 = clipOf(await saved(), 'c1').edit.zooms.find((z) => z.id === z0.id) ?? clipOf(await saved(), 'c1').edit.zooms[0]
  const L0 = zoomLen(z0, d)
  const L1 = zoomLen(z1, d)
  const L2 = zoomLen(z2, d)
  const moved = Math.abs(z1.t - z0.t) > 0.1
  const ok = moved && Math.abs(L1 - L0) <= 1 / FPS + 1e-6 && Math.abs(L2 - L1) > 2 / FPS
  return [ok, `middle drag +40px: t ${r2(z0.t)}->${r2(z1.t)}s, length ${r2(L0)}->${r2(L1)}s, block ${fmtPx(b0.w)}->${fmtPx(b1.w)}; edge drag +30px: length ${r2(L1)}->${r2(L2)}s`]
}, { reset: true })

check(16, 'Speed drag commits on release', 'clip widths unchanged during the drag (+-0.5px), changed after pointerup', async () => {
  const sb = await rectOf('.tl-block.speed')
  if (!sb) return [false, 'no speed block on the timeline']
  const w0 = await tilesNow()
  let during = 0
  const er = await ev(() => window.__feel.rect(document.querySelector('.tl-block.speed .edge.r')))
  const x0 = er && er.w > 0 ? er.cx : sb.right - 2
  await drag(x0, sb.cy, x0 + 40, sb.cy, 8, async () => {
    const w = await tilesNow()
    for (const t of w) {
      const o = w0.find((x) => x.key === t.key)
      if (o) during = Math.max(during, Math.abs(t.w - o.w), Math.abs(t.x - o.x))
    }
  })
  await away()
  await sleep(400)
  const w1 = await tilesNow()
  let after = 0
  for (const t of w1) {
    const o = w0.find((x) => x.key === t.key)
    if (o) after = Math.max(after, Math.abs(t.w - o.w), Math.abs(t.x - o.x))
  }
  return [during <= 0.5 && after > 1, `clips moved/resized up to ${fmtPx(during)} during the drag, ${fmtPx(after)} after release`]
}, { reset: true })

check(17, 'Right-click speed for a whole clip', 'menu has 0.5x, 2x, 4x; 2x halves the clip (+-5%); one ⌘Z restores (+-1px)', async () => {
  const before = await tileByKey('c3#0')
  let items = await openClipMenu('c3#0')
  const pat = { '0.5': /(^|[^\d.])0?\.5\s*[×x]|½/i, 2: /(^|[^\d.])2\s*[×x]/i, 4: /(^|[^\d.])4\s*[×x]/i }
  const find = (re) => items.find((i) => re.test(i.text) && !i.disabled)
  if (!find(pat[2])) {
    const sub = items.find((i) => /speed/i.test(i.text) && !i.disabled)
    if (sub) {
      await page.mouse.move(sub.cx, sub.cy)
      await sleep(250)
      items = await menuItems()
      if (!find(pat[2])) {
        await page.mouse.click(sub.cx, sub.cy)
        await sleep(250)
        items = await menuItems()
      }
    }
  }
  const has = Object.fromEntries(Object.entries(pat).map(([k, re]) => [k, !!find(re)]))
  const two = find(pat[2])
  if (!two) {
    await closeMenu()
    return [false, `no whole-clip speed items in the right-click menu (items: ${items.map((i) => i.text).join(' / ') || 'none'})`]
  }
  await page.mouse.click(two.cx, two.cy)
  await away()
  await sleep(500)
  const after = await tileByKey('c3#0')
  await blur()
  await page.keyboard.press('Meta+z')
  await sleep(500)
  const undone = await tileByKey('c3#0')
  // A clip is drawn 14px (CLIP_GAP) narrower than the time it takes up, so halve the slot, not the box.
  const SLOT_GAP = 14
  const ratio = (after.w + SLOT_GAP) / (before.w + SLOT_GAP)
  const ok = has['0.5'] && has[2] && has[4] && Math.abs(ratio - 0.5) <= 0.05 && Math.abs(undone.w - before.w) <= 1
  return [ok, `items 0.5x ${has['0.5']} 2x ${has[2]} 4x ${has[4]}; 2x: slot ${fmtPx(before.w + SLOT_GAP)}->${fmtPx(after.w + SLOT_GAP)} (x${r2(ratio)}); after ⌘Z ${fmtPx(undone.w)}`]
}, { reset: true })

check(18, 'Volume line on a clip (dim, not just mute)', 'a draggable volume line; dragging down lowers saved volume and shows a readout while dragging', async () => {
  const t = await tileByKey('c1#0')
  await page.mouse.move(t.cx, t.cy)
  await sleep(200)
  const line = await ev(() => {
    const tile = document.querySelector('.ptl-clip[data-key="c1#0"]')
    const c = [...tile.querySelectorAll('[class*="vol" i], [aria-label*="olume" i], [role="slider"], [data-tip*="olume" i], [title*="olume" i]')].map((e) => window.__feel.rect(e)).filter((r) => r.w > 0)
    c.sort((a, b) => b.w - a.w)
    return c[0] ?? null
  })
  if (!line || line.w < t.w * 0.5) {
    await away()
    return [false, line ? `volume element only ${fmtPx(line.w)} wide` : 'no volume line on the clip']
  }
  const exclude = '.ptl-head, .ptl-clock, .tl-label, .side, .sidebar, aside, nav'
  const texts0 = await ev((x) => window.__feel.textsSnapshot(x), exclude)
  let readout = []
  await drag(line.cx, line.cy, line.cx, line.cy + 15, 5, async (k) => {
    if (k === 4) readout = (await ev((x) => window.__feel.textsSnapshot(x), exclude)).filter((s) => !texts0.includes(s) && /(-?\d+(\.\d+)?\s?dB|\d+\s?%)/i.test(s))
  })
  await away()
  await sleep(300)
  const vs = clipOf(await saved(), 'c1').edit.videoSound
  const ok = vs.on && vs.volume < 0.99 && vs.volume > 0 && readout.length > 0
  return [ok, `saved volume ${r2(vs.volume)} (on ${vs.on}); readout while dragging: ${readout.length ? `"${readout[0]}"` : 'none'}`]
}, { reset: true })

check(19, 'Mute / Unmute in the right-click menu', 'menu item toggles the saved mute, both ways', async () => {
  let items = await openClipMenu('c1#0')
  let m = items.find((i) => /\b(un)?mute\b/i.test(i.text) && !i.disabled)
  if (!m) {
    await closeMenu()
    return [false, `no Mute item (items: ${items.map((i) => i.text).join(' / ')})`]
  }
  const label1 = m.text
  await page.mouse.click(m.cx, m.cy)
  await sleep(300)
  const on1 = clipOf(await saved(), 'c1').edit.videoSound.on
  items = await openClipMenu('c1#0')
  m = items.find((i) => /\b(un)?mute\b/i.test(i.text) && !i.disabled)
  const label2 = m?.text
  if (m) await page.mouse.click(m.cx, m.cy)
  else await closeMenu()
  await sleep(300)
  const on2 = clipOf(await saved(), 'c1').edit.videoSound.on
  return [on1 === false && on2 === true, `"${label1}" -> sound on ${on1}; "${label2 ?? 'n/a'}" -> sound on ${on2}`]
}, { reset: true })

// c3 starts at 12.75 s: c1 is 8 s, c2 6 s less its 0.5 s cut and 0.75 s saved by 1.5 s at 2x.
const C3_START = 12.75
check(20, 'Detach audio', `separate audio block at the clip start (${C3_START}s +-1 frame, or within 3px on screen), clip sound muted, survives reload`, async () => {
  const c3 = await tileByKey('c3#0')
  await page.mouse.click(c3.cx, c3.cy)
  await away()
  const before = await saved()
  const ids0 = allIds(before)
  const BLOCKS = () => [...document.querySelectorAll('.tl-block, [class*="audio"] > *')].filter((e) => !e.closest('.ptl-clips, .ov-tracks, .zoom-lane, .speed-lane, .tl-lane.text') && e.getBoundingClientRect().width > 0).map((e) => e.getBoundingClientRect().left)
  const blocks0 = await ev(BLOCKS)
  const items = await openClipMenu('c3#0')
  const det = items.find((i) => /detach/i.test(i.text) && !i.disabled)
  let via = 'menu'
  if (det) await page.mouse.click(det.cx, det.cy)
  else {
    await closeMenu()
    via = '⌥⌘B'
    await blur()
    await page.keyboard.press('Alt+Meta+b')
  }
  await away()
  await sleep(600)
  const find = async () => {
    const spec = await saved()
    const added = [...allIds(spec)].filter(([id]) => !ids0.has(id)).map(([, v]) => v).filter((v) => JSON.stringify(v.obj).includes(SHORT) || /audio|sound|music/i.test(v.at))
    const vs = clipOf(spec, 'c3')?.edit?.videoSound
    const t = await tileByKey('c3#0')
    const prev = (await tilesNow()).filter((x) => x.right <= (t?.x ?? 0) + 1).sort((a, b) => b.right - a.right)[0]
    const slotX = prev ? (prev.right + t.x) / 2 : t?.x
    const blocks = await ev(BLOCKS)
    const newBlock = blocks.filter((x) => !blocks0.some((y) => Math.abs(x - y) < 0.5)).find((x) => Math.abs(x - slotX) <= 3)
    return { added, muted: vs ? vs.on === false || vs.volume === 0 : false, newBlock }
  }
  const a = await find()
  const start = a.added[0] ? (a.added[0].obj.start ?? a.added[0].obj.t ?? null) : null
  await ev(() => window.__studioSave?.())
  await page.reload()
  await ready()
  const b = await find()
  const aligned = start !== null ? Math.abs(start - C3_START) <= 1 / FPS : a.newBlock !== undefined
  const ok = a.added.length > 0 && a.muted && aligned && b.added.length > 0 && b.muted
  return [ok, `via ${via}: new audio item ${a.added.length ? `${a.added[0].at} (start ${start})` : 'none'}, block at clip start ${a.newBlock !== undefined}, clip sound muted ${a.muted}; after reload: item ${b.added.length > 0}, muted ${b.muted}`]
}, { reset: true })

// Group: playback, skimming, markers (none of these change the project).
check(21, 'Timeline follows playback smoothly', 'over 3 s: never scrolls back, no jump >1/4 view width per frame, playhead stays visible', async () => {
  await page.keyboard.press('Escape')
  await blur()
  for (let k = 0; k < 3; k++) await page.keyboard.press('Equal')
  await sleep(300)
  const tl = await rectOf('.ptl .tl')
  const ruler = await rectOf('.tl-ruler')
  await page.mouse.click(tl.right - 40, ruler.cy)
  await away()
  await sleep(300)
  await page.locator('button[aria-label="Play"]').first().click()
  await away()
  const s = await ev(() => new Promise((res) => {
    const out = []
    const key = document.querySelector('.ptl-clip')?.dataset.key
    const t0 = performance.now()
    const f = () => {
      const tile = document.querySelector(`.ptl-clip[data-key="${key}"]`)
      const ph = document.querySelector('.tl-playhead')
      const tl = document.querySelector('.ptl .tl').getBoundingClientRect()
      out.push({ t: performance.now() - t0, x: tile ? tile.getBoundingClientRect().left : null, ph: ph ? ph.getBoundingClientRect().left : null, l: tl.left, r: tl.right, clock: document.querySelector('.ptl-clock')?.textContent ?? '' })
      if (performance.now() - t0 < 3000) requestAnimationFrame(f)
      else res(out)
    }
    requestAnimationFrame(f)
  }))
  await page.locator('button[aria-label="Pause"]').first().click().catch(() => {})
  await page.keyboard.press('Digit0')
  const w = tl.w
  let back = 0
  let jump = 0
  let hidden = 0
  for (let i = 1; i < s.length; i++) {
    if (s[i].x === null || s[i - 1].x === null) continue
    const d = s[i].x - s[i - 1].x // content moving right = scrolling back
    back = Math.max(back, d)
    jump = Math.max(jump, Math.abs(d))
  }
  for (const f of s) if (f.ph === null || f.ph < f.l - 1 || f.ph > f.r + 1) hidden++
  const advanced = s[0].clock !== s[s.length - 1].clock
  const ok = advanced && back <= 0.5 && jump <= w / 4 && hidden === 0
  return [ok, `${s.length} frames; clock ${s[0].clock.split('/')[0].trim()} -> ${s[s.length - 1].clock.split('/')[0].trim()}; biggest backwards move ${fmtPx(back)}; biggest jump ${fmtPx(jump)} (limit ${fmtPx(w / 4)}); frames with playhead off view ${hidden}`]
}, { reset: true })

// 20 Dec 2026, the owner: "when I click somewhere, the playhead should stay there. And then another
// playhead, kind of pseudo shadow playhead, can follow my actual cursor." Skimming used to move
// the playhead itself; now a shadow playhead (.tl-hover) follows the pointer as tightly as the
// playhead used to, and the playhead stays where it was.
check(22, 'Skimming tracks the pointer, layers preview', 'shadow playhead within max(1px, 1 frame) of the pointer at fit and zoomed out, the playhead stays put; skimming over a layer changes its video frame', async () => {
  const sw = page.locator('[aria-label="Skimming"]').first()
  if ((await sw.getAttribute('aria-pressed')) !== 'true') await sw.click()
  await away()
  await sleep(150)
  const pps = (await pxPerSec()) ?? 50
  const framePx = pps / FPS
  const clips0 = await rectOf('.ptl-clips')
  // Over the clips themselves; the empty add-media slot at the row's end is not part of the video.
  const lastRight = await ev(() => Math.max(...[...document.querySelectorAll('.ptl-clip')].map((e) => e.getBoundingClientRect().right)))
  const clips = { ...clips0, w: lastRight - clips0.x }
  let stayed = 0 // how far the playhead itself moved while skimming
  const measure = async () => {
    let worst = 0
    const ph0 = (await rectOf('.tl-playhead'))?.cx ?? null
    for (const f of [0.08, 0.21, 0.37, 0.52, 0.66, 0.8]) {
      const x = clips.x + clips.w * f
      await page.mouse.move(x, clips.cy, { steps: 2 })
      let ph = null
      for (let i = 0; i < 10; i++) {
        await sleep(40)
        ph = (await rectOf('.tl-hover'))?.cx ?? null
        if (ph !== null && Math.abs(ph - x) <= Math.max(1, framePx)) break
      }
      worst = Math.max(worst, ph === null ? Infinity : Math.abs(ph - x))
      const real = (await rectOf('.tl-playhead'))?.cx ?? null
      if (ph0 !== null && real !== null) stayed = Math.max(stayed, Math.abs(real - ph0))
    }
    return worst
  }
  const fit = await measure()
  await away()
  await blur()
  for (let k = 0; k < 3; k++) await page.keyboard.press('Minus')
  await sleep(250)
  const out = await measure()
  // Over the layer: its own video should step through its frames.
  const lb = await rectOf('.tl-block.layer')
  let lt = []
  if (lb) {
    for (const f of [0.25, 0.75]) {
      await page.mouse.move(lb.x + lb.w * f, lb.cy, { steps: 2 })
      await sleep(450)
      lt.push(await ev(() => {
        const v = document.querySelector('.layer-card[data-id="ly1"] video')
        const card = document.querySelector('.layer-card[data-id="ly1"]')
        const cs = card && getComputedStyle(card)
        return v ? { t: v.currentTime, shown: !!cs && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05 && card.getBoundingClientRect().width > 0 } : null
      }))
    }
  }
  await away()
  await sleep(150)
  if ((await sw.getAttribute('aria-pressed')) === 'true') await sw.click()
  await away()
  const expected = lb ? (lb.w * 0.5) / pps : 0
  const layerOk = lt.length === 2 && lt[0] && lt[1] && lt[0].shown && lt[1].shown && Math.abs(lt[1].t - lt[0].t - expected) < 0.25
  const lim = Math.max(1, framePx)
  const ok = fit <= lim && out <= lim && stayed <= 1 && layerOk
  return [ok, `shadow playhead fit: worst ${fmtPx(fit)}, zoomed out: worst ${fmtPx(out)} (limit ${fmtPx(lim)}); playhead moved ${fmtPx(stayed)} while skimming (limit 1px); layer video ${lt.map((x) => (x ? `${r2(x.t)}s${x.shown ? '' : ' (hidden)'}` : 'n/a')).join(' -> ')} (expected +${r2(expected)}s)`]
})

check(25, 'Chapter (marker) name field is styled', 'not the browser default: radius >=4px, padding >=4px, no inset border; matches the app\'s .text inputs', async () => {
  const mk = await rectOf('.tl-marker')
  if (!mk) return [false, 'no marker on the ruler']
  await page.mouse.click(mk.cx, mk.cy)
  await away()
  await page.waitForSelector('.marker-pop input', { timeout: 2000 }).catch(() => {})
  const m = await ev(() => {
    const inp = document.querySelector('.marker-pop input')
    if (!inp) return null
    const pick = (cs) => ({ radius: parseFloat(cs.borderTopLeftRadius) || 0, pad: parseFloat(cs.paddingLeft) || 0, border: cs.borderTopStyle, bw: parseFloat(cs.borderTopWidth) || 0, bg: cs.backgroundColor, h: parseFloat(cs.height) || 0 })
    const a = pick(getComputedStyle(inp))
    // The app's own .text field, made in the same pop-up for comparison, then taken out.
    const pop = inp.closest('.tl-pop') || document.body
    const f = document.createElement('div')
    f.className = 'field'
    const ref = document.createElement('input')
    ref.className = 'text'
    f.appendChild(ref)
    pop.appendChild(f)
    const b = pick(getComputedStyle(ref))
    f.remove()
    return { a, b }
  })
  await page.keyboard.press('Escape')
  if (!m) return [false, 'the marker pop-up has no name field']
  const { a, b } = m
  const styled = a.radius >= 4 && a.pad >= 4 && !/inset|outset/.test(a.border)
  const matches = Math.abs(a.radius - b.radius) <= 1 && a.bg === b.bg && Math.abs(a.pad - b.pad) <= 2
  return [styled && matches, `field: radius ${a.radius}px, padding ${a.pad}px, border ${a.bw}px ${a.border}, bg ${a.bg}; app .text: radius ${b.radius}px, padding ${b.pad}px, bg ${b.bg}`]
})

// 21 Dec (the owner): lanes keep one order (Zoom, Speed, Text, Sound) when you add things; this used to
// check that the row you added to jumped under the clips.
check(23, 'Lanes keep their order when you add things', 'after toolbar Zoom, then Text, then Zoom again: the first lane under the clips stays the same (Sound, then Zoom, since Glass; it was Zoom)', async () => {
  const order = []
  const zoomBtn = page.locator('[data-tool="zoom"]')
  await zoomBtn.click()
  await away()
  await sleep(450)
  order.push((await firstLane())[0])
  await page.locator('[data-tool="text"]').click()
  await sleep(200)
  const item = page.locator('.text-menu [role="menuitem"]').first()
  if (await item.count()) await item.click()
  else await page.keyboard.press('t')
  await sleep(200)
  await page.keyboard.press('Escape')
  await away()
  await sleep(450)
  order.push((await firstLane())[0])
  await zoomBtn.click()
  await away()
  await sleep(450)
  order.push((await firstLane())[0])
  const ok = !!order[0] && order[0] !== 'text' && order.every((o) => o === order[0])
  return [ok, `first lane after Zoom: ${order[0]}, after Text: ${order[1]}, after Zoom again: ${order[2]}`]
}, { reset: true })

check(24, 'Picture zoom takes 1.1x and zooms out below 1x', 'level input accepts 1.1 and 0.8 (saved); at 0.8x the recording\'s box gets smaller (<0.9 of the frame)', async () => {
  // Pop-ups scroll the panel under the video, so everything is found again each time.
  const ZB = '.zoom-lane .tl-block.zoom, .tl-block.zoom'
  const boxRatio = async () => {
    const zb = await stableRect(ZB)
    const ruler = await stableRect('.tl-ruler')
    await page.mouse.click(zb.cx, ruler.cy) // into the zoom's hold (also closes the pop-up)
    await away()
    await sleep(500)
    return ev(() => {
      // The recording's picture (with every transform on the way) against the frame's recording area.
      const z = document.querySelector('.stage .main-box > .zoom:not(.ghost)') || document.querySelector('.stage .zoom:not(.ghost)')
      const box = document.querySelector('.stage .screen')
      if (!z || !box) return null
      return z.getBoundingClientRect().width / box.getBoundingClientRect().width
    })
  }
  const setLevel = async (v) => {
    // Select the zoom (a press off the playhead, which sits at its middle) until its pop-up stays open.
    const inp = page.locator('.tl-pop input[aria-label="Zoom level"]').first()
    for (let k = 0; k < 3; k++) {
      const zb = await stableRect(ZB)
      await page.mouse.click(zb.x + zb.w * 0.3, zb.cy)
      await away()
      await sleep(700)
      if (await inp.count()) break
    }
    if (!(await inp.count())) return null
    await inp.click()
    await inp.fill(String(v))
    await inp.press('Enter')
    await sleep(250)
    await blur()
    return clipOf(await saved(), 'c1').edit.zooms[0].level
  }
  const l11 = await setLevel(1.1)
  if (l11 === null) return [false, 'no Zoom level field in the zoom pop-up']
  const r11 = await boxRatio()
  const l08 = await setLevel(0.8)
  const r08 = await boxRatio()
  const pct = (r) => (r === null ? 'n/a' : `${r2(r * 100)}%`)
  const ok = Math.abs(l11 - 1.1) < 0.001 && Math.abs(l08 - 0.8) < 0.001 && r08 !== null && r08 < 0.9
  return [ok, `typed 1.1 -> saved ${l11}, recording box ${pct(r11)} of the frame; typed 0.8 -> saved ${l08}, recording box ${pct(r08)} of the frame`]
}, { reset: true })

check(26, 'Import images (PNG and JPG)', 'import route makes a still recording for each; a PNG dropped on the timeline becomes a clip', async (fx) => {
  const send = (file, name) =>
    ev(async ([b64, n]) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
      const res = await fetch(`/api/recordings/import?name=${encodeURIComponent(n)}&clip=1`, { method: 'POST', body: new File([bytes], n) })
      return { status: res.status, body: await res.json().catch(() => null) }
    }, [fs.readFileSync(file).toString('base64'), name])
  const kindOf = (name) => {
    try {
      const e = JSON.parse(fs.readFileSync(path.join(RECORDINGS, name, 'events.json'), 'utf8'))
      return fs.existsSync(path.join(RECORDINGS, name, 'recording.mp4')) ? e.source?.kind : 'no video'
    } catch {
      return 'missing'
    }
  }
  const png = await send(fx.png, `${PREFIX}import.png`)
  const jpg = await send(fx.jpg, `${PREFIX}import-jpg.jpg`)
  const pk = png.body?.name ? kindOf(png.body.name) : `HTTP ${png.status} ${png.body?.error ?? ''}`
  const jk = jpg.body?.name ? kindOf(jpg.body.name) : `HTTP ${jpg.status} ${jpg.body?.error ?? ''}`
  // Dropped on the clips row, the way Finder would.
  const n0 = (await saved()).clips.length
  await ev(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const dt = new DataTransfer()
    dt.items.add(new File([bytes], 'zz-feel-drop.png', { type: 'image/png' }))
    const row = document.querySelector('.ptl-clips')
    const r = row.getBoundingClientRect()
    const o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.right - 10, clientY: r.top + r.height / 2 }
    row.dispatchEvent(new DragEvent('dragenter', o))
    row.dispatchEvent(new DragEvent('dragover', o))
    row.dispatchEvent(new DragEvent('drop', o))
  }, fs.readFileSync(fx.png).toString('base64'))
  let dropped = null
  for (let i = 0; i < 30 && !dropped; i++) {
    await sleep(300)
    const s = await saved()
    if (s.clips.length > n0) dropped = s.clips.find((c) => !FIXTURE.clips.some((f) => f.id === c.id))
  }
  const dk = dropped ? kindOf(dropped.media) : 'no new clip'
  const ok = pk === 'image' && jk === 'image' && dk === 'image'
  return [ok, `PNG -> ${pk}; JPG -> ${jk}; dropped PNG -> ${dk}`]
}, { reset: true })

// ---- Main ---------------------------------------------------------------------------------------
async function main() {
  const t0 = Date.now()
  cleanup()
  let fx
  try {
    fx = makeFixtures()
    writeProject()
    BASE = await startVite()
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
    context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: DPR })
    await context.addInitScript(PAGE_HELPERS)
    // Only our project shows in the sidebar, and nothing but it is ever written.
    await context.route('**/api/**', async (route) => {
      const req = route.request()
      const u = new URL(req.url())
      const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') {
        const res = await route.fetch()
        const list = (await res.json()).filter((p) => p.name === NAME)
        return route.fulfill({ response: res, json: list })
      }
      const pm = u.pathname.match(/^\/api\/projects\/([^/]+)/)
      if (pm && m !== 'GET' && !decodeURIComponent(pm[1]).startsWith(PREFIX)) return route.abort()
      if (pm && m === 'PUT') {
        const body = req.postData() || ''
        if (/"status"\s*:\s*"changes_requested"/.test(body)) return route.fulfill({ status: 409, body: '{}' })
      }
      if (u.pathname === '/api/projects' && m === 'POST') return route.abort()
      if (u.pathname.startsWith('/api/default-look') && m !== 'GET') return route.abort()
      if (u.pathname.startsWith('/api/export') && m !== 'GET') return route.abort()
      if (u.pathname === '/api/recordings/import' && !(u.searchParams.get('name') || '').startsWith(PREFIX)) return route.abort()
      return route.continue()
    })
    page = await context.newPage()
    // TIMELINE_THEME=light runs the checks on the light timeline (the owner's), dark is the default.
    if (process.env.TIMELINE_THEME) await page.addInitScript((t) => localStorage.setItem('demo-studio:timeline-theme', t), process.env.TIMELINE_THEME)
    page.on('dialog', (d) => d.dismiss().catch(() => {}))
    await page.goto(BASE)
    await ready({ thumbs: true })
    console.log(`Demo Studio feel test — ${BASE}, Chrome headless ${1440}x${900} @${DPR}x\n`)
    const only = (process.env.FEEL_ONLY || '').split(',').map((x) => x.trim()).filter(Boolean)
    let first = true
    for (const c of checks) {
      if (only.length && !only.includes(String(c.id))) continue
      try {
        if (c.reset || (only.length && first)) await reset()
        first = false
        if (c.id === 9 || c.id === 10) {
          if (!trimSession) await runTrimSession()
        }
        const [ok, measured] = await c.run(fx)
        report(c.id, c.name, ok ? 'PASS' : 'FAIL', measured, c.target)
      } catch (e) {
        report(c.id, c.name, 'FAIL', `error: ${String(e?.message ?? e).split('\n')[0]}`, c.target)
        try {
          await page.keyboard.press('Escape')
          await page.mouse.up()
        } catch {
          // ignore
        }
      }
    }
  } finally {
    try {
      await context?.unrouteAll({ behavior: 'ignoreErrors' }) // a request still on its way would throw as the browser closes
      await browser?.close()
    } catch {
      // ignore
    }
    stopVite()
    cleanup()
  }
  const passed = results.filter((r) => r.status === 'PASS').length
  const counted = results.filter((r) => r.status !== 'SKIP').length
  console.log(`\n${passed}/${counted} passed (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  process.exitCode = results.some((r) => r.status === 'FAIL') ? 1 : 0
}

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    stopVite()
    cleanup()
    process.exit(130)
  })
}
main().catch((e) => {
  console.error(e)
  stopVite()
  cleanup()
  process.exitCode = 1
})
