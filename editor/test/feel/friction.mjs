#!/usr/bin/env node
// Demo Studio "friction pass" test (the owner, 21 Dec 2026). Spec: test/feel/friction-spec.md (its top "scope" section
// overrides the item details). Items 1, 2, 3, 4, 5, 6 and 8; item 7 is not in this pass.
// FROZEN: fix the interface, not the checks. Run: npm run test:friction
// FR_ONLY=<n>[,<n>] runs only those items. Own Vite on a free port (never 5173). Fixtures are zz-friction-* projects,
// a recording and an audio file, deleted at the end. Writes to real projects are blocked. The export itself is mocked
// at /api/export (the server never renders), so nothing lands in outputs/.
//
// HOOKS: everything uses what exists today, plus what the spec names. The implementer must keep or add:
//   button "Music" in the Edit list (visible text "Music", same x as "Sound"); opens the audio panel with
//     input[aria-label="Search free music"] visible and focused
//   a visible button whose text contains "From my Mac" in that panel (opens a file chooser)
//   button.tool-more[aria-label^="Audio"] stays (the Sound chevron is kept)
//   [data-export-youtube] text follows the chosen size ("4K"); exactly one .export-go in the Export settings dialog
//   [data-export-thumb] has a background-image, or is/contains a canvas or img, 100 ms after the panel opens; stays 160x90
//   .export-bar keeps its y and height before, during and after an export (progress, Finder, Copy live in Export's slot)
//   .tl-lanename labels (existing) keep the order Zoom, Speed, Text, Sound
//   .tl-pop popovers (existing) stay inside [8, innerHeight-8]
//   button "Delete" in the Edit list (visible only when a clip is selected), x equal to "Split"; the .ptl-clip tile's
//     title (or data-tip) is 60 characters or fewer
//   [data-safe-guides] (existing, test:youtube Y3) while dragging text; .grid-line elements visible at most 2 during it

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
const AUDIO = path.join(ROOT, 'audio')
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-friction-'
const MEDIA = `${PREFIX}media`
const P = { main: `${PREFIX}main`, text: `${PREFIX}text` }
const TRACK = `${PREFIX}track.mp3`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'friction-test-'))
const audioExisted = fs.existsSync(AUDIO)

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  viewport: [1440, 900],
  popEdge: 8, // popovers keep this far from the window's top and bottom
  thumbW: 160, thumbH: 90, thumbAt: [100, 300], // ms after clicking Export
  yTol: 1, // px: icon column and lane labels
  tipMax: 60, // chars in the clip tile tooltip
  gridMax: 2, gridOpacity: 0.05, // grid lines visible while dragging text
  deleteTol: 0.4, // s: total length change vs the clip's length
  wait: 6000,
  picSd: 8, picColours: 50, // (grader round 1) a thumbnail with a picture: pixel std dev or distinct colours
}

// ---- Fixtures -------------------------------------------------------------------------------
const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
const ce = (end) => ({ trim: { start: 0, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const proj = (overlays = []) => ({
  version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(),
  clips: [{ id: 'c1', media: MEDIA, edit: ce(20), fit: 'blur', useTest: false, cover: { enabled: false, height: 13, theme: 'light', label: MEDIA, url: 'example.com' } }],
  edit: { overlays, sounds: [], music: [], boxes: [] },
  zoom: { enabled: false, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false },
  look: { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } },
  comments: [], markers: [], layers: [],
})
const DOCS = {}
const write = (name, doc) => { DOCS[name] = JSON.stringify(doc); fs.writeFileSync(path.join(PRJ, `${name}.json`), DOCS[name]) }
const reset = (name) => fs.writeFileSync(path.join(PRJ, `${name}.json`), DOCS[name])
function cleanup() {
  for (const d of [REC, PRJ, OUT, AUDIO]) {
    if (!fs.existsSync(d)) continue
    for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true })
  }
  const lib = path.join(AUDIO, 'library.json')
  if (fs.existsSync(lib)) {
    try { fs.writeFileSync(lib, JSON.stringify(JSON.parse(fs.readFileSync(lib, 'utf8')).filter((i) => !String(i.file).startsWith(PREFIX)), null, 2)) } catch { /* not ours */ }
  }
  if (!audioExisted) fs.rmSync(AUDIO, { recursive: true, force: true })
  fs.rmSync(TMP, { recursive: true, force: true })
}
const TRACK_PATH = path.join(TMP, TRACK)
function setup() {
  const dir = path.join(REC, MEDIA)
  fs.mkdirSync(dir, { recursive: true })
  fs.mkdirSync(PRJ, { recursive: true })
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=20', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=20', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ version: 1, createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), recorder: 'import', source: { kind: 'import', title: MEDIA, file: MEDIA + '.mp4', clip: true }, video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: 20, codec: 'h264', cursorInVideo: true, hasAudio: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] }, null, 2))
  ff(['-f', 'lavfi', '-i', 'sine=frequency=330:duration=8', TRACK_PATH])
  write(P.main, proj())
  write(P.text, proj([{ id: 'tx1', start: 0, end: 20, text: 'Hello there', x: 0.5, y: 0.5, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0 }]))
}

