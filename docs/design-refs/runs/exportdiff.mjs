// Renders the export page (?export=<project>) from two checkouts and compares the pixels.
// usage: node exportdiff.mjs <branchEditorDir> <mainEditorDir> <outDir>
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { createRequire } from 'node:module'
const [BRANCH, MAIN, OUT] = process.argv.slice(2)
const require = createRequire(path.join(BRANCH, 'package.json'))
const { chromium } = require('playwright-core')
const ROOT = path.resolve(BRANCH, '..')
const REC = path.join(ROOT, 'recordings'), PRJ = path.join(ROOT, 'projects')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
const mk = (name, w, h, dur) => {
  const d = path.join(REC, name); fs.mkdirSync(d, { recursive: true })
  ff(['-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=30:duration=${dur}`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15', '-movflags', '+faststart', path.join(d, 'recording.mp4')])
  fs.writeFileSync(path.join(d, 'events.json'), JSON.stringify({ version: 1, createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), recorder: 'import', source: { kind: 'import', title: name, file: name + '.mp4', clip: true }, video: { file: 'recording.mp4', width: w, height: h, fps: 30, duration: dur, codec: 'h264', cursorInVideo: true, hasAudio: false }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] }))
}
const ce = (trim, extra = {}) => ({ trim, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 }, ...extra })
const cov = (en, l) => ({ enabled: en, height: 13, theme: 'light', label: l, url: 'example.com', avatar: { kind: 'initial', text: 'E' } })
const ov = (id, text, preset, x, y, extra = {}) => ({ id, start: 0, end: 5, text, x, y, size: 3, weight: 'bold', preset, align: 'center', fadeIn: 0, fadeOut: 0, ...extra })
const look = { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }
const proj = (clips, edit, layers = []) => ({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips, edit: { sounds: [], music: [], boxes: [], overlays: [], ...edit }, zoom: { enabled: true, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look, comments: [], markers: [], layers })
const PA = 'zz-px-a', PB = 'zz-px-b'
function setup() {
  mk('zz-px-wide', 1280, 720, 5); mk('zz-px-tall', 590, 1280, 5)
  const A = proj([{ id: 'c1', media: 'zz-px-wide', edit: ce({ start: 0, end: 5 }), fit: 'blur', useTest: false, cover: cov(true, 'Demo tab') }],
    { overlays: [ov('t1', 'Plain title', 'plain', 0.5, 0.2), ov('t2', 'Name\nPlace and role', 'dark', 0.2, 0.8, { template: 'lower-third', align: 'left' }), ov('t3', 'Small note', 'light', 0.85, 0.1, { size: 1.6, weight: 'normal' }), ov('t4', 'Caption words here', 'plain', 0.5, 0.87, { caption: true }), ov('t5', 'Coloured', 'plain', 0.5, 0.5, { color: '#ff8a3d', shadow: false })], boxes: [{ id: 'b1', kind: 'blur', start: 0, end: 5, x: 0.1, y: 0.4, w: 0.2, h: 0.2 }] },
    [{ id: 'ly1', media: 'zz-px-tall', start: 0, end: 5, offset: 0, rate: 1, box: { x: 0.7, y: 0.45, w: 0.22, h: 0.5 }, fit: 'fit', radius: 2, shadow: 0.5, opacity: 1, sound: { on: false, volume: 1 }, layout: 'pip-bottom-right', track: 0 }])
  const B = proj([{ id: 'c1', media: 'zz-px-tall', edit: ce({ start: 0, end: 5 }), fit: 'blur', useTest: false, cover: cov(false, 'x'), device: { kind: 'iphone', color: 'dark' } }], {})
  fs.mkdirSync(PRJ, { recursive: true })
  fs.writeFileSync(path.join(PRJ, PA + '.json'), JSON.stringify(A)); fs.writeFileSync(path.join(PRJ, PB + '.json'), JSON.stringify(B))
}
function cleanup() { for (const d of [REC, PRJ]) for (const n of fs.readdirSync(d)) if (n.startsWith('zz-px-')) fs.rmSync(path.join(d, n), { recursive: true, force: true }) }
async function serve(dir, port) {
  const v = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: dir, stdio: 'ignore', detached: true })
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`http://localhost:${port}/api/projects`)).ok) return v } catch { /* wait */ } }
  throw new Error('vite did not start ' + dir)
}
const stop = (v) => { try { process.kill(-v.pid, 'SIGTERM') } catch { /* gone */ } }
async function shoot(browser, port, name, file) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.goto(`http://localhost:${port}/?export=${name}`)
  await page.waitForSelector('.stage', { timeout: 20000 })
  await sleep(1500)
  await page.evaluate(`(async () => { const s = window.__studio; await s.ready; s.frameTimes(30); await s.renderFrame(45) })()`)
  await sleep(500)
  await page.screenshot({ path: file })
  await ctx.close()
  return crypto.createHash('md5').update(fs.readFileSync(file)).digest('hex')
}
fs.mkdirSync(OUT, { recursive: true })
cleanup(); setup()
let v1, v2, browser
try {
  v1 = await serve(BRANCH, 5241); v2 = await serve(MAIN, 5242)
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--mute-audio'] })
  let bad = 0
  for (const n of [PA, PB]) {
    const a = await shoot(browser, 5241, n, path.join(OUT, `export-${n}-branch.png`))
    const b = await shoot(browser, 5242, n, path.join(OUT, `export-${n}-main.png`))
    console.log(`${a === b ? 'IDENTICAL' : 'DIFFERENT'}  ${n}  branch ${a.slice(0, 10)}  main ${b.slice(0, 10)}`)
    if (a !== b) bad++
  }
  process.exitCode = bad ? 1 : 0
} finally { await browser?.close(); if (v1) stop(v1); if (v2) stop(v2); cleanup() }
