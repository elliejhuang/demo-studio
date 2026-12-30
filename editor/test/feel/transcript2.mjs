#!/usr/bin/env node
// Demo Studio "edit by transcript", second round: what a separate checker found wrong. Written before the fixes.
// Run: node test/feel/transcript2.mjs   TR_ONLY=<n>[,<n>] runs only those. transcript.mjs (locked) has the rest.
//   1 every word of a spoken clip can be cut: it is struck, each saved cut has a length, and the footer owns up when a cut isn't at a pause
//   2 cut mid-sentence: the footer says to play it back and the playhead waits about 1 s before the join; a whole sentence is as before
//   3 Put back leaves a pause cut beside the word alone
//   4 after Undo the footer no longer says "Cut" or "Put back"
//   5 small and tall windows: the Transcript button is on the toolbar, and the video, the words and Cut are in view together
//   6 Esc after a repeat arrow clears the picked words; a second Esc closes the transcript
//   7 one sentence said twice is "1 repeat"; the box round the last word is for the keyboard only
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
const PREFIX = 'zz-words2-'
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
  let port = 5435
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
const press = async (label, inside) => { const q = await ev(([l, s]) => window.__t.rect(s ? [...document.querySelectorAll(`${s} button`)].find((x) => new RegExp(`^${l}`).test(x.textContent.trim())) : window.__t.btn(new RegExp(`^${l}`))), [label, inside]); if (!q) return false; await page.mouse.click(q.x + q.w / 2, q.y + q.h / 2); await sleep(120); return true }
const struckNow = () => ev(() => window.__t.words().map((w, i) => (window.__t.isCut(w) && window.__t.struck(w) ? i : -1)).filter((i) => i >= 0))
const span = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const footer = () => ev(() => [...document.querySelectorAll('.tr-foot [role="status"]')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).join(' '))
const undo = async () => { await page.keyboard.press('Meta+z'); await sleep(250) }
const BAR_WAS = { 1024: 110, 900: 146, 1280: 32 } // px: the toolbar's height before the Transcript button joined it
const ROUGH = /mid-sentence.*play it back/i