// ---- Vite -----------------------------------------------------------------------------------
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, '127.0.0.1') })
let vite = null
async function startVite() {
  if (process.env.FR_URL) return process.env.FR_URL.replace(/\/$/, '')
  let port = Number(process.env.FR_PORT) || 5365
  while (port === 5173 || !(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const stopVite = () => { if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } } }

// ---- In-page helpers ------------------------------------------------------------------------
const HELPERS = () => {
  const effOpacity = (e) => { let o = 1; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden') return 0; o *= parseFloat(cs.opacity) } return o }
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width >= 1 && r.height >= 1 && effOpacity(e) >= 0.05 }
  const rect = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom } }
  const txt = (e) => (e.textContent || '').replace(/\s+/g, ' ').trim()
  // A button of the Edit list (not in the timeline, the stage, a popover, a menu or the Export panel), by its text.
  const listBtn = (re) => [...document.querySelectorAll('button')].find((b) => visible(b) && !b.closest('.ptl, .stage, .tl-pop, [role="menu"], [role="dialog"]') && re.test(txt(b) || b.getAttribute('aria-label') || ''))
  const lanes = () => { const o = {}; for (const e of document.querySelectorAll('.tl-lanename')) { const t = txt(e); if (['Zoom', 'Speed', 'Text', 'Sound'].includes(t) && !(t in o)) o[t] = e.getBoundingClientRect().top } return o }
  window.__f = { effOpacity, visible, rect, txt, listBtn, lanes }
}

// ---- Runner ---------------------------------------------------------------------------------
const results = []
let browser, ctx, page, BASE, CURRENT = P.main
const MOCK = { exp: { state: 'idle' }, posts: [] }
const report = (id, name, ok, measured, target) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }
const ev = (fn, a) => page.evaluate(fn, a)
const until = (fn, arg, ms = T.wait) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 }).then(() => true, () => false)
const f1 = (n) => Number(n).toFixed(1)
const shot = (n) => (process.env.FR_SHOTS ? (fs.mkdirSync(process.env.FR_SHOTS, { recursive: true }), page.screenshot({ path: path.join(process.env.FR_SHOTS, `${n}.png`) })) : null)
async function open(name, { mode = 'Edit' } = {}) {
  CURRENT = name
  reset(name)
  MOCK.exp = { state: 'idle' }; MOCK.posts = []
  await page.mouse.up().catch(() => {})
  await page.goto(BASE)
  await page.waitForSelector('.ptl', { timeout: 20000 })
  await until(() => [...document.querySelectorAll('.mode-tabs button')].some((b) => b.textContent.trim() === 'Edit'), null, 10000)
  await ev((m) => [...document.querySelectorAll('.mode-tabs button')].find((b) => b.textContent.trim() === m)?.click(), mode)
  await until(() => window.__f.listBtn(/^Zoom/), null, 10000)
  await sleep(500)
}
const popsOk = () => until(() => [...document.querySelectorAll('.tl-pop')].some(window.__f.visible))
// A popover that has stopped moving (they animate in), then every popover's box and inputs.
async function popReport() {
  if (!(await popsOk())) return { none: true }
  let last = ''
  for (let i = 0; i < 40; i++) {
    const s = await ev(() => JSON.stringify([...document.querySelectorAll('.tl-pop')].filter(window.__f.visible).map((e) => window.__f.rect(e))))
    if (s === last) break
    last = s; await sleep(100)
  }
  return ev(() => {
    const { visible, rect } = window.__f
    return { vh: innerHeight, pops: [...document.querySelectorAll('.tl-pop')].filter(visible).map((p) => ({ cls: p.className, r: rect(p), inputs: [...p.querySelectorAll('input')].filter((i) => { const r = i.getBoundingClientRect(); return r.width > 0 && r.height > 0 }).map((i) => ({ n: i.getAttribute('aria-label') || i.type, top: i.getBoundingClientRect().top, b: i.getBoundingClientRect().bottom })) })) }
  })
}
function popFails(tag, rep) {
  if (rep.none) return [`${tag}: no popover opened`]
  const fails = [], e = T.popEdge
  for (const p of rep.pops) {
    if (p.r.y < e) fails.push(`${tag}: top ${p.r.y.toFixed(0)} < ${e}`)
    if (p.r.b > rep.vh - e) fails.push(`${tag}: bottom ${p.r.b.toFixed(0)} > ${rep.vh - e}`)
    for (const i of p.inputs) if (i.b > rep.vh || i.top < 0) fails.push(`${tag}: input "${i.n}" at ${i.top.toFixed(0)}-${i.b.toFixed(0)} off screen`)
  }
  return fails
}
const popSummary = (rep) => (rep.none ? 'none' : rep.pops.map((p) => `${p.r.y.toFixed(0)}-${p.r.b.toFixed(0)}`).join(','))
async function closePops() {
  await page.keyboard.press('Escape')
  if (!(await until(() => ![...document.querySelectorAll('.tl-pop')].some(window.__f.visible), null, 1500))) { await page.mouse.click(300, 820); await until(() => ![...document.querySelectorAll('.tl-pop')].some(window.__f.visible), null, 1500) }
}
// Opens the audio panel the way the interface offers: the Music row, else the Sound chevron.
async function openAudio() {
  const has = await ev(() => !!window.__f.listBtn(/^Music(\s*\S{0,4})?$/))
  if (has) await ev(() => window.__f.listBtn(/^Music(\s*\S{0,4})?$/).click())
  else await page.locator('button.tool-more[aria-label^="Audio"]').first().click()
  await page.locator('input[type=file][accept^="audio"]').first().waitFor({ state: 'attached', timeout: T.wait })
}
async function addMusic() {
  await openAudio()
  await page.locator('input[type=file][accept^="audio"]').first().setInputFiles(TRACK_PATH)
}
const addZoom = async () => { await ev(() => window.__f.listBtn(/^Zoom$/).click()) }
async function addText() {
  await page.locator('.text-btn').first().click()
  await page.locator('[role="menuitem"]').first().click()
}

