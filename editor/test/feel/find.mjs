#!/usr/bin/env node
// Demo Studio "find a word" in the transcript. Written before the box itself; the matching rules are in test/findwords.test.ts.
// Run: node test/feel/find.mjs   TR_ONLY=<n>[,<n>] runs only those.
//   1 Command-F or the button puts a box in the header, with the cursor in it, and nothing else moves
//   2 typing picks the first match from where you were, says how many, and goes there in the video
//   3 Enter and Shift-Enter go on and back, round the ends; the arrows do the same with the mouse
//   4 nothing found says so and picks nothing; Backspace in the box never cuts
//   5 Cut takes out that match only and Enter carries on from there; Undo puts it back
//   6 Esc closes the box and keeps the word picked, so Delete cuts it; then Esc lets go; then Esc closes the transcript
//   7 it fits in small windows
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
const OUT = path.join(ROOT, 'outputs')
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-find-'
const A = `${PREFIX}a`, TALK = `${PREFIX}talk`
const P = `${PREFIX}p`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- Thresholds ----------------------------------------------------------------------------
const T = {
  lead: [0.6, 1.4], // 2: s the playhead waits before the join
  seekTol: 0.15, // 2: s from the join after a clean cut
  words: 100, // 5: px of words in view at 1024x600
  video: 240, // 5: px the video is wide, at least, with the words open
  bar: 1, // 5: px the toolbar may grow by for the new button
}

// ---- Fixtures -------------------------------------------------------------------------------
const PITCH = 0.35, LEN = 0.3
const SENT = [[0.5, 'Welcome to the paint workshop.'], [3.6, 'First we sand the legs until smooth.'], [7.4, 'First, we sand the legs until smooth and wipe.'], [12, 'The blue paint goes on thin.'], [15.6, 'That is the whole job.']]
const WORDS = SENT.flatMap(([t, s]) => s.split(' ').map((text, i) => ({ t: +(t + i * PITCH).toFixed(3), end: +(t + i * PITCH + LEN).toFixed(3), text })))
const SPEECH = 'Welcome to the workshop. Today we are painting a small wooden chair. [[slnc 1200]] First we sand the legs until they feel smooth. [[slnc 1500]] First we sand the legs until they feel smooth, and then we wipe off the dust. [[slnc 1300]] The blue paint goes on in thin layers. [[slnc 900]] Purple elephants are dancing on the table. [[slnc 1200]] Wait an hour between coats, because wet paint pulls.'
const STUB = { [A]: { words: WORDS, source: 'video' } }
// The pauses between the sentences, as the server would find them.
const QUIET = SENT.map(([t, s], i) => ({ start: t + s.split(' ').length * PITCH - 0.03, end: SENT[i + 1]?.[0] ?? 20 }))

