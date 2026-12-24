#!/usr/bin/env node
// Demo Studio "nits pass" test (the owner, 21 Dec 2026): four small things a grader saw.
// FROZEN: fix the interface, not the checks. Run: npm run test:nits
// NI_ONLY=<n>[,<n>] runs only those checks. Own Vite on a free port (never 5173). Fixtures are zz-nits-* projects,
// a recording and an audio file, deleted at the end. Writes to real projects are blocked. The export is mocked at /api/export.
//   1 after an export, the Finder / Copy pill does not overlap .stage-wrap at all (1440x900 and 1280x800)
//   2 the music search input's placeholder fits (scrollWidth <= clientWidth, and its text measures no wider than the box)
//   3 no tooltip ([role=tooltip]) is visible after the audio panel opens with the pointer away
//   4 zoom, text and music popovers never overlap .side-col.left, stay inside the window, and stay uncovered
//   5 (grader round 1) the Finder / Copy UI overlaps no button and not .stage-wrap
//   6 zoom and text popovers overlap neither .side-col.left nor .stage-wrap, stay in the window, uncovered
//   7 a real click that opens a popover leaves no tooltip over the Edit list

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
const PREFIX = 'zz-nits-'
const MEDIA = `${PREFIX}media`
const P = { main: `${PREFIX}main`, text: `${PREFIX}text` }
const TRACK = `${PREFIX}track.mp3`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'nits-test-'))
const audioExisted = fs.existsSync(AUDIO)

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  viewport: [1440, 900],
  popEdge: 8, // popovers keep this far from the window's top and bottom
  wait: 6000,
  tipWait: 1200, // ms to wait with the pointer away before looking for a tooltip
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
  if (process.env.NI_URL) return process.env.NI_URL.replace(/\/$/, '')
  let port = Number(process.env.NI_PORT) || 5385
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
const shot = (n) => (process.env.NI_SHOTS ? (fs.mkdirSync(process.env.NI_SHOTS, { recursive: true }), page.screenshot({ path: path.join(process.env.NI_SHOTS, `${n}.png`) })) : null)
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
  ['1', 'Finder / Copy pill stays off the stage', 'at 1440x900 and 1280x800, after an export the Show in Finder and Copy buttons and their pill have a 0 px overlap with .stage-wrap', async () => {
    const fails = [], got = []
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h })
      await open(P.main)
      MOCK.exp = { state: 'running', name: P.main, done: 3, total: 10 }
      await page.locator('button[aria-label="Export"]').first().click()
      await page.locator('[role="dialog"][aria-label="Export settings"] [data-export-youtube]').click()
      await until(() => !!document.querySelector('.export-bar .progress, button[aria-label="Cancel export"]'), null, 8000)
      MOCK.exp = { state: 'done', name: P.main, file: `${P.main}.mp4` }
      await until(() => !!document.querySelector('button[aria-label="Show in Finder"], button[aria-label="Export"][title^="Exported"]'), null, 8000)
      await sleep(600)
      await shot(`pill-${w}x${h}`)
      const g = await ev(() => {
        const { rect, visible } = window.__f
        const stage = rect(document.querySelector('.stage-wrap'))
        const els = []
        for (const sel of ['button[aria-label="Show in Finder"]', 'button[aria-label="Copy to clipboard"]']) { const e = document.querySelector(sel); if (e && visible(e)) { els.push([sel, e]); const p = e.closest('.export-done'); if (p) els.push(['pill', p]) } }
        const ov = (r) => Math.max(0, Math.min(r.r, stage.r) - Math.max(r.x, stage.x)) * Math.max(0, Math.min(r.b, stage.b) - Math.max(r.y, stage.y))
        return { stage, n: els.length, over: els.map(([k, e]) => [k, ov(rect(e))]).filter(([, a]) => a > 0) }
      })
      // 21 Dec (the owner approved): no floating Finder / Copy at all also keeps the stage clear; check 5 covers the panel.
      if (!g.n) got.push(`${w}x${h} no floating Finder / Copy`)
      else if (g.over.length) fails.push(`${w}x${h}: ${g.over.map(([k, a]) => `${k.replace(/button\[aria-label="|"\]/g, '')} overlaps the stage by ${a.toFixed(0)} px2`).join(', ')}`)
      else got.push(`${w}x${h} clear of the stage`)
    }
    await page.setViewportSize({ width: T.viewport[0], height: T.viewport[1] })
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(', ')]
  }],
  // 2
  ['2', 'Music search placeholder fits', 'input[aria-label="Search free music"]: scrollWidth <= clientWidth, and the placeholder text measures no wider than the input\'s content box (1440x900 and 1280x800)', async () => {
    const fails = [], got = []
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h })
      await open(P.main)
      await openAudio()
      await page.locator('input[aria-label="Search free music"]').waitFor({ state: 'visible', timeout: T.wait })
      await sleep(400)
      await shot(`placeholder-${w}x${h}`)
      const m = await ev(() => {
        const i = document.querySelector('input[aria-label="Search free music"]')
        const cs = getComputedStyle(i)
        const c = document.createElement('canvas').getContext('2d')
        c.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
        const text = c.measureText(i.placeholder).width
        const box = i.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight)
        return { sw: i.scrollWidth, cw: i.clientWidth, text, box, ph: i.placeholder }
      })
      if (m.sw > m.cw) fails.push(`${w}x${h}: scrollWidth ${m.sw} > clientWidth ${m.cw}`)
      if (m.text > m.box + 0.5) fails.push(`${w}x${h}: "${m.ph}" is ${m.text.toFixed(0)} px, box ${m.box.toFixed(0)} px`)
      got.push(`${w}x${h} "${m.ph}" ${m.text.toFixed(0)}/${m.box.toFixed(0)} px`)
    }
    await page.setViewportSize({ width: T.viewport[0], height: T.viewport[1] })
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(', ')]
  }],
  // 3
  ['3', 'No stale tooltip in the Audio panel', 'after opening the audio panel (by script click, then by mouse click with the pointer moved away), no [role=tooltip] is visible', async () => {
    const fails = [], got = []
    const tips = () => ev(() => [...document.querySelectorAll('[role="tooltip"], .ds-tooltip')].filter((e) => !e.hidden && window.__f.visible(e)).map((e) => ({ t: window.__f.txt(e), r: window.__f.rect(e) })))
    await open(P.main)
    await page.mouse.move(700, 450)
    await openAudio()
    await page.locator('input[aria-label="Search free music"]').waitFor({ state: 'visible', timeout: T.wait })
    await sleep(T.tipWait)
    await shot('tooltip-script')
    let t = await tips()
    if (t.length) fails.push(`after a script click: tooltip "${t[0].t}" at ${t[0].r.x.toFixed(0)},${t[0].r.y.toFixed(0)}`)
    got.push(`script click: ${t.length} tooltips`)
    await open(P.main)
    const mb = await ev(() => window.__f.rect(window.__f.listBtn(/^Music(\s*\S{0,4})?$/) || document.querySelector('button.tool-more[aria-label^="Audio"]')))
    await page.mouse.click(mb.x + mb.w / 2, mb.y + mb.h / 2)
    await page.locator('input[aria-label="Search free music"]').waitFor({ state: 'visible', timeout: T.wait })
    await page.mouse.move(700, 450)
    await sleep(T.tipWait)
    await shot('tooltip-mouse')
    t = await tips()
    if (t.length) fails.push(`after a mouse click: tooltip "${t[0].t}" at ${t[0].r.x.toFixed(0)},${t[0].r.y.toFixed(0)}`)
    got.push(`mouse click: ${t.length} tooltips`)
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(', ')]
  }],
  // 4
  ['4', 'Popovers stay off the Edit column', 'at 1440x900 and 1280x800, zoom, text and music popovers have 0 px overlap with .side-col.left, stay inside the window and are not covered', async () => {
    const fails = [], got = []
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
        const r = await ev(() => {
          const { rect, visible } = window.__f
          const col = rect(document.querySelector('.side-col.left'))
          const out = []
          for (const p of [...document.querySelectorAll('.tl-pop')].filter(visible)) {
            const b = rect(p)
            const ox = Math.min(b.r, col.r) - Math.max(b.x, col.x), oy = Math.min(b.b, col.b) - Math.max(b.y, col.y)
            if (ox > 0 && oy > 0) out.push(`overlaps the Edit column by ${ox.toFixed(0)}x${oy.toFixed(0)} px`)
            if (b.x < 0 || b.r > innerWidth) out.push(`sideways off screen (${b.x.toFixed(0)}-${b.r.toFixed(0)})`)
            const i = 6
            for (const [n, x, y] of [['centre', b.x + b.w / 2, b.y + b.h / 2], ['tl', b.x + i, b.y + i], ['br', b.r - i, b.b - i]]) {
              if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
              const e = document.elementFromPoint(x, y)
              if (!e || !p.contains(e)) out.push(`${n} covered`)
            }
          }
          return out
        })
        fails.push(...popFails(tag, rep), ...r.map((x) => `${tag}: ${x}`))
        got.push(`${tag} ok`)
      }
    }
    await page.setViewportSize({ width: T.viewport[0], height: T.viewport[1] })
    return [!fails.length, fails.length ? fails.slice(0, 8).join(' | ') + (fails.length > 8 ? ` | +${fails.length - 8} more` : '') : got.join(', ')]
  }],
  // 5 (grader round 1): the Finder / Copy UI covers nothing at all
  ['5', 'Finder / Copy UI covers no button and no stage', 'at 1440x900 and 1280x800, after an export, every element of the Finder / Copy UI (their buttons, any pill around them) has 0 px overlap with every other visible button and with .stage-wrap, with the Export panel closed and open', async () => {
    const fails = [], got = []
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h })
      await open(P.main)
      MOCK.exp = { state: 'running', name: P.main, done: 3, total: 10 }
      await page.locator('button[aria-label="Export"]').first().click()
      await page.locator('[role="dialog"][aria-label="Export settings"] [data-export-youtube]').click()
      await until(() => !!document.querySelector('.export-bar .progress, button[aria-label="Cancel export"]'), null, 8000)
      MOCK.exp = { state: 'done', name: P.main, file: `${P.main}.mp4` }
      await until(() => !document.querySelector('button[aria-label="Cancel export"]') && !!document.querySelector('button[aria-label="Export"]'), null, 8000)
      await sleep(700)
      for (const phase of ['closed', 'open']) {
        if (phase === 'open') {
          await page.locator('button[aria-label="Export"]').first().click()
          await page.locator('[role="dialog"][aria-label="Export settings"]').waitFor({ state: 'visible', timeout: T.wait })
          await sleep(400)
        }
        await shot(`done-${phase}-${w}x${h}`)
        const g = await ev((phase) => {
          const { rect, visible, txt } = window.__f
          const stage = rect(document.querySelector('.stage-wrap'))
          const isFC = (e) => /Show in Finder|Copy to clipboard/i.test(e.getAttribute('aria-label') || '') || /^(Show in Finder|Copy)$/.test(txt(e)) || e.matches('.export-done')
          const fc = [...document.querySelectorAll('button, .export-done')].filter((e) => visible(e) && isFC(e))
          const buttons = [...document.querySelectorAll('button')].filter((b) => visible(b))
          const area = (a, b) => Math.max(0, Math.min(a.r, b.r) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.b, b.b) - Math.max(a.y, b.y))
          const name = (e) => (e.getAttribute('aria-label') || txt(e) || e.className || e.tagName).toString().slice(0, 28)
          const out = []
          for (const e of fc) {
            const r = rect(e)
            // 21 Dec (the owner approved): the open Export panel is itself a sheet over the stage, so the stage rule applies with it closed
            if (phase === 'closed' && area(r, stage) > 0) out.push(`${name(e)} over the stage by ${area(r, stage).toFixed(0)} px2`)
            for (const b of buttons) {
              if (b === e || e.contains(b) || b.contains(e) || fc.includes(b)) continue
              const a = area(r, rect(b))
              if (a > 0) out.push(`${name(e)} over button "${name(b)}" by ${a.toFixed(0)} px2`)
            }
          }
          return { n: fc.length, out }
        }, phase)
        if (phase === 'open' && !g.n) fails.push(`${w}x${h} open: no Finder / Copy buttons in the Export panel`)
        if (g.out.length) fails.push(`${w}x${h} ${phase}: ${g.out.slice(0, 3).join(', ')}`)
        else got.push(`${w}x${h} ${phase} ${g.n} elements clear`)
      }
    }
    await page.setViewportSize({ width: T.viewport[0], height: T.viewport[1] })
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(', ')]
  }],
  // 6 (grader round 1): popovers touch neither the Edit column nor the stage
  ['6', 'Zoom and text popovers touch neither column nor video', 'at 1440x900 and 1280x800, the zoom and text popovers have 0 px overlap with .side-col.left and .stage-wrap, are fully inside the window, and elementFromPoint at the centre and the inset corners hits the popover', async () => {
    const fails = [], got = []
    const kinds = [['zoom', async () => addZoom()], ['text', async () => addText()]]
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      await page.setViewportSize({ width: w, height: h })
      for (const [k, fn] of kinds) {
        await open(P.main)
        await fn()
        const rep = await popReport()
        const tag = `${w}x${h} ${k}`
        if (rep.none) { fails.push(`${tag}: no popover opened`); continue }
        await shot(`pop2-${w}x${h}-${k}`)
        const r = await ev(() => {
          const { rect, visible } = window.__f
          const col = rect(document.querySelector('.side-col.left')), stage = rect(document.querySelector('.stage-wrap'))
          const out = []
          const ov = (b, o) => [Math.min(b.r, o.r) - Math.max(b.x, o.x), Math.min(b.b, o.b) - Math.max(b.y, o.y)]
          for (const p of [...document.querySelectorAll('.tl-pop')].filter(visible)) {
            const b = rect(p)
            for (const [n, o] of [['the Edit column', col], ['the video (.stage-wrap)', stage]]) { const [ox, oy] = ov(b, o); if (ox > 0 && oy > 0) out.push(`overlaps ${n} by ${ox.toFixed(0)}x${oy.toFixed(0)} px`) }
            if (b.x < 0 || b.r > innerWidth || b.y < 0 || b.b > innerHeight) out.push(`not inside the window (${b.x.toFixed(0)},${b.y.toFixed(0)} to ${b.r.toFixed(0)},${b.b.toFixed(0)})`)
            const i = 6
            for (const [n, x, y] of [['centre', b.x + b.w / 2, b.y + b.h / 2], ['tl', b.x + i, b.y + i], ['tr', b.r - i, b.y + i], ['bl', b.x + i, b.b - i], ['br', b.r - i, b.b - i]]) {
              if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) { out.push(`${n} off screen`); continue }
              const e = document.elementFromPoint(x, y)
              if (!e || !p.contains(e)) out.push(`${n} covered`)
            }
          }
          return out
        })
        if (r.length) fails.push(...r.map((x) => `${tag}: ${x}`))
        else got.push(`${tag} ok`)
      }
    }
    await page.setViewportSize({ width: T.viewport[0], height: T.viewport[1] })
    return [!fails.length, fails.length ? fails.slice(0, 8).join(' | ') + (fails.length > 8 ? ` | +${fails.length - 8} more` : '') : got.join(', ')]
  }],
  // 7 (grader round 1): a real click on an Edit row leaves no tooltip behind
  ['7', 'No tooltip left over the Edit list after opening a popover', 'after a real mouse click that opens the zoom popover, and the text popover, no visible tooltip ([role=tooltip], .ds-tooltip) remains over .side-col.left', async () => {
    const fails = [], got = []
    const tips = () => ev(() => { const col = window.__f.rect(document.querySelector('.side-col.left')); return [...document.querySelectorAll('[role="tooltip"], .ds-tooltip')].filter((e) => !e.hidden && window.__f.visible(e)).map((e) => ({ t: window.__f.txt(e), r: window.__f.rect(e) })).filter(({ r }) => Math.min(r.r, col.r) > Math.max(r.x, col.x) && Math.min(r.b, col.b) > Math.max(r.y, col.y)) })
    for (const k of ['zoom', 'text']) {
      await open(P.main)
      const sel = k === 'zoom' ? () => window.__f.rect(window.__f.listBtn(/^Zoom$/)) : () => window.__f.rect(document.querySelector('.text-btn'))
      const b = await ev(sel)
      await page.mouse.move(b.x + b.w / 2, b.y + b.h / 2)
      await sleep(700) // the pointer rests on it, as a person's would, so its tooltip may arm
      await page.mouse.click(b.x + b.w / 2, b.y + b.h / 2)
      if (k === 'text') await page.locator('[role="menuitem"]').first().click()
      await popsOk()
      await sleep(T.tipWait)
      await shot(`tip2-${k}`)
      const t = await tips()
      if (t.length) fails.push(`${k}: tooltip "${t[0].t}" at ${t[0].r.x.toFixed(0)},${t[0].r.y.toFixed(0)} over the Edit list`)
      else got.push(`${k}: no tooltip`)
    }
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(', ')]
  }],
]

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
    console.log(`Demo Studio nits pass test — ${BASE}, Chrome headless`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.NI_ONLY || '').split(',').filter(Boolean)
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