const checks = [
  // 1
  ['1', 'Export panel tells the truth', 'the one YouTube button honours More (4K gives width 3840, label "YouTube 4K", one .export-go); the thumbnail has a picture 100 ms and 300 ms after opening, box stays 160x90', async () => {
    const fails = [], got = []
    await open(P.main)
    await page.locator('button[aria-label="Export"]').first().click()
    const dlg = '[role="dialog"][aria-label="Export settings"]'
    await page.locator(dlg).waitFor({ timeout: T.wait })
    await page.locator(`${dlg} .more-toggle`).click()
    await page.locator(`${dlg} .chips button`, { hasText: /^4K/ }).first().click()
    await sleep(300)
    const p = await ev(() => { const d = document.querySelector('[role="dialog"][aria-label="Export settings"]'); const y = d.querySelector('[data-export-youtube]'); return { go: d.querySelectorAll('.export-go').length, label: y ? window.__f.txt(y) : null } })
    if (!p.label || !/4K/.test(p.label)) fails.push(`primary button says "${p.label}"`)
    if (p.go !== 1) fails.push(`${p.go} .export-go buttons`)
    got.push(`label "${p.label}", ${p.go} export-go`)
    if (p.label) {
      await page.locator(`${dlg} [data-export-youtube]`).click()
      const ok = await until(() => true, null, 1).then(() => true)
      for (let i = 0; i < 60 && !MOCK.posts.length; i++) await sleep(100)
      void ok
      const w = MOCK.posts.length ? Number(new URL(MOCK.posts[0]).searchParams.get('width')) : null
      got.push(`POST width ${w}`)
      if (w !== 3840) fails.push(`POST /api/export width ${w}`)
    } else fails.push('no [data-export-youtube]')
    // (b) the thumbnail, from a closed panel
    await open(P.main)
    const s = await ev(async () => {
      const read = () => {
        const th = document.querySelector('[data-export-thumb]')
        if (!th) return { absent: true }
        const cs = getComputedStyle(th), r = th.getBoundingClientRect()
        const m = th.matches('canvas, img') ? th : th.querySelector('canvas, img')
        const media = !!m && (m.tagName === 'CANVAS' ? m.width > 0 && m.height > 0 : m.naturalWidth > 0)
        return { ok: cs.backgroundImage !== 'none' || media, w: r.width, h: r.height }
      }
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      document.querySelector('button[aria-label="Export"]').click()
      const t0 = performance.now(), out = { at: [], all: [] }
      for (const ms of [100, 300]) { await wait(Math.max(0, ms - (performance.now() - t0))); out.at.push(read()) }
      for (let i = 0; i < 30; i++) { await wait(100); out.all.push(read()) }
      return out
    })
    s.at.forEach((r, i) => { if (r.absent) fails.push(`no [data-export-thumb] at ${T.thumbAt[i]} ms`); else if (!r.ok) fails.push(`thumbnail blank at ${T.thumbAt[i]} ms`) })
    const boxes = [...s.at, ...s.all].filter((r) => !r.absent)
    const off = boxes.find((r) => Math.abs(r.w - T.thumbW) > 1 || Math.abs(r.h - T.thumbH) > 1)
    if (off) fails.push(`thumbnail box ${off.w.toFixed(0)}x${off.h.toFixed(0)}`)
    got.push(`thumb at 100/300 ms: ${s.at.map((r) => (r.absent ? 'absent' : r.ok ? 'picture' : 'blank')).join('/')}`)
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(' | ')]
  }],
  // 2
  ['2', 'Music is findable from the Edit list', 'a "Music" button at the x of "Sound"; click opens the search focused; a "From my Mac" button opens a file chooser; the Sound chevron stays', async () => {
    const fails = [], got = []
    await open(P.main)
    const g = await ev(() => { const { listBtn, rect } = window.__f; const m = listBtn(/^Music(\s*\S{0,4})?$/), s = listBtn(/^Sound$/), z = listBtn(/^Zoom$/); return { m: rect(m), s: rect(s), z: rect(z) } })
    if (!g.m) { fails.push('no "Music" button in the Edit list') } else {
      if (Math.abs(g.m.x - g.s.x) > 1 || Math.abs(g.m.x - g.z.x) > 1) fails.push(`Music x ${g.m.x.toFixed(0)}, Sound x ${g.s.x.toFixed(0)}`)
      got.push(`Music at x ${g.m.x.toFixed(0)} (Sound ${g.s.x.toFixed(0)})`)
      await ev(() => window.__f.listBtn(/^Music(\s*\S{0,4})?$/).click())
      const sel = 'input[aria-label="Search free music"]'
      const ok = await until((s) => { const i = document.querySelector(s); return !!i && window.__f.visible(i) && document.activeElement === i }, sel, 4000)
      if (!ok) fails.push('Music click does not open the search focused')
      else got.push('search open and focused')
      const btn = await ev(() => { const b = [...document.querySelectorAll('button')].find((x) => window.__f.visible(x) && /From my Mac/i.test(window.__f.txt(x) || x.getAttribute('aria-label') || '')); return !!b })
      if (!btn) fails.push('no visible "From my Mac" button in the audio panel')
      else {
        const chooser = page.waitForEvent('filechooser', { timeout: 3000 }).then(() => true, () => false)
        await ev(() => [...document.querySelectorAll('button')].find((x) => window.__f.visible(x) && /From my Mac/i.test(window.__f.txt(x) || x.getAttribute('aria-label') || '')).click())
        if (!(await chooser)) fails.push('"From my Mac" does not open a file chooser')
        else got.push('From my Mac opens the chooser')
      }
    }
    await open(P.main)
    const chev = await page.locator('button.tool-more[aria-label^="Audio"]').count()
    if (chev < 1) fails.push('the Sound chevron (button.tool-more[aria-label^="Audio"]) is gone')
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(' | ')]
  }],
  // 3
  ['3', 'Popovers stay on screen', `zoom, text, music and a full-length text popover: top >= ${T.popEdge}, bottom <= innerHeight - ${T.popEdge}, every input inside the window, Fade out visible`, async () => {
    const fails = [], got = []
    await open(P.main)
    await addText()
    const t = await popReport(); fails.push(...popFails('text', t)); got.push(`text ${popSummary(t)}`)
    await open(P.main)
    await addZoom()
    const z = await popReport(); fails.push(...popFails('zoom', z)); got.push(`zoom ${popSummary(z)}`)
    await open(P.main)
    await addMusic()
    const m = await popReport(); fails.push(...popFails('music', m)); got.push(`music ${popSummary(m)}`)
    await open(P.text)
    const r = await ev(() => window.__f.rect(document.querySelector('.tl-block.text')))
    await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2)
    const f = await popReport(); fails.push(...popFails('full-length text', f)); got.push(`full-length ${popSummary(f)}`)
    const fo = await ev(() => { const i = document.querySelector('.tl-pop input[aria-label="Fade out"]'); return i ? window.__f.rect(i) : null })
    if (!fo) fails.push('full-length text: no input[aria-label="Fade out"]')
    else if (fo.b > innerHeightOf(f) || fo.y < 0) fails.push(`full-length text: Fade out at ${fo.y.toFixed(0)}-${fo.b.toFixed(0)}`)
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(' | ')]
  }],
  // 4
  ['4', 'Right-hand icon column stops moving', 'Versions and Export (and the .export-bar slot) keep their y within 1 px before, during and after an export', async () => {
    const fails = [], got = []
    const snap = () => ev(() => {
      const { rect } = window.__f
      const q = (s) => rect(document.querySelector(s))
      return { v: q('button[aria-label="Versions"]'), e: q('button[aria-label="Export"]'), bar: q('.export-bar') }
    })
    await open(P.main)
    const a = await snap()
    if (!a.v || !a.e) return [false, 'no Versions or Export button at rest']
    MOCK.exp = { state: 'running', name: P.main, done: 3, total: 10 }
    await page.locator('button[aria-label="Export"]').first().click()
    await page.locator('[role="dialog"][aria-label="Export settings"] [data-export-youtube]').click()
    const running = await until(() => !!document.querySelector('.export-bar .progress, button[aria-label="Cancel export"]'), null, 8000)
    if (!running) fails.push('export never showed as running')
    await sleep(300)
    const d = await snap()
    MOCK.exp = { state: 'done', name: P.main, file: `${P.main}.mp4` }
    // 21 Dec (the owner approved): Finder/Copy moved into the Export panel, so "finished" is also Export's done state.
    const done = await until(() => !!document.querySelector('button[aria-label="Show in Finder"], button[aria-label="Export"][title^="Exported"]'), null, 8000)
    if (!done) fails.push('no "Show in Finder" after the export finished')
    await sleep(300)
    const z = await snap()
    const dy = (x, k) => (x[k] && a[k] ? x[k].y - a[k].y : null)
    const rows = []
    for (const [tag, s] of [['during', d], ['after', z]]) {
      const v = dy(s, 'v'), e = dy(s, 'e'), b = dy(s, 'bar'), bh = s.bar && a.bar ? s.bar.h - a.bar.h : null
      if (v === null || Math.abs(v) > T.yTol) fails.push(`${tag}: Versions moved ${v === null ? '(gone)' : f1(v)} px`)
      if (e !== null && Math.abs(e) > T.yTol) fails.push(`${tag}: Export moved ${f1(e)} px`)
      if (b !== null && Math.abs(b) > T.yTol) fails.push(`${tag}: export slot moved ${f1(b)} px`)
      if (bh !== null && Math.abs(bh) > T.yTol) fails.push(`${tag}: export slot grew ${f1(bh)} px`)
      rows.push(`${tag} Versions ${v === null ? 'gone' : f1(v)}`)
    }
    return [!fails.length, fails.length ? fails.join(' | ') : `Versions y ${a.v.y.toFixed(0)}; ${rows.join(', ')}`]
  }],
  // 5
  ['5', 'Lanes keep their order', 'Zoom < Speed < Text < Sound at rest and after adding a zoom, a text and music; each y within 1 px of its value at rest', async () => {
    const fails = [], got = []
    await open(P.main)
    const rest = await ev(() => window.__f.lanes())
    const names = ['Zoom', 'Speed', 'Text', 'Sound']
    if (names.some((n) => rest[n] === undefined)) return [false, `lane labels at rest: ${Object.keys(rest).join(',')}`]
    const stage = async (tag) => {
      await closePops(); await sleep(400)
      const y = await ev(() => window.__f.lanes())
      const order = names.every((n, i) => i === 0 || y[n] > y[names[i - 1]])
      const moved = names.filter((n) => y[n] === undefined || Math.abs(y[n] - rest[n]) > T.yTol).map((n) => `${n} ${y[n] === undefined ? 'gone' : (y[n] - rest[n]).toFixed(0)}`)
      if (!order) fails.push(`${tag}: order ${names.slice().sort((p, q) => y[p] - y[q]).join('<')}`)
      if (moved.length) fails.push(`${tag}: moved ${moved.join(', ')}`)
      got.push(`${tag} ok=${order && !moved.length}`)
    }
    await addZoom(); await popsOk(); await stage('zoom')
    await addText(); await popsOk(); await stage('text')
    await addMusic(); await popsOk(); await sleep(500); await stage('music')
    return [!fails.length, fails.length ? fails.join(' | ') : `rest ${names.map((n) => rest[n].toFixed(0)).join('/')}; same after zoom, text, music`]
  }],
  // 6
  ['6', 'Safe-area guides do not stack on the snap grid', 'while dragging text: [data-safe-guides] present and at most 2 visible .grid-line; at rest: no guides, 0 grid lines', async () => {
    const fails = []
    await open(P.text)
    await page.locator('.ov').first().waitFor({ timeout: T.wait })
    const o = await ev(() => window.__f.rect(document.querySelector('.ov')))
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx + 5, cy + 4, { steps: 3 })
    await page.mouse.move(cx + 30, cy + 20, { steps: 4 })
    const guides = await until(() => !!document.querySelector('[data-safe-guides]'), null, 3000)
    await sleep(400)
    const grid = () => ev((min) => ({ g: !!document.querySelector('[data-safe-guides]'), n: [...document.querySelectorAll('.grid-line')].filter((e) => window.__f.effOpacity(e) > min).length }), T.gridOpacity)
    const d = await grid()
    if (!guides || !d.g) fails.push('no [data-safe-guides] while dragging')
    if (d.n > T.gridMax) fails.push(`${d.n} grid lines visible while dragging`)
    await page.mouse.up()
    await until(() => !document.querySelector('[data-safe-guides]') && ![...document.querySelectorAll('.grid-line')].some((e) => window.__f.effOpacity(e) > 0.05), null, 3000)
    const r = await grid()
    if (r.g) fails.push('guides still there at rest')
    if (r.n) fails.push(`${r.n} grid lines visible at rest`)
    return [!fails.length, fails.length ? fails.join(' | ') : `dragging: guides + ${d.n} grid lines; rest: ${r.n}`]
  }],
  // 8
  ['8', 'Deleting a clip is visible where Split lives', 'a "Delete" button at the x of "Split" when a clip is selected (absent or disabled otherwise); it removes one clip and its length; the tile tooltip is <= 60 chars', async () => {
    const fails = [], got = []
    const DEL = /^Delete(\s+\S{1,4})?$/
    await open(P.main)
    const tip = await ev(() => { const c = document.querySelector('.ptl-clip'); return c ? c.getAttribute('title') ?? c.dataset.tip ?? '' : null })
    if (tip === null) return [false, 'no .ptl-clip']
    if (tip.length > T.tipMax) fails.push(`tile tooltip is ${tip.length} chars`)
    got.push(`tooltip ${tip.length} chars`)
    const none = await ev((src) => { const b = window.__f.listBtn(new RegExp(src)); return b ? { disabled: b.disabled || b.getAttribute('aria-disabled') === 'true' } : null }, DEL.source)
    if (none && !none.disabled) fails.push('Delete is enabled with nothing selected')
    const c0 = await ev(() => window.__f.rect(document.querySelector('.ptl-clip')))
    const count = () => ev(() => document.querySelectorAll('.ptl-clip').length)
    const split = async (share, n) => {
      await page.mouse.click(c0.x + c0.w * share, c0.y + c0.h / 2)
      await sleep(250)
      await ev(() => window.__f.listBtn(/^Split/).click())
      await until((n) => document.querySelectorAll('.ptl-clip').length >= n, n, 4000)
    }
    await split(0.3, 2); await split(0.65, 3)
    if ((await count()) !== 3) return [false, `after two Splits there are ${await count()} clips`]
    const tiles = await ev(() => [...document.querySelectorAll('.ptl-clip')].map((e) => window.__f.rect(e)))
    const total = () => ev(() => { const m = (document.querySelector('.transport')?.textContent ?? '').match(/\/\s*(?:(\d+):)?(\d+(?:\.\d+)?)/); return m ? (+(m[1] ?? 0)) * 60 + +m[2] : NaN })
    const before = await total()
    const mid = tiles[1]
    await page.mouse.click(mid.x + mid.w / 2, mid.y + mid.h / 2)
    const shown = await until((s) => { const b = window.__f.listBtn(new RegExp(s)); return !!b && !b.disabled }, DEL.source, 3000)
    const g = await ev((s) => { const d = window.__f.listBtn(new RegExp(s)), sp = window.__f.listBtn(/^Split/); return { d: window.__f.rect(d), s: window.__f.rect(sp) } }, DEL.source)
    if (!shown || !g.d) return [false, [...fails, 'no enabled "Delete" button in the Edit list with a clip selected'].join(' | ')]
    if (Math.abs(g.d.x - g.s.x) > 1) fails.push(`Delete x ${g.d.x.toFixed(0)}, Split x ${g.s.x.toFixed(0)}`)
    await ev((s) => window.__f.listBtn(new RegExp(s)).click(), DEL.source)
    await until(() => document.querySelectorAll('.ptl-clip').length === 2, null, 4000)
    await sleep(400)
    const after = await total(), n = await count()
    const len = before * (mid.w / tiles.reduce((a, t) => a + t.w, 0))
    if (n !== 2) fails.push(`${n} clips after Delete`)
    if (!(Math.abs(before - after - len) <= T.deleteTol)) fails.push(`total ${f1(before)} to ${f1(after)}, clip was ~${f1(len)} s`)
    got.push(`clips 3 to ${n}, total ${f1(before)} to ${f1(after)}`)
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(' | ')]
  }],
  // 9 (grader round 1): the instant thumbnail must show the picture, not a flat fill.
  ['9', 'Thumbnail has a picture at once', `a screenshot of [data-export-thumb] ${T.thumbAt.join(' and ')} ms after opening Export is not a flat fill: pixel std dev > ${T.picSd} or more than ${T.picColours} distinct colours`, async () => {
    const fails = [], got = []
    await open(P.main)
    await page.screenshot({ type: 'png', clip: { x: 0, y: 0, width: 160, height: 90 } }) // warm-up, so the shots below are quick
    await ev(() => { window.__t0 = performance.now(); document.querySelector('button[aria-label="Export"]').click() })
    for (const ms of T.thumbAt) {
      const left = ms - (await ev(() => performance.now() - window.__t0))
      if (left > 0) await sleep(left)
      const box = await ev(() => { const e = document.querySelector('[data-export-thumb]'); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + 12, y: r.top + 8, width: r.width - 24, height: r.height - 16 } }) // inner part: no border, corner or shadow pixels
      if (!box) { fails.push(`no [data-export-thumb] at ${ms} ms`); continue }
      const png = await page.screenshot({ type: 'png', clip: box })
      await shot(`thumb-${ms}`)
      const real = Math.round(await ev(() => performance.now() - window.__t0))
      const st = await ev(async (b64) => {
        const blob = await (await fetch(`data:image/png;base64,${b64}`)).blob()
        const bmp = await createImageBitmap(blob)
        const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
        const g = c.getContext('2d'); g.drawImage(bmp, 0, 0)
        const d = g.getImageData(0, 0, c.width, c.height).data
        let n = 0, sum = 0, sq = 0; const set = new Set()
        for (let i = 0; i < d.length; i += 4) { const v = (d[i] + d[i + 1] + d[i + 2]) / 3; n++; sum += v; sq += v * v; set.add((d[i] << 16) | (d[i + 1] << 8) | d[i + 2]) }
        const m = sum / n
        return { sd: Math.sqrt(Math.max(0, sq / n - m * m)), colours: set.size }
      }, png.toString('base64'))
      const ok = st.sd > T.picSd || st.colours > T.picColours
      if (!ok) fails.push(`thumbnail is a flat fill at ${ms} ms (shot at ${real} ms): sd ${st.sd.toFixed(1)}, ${st.colours} colours`)
      if (process.env.FR_DEBUG) console.log(`  [9] ${ms} ms (shot ${real}) sd ${st.sd.toFixed(1)} ${st.colours} colours`)
      got.push(`${ms} ms (shot ${real}): sd ${st.sd.toFixed(1)}, ${st.colours} colours`)
    }
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(' | ')]
  }],
  // 10 (grader round 1): Export stays reachable after an export, and Finder / Copy are still reachable.
  ['10', 'Export stays reachable after an export', 'within 1 s of the export finishing, button[aria-label="Export"] is visible, enabled, and opens the panel; Show in Finder and Copy are still visible (in the panel is fine); the column does not move', async () => {
    const fails = [], got = []
    await open(P.main)
    const y0 = await ev(() => window.__f.rect(document.querySelector('button[aria-label="Export"]')).y)
    MOCK.exp = { state: 'running', name: P.main, done: 3, total: 10 }
    await page.locator('button[aria-label="Export"]').first().click()
    await page.locator('[role="dialog"][aria-label="Export settings"] [data-export-youtube]').click()
    await until(() => !!document.querySelector('.export-bar .progress, button[aria-label="Cancel export"]'), null, 8000)
    MOCK.exp = { state: 'done', name: P.main, file: `${P.main}.mp4` }
    const t0 = Date.now()
    await until(() => !document.querySelector('button[aria-label="Cancel export"]') && !!document.querySelector('button[aria-label="Export"]'), null, 8000)
    const probe = () => ev(() => { const b = document.querySelector('button[aria-label="Export"]'); return b ? { vis: window.__f.visible(b), en: !b.disabled && b.getAttribute('aria-disabled') !== 'true', y: window.__f.rect(b).y } : null })
    let s = null
    for (let i = 0; i < 20; i++) { s = await probe(); if (s && s.vis && s.en) break; await sleep(50) }
    await shot('export-done')
    const dt = Date.now() - t0
    if (!s || !s.vis || !s.en) fails.push(`Export not visible and enabled ${dt} ms after the export finished${s ? '' : ' (gone)'}`)
    else {
      if (dt > 1000) fails.push(`Export came back after ${dt} ms`)
      if (Math.abs(s.y - y0) > T.yTol) fails.push(`Export moved ${f1(s.y - y0)} px`)
      await page.locator('button[aria-label="Export"]').first().click()
      const opened = await until(() => !!document.querySelector('[role="dialog"][aria-label="Export settings"]'), null, 2000)
      if (!opened) fails.push('clicking Export does not open the export panel')
      got.push(`Export back in ${dt} ms, y moved ${f1(s.y - y0)}`)
    }
    const vis = await ev(() => {
      const v = (re) => [...document.querySelectorAll('button')].some((b) => window.__f.visible(b) && re.test(window.__f.txt(b) + ' ' + (b.getAttribute('aria-label') || '')))
      return { f: v(/Show in Finder/i), c: v(/\bCopy\b/i) }
    })
    if (!vis.f) fails.push('no visible "Show in Finder"')
    if (!vis.c) fails.push('no visible "Copy"')
    got.push(`Finder ${vis.f}, Copy ${vis.c}`)
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(' | ')]
  }],
  // 11 (grader round 1): popovers are on top: nothing else paints over them.
  ['11', 'Popovers are not covered', 'at 1440x900 and 1280x800, zoom, text and music popovers: elementFromPoint at the centre, the 4 corners (6 px in) and the header is inside the popover', async () => {
    const fails = [], got = []
    const covered = (tag) => ev((tag) => {
      const out = []
      for (const p of [...document.querySelectorAll('.tl-pop')].filter(window.__f.visible)) {
        const r = p.getBoundingClientRect(), i = 6
        const h = p.querySelector('.pop-head, header, h3, h4') || p.firstElementChild
        const hr = h ? h.getBoundingClientRect() : null
        const pts = { centre: [r.left + r.width / 2, r.top + r.height / 2], tl: [r.left + i, r.top + i], tr: [r.right - i, r.top + i], bl: [r.left + i, r.bottom - i], br: [r.right - i, r.bottom - i] }
        if (hr) pts.header = [hr.left + Math.min(20, hr.width / 2), hr.top + hr.height / 2]
        for (const [k, [x, y]] of Object.entries(pts)) {
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { out.push(`${tag} ${k} off screen`); continue }
          const e = document.elementFromPoint(x, y)
          if (!e || !p.contains(e)) out.push(`${tag} ${k} covered by ${e ? e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.split(' ')[0] : '') : 'nothing'}`)
        }
      }
      return out
    }, tag)
    const kinds = [['zoom', async () => addZoom()], ['text', async () => addText()], ['music', async () => addMusic()]]
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h })
      for (const [k, fn] of kinds) {
        await open(P.main)
        await fn()
        const rep = await popReport()
        const tag = `${w}x${h} ${k}`
        if (rep.none) { fails.push(`${tag}: no popover opened`); continue }
        await shot(`pop-${w}x${h}-${k}`)
        const c = await covered(tag)
        fails.push(...c)
        got.push(`${tag} ok`)
      }
    }
    await page.setViewportSize({ width: T.viewport[0], height: T.viewport[1] })
    return [!fails.length, fails.length ? fails.slice(0, 8).join(' | ') + (fails.length > 8 ? ` | +${fails.length - 8} more` : '') : got.join(', ')]
  }],
]
const innerHeightOf = (rep) => rep.vh ?? T.viewport[1]