const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
const durOf = (f) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f]).toString())
function events(name, dur, w = 1280, h = 720, fps = 30) {
  fs.writeFileSync(path.join(REC, name, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-12-24T00:00:00Z', recorder: 'import', source: { kind: 'import', title: name, file: `${name}.mp4`, clip: true }, video: { file: 'recording.mp4', width: w, height: h, fps, duration: dur, codec: 'h264', cursorInVideo: true, hasAudio: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] }))
}
function tone(name, dur, size = '1280x720', fps = 30) {
  fs.mkdirSync(path.join(REC, name), { recursive: true })
  const [w, h] = size.split('x').map(Number)
  ff(['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${fps}:duration=${dur}`, '-f', 'lavfi', '-i', `sine=frequency=300:sample_rate=16000:duration=${dur}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', String(fps), '-c:a', 'aac', '-b:a', '48k', '-shortest', '-movflags', '+faststart', path.join(REC, name, 'recording.mp4')])
  events(name, dur, w, h, fps)
}
function speech(name) {
  const dir = path.join(REC, name), aiff = path.join(dir, 's.aiff'), wav = path.join(dir, 's.wav')
  fs.mkdirSync(dir, { recursive: true })
  execFileSync('say', ['-v', 'Samantha', '-r', '165', '-o', aiff, SPEECH])
  ff(['-i', aiff, '-af', 'apad=pad_dur=1', '-ar', '48000', '-ac', '2', wav])
  ff(['-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30:duration=${durOf(wav).toFixed(2)}`, '-i', wav, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-shortest', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
  fs.rmSync(aiff); fs.rmSync(wav)
  const d = durOf(path.join(dir, 'recording.mp4'))
  events(name, d, 640, 360)
  return d
}
const clip = (id, media, end, over = {}) => ({ id, media, edit: { trim: { start: 0, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 }, ...over }, fit: 'blur', useTest: false, cover: { enabled: false, height: 13, theme: 'light', label: 'Example', url: 'example.com' } })
const doc = (clips) => ({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips, edit: { overlays: [], sounds: [], music: [], boxes: [] }, zoom: { enabled: false, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look: { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] })
const DUR = 20
const one = (over) => [clip('c1', A, DUR, over)]
const hadOut = fs.existsSync(OUT)
function cleanup() {
  for (const d of [REC, PRJ, OUT]) if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true })
  if (!hadOut && fs.existsSync(OUT) && !fs.readdirSync(OUT).length) fs.rmSync(OUT, { recursive: true, force: true })
}

// ---- Vite -----------------------------------------------------------------------------------
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, 'localhost') })
let vite = null
async function startVite() {
  if (process.env.TR_URL) return process.env.TR_URL.replace(/\/$/, '')
  let port = 5471
  while (!(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const stopVite = () => { if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } } }

// ---- Runner ---------------------------------------------------------------------------------
const results = []
let browser, page, BASE
const report = (id, name, ok, measured, target) => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }
const ev = (fn, a) => page.evaluate(fn, a)
const until = (fn, a, ms = 6000) => page.waitForFunction(fn, a, { timeout: ms, polling: 50 }).then(() => true, () => false)
const f = (n, d = 2) => Number(n).toFixed(d)
const LIST = '[role="listbox"][aria-label="Transcript"]'
const HELP = () => {
  const list = () => document.querySelector('[role="listbox"][aria-label="Transcript"]')
  const words = () => [...(list()?.querySelectorAll('[role="option"]') ?? [])]
  const rect = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height } }
  const vis = (e) => !!e && e.getBoundingClientRect().width > 0 && getComputedStyle(e).visibility !== 'hidden'
  const btn = (re) => [...document.querySelectorAll('.preview button')].find((b) => vis(b) && re.test((b.getAttribute('aria-label') || b.textContent).replace(/\s+/g, ' ').trim()))
  const scroller = () => { for (let e = list(); e && e !== document.body; e = e.parentElement) if (/auto|scroll/.test(getComputedStyle(e).overflowY)) return e; return null }
  const isCut = (e) => /, cut$/.test(e.getAttribute('aria-label') || '')
  const struck = (e) => { for (let x = e; x && x !== list(); x = x.parentElement) if (/line-through/.test(getComputedStyle(x).textDecorationLine)) return true; return false }
  const clock = () => { const m = /(\d+):([\d.]+)/.exec(document.querySelector('.ptl-clock').textContent); return m[1] * 60 + +m[2] }
  const picked = () => words().map((w, i) => (w.getAttribute('aria-selected') === 'true' ? i : -1)).filter((i) => i >= 0)
  const now = () => words().findIndex((w) => w.getAttribute('aria-current') === 'true')
  window.__t = { list, words, rect, vis, btn, scroller, isCut, struck, clock, picked, now, text: (e) => e.textContent.trim() }
}
async function open(clips, { w = 1440, h = 900, words = true, name = P } = {}) {
  await page.goto('about:blank')
  await sleep(150)
  fs.writeFileSync(path.join(PRJ, `${name}.json`), JSON.stringify(doc(clips)))
  await page.setViewportSize({ width: w, height: h })
  await page.goto(BASE)
  await page.waitForSelector('.ptl', { timeout: 20000 })
  await until(() => [...document.querySelectorAll('.stage video')].some((v) => v.readyState >= 2), null, 10000)
  await sleep(400)
  if (words) { await openPage(); if (!(await until(() => window.__t.words().length > 0))) throw new Error('no words in the transcript') }
}
async function openPage() {
  if (!(await ev(() => { const b = window.__t.btn(/^Transcript$/); b?.click(); return !!b }))) throw new Error('no Transcript button in the tool list')
}
const centre = async (i) => { const r = await ev((i) => { const e = window.__t.words()[i]; const s = window.__t.scroller(); const q = e.getBoundingClientRect(), v = s.getBoundingClientRect(); if (q.top < v.top + 4 || q.bottom > v.bottom - 30) s.scrollTop += q.top - v.top - v.height / 3; const c = e.getClientRects()[0]; return { x: c.left + Math.min(c.width / 2, 12), y: c.top + c.height / 2 } }, i); await sleep(60); return ev((i) => { const c = window.__t.words()[i].getClientRects()[0]; return { x: c.left + Math.min(c.width / 2, 12), y: c.top + c.height / 2 } }, i) }
const click = async (i, opts) => { const c = await centre(i); if (opts?.shift) await page.keyboard.down('Shift'); await page.mouse.click(c.x, c.y); if (opts?.shift) await page.keyboard.up('Shift'); await sleep(80) }
async function drag(a, b) {
  await centre(a)
  const p = await centre(b); const q = await ev((i) => { const c = window.__t.words()[i].getClientRects()[0]; return { x: c.left + Math.min(c.width / 2, 12), y: c.top + c.height / 2 } }, a)
  await page.mouse.move(q.x, q.y); await page.mouse.down()
  for (let k = 1; k <= 8; k++) await page.mouse.move(q.x + ((p.x - q.x) * k) / 8, q.y + ((p.y - q.y) * k) / 8)
  await page.mouse.up(); await sleep(80)
}
const saved = async (name = P) => { await ev(() => window.__studioSave()); await sleep(150); return JSON.parse(fs.readFileSync(path.join(PRJ, `${name}.json`), 'utf8')) }
// A real mouse press, so focus moves as it does by hand.
const press = async (label) => { const q = await ev((l) => window.__t.rect(window.__t.btn(new RegExp(`^${l}`))), label); if (!q) return false; await page.mouse.click(q.x + q.w / 2, q.y + q.h / 2); await sleep(120); return true }
const pressCut = async () => { await page.locator('.tr-foot button', { hasText: 'Cut' }).click(); await sleep(120) } // the timeline's own cut marks are buttons called Cut too
const struckNow = () => ev(() => window.__t.words().map((w, i) => (window.__t.isCut(w) && window.__t.struck(w) ? i : -1)).filter((i) => i >= 0))
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const footer = () => ev(() => [...document.querySelectorAll('.tr-foot [role="status"]')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' '))
const undo = async () => { await page.keyboard.press('Meta+z'); await sleep(250) }
const BAR_WAS = { 1024: 110, 900: 146, 1280: 32 } // px: the toolbar's height before the Transcript button joined it
const ROUGH = /mid-sentence.*play it back/i

