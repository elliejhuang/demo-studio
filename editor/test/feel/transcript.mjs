#!/usr/bin/env node
// Demo Studio "edit by transcript" test (Ellie, 24 Dec 2026: "Edit by transcript, in the editor"). Written before the
// feature. FROZEN: fix the interface, not the numbers. Run: node test/feel/transcript.mjs   TR_ONLY=<n>[,<n>] runs only those.
// Contract: a "Transcript" button above Export opens it in a panel on the right. The words are [role=option] inside one
// [role=listbox] named "Transcript"; a cut word's name ends ", cut"; the word at the playhead has aria-current="true";
// a word said twice has data-rep. Buttons: "Cut", "Put back", "Next repeat", "Previous repeat", "Try again".
//   1 the words, in timeline order, as paragraphs broken at pauses, with clip names only when there are several clips
//   2 click a word: the playhead goes there; playing marks the current word and keeps it in view without moving the page
//   3 drag, shift-click and shift+arrows, then Delete / Backspace: one ordinary cut, edges between words; Undo takes it back
//   4 cut words stay, struck through and readable; Put back gives back all or part; cuts made elsewhere show too
//   5 repeats are marked and stepped through; nothing is cut by stepping
//   6 states: no speech, no sound, no model, transcribing (with how far), other error; Try again
//   7 7,000 words: opens, scrolls, selects and cuts without lag
//   8 keys: letters do nothing to the video, Delete cuts words and not the selected clip, Esc, Space, focus, names
//   9 layout: no page scroll at 1440x900 and 1280x700, nothing moves when words are picked, works in a narrow window
//  10 real speech (macOS say): cut a sentence, export, and it is gone from the video, which is shorter by the cut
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
const PREFIX = 'zz-words-'
const A = `${PREFIX}a`, B = `${PREFIX}b`, LONG = `${PREFIX}long`, TALK = `${PREFIX}talk`, BACK = `${PREFIX}back`
const P = `${PREFIX}p`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  seekTol: 0.15, // 2: s between the clock (tenths) and the word's start
  markShare: 0.9, // 2: share of samples, while playing, where the marked word is the one being said (± one word)
  viewShare: 0.95, // 2: share of samples where the marked word is in view
  contrast: 4.5, // 4: a cut word against what is behind it
  open: 1500, frameP95: 50, keyP95: 100, cutMs: 400, // 7: ms
  minWords: 120, // 9: px of words showing at 1280x700
  shift: 1, // 9: px anything may move when words are picked
  frames: 2.5, // 10: frames the export's length may be off by
  quietSlack: 0.03, // 10: s a cut edge may sit outside the quiet ffmpeg finds
}

// ---- Fixtures -------------------------------------------------------------------------------
const PITCH = 0.35, LEN = 0.3
const SENT = [[0.5, 'Welcome to the paint workshop.'], [3.6, 'First we sand the legs until smooth.'], [7.4, 'First, we sand the legs until smooth and wipe.'], [12, 'The blue paint goes on thin.'], [15.6, 'That is the whole job.']]
const WORDS = SENT.flatMap(([t, s]) => s.split(' ').map((text, i) => ({ t: +(t + i * PITCH).toFixed(3), end: +(t + i * PITCH + LEN).toFixed(3), text })))
const OTHER = ['Another', 'clip', 'speaks', 'here.'].map((text, i) => ({ t: 1 + i * PITCH, end: 1 + i * PITCH + LEN, text }))
const MANY = Array.from({ length: 7000 }, (_, i) => { const t = +(0.5 + i * 0.385).toFixed(3); const last = i % 45 === 44; return { t, end: +(t + (last ? 0.1 : 0.3)).toFixed(3), text: `word${(i * 7919) % 997}${last ? '.' : ''}` } })
const SPEECH = 'Welcome to the workshop. Today we are painting a small wooden chair. [[slnc 1200]] First we sand the legs until they feel smooth. [[slnc 1500]] First we sand the legs until they feel smooth, and then we wipe off the dust. [[slnc 1300]] The blue paint goes on in thin layers. [[slnc 900]] Purple elephants are dancing on the table. [[slnc 1200]] Wait an hour between coats, because wet paint pulls.'
const STUB = { [A]: { words: WORDS, source: 'video' }, [B]: { words: OTHER, source: 'video' }, [LONG]: { words: MANY, source: 'video' } }
let reply = null // a state to answer with instead: { status, body, wait, progress }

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
  let port = 5415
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
const press = (label, inside) => ev(([l, q]) => { const b = q ? [...document.querySelectorAll(`${q} button`)].find((x) => new RegExp(`^${l}`).test(x.textContent.trim())) : window.__t.btn(new RegExp(`^${l}`)); b?.click(); return !!b }, [label, inside]) // the timeline's cut marks are buttons called Cut too
const cutsOk = (cuts, i, j) => cuts.length === 1 && cuts[0].id && cuts[0].start >= WORDS[i - 1].end - 1e-3 && cuts[0].start <= WORDS[i].t + 1e-3 && cuts[0].end >= WORDS[j].end - 1e-3 && cuts[0].end <= WORDS[j + 1].t + 1e-3
const struckNow = () => ev(() => window.__t.words().map((w, i) => (window.__t.isCut(w) && window.__t.struck(w) ? i : -1)).filter((i) => i >= 0))
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