async function main() {
  const t0 = Date.now()
  cleanup()
  try {
    fs.mkdirSync(TMP, { recursive: true })
    setup()
    BASE = await startVite()
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'] })
    ctx = await browser.newContext({ viewport: { width: T.viewport[0], height: T.viewport[1] }, deviceScaleFactor: 1 })
    await ctx.addInitScript(HELPERS)
    await ctx.addInitScript(() => localStorage.removeItem('demo-studio:viewer-height'))
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name.startsWith(PREFIX)).sort((a, b) => (a.name === CURRENT ? -1 : b.name === CURRENT ? 1 : 0)) }) }
      // The export is never run: the page is told what the server would say.
      if (u.pathname === '/api/export' && m === 'GET') return route.fulfill({ json: MOCK.exp })
      if (u.pathname === '/api/export' && m === 'POST') { MOCK.posts.push(req.url()); return route.fulfill({ json: { ok: true } }) }
      if (u.pathname.startsWith('/api/export/reveal') || u.pathname.startsWith('/api/export/copy')) return route.abort()
      if (m !== 'GET' && !decodeURIComponent(u.pathname + u.search).includes(PREFIX)) return route.abort()
      return route.continue()
    })
    page = await ctx.newPage()
    console.log(`Demo Studio friction pass test — ${BASE}, Chrome headless`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.FR_ONLY || '').split(',').filter(Boolean)
    for (const [id, name, target, run] of checks) {
      if (only.length && !only.includes(id)) continue
      try { const [ok, measured] = await run(); report(id, name, ok, measured, target) } catch (e) { report(id, name, false, `error: ${String(e?.message ?? e).split('\n')[0]}`, target) }
    }
    await browser.close()
  } finally { stopVite(); cleanup() }
  const passed = results.filter((r) => r.ok).length
  console.log(`\n${passed}/${results.length} passed (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  process.exitCode = passed === results.length ? 0 : 1
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopVite(); cleanup(); process.exit(130) })
main().catch((e) => { console.error(e); stopVite(); cleanup(); process.exitCode = 1 })