const FIND = '.preview input[aria-label="Find a word"]'
const box = () => ev((f) => { const e = document.querySelector(f); return e && { ...window.__t.rect(e), on: document.activeElement === e, v: e.value } }, FIND)
const says = () => ev(() => document.querySelector('.tr-find-count')?.textContent.trim() ?? '')
const picked = () => ev(() => window.__t.picked())
const clockNow = () => ev(() => window.__t.clock())
const type = async (t) => { await page.keyboard.type(t, { delay: 15 }); await sleep(120) }
const key = async (k) => { await page.keyboard.press(k); await sleep(120) }
const at = (i) => WORDS[i].t
const near = (a, b) => Math.abs(a - b) <= 0.15
const find = async (t) => { await key('Meta+f'); await type(t) }

const checks = [
  ['Opens in the header', 'the box is always there, focused by Command-F and by a click; Esc leaves it; the words move 1 px at most', async () => {
    await open(one())
    const top = () => ev(() => window.__t.rect(window.__t.words()[0]).y)
    const a = await top(); await key('Meta+f'); const b1 = await box(); const b = await top()
    await key('Escape'); const gone = await box()
    await page.locator(FIND).click(); const b2 = await box()
    return [!!b1?.on && !gone?.on && !!b2?.on && Math.abs(a - b) <= 1, `keys ${!!b1?.on}, left ${!gone?.on}, click ${!!b2?.on}, moved ${f(Math.abs(a - b))} px`]
  }],
  ['Typing goes to the first match', '"paint": word 3, "1 of 2", 1.55 s; from word 10 it is the later one; "sand the" is a phrase', async () => {
    await open(one()); await find('paint')
    const [p1, s1, c1] = [await picked(), await says(), await clockNow()]
    await open(one()); await click(10); await find('paint')
    const [p2, s2] = [await picked(), await says()]
    await open(one()); await find('sand the')
    const p3 = await picked()
    return [same(p1, [3]) && s1 === '1 of 2' && near(c1, at(3)) && same(p2, [23]) && s2 === '2 of 2' && same(p3, [7, 8]), `${p1} "${s1}" at ${c1}; ${p2} "${s2}"; ${p3}`]
  }],
  ['On and back', '"the" is words 2, 8, 15, 21, 29, round both ends, with the video following', async () => {
    await open(one()); await find('the')
    const seen = [await picked()], times = []
    for (let i = 0; i < 5; i++) { await key('Enter'); seen.push(await picked()); times.push(await clockNow()) }
    await key('Shift+Enter'); const back = await picked()
    await press('Next match'); const next = await picked(); await press('Previous match'); const prev = await picked()
    const want = [2, 8, 15, 21, 29, 2]
    return [same(seen.flat(), want) && times.every((t, i) => near(t, at(want[i + 1]))) && same(back, [29]) && same(next, [2]) && same(prev, [29]), `${seen.flat()}; back ${back}, arrows ${next} ${prev}; clock ${times}`]
  }],
  ['Nothing found', '"No match", nothing picked, no words cut by Backspace, and it recovers', async () => {
    await open(one()); await find('paintx')
    const [s1, p1] = [await says(), await picked()]
    await key('Backspace'); const [s2, p2, cut] = [await says(), await picked(), await struckNow()]
    for (let i = 0; i < 6; i++) await key('Backspace')
    const [s3, cut2] = [await says(), await struckNow()]
    return [/no match/i.test(s1) && !p1.length && s2 === '1 of 2' && same(p2, [3]) && !cut.length && !cut2.length && s3 === '', `"${s1}" ${p1.length} picked; "${s2}" ${p2}; emptied "${s3}", ${cut2.length} cut`]
  }],
  ['Cut and carry on', 'word 2 struck alone, Enter goes to 8, Undo puts 2 back', async () => {
    await open(one()); await find('the'); await pressCut()
    const [cut, b] = [await struckNow(), await box()]
    await key('Enter'); const p = await picked()
    await pressCut(); const both = await struckNow()
    await key('Escape'); await undo(); const left = await struckNow()
    return [same(cut, [2]) && !!b?.on && same(p, [8]) && same(both, [2, 8]) && same(left, [2]), `cut ${cut}, box ${b?.on ? 'keeps' : 'lost'} the cursor, next ${p}, cut ${both}, after Undo ${left}`]
  }],
  ['Esc, one thing at a time', 'the box lets go, emptied, with the word still picked; Delete cuts it; Esc lets go; Esc closes', async () => {
    await open(one()); await find('blue'); await key('Escape')
    const [b, p] = [await box(), await picked()]
    await key('Delete'); const cut = await struckNow()
    await key('Escape'); const [p2, still] = [await picked(), await ev(() => !!window.__t.list())]
    await key('Escape'); const gone = await ev(() => !window.__t.list())
    return [!b?.on && !b?.v && same(p, [22]) && same(cut, [22]) && !p2.length && still && gone, `box ${b?.on ? 'kept' : 'let go'}, picked ${p}, cut ${cut}, then ${p2.length} picked, then ${gone ? 'closed' : 'open'}`]
  }],
  ['Small windows', 'room for 80 px of typing at least, nothing past the panel, at 1440, 1024x600 and 900x800', async () => {
    const out = []; let ok = true
    for (const [w, h] of [[1440, 900], [1024, 600], [900, 800]]) {
      await open(one(), { w, h }); await find('the')
      const m = await ev((f) => { const e = document.querySelector(f), d = e.closest('.g-dock'), c = getComputedStyle(e), r = d.getBoundingClientRect(); const over = [...d.querySelectorAll('.tr-find *')].filter((x) => x.getBoundingClientRect().right > r.right + 0.5).length; return { room: e.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight), over, h: d.querySelector('.tr-find').getBoundingClientRect().height } }, FIND)
      if (m.room < 80 || m.over || m.h > 28.5) ok = false
      out.push(`${w}: ${f(m.room, 0)} px, ${m.over} over, ${f(m.h, 0)} high`)
    }
    return [ok, out.join('; ')]
  }],
]

