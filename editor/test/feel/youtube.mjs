#!/usr/bin/env node
// Demo Studio "YouTube pass 1" test (the owner, 20 Dec 2026). Spec: test/feel/youtube-spec.md (Y1-Y6).
// FROZEN: fix the interface, not the checks. Run: npm run test:youtube
// YT_ONLY=<n>[,<n>] runs only those checks. Own Vite on a free port (never 5173). Fixtures are zz-youtube-*
// projects and recordings, deleted at the end. Writes to real projects are blocked.
//
// HOOKS THE FEATURE MUST ADD (everything else uses what exists today):
//   [data-safe-guides]              overlay inside the preview stage, in the DOM ONLY while a text/caption layer is
//                                   being dragged (never at rest, never in the ?export= view). Its children:
//     [data-guide="title-safe"]     the 5% inset rectangle (x/y 5%, 90% x 90% of the frame)
//     [data-guide="controls"]       bottom 12% strip (y from 88% to 100%, full width)
//     [data-guide="shorts"]         9:16 only: right 15% strip (x from 85% to 100%, full height)
//   [data-export-youtube]           the one primary button in the Export panel (role=dialog "Export settings"), text
//                                   mentions "YouTube" and "1080p"; clicking it starts the export
//   [data-export-thumb]             small preview of the playhead frame in the Export panel, with the text "Thumbnail"
//                                   in the same labelled block (the hook's parent, or the hook itself)
//   [data-ratios-more]              button with text "More" and aria-expanded, in the Canvas > Shape ratio control
// The Export panel's "More" disclosure is the existing button[aria-expanded] with the text "More" (.more-toggle).
// Ratio buttons are found by their text (Auto, 16:9, 9:16, 1:1, 4:5); the chosen one has class "on" or aria-pressed=true.
//
// HOW THE EXPORT CHECKS ASSERT (Y1, Y2, Y5): the test really exports zz-youtube projects through the Export panel
// (the YouTube button), reads what the export wrote into <repo>/outputs/ (copies it to a temp dir, then deletes the new
// files from outputs/), and checks those files: ffprobe on the MP4 and PNG, and the text of description.txt and the .srt.
// The files next to the MP4 may be named plainly (thumbnail.png, description.txt, captions.srt) or with the MP4's name
// as a prefix ("<name>-thumbnail.png", "<name> description.txt", "<name>.srt"), in the MP4's folder.
// Y4 asserts on the saved project JSON (the end screen item's start/end), Y3 and Y6 on live DOM geometry.

import { spawn, execFileSync } from 'node:child_process'
import crypto from 'node:crypto'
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
const PREFIX = 'zz-youtube-'
const WIDE = `${PREFIX}wide`, TALL = `${PREFIX}tall`, LONG = `${PREFIX}long`
const P = { main: `${PREFIX}main`, bare: `${PREFIX}bare`, drag: `${PREFIX}drag`, tall: `${PREFIX}tallp`, endShort: `${PREFIX}endshort`, endLong: `${PREFIX}endlong`, r11: `${PREFIX}r11`, r45: `${PREFIX}r45`, plain: `${PREFIX}plain` }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'youtube-test-'))
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  thumbW: 1280, thumbH: 720, thumbMaxBytes: 2 * 1024 * 1024, thumbPanelMaxW: 320,
  exportWidth: 1920, exportMs: 150000,
  inset: 0.05, controlsFrom: 0.88, shortsFrom: 0.85, guideTol: 0.02, // share of the frame
  dropMax: 0.88, dropTol: 0.004, // dropped text's bottom, share of frame height
  endSeconds: 20, endTol: 0.1, endLongTotal: 30,
  srtSlack: 0.1,
  previewMaxLines: 5100, fileMaxLines: 400,
}