const checks = [
  ['Every word of a spoken clip can be cut', 'exactly the picked word struck; saved cuts run forward; "Cut 1 word"; mid-sentence said when, and only when, an edge is not in a pause of its own', async () => {
    const dur = speech(TALK)
    await open([clip('c1', TALK, dur)], { words: false }); await openPage()
    if (!(await until(() => window.__t.words().length > 0, null, 90000))) throw new Error('no words')
    const log = execFileSync('sh', ['-c', `ffmpeg -hide_banner -nostats -i "${path.join(REC, TALK, 'recording.mp4')}" -af "highpass=f=300,lowpass=f=3400,silencedetect=noise=-35dB:d=0.25" -f null - 2>&1`]).toString()
    const quiet = []; for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) { if (m[1] === 'start') quiet.push([+m[2], Infinity]); else quiet.at(-1)[1] = +m[2] }
    const inQ = (t) => quiet.findIndex(([a, b]) => t >= a - 0.03 && t <= b + 0.03)
    const texts = await ev(() => window.__t.words().map(window.__t.text))
    const bad = []; let rough = 0
    await sleep(500)
    const one = async (i, j) => {
      await click(i); if (j > i) await click(j, { shift: true })
      await page.keyboard.press('Delete'); await sleep(120)
      const c = (await saved()).clips[0].edit, s = await struckNow(), said = await footer(), name = texts.slice(i, j + 1).join(' ')
      if (!same(s, span(i, j))) bad.push(`"${name}": struck ${s.map((k) => texts[k]).join(' ') || 'nothing'}`)
      if (!c.cuts.length || c.cuts.some((x) => x.end <= x.start)) bad.push(`"${name}": ${JSON.stringify(c.cuts.map((x) => [x.start, x.end]))}`)
      if (!new RegExp(`^cut ${j - i + 1} word`, 'i').test(said)) bad.push(`"${name}": says "${said}"`)
      const [a, b] = [c.cuts[0]?.start ?? 0, c.cuts.at(-1)?.end ?? 0]
      const clean = (a <= 0.01 || inQ(a) >= 0) && (b >= dur - 0.01 || inQ(b) >= 0) && !(inQ(a) >= 0 && inQ(a) === inQ(b))
      if (clean === ROUGH.test(said)) bad.push(`"${name}" ${clean ? 'is at pauses' : 'is not at pauses'}: says "${said}"`)
      if (!clean) rough++
      await undo()
      if ((await struckNow()).length) bad.push(`"${name}": Undo left it cut`)
    }
    for (let i = 0; i < texts.length; i++) await one(i, i)
    const w = texts.map((x) => x.toLowerCase().replace(/[^a-z]/g, ''))
    const blue = w.indexOf('blue')
    await one(blue - 2, blue); await one(blue - 1, blue)
    const before = rough; await one(w.indexOf('purple'), w.indexOf('table')); if (rough !== before) bad.push('a whole sentence between pauses is called mid-sentence')
    return [!bad.length, bad.length ? `${bad.length}: ${bad.slice(0, 5).join('; ')}` : `${texts.length} words one by one and two phrases, ${rough} said to be mid-sentence; a whole sentence not`]
  }],
  ['Cut mid-sentence', `footer says so; the playhead ${T.lead.join(' to ')} s before the join and Space plays across it; a whole sentence: the count, the seconds, the playhead at the join`, async () => {
    const bad = [], got = []
    await open(one())
    await click(6); await click(8, { shift: true }); await page.keyboard.press('Delete'); await sleep(300)
    const said = await footer(), join = (await saved()).clips[0].edit.cuts[0].start, at = await ev(() => window.__t.clock())
    if (!ROUGH.test(said) || !/cut 3 words/i.test(said)) bad.push(`says "${said}"`)
    if (join - at < T.lead[0] || join - at > T.lead[1]) bad.push(`playhead ${f(join - at)} s before the join`)
    const fits = await ev(() => { const e = document.querySelector('.tr-foot [role="status"]'), p = e.closest('.tr-foot').getBoundingClientRect(), r = e.getBoundingClientRect(); return e.scrollWidth <= e.clientWidth + 1 && e.scrollHeight <= e.clientHeight + 1 && r.top >= p.top - 0.5 && r.bottom <= p.bottom + 0.5 })
    if (!fits) bad.push('the footer cuts the sentence off')
    await page.keyboard.press('Space'); await sleep(2600); const later = await ev(() => window.__t.clock()); await page.keyboard.press('Space')
    if (later < join + 0.2) bad.push(`Space got to ${later}, the join is at ${f(join)}`)
    got.push(`"${said}", ${f(join - at)} s before, played to ${later}`)
    await open(one()); await click(21); await click(26, { shift: true }); await page.keyboard.press('Delete'); await sleep(300)
    const s2 = await footer(), c2 = await saved(), a2 = await ev(() => window.__t.clock())
    if (ROUGH.test(s2) || !/^Cut 6 words, [\d.]+ s$/.test(s2)) bad.push(`whole sentence: says "${s2}"`)
    if (Math.abs(a2 - c2.clips[0].edit.cuts[0]?.start) > T.seekTol) bad.push(`whole sentence: playhead ${a2}, join ${c2.clips[0].edit.cuts[0]?.start}`)
    got.push(`"${s2}"`)
    return [!bad.length, bad.join('; ') || got.join('; ')]
  }],
  ['Put back beside a pause cut', 'a pause cut on its own, before or after the word or between two, is still there, to the millisecond, when the words are put back', async () => {
    const bad = []
    const pause = { id: 'p', start: 6.2, end: 7.2 } // between word 11 and word 12
    for (const [name, i, j] of [['before the pause', 11, 11], ['after it', 12, 12], ['either side of it', 11, 12]]) {
      await open(one({ cuts: [pause] }))
      await click(i); if (j > i) await click(j, { shift: true })
      await page.keyboard.press('Delete'); await sleep(200)
      if (!same(await struckNow(), span(i, j))) bad.push(`${name}: struck ${await struckNow()}`)
      const gaps = await ev(() => document.querySelectorAll('.ptl-cut').length)
      if (gaps > 1) bad.push(`${name}: ${gaps} gaps on the timeline for one join`)
      await press('Put back'); await sleep(200)
      const c = (await saved()).clips[0].edit.cuts.map((x) => [x.start, x.end])
      if (!same(c, [[6.2, 7.2]]) || (await struckNow()).length) bad.push(`${name}: cuts ${JSON.stringify(c)}`)
    }
    return [!bad.length, bad.join('; ') || 'before, after, either side']
  }],
  ['The footer after Undo', 'says neither "Cut" nor "Put back" once they are undone', async () => {
    const bad = [], stale = /^(cut|put back) \d/i
    await open(one()); await click(6); await page.keyboard.press('Delete'); await sleep(200)
    if (!stale.test(await footer())) bad.push(`after the cut: "${await footer()}"`)
    await undo(); const a = await footer(); if (stale.test(a)) bad.push(`after undoing the cut: "${a}"`)
    await page.keyboard.press('Delete'); await sleep(200); await press('Put back')
    if (!stale.test(await footer())) bad.push(`after Put back: "${await footer()}"`)
    await undo(); const b = await footer(); if (stale.test(b)) bad.push(`after undoing Put back: "${b}"`)
    return [!bad.length, bad.join('; ') || `"${a}", "${b}"`]
  }],
  ['Small and tall windows', `1024x600, 900x800, 1280x1100: the Transcript button is on screen; with words picked the whole video (≥${T.video}px), ≥${T.words}px of words and Cut are on screen and the page has not scrolled`, async () => {
    const bad = [], got = []
    for (const [w, h] of [[1024, 600], [900, 800], [1280, 1100]]) {
      await open(one(), { w, h, words: false })
      const bar = await ev((was) => { const q = window.__t.btn(/^Transcript$/); if (!q) return null; return { b: window.__t.rect(q), grew: 0, tool: !!q.closest('.g-three') } }, BAR_WAS[w])
      if (!bar?.tool || bar.b.b > h || bar.b.y < 0) { bad.push(`${w}: no Transcript button on screen`); await openPage(); await sleep(400) } else { if (bar.grew > T.bar) bad.push(`${w}: the toolbar grew ${f(bar.grew, 0)}px`); await press('Transcript$') }
      if (!(await until(() => window.__t.words().length > 0))) { bad.push(`${w}: no words`); continue }
      await sleep(300); await click(20); await click(22, { shift: true })
      const m = await ev(() => { const s = window.__t.rect(window.__t.scroller()), v = window.__t.rect(document.querySelector('.stage-wrap')), c = window.__t.rect([...document.querySelectorAll('.tr-foot button')].find((b) => /^Cut/.test(b.textContent))); return { v, c, words: Math.min(s.b, innerHeight) - Math.max(s.y, 0), page: Math.max(document.querySelector('main').scrollTop, scrollY) } })
      if (m.v.y < 0 || m.v.b > h || m.v.w < T.video) bad.push(`${w}: video ${f(m.v.w, 0)}px wide from ${f(m.v.y, 0)} to ${f(m.v.b, 0)}`)
      if (m.words < T.words) bad.push(`${w}: ${f(m.words, 0)}px of words`)
      if (!m.c || m.c.b > h || m.c.y < 0) bad.push(`${w}: Cut is off screen`)
      if (m.page) bad.push(`${w}: page scrolled ${m.page}px`)
      got.push(`${w}: video ${f(m.v.w, 0)}px, words ${f(m.words, 0)}px`)
    }
    return [!bad.length, bad.join('; ') || got.join('; ')]
  }],
  ['Esc after a repeat arrow', 'clears the picked words, then closes', async () => {
    const bad = []
    for (const [w, h] of [[1440, 900], [1024, 600]]) {
      await open(one(), { w, h })
      if (!(await press('Next repeat'))) { bad.push(`${w}: no Next repeat`); continue }
      if (!(await ev(() => window.__t.picked().length))) bad.push(`${w}: nothing picked`)
      await page.keyboard.press('Escape'); await sleep(200)
      const a = await ev(() => ({ open: !!window.__t.list(), n: window.__t.list() ? window.__t.picked().length : -1 }))
      if (!a.open || a.n) bad.push(`${w}: first Esc ${a.open ? `left ${a.n} picked` : 'closed it'}`)
      await page.keyboard.press('Escape'); await sleep(200)
      if (a.open && (await ev(() => !!window.__t.list()))) bad.push(`${w}: second Esc did not close it`)
    }
    return [!bad.length, bad.join('; ') || 'both windows']
  }],
  ['The repeat count and the ring', 'one sentence said twice is "1 repeat"; no box round a word after a mouse pick or a cut; there with the arrow keys', async () => {
    const bad = []
    await open(one())
    const says = await ev(() => window.__t.btn(/^Next repeat/)?.parentElement.textContent.trim())
    if (says !== '1 repeat') bad.push(`says "${says}"`)
    const ring = () => ev(() => window.__t.words().some((w) => { const c = getComputedStyle(w); return c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) > 0 }))
    await click(6); if (await ring()) bad.push('a ring after a click')
    await click(8, { shift: true }); await page.keyboard.press('Delete'); await sleep(200); if (await ring()) bad.push('a ring after Delete')
    await click(20); await press('Cut', '.tr-foot'); await sleep(200); if (await ring()) bad.push('a ring after the Cut button')
    await page.keyboard.press('ArrowRight'); await sleep(100); if (!(await ring())) bad.push('no ring with the arrow keys')
    await click(2); if (await ring()) bad.push('a ring after going back to the mouse')
    await page.keyboard.press('Escape'); await page.keyboard.press('Shift+Tab'); await page.keyboard.press('Tab'); await sleep(100)
    const tabbed = await ev(() => { const l = window.__t.list(), c = getComputedStyle(l); return document.activeElement === l && !window.__t.picked().length ? c.outlineStyle !== 'none' && parseFloat(c.outlineWidth) >= 2 : null })
    if (!tabbed) bad.push(tabbed === null ? 'Tab did not come back to the words' : 'nothing shows where Tab is with no word picked')
    return [!bad.length, bad.join('; ') || `"${says}"; ring with the keys only`]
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
    console.log(`Demo Studio transcript test, second round — ${BASE}, Chrome headless`)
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