async function main() {
  const t0 = Date.now()
  cleanup()
  try {
    fs.mkdirSync(REC, { recursive: true }); fs.mkdirSync(PRJ, { recursive: true })
    tone(A, DUR)
    BASE = await startVite()
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    await ctx.addInitScript(() => localStorage.removeItem('demo-studio:viewer-height'))
    await ctx.addInitScript(HELP)
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name === P) }) }
      if (m !== 'GET' && !decodeURIComponent(u.pathname + u.search).includes(PREFIX)) return route.abort()
      const tr = u.pathname.match(/^\/api\/recordings\/([^/]+)\/transcribe$/)
      const media = tr && decodeURIComponent(tr[1])
      if (media && STUB[media]) return route.fulfill({ json: m === 'GET' ? { state: 'idle' } : STUB[media] })
      if (u.pathname.includes(`/${A}/silences`)) return route.fulfill({ json: QUIET })
      return route.continue()
    })
    page = await ctx.newPage()
    console.log(`Demo Studio find a word — ${BASE}, Chrome headless`)
    console.log(`Thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.TR_ONLY || '').split(',').filter(Boolean).map(Number)
    for (const [i, [name, target, run]] of checks.entries()) {
      if (only.length && !only.includes(i + 1)) continue
      try { const [ok, measured] = await run(); report(i + 1, name, ok, measured, target) } catch (e) { report(i + 1, name, false, `error: ${String(e?.message ?? e).split('\n')[0]}`, target) }
    }
    await browser.close()
  } finally { stopVite(); cleanup() }
  const passed = results.filter(Boolean).length
  console.log(`\n${passed}/${results.length} passed (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  process.exitCode = passed === results.length ? 0 : 1
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopVite(); cleanup(); process.exit(130) })
main().catch((e) => { console.error(e); stopVite(); cleanup(); process.exitCode = 1 })