// ---- Fixtures -------------------------------------------------------------------------------
const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
const events = (t, w, h, d, audio) => ({ version: 1, createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), recorder: 'import', source: { kind: 'import', title: t, file: t + '.mp4', clip: true }, video: { file: 'recording.mp4', width: w, height: h, fps: 30, duration: d, codec: 'h264', cursorInVideo: true, hasAudio: audio }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] })
function media(name, w, h, d, audio = true) {
  const dir = path.join(REC, name)
  fs.mkdirSync(dir, { recursive: true })
  ff(['-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=30:duration=${d}`, ...(audio ? ['-f', 'lavfi', '-i', `sine=frequency=440:sample_rate=48000:duration=${d}`, '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-shortest'] : []), '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify(events(name, w, h, d, audio), null, 2))
}
const ce = (end) => ({ trim: { start: 0, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const cov = (l) => ({ enabled: false, height: 13, theme: 'light', label: l, url: 'example.com' })
const lookOf = (ratio = 'auto') => ({ kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio, padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } })
const text = (id, start, end, y, extra = {}) => ({ id, start, end, text: 'Hello there', x: 0.5, y, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0, ...extra })
const proj = (m, end, { overlays = [], markers = [], ratio = 'auto' } = {}) => ({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: m, edit: ce(end), fit: 'blur', useTest: false, cover: cov(m) }], edit: { overlays, sounds: [], music: [], boxes: [] }, zoom: { enabled: false, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look: lookOf(ratio), comments: [], markers, layers: [] })
const DOCS = {}
const write = (name, doc) => { DOCS[name] = JSON.stringify(doc); fs.writeFileSync(path.join(PRJ, `${name}.json`), DOCS[name]) }
const reset = (name) => fs.writeFileSync(path.join(PRJ, `${name}.json`), DOCS[name])
function cleanup() {
  for (const d of [REC, PRJ, OUT]) {
    if (!fs.existsSync(d)) continue
    for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true })
  }
  fs.rmSync(TMP, { recursive: true, force: true })
}
function setup() {
  media(WIDE, 1280, 720, 6)
  media(TALL, 720, 1280, 6)
  media(LONG, 640, 360, 30, false)
  fs.mkdirSync(PRJ, { recursive: true })
  write(P.main, proj(WIDE, 3, {
    markers: [{ id: 'm1', t: 1, label: 'Setup' }, { id: 'm2', t: 2, label: 'Demo' }],
    overlays: [text('cap1', 0.2, 1.4, 0.85, { text: 'hello world', caption: true, lowercase: true }), text('cap2', 1.5, 2.8, 0.85, { text: 'second caption', caption: true, lowercase: true })],
  }))
  write(P.bare, proj(WIDE, 3))
  write(P.drag, proj(WIDE, 6, { overlays: [text('tx1', 0, 6, 0.5)] }))
  write(P.tall, proj(TALL, 6, { overlays: [text('tx1', 0, 6, 0.5)] }))
  write(P.endShort, proj(WIDE, 6))
  write(P.endLong, proj(LONG, 30))
  write(P.r11, proj(WIDE, 6, { ratio: '1:1' }))
  write(P.r45, proj(WIDE, 6, { ratio: '4:5' }))
  write(P.plain, proj(WIDE, 6))
}

// ---- Vite -----------------------------------------------------------------------------------
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, '127.0.0.1') })
let vite = null
async function startVite() {
  if (process.env.YT_URL) return process.env.YT_URL.replace(/\/$/, '')
  let port = Number(process.env.YT_PORT) || 5335
  while (port === 5173 || !(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const stopVite = () => { if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } } }

// ---- In-page helpers ------------------------------------------------------------------------
const HELPERS = () => {
  const visible = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false } return true }
  const rect = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom } }
  const label = (e) => (e.getAttribute('aria-label') || e.textContent || '').replace(/\s+/g, ' ').trim()
  const frame = () => document.querySelector('.stage') || document.querySelector('.stage-wrap')
  window.__y = { visible, rect, label, frame }
}