const checks = [
  ['The words, in order, in paragraphs', 'in the Transcript side panel; every word once, in timeline order; a paragraph per pause; clip names only with 2 clips', async () => {
    const bad = []
    await open(one())
    const a = await ev((n) => ({ text: window.__t.words().map(window.__t.text).join(' '), groups: window.__t.list().querySelectorAll('[role="group"]').length, side: !!window.__t.list().closest('.g-dock'), named: window.__t.list().textContent.includes(n) }), A)
    if (a.text !== WORDS.map((w) => w.text).join(' ')) bad.push(`text "${a.text.slice(0, 60)}"`)
    if (a.groups !== SENT.length) bad.push(`${a.groups} paragraphs`)
    if (!a.side) bad.push('not in the side panel')
    if (a.named) bad.push('names the only clip')
    await open([clip('c2', B, 6), clip('c1', A, DUR)])
    await until((n) => window.__t.words().length === n, WORDS.length + OTHER.length)
    const b = await ev(([x, y]) => ({ text: window.__t.words().map(window.__t.text).join(' '), names: [x, y].map((n) => window.__t.list().textContent.includes(n)) }), [A, B])
    if (b.text !== [...OTHER, ...WORDS].map((w) => w.text).join(' ')) bad.push(`two clips: "${b.text.slice(0, 60)}"`)
    if (!b.names.every(Boolean)) bad.push('clip names missing')
    return [!bad.length, bad.join('; ') || `${WORDS.length} words, ${a.groups} paragraphs; both clips named`]
  }],
  ['Click a word to go there; playing marks and follows it', `clock within ${T.seekTol}s; marked word right ≥${T.markShare * 100}% and in view ≥${T.viewShare * 100}% of samples; page does not scroll`, async () => {
    const bad = [], got = []
    await open([clip('c1', LONG, 2700)])
    for (const i of [20, 3000, 5]) { await click(i); const c = await ev(() => window.__t.clock()); if (Math.abs(c - MANY[i].t) > T.seekTol) bad.push(`word ${i}: clock ${c}, word ${MANY[i].t}`) }
    await click(3000)
    // Put the word near the foot of the view, so following it has to scroll.
    await ev(() => { const s = window.__t.scroller(), e = window.__t.words()[3000]; s.scrollTop += e.getBoundingClientRect().bottom - s.getBoundingClientRect().bottom + 40 })
    await sleep(200)
    const y0 = await ev(() => scrollY), s0 = await ev(() => window.__t.scroller().scrollTop)
    await page.keyboard.press('Space')
    const rows = await ev((ms) => new Promise((res) => { const out = []; const t0 = performance.now(); const id = setInterval(() => { const n = window.__t.now(); const e = window.__t.words()[n]; const s = window.__t.scroller().getBoundingClientRect(); const r = e?.getBoundingClientRect(); out.push({ t: window.__t.clock(), n, seen: !!r && r.top >= s.top - 2 && r.bottom <= s.bottom + 2 }); if (performance.now() - t0 > ms) { clearInterval(id); res(out) } }, 200) }), 16000)
    await page.keyboard.press('Space')
    const right = rows.filter((r) => { const k = Math.floor((r.t - 0.5) / 0.385); return Math.abs(r.n - k) <= 1 }).length / rows.length
    const seen = rows.filter((r) => r.seen).length / rows.length
    const y1 = await ev(() => scrollY), s1 = await ev(() => window.__t.scroller().scrollTop)
    if (rows.at(-1).t - rows[0].t < 5) bad.push('it did not play')
    if (right < T.markShare) bad.push(`right ${f(right * 100, 0)}%`)
    if (seen < T.viewShare) bad.push(`in view ${f(seen * 100, 0)}%`)
    if (y1 !== y0) bad.push(`page scrolled ${y1 - y0}`)
    if (s1 === s0) bad.push('the words never scrolled')
    got.push(`right ${f(right * 100, 0)}%, in view ${f(seen * 100, 0)}% of ${rows.length}, words scrolled ${f(s1 - s0, 0)}px, page ${y1 - y0}px`)
    return [!bad.length, bad.join('; ') || got.join('; ')]
  }],
  ['Select three ways, Delete cuts, Undo brings back', 'drag + Delete, shift-click + Backspace, shift+arrows + Delete, the Cut button: each saves one ordinary cut with its edges between words; ⌘Z removes it', async () => {
    const bad = []
    const ways = [
      ['drag', 6, 10, async () => { await drag(6, 10) }, 'Delete'],
      ['drag backwards over two paragraphs', 9, 14, async () => { await drag(14, 9) }, 'Backspace'],
      ['shift-click', 20, 24, async () => { await click(20); await click(24, { shift: true }) }, 'Backspace'],
      ['shift+arrows', 6, 8, async () => { await click(6); await page.keyboard.press('Shift+ArrowRight'); await page.keyboard.press('Shift+ArrowRight') }, 'Delete'],
      ['Cut button', 22, 23, async () => { await click(22); await click(23, { shift: true }) }, null],
    ]
    for (const [name, i, j, pick, key] of ways) {
      await open(one())
      await pick()
      const sel = await ev(() => window.__t.picked())
      if (!same(sel, span(i, j))) { bad.push(`${name}: picked ${sel}`); continue }
      if (key) await page.keyboard.press(key); else await press('Cut', '.tr-foot')
      await sleep(250)
      const d = await saved()
      if (!cutsOk(d.clips[0].edit.cuts, i, j) || d.clips.length !== 1) bad.push(`${name}: cuts ${JSON.stringify(d.clips.map((c) => c.edit.cuts))}`)
      const s = await struckNow()
      if (!same(s, span(i, j))) bad.push(`${name}: struck ${s}`)
      await page.keyboard.press('Meta+z'); await sleep(250)
      const u = await saved()
      if (u.clips[0].edit.cuts.length || (await struckNow()).length) bad.push(`${name}: Undo left ${u.clips[0].edit.cuts.length} cuts`)
    }
    // Two quick cuts are two steps.
    await open(one())
    await click(6); await page.keyboard.press('Delete'); await click(20); await page.keyboard.press('Delete'); await sleep(200)
    await page.keyboard.press('Meta+z'); await sleep(250)
    if (!same(await struckNow(), [6])) bad.push(`two cuts, one Undo: struck ${await struckNow()}`)
    return [!bad.length, bad.join('; ') || `${ways.length} ways, each one cut and one Undo step`]
  }],
  ['Cut words stay, and Put back', `struck through, contrast ≥${T.contrast} also while picked; Put back all, part, the clip's first words; timeline cuts and deleted stretches show`, async () => {
    const bad = []
    await open(one())
    await click(6); await click(10, { shift: true })
    if (await ev(() => !!window.__t.btn(/^Put back/))) bad.push('Put back offered with nothing cut')
    await page.keyboard.press('Delete'); await sleep(250)
    const contrast = () => ev(() => { const lum = (c) => { const v = c.map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] }; const p = (s) => (s.match(/[\d.]+/g) || []).map(Number); const e = window.__t.words()[8]; let bg = null; for (let x = e; x; x = x.parentElement) { const c = p(getComputedStyle(x).backgroundColor); if (c.length === 3 || c[3] > 0.99) { bg = c.slice(0, 3); break } } const [a, b] = [lum(p(getComputedStyle(e).color).slice(0, 3)), lum(bg)]; return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05) })
    const c1 = await contrast()
    if (!(await ev(() => !!window.__t.btn(/^Put back/)))) bad.push('no Put back after cutting')
    await click(8); const cMid = await contrast(); await press('Put back'); await sleep(250)
    let d = await saved()
    if (!same(await struckNow(), [6, 7, 9, 10]) || d.clips[0].edit.cuts.length !== 2) bad.push(`middle: struck ${await struckNow()}, ${d.clips[0].edit.cuts.length} cuts`)
    await click(5); await click(11, { shift: true }); await press('Put back'); await sleep(250)
    d = await saved()
    if ((await struckNow()).length || d.clips[0].edit.cuts.length) bad.push(`all: ${JSON.stringify(d.clips[0].edit.cuts)}`)
    await click(0); const c2 = Math.min(c1, cMid)
    if (c2 < T.contrast) bad.push(`contrast ${f(c2)}`)
    // The clip's first words: its start moves in, and Put back moves it out again.
    await click(3, { shift: true }); await page.keyboard.press('Delete'); await sleep(250)
    if (!same(await struckNow(), [0, 1, 2, 3])) bad.push(`first words: struck ${await struckNow()}`)
    await press('Put back'); await sleep(250); d = await saved()
    if ((await struckNow()).length || d.clips[0].edit.trim.start > 0.001) bad.push(`first words back: ${JSON.stringify(d.clips[0].edit)}`.slice(0, 120))
    await open(one({ cuts: [{ id: 'x', start: 11.9, end: 14.6 }] }))
    if (!same(await struckNow(), span(21, 26))) bad.push(`timeline cut: struck ${await struckNow()}`)
    await open([clip('c1', A, DUR, { trim: { start: 0, end: 11 } }), clip('c2', A, DUR, { trim: { start: 14.8, end: DUR } })])
    if (!same(await struckNow(), span(21, 26))) bad.push(`deleted stretch: struck ${await struckNow()}`)
    return [!bad.length, bad.join('; ') || `contrast ${f(c2)}; middle, all, first words, a timeline cut, a deleted stretch`]
  }],
  ['Repeats', 'both copies marked, nothing else; Next and Previous step through them; stepping cuts nothing; cutting one clears the marks', async () => {
    const bad = []
    await open(one())
    const marks = () => ev(() => window.__t.words().map((w, i) => (w.hasAttribute('data-rep') ? i : -1)).filter((i) => i >= 0))
    const want = [...span(5, 11), ...span(12, 18)]
    if (!same(await marks(), want)) bad.push(`marked ${await marks()}`)
    const said = await ev(() => window.__t.words()[6].getAttribute('aria-label') || '')
    if (!/said twice/i.test(said)) bad.push('a repeat has no name for screen readers')
    const steps = []
    for (const b of ['Next repeat', 'Next repeat', 'Next repeat', 'Previous repeat']) { if (!(await press(b))) bad.push(`no ${b}`); await sleep(120); steps.push((await ev(() => window.__t.picked())).filter((_, i, a) => !i || i === a.length - 1).join('-')) }
    if (!same(steps, ['5-11', '12-18', '5-11', '12-18'])) bad.push(`steps ${steps}`)
    if ((await saved()).clips[0].edit.cuts.length) bad.push('stepping cut something')
    await press('Previous repeat'); await sleep(100); await page.keyboard.press('Delete'); await sleep(250)
    if ((await marks()).length) bad.push(`after cutting one: ${await marks()}`)
    if (!same(await struckNow(), span(5, 11))) bad.push(`cut ${await struckNow()}`)
    return [!bad.length, bad.join('; ') || `2 stretches, steps ${steps.join(', ')}`]
  }],
  ['States', 'no speech, no sound, no model + Try again, another error + Try again, transcribing with how far; Try again then shows the words', async () => {
    const bad = [], seen = []
    const txt = () => ev(() => document.querySelector('.g-dock').textContent.replace(/\s+/g, ' '))
    for (const [name, r, re, again] of [
      ['no speech', { body: { words: [], source: 'video' } }, /no speech/i, false],
      ['no sound', { body: { words: [], source: null } }, /no sound/i, false],
      ['no model', { status: 500, body: { error: 'The speech model is missing (models/ggml-base.en.bin).' } }, /speech model.*ggml-base\.en\.bin/i, true],
      ['error', { status: 500, body: { error: 'ffmpeg: Invalid data' } }, /couldn.t/i, true],
      ['transcribing', { body: STUB[A], wait: 3000, progress: 0.42 }, /transcribing.*42\s?%/i, false],
    ]) {
      reply = r
      await open(one(), { words: false }); await openPage()
      const ok = await until((s) => new RegExp(s, 'i').test(document.querySelector('.g-dock').textContent.replace(/\s+/g, ' ')), re.source, 2500)
      if (!ok) bad.push(`${name}: "${(await txt()).slice(0, 120)}"`); else seen.push(name)
      if (again) {
        reply = null
        if (!(await press('Try again'))) bad.push(`${name}: no Try again`)
        else if (!(await until(() => window.__t.words().length > 0))) bad.push(`${name}: Try again brought no words`)
      } else if (await ev(() => !!window.__t.btn(/^Try again/))) bad.push(`${name}: Try again offered`)
      if (name === 'transcribing' && !(await until(() => window.__t.words().length > 0))) bad.push('transcribing: no words after')
      reply = null
    }
    return [!bad.length, bad.join('; ') || seen.join(', ')]
  }],
  ['7,000 words', `opens ≤${T.open}ms; scrolling and dragging p95 frame ≤${T.frameP95}ms; Shift+arrow p95 ≤${T.keyP95}ms; a cut ≤${T.cutMs}ms`, async () => {
    await open([clip('c1', LONG, 2700)], { words: false })
    const t0 = Date.now(); await openPage(); await until(() => window.__t.words().length === 7000, null, 15000); const openMs = Date.now() - t0
    const n = await ev(() => window.__t.words().length)
    await sleep(500)
    const p95 = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length * 0.95)]
    const scroll = await ev(() => new Promise((res) => { const s = window.__t.scroller(); const out = []; let k = 0, last = performance.now(); const go = (t) => { out.push(t - last); last = t; s.scrollTop += 300; if (++k < 80) requestAnimationFrame(go); else res(out.slice(1)) }; requestAnimationFrame(go) }))
    await click(3000)
    const c = await centre(3000)
    await ev(() => { window.__fr = []; let last = performance.now(); const go = (t) => { window.__fr.push(t - last); last = t; if (window.__fr) requestAnimationFrame(go) }; requestAnimationFrame(go) })
    await page.mouse.move(c.x, c.y); await page.mouse.down()
    for (let k = 1; k <= 40; k++) { await page.mouse.move(c.x + (k % 2) * 60, c.y + k * 2); await sleep(8) }
    await page.mouse.up()
    const dragF = await ev(() => { const x = window.__fr.slice(1); window.__fr = null; return x }).catch(() => [])
    const keys = await ev(async () => { const out = []; const el = window.__t.list(); el.focus({ preventScroll: true }); for (let i = 0; i < 25; i++) { const before = window.__t.list().getAttribute('aria-activedescendant'); const t = performance.now(); el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true })); await new Promise((r) => { const w = () => (window.__t.list().getAttribute('aria-activedescendant') !== before || performance.now() - t > 1000 ? r() : requestAnimationFrame(w)); w() }); out.push(performance.now() - t) } return out })
    const cut = await ev(async () => { const t = performance.now(); window.__t.list().dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', code: 'Delete', bubbles: true, cancelable: true })); while (!window.__t.list().querySelector('[aria-label$=", cut"]') && performance.now() - t < 3000) await new Promise((r) => requestAnimationFrame(r)); return performance.now() - t })
    const m = [openMs, p95(scroll), p95(dragF), p95(keys), cut]
    return [n === 7000 && m[0] <= T.open && m[1] <= T.frameP95 && m[2] <= T.frameP95 && m[3] <= T.keyP95 && m[4] <= T.cutMs, `${n} words; open ${m[0]}ms, scroll ${f(m[1], 0)}ms, drag ${f(m[2], 0)}ms, key ${f(m[3], 0)}ms, cut ${f(m[4], 0)}ms`]
  }],
  ['Keys, focus and names', 'letters change nothing; Delete cuts words though a clip was selected; focus survives the Cut button; Esc clears, then closes; Space plays; Tab shows a ring; names and a spoken result', async () => {
    const bad = []
    await open(one({ cuts: [{ id: 'x', start: 15.2, end: 15.4 }] }))
    // Select the first tile on the timeline, then words.
    await ev(() => { const t = document.querySelector('.ptl-tile, .ptl-clip'); t?.scrollIntoView?.({ block: 'nearest' }) })
    const tile = await ev(() => { const r = window.__t.rect(document.querySelector('.ptl-tile, .ptl-clip')); return r && { x: r.x + 60, y: r.y + 30 } })
    if (tile) await page.mouse.click(tile.x, tile.y)
    await sleep(300)
    if (!(await ev(() => !!window.__t.list()))) await openPage()
    const j0 = await saved()
    await click(6); await click(8, { shift: true })
    const before = await ev(() => ({ comment: !!document.querySelector('.comment-placing, .stage.commenting'), clock: window.__t.clock() }))
    for (const k of ['t', 'c', 'm', 'i', 'o', 'x', 'j', 'l', 'k', 's', 'n', 'z', 'p', '+', '-', '0', ',', '.']) await page.keyboard.press(k)
    await sleep(400)
    const j1 = await saved()
    const strip = (d) => JSON.stringify([d.clips, d.edit, d.markers, d.comments])
    if (strip(j0) !== strip(j1)) bad.push('a letter changed the project')
    const after = await ev(() => ({ comment: !!document.querySelector('.comment-placing, .stage.commenting'), clock: window.__t.clock(), sel: window.__t.picked().length }))
    if (after.comment !== before.comment || Math.abs(after.clock - before.clock) > 0.05) bad.push(`a letter did something: ${JSON.stringify(after)}`)
    await page.keyboard.press('Delete'); await sleep(250)
    let d = await saved()
    if (d.clips.length !== 1 || !same(await struckNow(), [6, 7, 8]) || Math.abs(d.clips[0].edit.trim.end - DUR) > 0.01) bad.push(`Delete: struck ${await struckNow()}, ${d.clips.length} clips`)
    const spoken = await ev(() => [...document.querySelectorAll('.g-dock [role="status"], .g-dock [aria-live]')].map((e) => e.textContent).join(' '))
    if (!/cut 3 words/i.test(spoken)) bad.push(`spoken "${spoken.slice(0, 60)}"`)
    // Delete right after the mouse pressed Cut still goes to the words.
    await click(20); await press('Cut', '.tr-foot'); await sleep(200); await page.keyboard.press('Delete'); await sleep(250)
    d = await saved()
    if (d.clips.length !== 1 || !same(await struckNow(), [6, 7, 8, 20])) bad.push(`Delete after the Cut button: struck ${await struckNow()}`)
    if (!(await ev(() => document.activeElement === window.__t.list()))) bad.push('focus left the words after Cut')
    await click(2); await page.keyboard.press('Space'); await sleep(900)
    const playing = await ev(() => window.__t.clock()); await page.keyboard.press('Space')
    if (playing < WORDS[2].t + 0.3) bad.push('Space did not play')
    await click(2); await page.keyboard.press('Escape'); await sleep(100)
    if (!(await ev(() => !!window.__t.list() && !window.__t.picked().length))) bad.push('Esc did not clear the words first')
    await page.keyboard.press('Escape'); await sleep(200)
    if (await ev(() => !!window.__t.list())) bad.push('a second Esc did not close it')
    await openPage(); await sleep(200)
    let ring = null
    for (let i = 0; i < 40 && !ring; i++) { await page.keyboard.press('Tab'); ring = await ev(() => { if (document.activeElement !== window.__t.list()) return null; return { ok: true } }) }
    if (!ring) bad.push('Tab never reaches the words')
    await page.keyboard.press('ArrowRight'); await sleep(80)
    const a11y = await ev(() => { const l = window.__t.list(); const id = l.getAttribute('aria-activedescendant'); const e = id && document.getElementById(id); const cs = e && getComputedStyle(e); return { multi: l.getAttribute('aria-multiselectable'), active: !!e && e.getAttribute('role') === 'option', ring: !!cs && cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2, tab: l.tabIndex } })
    if (a11y.multi !== 'true' || !a11y.active || !a11y.ring || a11y.tab !== 0) bad.push(JSON.stringify(a11y))
    return [!bad.length, bad.join('; ') || 'all']
  }],
  ['Layout', `1440x900 and 1280x700: page does not scroll, the panel ends with the window, ≥${T.minWords}px of words, nothing moves >${T.shift}px when words are picked, the tool list clears the timeline; 900 wide: opens under the timeline`, async () => {
    const bad = [], got = []
    for (const [w, h] of [[1440, 900], [1280, 700]]) {
      await open(one(), { w, h, words: false })
      const list = await ev(() => { const b = [...document.querySelectorAll('.side-col.left .g-tool')].at(-1).getBoundingClientRect(); return { b: b.bottom, tl: document.querySelector('.work').getBoundingClientRect().top } })
      if (list.b > list.tl) bad.push(`${w}: tool list ends ${f(list.b, 0)}, timeline starts ${f(list.tl, 0)}`)
      await openPage(); await until(() => window.__t.words().length > 0)
      const m = () => ev(() => { const s = window.__t.scroller().getBoundingClientRect(); const w0 = window.__t.words()[0].getBoundingClientRect(); return { page: document.documentElement.scrollHeight - innerHeight, col: document.querySelector('.g-dock').getBoundingClientRect().bottom, vid: document.querySelector('.stage-wrap').getBoundingClientRect().bottom, sT: s.top, sB: s.bottom, x: w0.left, y: w0.top, tl: document.querySelector('.work').getBoundingClientRect().top } })
      const a = await m(); await click(6); await click(8, { shift: true }); const b = await m()
      if (a.page > 1) bad.push(`${w}: page scrolls ${a.page}px`)
      if (a.col > h + 1) bad.push(`${w}: panel ends ${f(a.col - h, 0)}px below the window`)
      if (a.sB - a.sT < T.minWords) bad.push(`${w}: ${f(a.sB - a.sT, 0)}px of words`)
      const mv = Math.max(...['sT', 'sB', 'x', 'y', 'tl', 'col'].map((k) => Math.abs(a[k] - b[k])))
      if (mv > T.shift) bad.push(`${w}: moved ${f(mv, 1)}px`)
      got.push(`${w}: ${f(a.sB - a.sT, 0)}px of words, moved ${f(mv, 1)}px`)
    }
    await open(one(), { w: 900, h: 800, words: false }); await openPage()
    if (!(await until(() => window.__t.words().length > 0 && window.__t.vis(window.__t.words()[0]), null, 3000))) bad.push('900: no words')
    else { await click(6); await page.keyboard.press('Delete'); await sleep(200); if (!same(await struckNow(), [6])) bad.push('900: Delete did not cut') }
    return [!bad.length, bad.join('; ') || got.join('; ')]
  }],
  ['Real speech: cut a sentence, export, it is gone', `edges within ${T.quietSlack}s of quiet; video shorter by the cut (±${T.frames} frames); whisper hears the sentences around it and not the one cut`, async () => {
    const dur = speech(TALK)
    await open([clip('c1', TALK, dur)], { words: false }); await openPage()
    if (!(await until(() => window.__t.words().length > 0, null, 60000))) throw new Error('no words')
    const ij = await ev(() => { const w = window.__t.words().map((e) => window.__t.text(e).toLowerCase()); return [w.findIndex((x) => x.startsWith('purple')), w.findIndex((x) => x.startsWith('table')), w.join(' ')] })
    if (ij[0] < 0 || ij[1] < ij[0]) throw new Error(`the sentence is not there: ${ij[2]}`)
    const reps = await ev(() => window.__t.words().filter((e) => e.hasAttribute('data-rep')).length)
    await click(ij[0]); await click(ij[1], { shift: true }); await page.keyboard.press('Delete'); await sleep(300)
    const d = await saved(); const cuts = d.clips[0].edit.cuts
    if (cuts.length !== 1) return [false, `cuts ${JSON.stringify(cuts)}`]
    const log = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${path.join(REC, TALK, 'recording.mp4')}" -af "highpass=f=200,lowpass=f=3400,silencedetect=noise=-35dB:d=0.1" -f null - 2>&1`]).toString()
    const quiet = []; for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) { if (m[1] === 'start') quiet.push([+m[2], Infinity]); else quiet.at(-1)[1] = +m[2] }
    const inQuiet = (t) => quiet.some(([a, b]) => t >= a - T.quietSlack && t <= b + T.quietSlack)
    const res = await fetch(`${BASE}/api/export?name=${P}&width=640&fps=30`, { method: 'POST' })
    if (!res.ok) throw new Error(`export: ${await res.text()}`)
    let st; for (let i = 0; i < 600; i++) { await sleep(300); st = await (await fetch(`${BASE}/api/export`)).json(); if (st.state !== 'running') break }
    if (st.state !== 'done') throw new Error(`export ${st.state}: ${st.error}`)
    const file = path.isAbsolute(st.file) ? st.file : path.join(OUT, st.file); const outDur = durOf(file); const want = dur - (cuts[0].end - cuts[0].start)
    if (process.env.TR_KEEP) fs.copyFileSync(file, process.env.TR_KEEP)
    fs.mkdirSync(path.join(REC, BACK), { recursive: true }); fs.copyFileSync(file, path.join(REC, BACK, 'recording.mp4')); events(BACK, outDur, 640, 360)
    const heard = (await (await fetch(`${BASE}/api/recordings/${BACK}/transcribe`, { method: 'POST' })).json()).words.map((w) => w.text).join(' ')
    const off = Math.abs(outDur - want) * 30
    const ok = inQuiet(cuts[0].start) && inQuiet(cuts[0].end) && off <= T.frames && !/purple|elephant|dancing/i.test(heard) && /thin layers/i.test(heard) && /wait an hour/i.test(heard) && reps >= 12
    return [ok, `cut ${f(cuts[0].start)}-${f(cuts[0].end)} (in quiet ${inQuiet(cuts[0].start)}/${inQuiet(cuts[0].end)}); ${f(dur)}s -> ${f(outDur)}s, wanted ${f(want)}s (${f(off, 1)} frames off); ${reps} repeated words; heard "…${heard.slice(heard.search(/the blue/i))}"`]
  }],
]

async function main() {
  const t0 = Date.now()
  cleanup()
  try {
    fs.mkdirSync(REC, { recursive: true }); fs.mkdirSync(PRJ, { recursive: true })
    tone(A, DUR); tone(B, 6); tone(LONG, 2700, '320x180', 5)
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
      if (media && STUB[media]) {
        if (m === 'GET') return route.fulfill({ json: reply?.progress !== undefined ? { state: 'running', progress: reply.progress } : { state: 'idle' } })
        const r = reply ?? { body: STUB[media] }
        if (r.wait) await sleep(r.wait)
        return route.fulfill({ status: r.status ?? 200, json: r.body }).catch(() => {})
      }
      return route.continue()
    })
    page = await ctx.newPage()
    console.log(`Demo Studio transcript test — ${BASE}, Chrome headless`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.TR_ONLY || '').split(',').filter(Boolean).map(Number)
    for (const [i, [name, target, run]] of checks.entries()) {
      if (only.length && !only.includes(i + 1)) continue
      reply = null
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