// ---- Runner ---------------------------------------------------------------------------------
const results = []
let browser, ctx, page, BASE, CURRENT = P.main
const report = (id, name, ok, measured, target) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }
const ev = (fn, a) => page.evaluate(fn, a)
const f = (n) => Number(n).toFixed(3)
async function open(name, { mode } = {}) {
  CURRENT = name
  reset(name)
  await page.goto(BASE)
  await page.waitForSelector('.ptl', { timeout: 20000 })
  await sleep(1200)
  if (mode) { await ev((m) => [...document.querySelectorAll('.mode-tabs button')].find((b) => b.textContent.trim() === m)?.click(), mode); await sleep(350) }
}
// Playhead to a share of the (single clip) project, by clicking the clip row.
async function seekShare(share) {
  const r = await ev(() => window.__y.rect(document.querySelector('.ptl-clip')))
  await page.mouse.click(r.x + r.w * share, r.y + r.h / 2)
  await sleep(500)
}
const probe = (file) => { try { return JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file]).toString()) } catch { return null } }
const listAll = (dir, base = dir) => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listAll(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name))])) : [])

// ---- Real exports (once each, shared by Y1, Y2, Y5) ------------------------------------------
const EXPORTS = {}
function doExport(key, name, share) {
  if (EXPORTS[key]) return EXPORTS[key]
  const run = (async () => {
    const before = new Set(listAll(OUT))
    await open(name)
    await seekShare(share)
    await page.locator('.export-btn').first().click()
    await sleep(500)
    const panel = await ev(() => {
      const { visible, rect, label } = window.__y
      const dlg = document.querySelector('[role="dialog"][aria-label="Export settings"]')
      if (!dlg) return { err: 'no Export settings dialog' }
      const prim = [...dlg.querySelectorAll('button')].filter((b) => visible(b) && /(^|\s)primary(\s|$)/.test(b.className))
      const thumb = dlg.querySelector('[data-export-thumb]')
      const block = thumb && (thumb.parentElement || thumb)
      const more = [...dlg.querySelectorAll('button[aria-expanded]')].find((b) => visible(b) && label(b) === 'More')
      const shown = [...dlg.querySelectorAll('*')].filter((e) => e.children.length === 0 && visible(e)).map(label)
      return {
        primary: prim.map(label), yt: !!dlg.querySelector('[data-export-youtube]'),
        thumb: thumb ? { w: rect(thumb).w, h: rect(thumb).h, visible: visible(thumb), label: /thumbnail/i.test((block.textContent || '') + (thumb.getAttribute('aria-label') || '') + (thumb.getAttribute('alt') || '')) } : null,
        more: more ? more.getAttribute('aria-expanded') : null, shown,
      }
    })
    const yt = page.locator('[role="dialog"][aria-label="Export settings"] [data-export-youtube]').first()
    if (!(await yt.count())) return { panel, err: 'no [data-export-youtube] button in the Export panel' }
    await yt.click()
    const t0 = Date.now()
    let st = { state: 'running' }
    while (Date.now() - t0 < T.exportMs) { await sleep(700); st = await (await fetch(`${BASE}/api/export`)).json(); if (st.state !== 'running') break }
    const fresh = listAll(OUT).filter((r) => !before.has(r))
    const files = {}
    for (const r of fresh) { const dst = path.join(TMP, key, r); fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(path.join(OUT, r), dst); files[r] = dst }
    for (const r of fresh) fs.rmSync(path.join(OUT, r), { force: true })
    return { panel, st, files }
  })()
  EXPORTS[key] = run.catch((e) => ({ err: String(e?.message ?? e).split('\n')[0] }))
  return EXPORTS[key]
}
// What an export wrote, found by role: the MP4 and the files beside it.
function parts(x) {
  const rels = Object.keys(x.files ?? {})
  const mp4 = rels.find((r) => /\.mp4$/i.test(r) && !/\.part\.mp4$/i.test(r))
  if (!mp4) return { rels }
  const dir = path.dirname(mp4), stem = path.basename(mp4, '.mp4')
  const beside = rels.filter((r) => path.dirname(r) === dir)
  const named = (re) => beside.find((r) => re.test(path.basename(r)))
  const ok = (what, ext) => new RegExp(`^(${esc(stem)}[ _.-])?${what}\\.${ext}$`, 'i')
  return {
    rels, mp4, stem,
    thumb: named(ok('thumbnail', 'png')), desc: named(ok('description', 'txt')),
    srt: named(ok('captions', 'srt')) ?? named(new RegExp(`^${esc(stem)}\\.srt$`, 'i')) ?? beside.find((r) => /\.srt$/i.test(r)),
  }
}
const abs = (x, rel) => x.files[rel]
const exportFail = (x) => (x.err ? x.err : x.st?.state !== 'done' ? `export ${x.st?.state ?? 'did not run'}${x.st?.error ? `: ${x.st.error}` : ''}` : null)

// ---- Drag helpers (Y3) -----------------------------------------------------------------------
async function startDrag(name) {
  await open(name, { mode: 'Edit' })
  await page.locator('.ov').first().waitFor({ timeout: 10000 })
  const g = await ev(() => ({ o: window.__y.rect(document.querySelector('.ov')), f: window.__y.rect(window.__y.frame()) }))
  await page.mouse.move(g.o.x + g.o.w / 2, g.o.y + g.o.h / 2)
  await page.mouse.down()
  await page.mouse.move(g.o.x + g.o.w / 2 + 4, g.o.y + g.o.h / 2 + 4, { steps: 3 })
  await page.mouse.move(g.o.x + g.o.w / 2 + 12, g.o.y + g.o.h / 2 + 10, { steps: 4 })
  await sleep(250)
  return g
}
const guideRects = () => ev(() => { const { rect, frame } = window.__y; const g = document.querySelector('[data-safe-guides]'); const q = (k) => { const e = g?.querySelector(`[data-guide="${k}"]`); return e ? rect(e) : null }; return { present: !!g, f: rect(frame()), t: q('title-safe'), c: q('controls'), s: q('shorts') } })

const checks = [
  // Y1
  ['Y1 Thumbnail on export', 'thumbnail.png beside the MP4: 1280x720, <2 MB, differs with the playhead; Export panel shows the frame small, labelled "Thumbnail"', async () => {
    const a = await doExport('a', P.main, 0.1)
    const b = await doExport('b', P.main, 0.8)
    const bad = [exportFail(a), exportFail(b)].filter(Boolean)
    if (bad.length) return [false, bad[0]]
    const pa = parts(a), pb = parts(b), fails = []
    if (!pa.thumb || !pb.thumb) return [false, `no thumbnail.png next to the MP4 (files: ${pa.rels.join(', ') || 'none'})`]
    const pr = probe(abs(a, pa.thumb)), st = pr?.streams?.[0], size = fs.statSync(abs(a, pa.thumb)).size
    if (st?.codec_name !== 'png' || st.width !== T.thumbW || st.height !== T.thumbH) fails.push(`size ${st?.width}x${st?.height} ${st?.codec_name}`)
    if (size >= T.thumbMaxBytes) fails.push(`${size} bytes`)
    const h = (r, x) => crypto.createHash('sha1').update(fs.readFileSync(abs(x, r))).digest('hex')
    if (h(pa.thumb, a) === h(pb.thumb, b)) fails.push('same image at playhead 10% and 80%')
    const th = a.panel?.thumb
    if (!th || !th.visible) fails.push('no visible [data-export-thumb] in the Export panel')
    else { if (!th.label) fails.push('panel frame not labelled "Thumbnail"'); if (th.w > T.thumbPanelMaxW) fails.push(`panel frame ${th.w.toFixed(0)}px wide, not small`) }
    return [!fails.length, fails.length ? fails.join(' | ') : `${st.width}x${st.height} png, ${size} bytes, differs by playhead, panel frame ${th.w.toFixed(0)}px`]
  }],
  // Y2
  ['Y2 Description file on export', 'description.txt: name, blank line, chapters from markers; captions.srt only with captions (valid, ends within the video); bare project writes description only, no error', async () => {
    const a = await doExport('a', P.main, 0.1)
    const c = await doExport('c', P.bare, 0.5)
    const bad = [exportFail(a), exportFail(c)].filter(Boolean)
    if (bad.length) return [false, bad[0]]
    const pa = parts(a), pc = parts(c), fails = []
    if (!pa.desc) fails.push('no description.txt (main)')
    else {
      const lines = fs.readFileSync(abs(a, pa.desc), 'utf8').split(/\r?\n/)
      if (lines[0] !== P.main) fails.push(`line 1 is "${lines[0]}"`)
      if (lines[1] !== '') fails.push('line 2 not blank')
      const ch = lines.slice(2).filter(Boolean).slice(0, 3).join('|')
      if (ch !== '0:00 Intro|0:01 Setup|0:02 Demo') fails.push(`chapters "${ch}"`)
    }
    if (!pa.srt) fails.push('no .srt for a project with captions')
    else {
      const blocks = fs.readFileSync(abs(a, pa.srt), 'utf8').trim().split(/\r?\n\r?\n/), dur = Number(probe(abs(a, pa.mp4))?.format?.duration)
      const secs = (s) => { const m = s.match(/^(\d\d):(\d\d):(\d\d),(\d\d\d)$/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000 : NaN }
      let last = 0, valid = blocks.length >= 2
      blocks.forEach((bl, i) => { const l = bl.split(/\r?\n/); const m = (l[1] || '').match(/^(\S+) --> (\S+)$/); if (l[0] !== String(i + 1) || !m || !(secs(m[2]) > secs(m[1])) || !l.slice(2).join('').trim()) valid = false; else last = secs(m[2]) })
      if (!valid) fails.push('.srt is not valid SRT')
      else if (!(last <= dur + T.srtSlack)) fails.push(`last cue ends ${last}s, video is ${dur}s`)
    }
    if (!pc.desc) fails.push('no description.txt (bare)')
    else {
      const txt = fs.readFileSync(abs(c, pc.desc), 'utf8')
      if (txt.split(/\r?\n/)[0] !== P.bare) fails.push('bare: line 1 not the project name')
      if (/^\d+:\d\d /m.test(txt)) fails.push('bare: has a chapter block')
    }
    if (pc.srt) fails.push('bare: wrote an .srt')
    return [!fails.length, fails.length ? fails.join(' | ') : 'description + srt ok; bare has name only, no srt']
  }],
  // Y3a
  ['Y3 Safe-area guides only while dragging', 'while a text layer is dragged: [data-safe-guides] with title-safe 5% inset, controls bottom 12%, shorts right 15% (9:16 only); none at rest, none in the export view', async () => {
    const fails = []
    await startDrag(P.drag)
    const d = await guideRects()
    const rel = (r) => (r ? { x: (r.x - d.f.x) / d.f.w, y: (r.y - d.f.y) / d.f.h, r: (r.r - d.f.x) / d.f.w, b: (r.b - d.f.y) / d.f.h } : null)
    const near = (a, b) => Math.abs(a - b) <= T.guideTol
    if (!d.present) fails.push('no [data-safe-guides] while dragging')
    else {
      const t = rel(d.t), c = rel(d.c)
      if (!t || !(near(t.x, T.inset) && near(t.y, T.inset) && near(t.r, 1 - T.inset) && near(t.b, 1 - T.inset))) fails.push(`title-safe ${t ? [t.x, t.y, t.r, t.b].map(f).join('/') : 'missing'}`)
      if (!c || !(near(c.y, T.controlsFrom) && near(c.b, 1))) fails.push(`controls ${c ? `y ${f(c.y)}-${f(c.b)}` : 'missing'}`)
      if (d.s) fails.push('shorts strip shown in 16:9')
    }
    await page.mouse.up(); await sleep(400)
    if ((await guideRects()).present) fails.push('guides still there at rest')
    // 9:16: the Shorts buttons strip as well.
    await startDrag(P.tall)
    const e = await guideRects()
    const s = e.s && { x: (e.s.x - e.f.x) / e.f.w, r: (e.s.r - e.f.x) / e.f.w }
    if (!e.present || !s || !(near(s.x, T.shortsFrom) && near(s.r, 1))) fails.push(`9:16 shorts strip ${s ? `x ${f(s.x)}-${f(s.r)}` : 'missing'}`)
    await page.mouse.up(); await sleep(300)
    // Never in the export view.
    const ex = await ctx.newPage()
    try {
      await ex.goto(`${BASE}/?export=${encodeURIComponent(P.drag)}`)
      await ex.waitForFunction('window.__studio', null, { timeout: 20000 })
      await ex.evaluate('window.__studio.ready')
      if (await ex.evaluate(() => !!document.querySelector('[data-safe-guides]'))) fails.push('guides in the export view')
    } finally { await ex.close() }
    return [!fails.length, fails.length ? fails.join(' | ') : 'guides while dragging (16:9 and 9:16), none at rest or in export']
  }],
  // Y3b
  ['Y3 Dropping text low pulls it above 88%', `text dropped with its bottom at ~97% ends with bottom <= ${T.dropMax * 100}% of the frame height; a drop at 60% stays`, async () => {
    const fails = []
    const g = await startDrag(P.drag)
    const o = await ev(() => window.__y.rect(document.querySelector('.ov')))
    await page.mouse.move(o.x + o.w / 2, o.y + o.h / 2 + (g.f.y + g.f.h * 0.97 - o.b), { steps: 8 })
    await sleep(200)
    await page.mouse.up(); await sleep(600)
    const a = await ev(() => ({ o: window.__y.rect(document.querySelector('.ov')), f: window.__y.rect(window.__y.frame()) }))
    const share = (a.o.b - a.f.y) / a.f.h
    if (share > T.dropMax + T.dropTol) fails.push(`bottom at ${f(share)}`)
    const g2 = await startDrag(P.drag)
    const o2 = await ev(() => window.__y.rect(document.querySelector('.ov')))
    await page.mouse.move(o2.x + o2.w / 2, o2.y + o2.h / 2 + (g2.f.y + g2.f.h * 0.6 - o2.b), { steps: 8 })
    await sleep(200); await page.mouse.up(); await sleep(600)
    const b = await ev(() => ({ o: window.__y.rect(document.querySelector('.ov')), f: window.__y.rect(window.__y.frame()) }))
    const s2 = (b.o.b - b.f.y) / b.f.h
    if (Math.abs(s2 - 0.6) > 0.02) fails.push(`a drop at 60% moved to ${f(s2)}`)
    return [!fails.length, fails.length ? fails.join(' | ') : `low drop bottom ${f(share)}, high drop ${f(s2)}`]
  }],
  // Y4
  ['Y4 End screen timing', `Add end screen: lasts ${T.endSeconds} s (whole video if shorter), ends exactly at the project end, no length question`, async () => {
    const fails = [], got = []
    for (const name of [P.endLong, P.endShort]) {
      await open(name, { mode: 'Edit' })
      await page.locator('.preview button', { hasText: /^Text/ }).first().click()
      await sleep(300)
      await page.locator('[role="menuitem"]', { hasText: 'End screen' }).first().click()
      await sleep(1200)
      if (await ev(() => [...document.querySelectorAll('[role="dialog"], [role="alertdialog"], dialog[open]')].some((e) => window.__y.visible(e) && e.getAttribute('aria-label') !== 'Export settings'))) fails.push(`${name}: asked a question`)
      let doc = null
      for (let i = 0; i < 40 && !doc; i++) { await sleep(500); const d = JSON.parse(fs.readFileSync(path.join(PRJ, `${name}.json`), 'utf8')); if ((d.clips ?? []).some((c) => c.endScreen) || (d.layers ?? []).some((l) => l.endScreen)) doc = d }
      if (!doc) { fails.push(`${name}: no end screen saved`); continue }
      const len = (c) => c.edit.trim.end - c.edit.trim.start
      let at = 0, es = null
      for (const c of doc.clips) { if (c.endScreen) es = { start: at, end: at + len(c) }; at += len(c) }
      const lay = (doc.layers ?? []).find((l) => l.endScreen)
      if (!es && lay) es = { start: lay.start, end: lay.end }
      const projectEnd = Math.max(at, ...(doc.layers ?? []).filter((l) => l.endScreen).map((l) => l.end))
      const want = Math.min(T.endSeconds, projectEnd)
      got.push(`${name.slice(PREFIX.length)}: ${(es.end - es.start).toFixed(2)}s ends ${es.end.toFixed(2)} of ${projectEnd.toFixed(2)}`)
      if (Math.abs(es.end - es.start - want) > T.endTol) fails.push(`${name}: lasts ${(es.end - es.start).toFixed(2)}s, want ${want.toFixed(2)}`)
      if (Math.abs(es.end - projectEnd) > T.endTol) fails.push(`${name}: ends ${es.end.toFixed(2)}, project ends ${projectEnd.toFixed(2)}`)
    }
    return [!fails.length, fails.length ? fails.join(' | ') : got.join(' | ')]
  }],
  // Y5
  ['Y5 Export is one YouTube default', 'panel opens with one primary "YouTube 1080p" button; 720p/Large/4K/options behind a closed "More"; default file h264 + aac, width 1920', async () => {
    const a = await doExport('a', P.main, 0.1)
    const fails = [], p = a.panel
    if (p?.err) return [false, p.err]
    if (!p || p.primary.length !== 1 || !p.yt || !/youtube/i.test(p.primary[0]) || !/1080p/i.test(p.primary[0])) fails.push(`primary buttons: ${JSON.stringify(p?.primary)}${p?.yt ? '' : ', no [data-export-youtube]'}`)
    if (p && p.more !== 'false') fails.push(`More disclosure ${p.more === null ? 'missing' : 'open'} by default`)
    const leak = (p?.shown ?? []).filter((t) => /^(720p|Large|4K|Standard|Frame rate|Motion blur|GIF)/.test(t))
    if (leak.length) fails.push(`visible up front: ${[...new Set(leak)].slice(0, 4).join(', ')}`)
    const bad = exportFail(a)
    if (bad) fails.push(bad)
    else {
      const pr = probe(abs(a, parts(a).mp4)), v = pr?.streams?.find((s) => s.codec_type === 'video'), au = pr?.streams?.find((s) => s.codec_type === 'audio')
      if (v?.codec_name !== 'h264' || v.width !== T.exportWidth) fails.push(`video ${v?.codec_name} ${v?.width}`)
      if (au?.codec_name !== 'aac') fails.push(`audio ${au?.codec_name}`)
    }
    await open(P.plain)
    await page.locator('.export-btn').first().click(); await sleep(400)
    await ev(() => [...document.querySelectorAll('[role="dialog"][aria-label="Export settings"] button[aria-expanded]')].find((b) => window.__y.label(b) === 'More')?.click())
    await sleep(300)
    const shown = await ev(() => [...document.querySelectorAll('[role="dialog"][aria-label="Export settings"] *')].filter((e) => e.children.length === 0 && window.__y.visible(e)).map(window.__y.label).join('|'))
    if (!/720p/.test(shown) || !/4K/.test(shown)) fails.push('More does not show 720p and 4K')
    return [!fails.length, fails.length ? fails.join(' | ') : `primary "${p.primary[0]}"; More closed; h264+aac ${T.exportWidth}px`]
  }],
  // Y6
  ['Y6 Ratios: Auto, 16:9, 9:16 up front', '1:1 and 4:5 behind More; a project already on 1:1 or 4:5 shows it selected', async () => {
    const fails = []
    const look = () => ev(() => {
      const { visible, label } = window.__y
      for (const b of document.querySelectorAll('button[aria-expanded="false"]')) if (visible(b) && label(b) === 'Canvas') b.click()
      const shown = (t) => { const b = [...document.querySelectorAll('button, [role=radio]')].find((x) => visible(x) && label(x) === t); return b ? { on: b.classList.contains('on') || b.getAttribute('aria-pressed') === 'true' || b.getAttribute('aria-checked') === 'true' } : null }
      const more = document.querySelector('[data-ratios-more]')
      return { auto: shown('Auto'), w: shown('16:9'), t: shown('9:16'), s: shown('1:1'), p: shown('4:5'), more: more ? more.getAttribute('aria-expanded') : null }
    })
    await open(P.plain, { mode: 'Style' }); await sleep(400)
    let r = await look(); await sleep(300); r = await look()
    if (!r.auto || !r.w || !r.t) fails.push(`up front missing: ${[['Auto', r.auto], ['16:9', r.w], ['9:16', r.t]].filter((x) => !x[1]).map((x) => x[0]).join('/')}`)
    if (r.s || r.p) fails.push(`${r.s ? '1:1 ' : ''}${r.p ? '4:5 ' : ''}shown before More`)
    if (r.more !== 'false') fails.push(`[data-ratios-more] ${r.more === null ? 'missing' : 'open'}`)
    else {
      await page.locator('[data-ratios-more]').click(); await sleep(300)
      r = await look()
      if (!r.s || !r.p) fails.push('More does not show 1:1 and 4:5')
    }
    for (const [name, k, lab] of [[P.r11, 's', '1:1'], [P.r45, 'p', '4:5']]) {
      await open(name, { mode: 'Style' }); await sleep(400)
      await look(); await sleep(300)
      const x = await look()
      if (!x[k]?.on) fails.push(`${lab} project does not show ${lab} selected`)
    }
    return [!fails.length, fails.length ? fails.join(' | ') : 'Auto, 16:9, 9:16 up front; More holds 1:1 and 4:5; chosen ratio shows']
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
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    await ctx.addInitScript(HELPERS)
    await ctx.addInitScript(() => localStorage.removeItem('demo-studio:viewer-height'))
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name.startsWith(PREFIX)).sort((a, b) => (a.name === CURRENT ? -1 : b.name === CURRENT ? 1 : 0)) }) }
      // The end screen card is imported under its own name; keep it in a zz- recording so cleanup finds it.
      if (u.pathname === '/api/recordings/import' && m === 'POST') { u.searchParams.set('name', `${PREFIX}card-${u.searchParams.get('name') ?? 'card.png'}`); return route.continue({ url: u.toString() }) }
      if (m !== 'GET' && !decodeURIComponent(u.pathname + u.search).includes(PREFIX)) return route.abort()
      return route.continue()
    })
    page = await ctx.newPage()
    console.log(`Demo Studio YouTube pass test — ${BASE}, Chrome headless`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.YT_ONLY || '').split(',').filter(Boolean).map(Number)
    for (const [i, [name, target, run]] of checks.entries()) {
      if (only.length && !only.includes(i + 1)) continue
      try { const [ok, measured] = await run(); report(i + 1, name, ok, measured, target) } catch (e) { report(i + 1, name, false, `error: ${String(e?.message ?? e).split('\n')[0]}`, target) }
    }
    // Size limits (constraints in the spec).
    const lines = (p) => fs.readFileSync(p, 'utf8').split('\n').length
    const sh = (a) => execFileSync('git', a, { cwd: EDITOR }).toString().split('\n').filter(Boolean)
    const base = (() => { try { return sh(['merge-base', 'HEAD', 'main'])[0] } catch { return 'HEAD' } })()
    const added = [...sh(['diff', '--name-only', '--diff-filter=A', base, '--', 'src']), ...sh(['ls-files', '--others', '--exclude-standard', '--', 'src'])].map((p) => path.join(ROOT, p.startsWith('editor/') ? p : `editor/${p}`))
    const big = [...new Set(added)].filter((p) => fs.existsSync(p) && lines(p) > T.fileMaxLines).map((p) => `${path.basename(p)} ${lines(p)}`)
    const prev = lines(path.join(EDITOR, 'src/Preview.tsx'))
    const before = (() => { try { return execFileSync('git', ['show', `${base}:editor/src/Preview.tsx`], { cwd: EDITOR }).toString().split('\n').length } catch { return prev } })()
    const bad = []
    if (prev > T.previewMaxLines) bad.push(`Preview.tsx ${prev} lines`)
    if (prev > before) bad.push(`Preview.tsx grew ${before} to ${prev}`)
    if (big.length) bad.push(`new files over ${T.fileMaxLines}: ${big.join(', ')}`)
    if (!only.length) report(checks.length + 1, 'Size limits', !bad.length, bad.length ? bad.join(' | ') : `Preview.tsx ${prev} (was ${before}); no big new files`, `Preview.tsx <=${T.previewMaxLines} and not grown; new src files <=${T.fileMaxLines}`)
    await browser.close()
  } finally { stopVite(); cleanup() }
  const passed = results.filter((r) => r.ok).length
  console.log(`\n${passed}/${results.length} passed (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  process.exitCode = passed === results.length ? 0 : 1
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopVite(); cleanup(); process.exit(130) })
main().catch((e) => { console.error(e); stopVite(); cleanup(); process.exitCode = 1 })
