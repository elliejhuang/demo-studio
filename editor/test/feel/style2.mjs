#!/usr/bin/env node
// Demo Studio "style pass 2" test: the owner's 20 Dec follow-up (accordion Style sections, timeline in Style,
// tidier Frame/Canvas/Look, browser bar that touches the recording, no clipped purple line) made measurable.
// Spec: test/feel/style2-spec.md. FROZEN: fix the interface, not the numbers. Run: npm run test:style2
// STYLE2_ONLY=<n>[,<n>] runs only those checks. Own Vite server on a free port (never 5173).
// Contract hooks: .side-col.left (column), .stage-wrap (video), .ptl (timeline), [data-frame-bar], [data-frame-media].

import { spawn } from 'node:child_process'
import { execFileSync } from 'node:child_process'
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
const PREFIX = 'zz-style2-'
const NAME = `${PREFIX}clip`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  // L1: Edit's video rect on the fixture (16:9 clip, browser cover on) measured on the build at ce52954. The spec's
  // numbers (1440: 672,16 676x396; 1280: 624,16 564x330) came from a clip without cover; the fixture's differ.
  rects: { '1440x900': { x: 704, y: 16, w: 644, h: 396 }, '1280x800': { x: 624, y: 16, w: 564, h: 347 } }, rectTol: 2,
  topTol: 4, bottomSlack: 2, // L2
  edgeTol: 2, // L3
  rowTol: 4, // K2, C2: same row
  resetRight: 4, resetBottom: 2, // S3
  maxBtnW: 40, // F2: small icon toggle
  recW: 1280, yTol: 1, // F3
  previewMaxLines: 5100, fileMaxLines: 400, since: 'ce52954', // keep
  sizes: [[1440, 900], [1280, 800]],
}

// ---- Fixture: a 16:9 clip with cursor moves, clicks and shortcut keys, browser bar on ----------
const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
function setup() {
  const dir = path.join(REC, NAME)
  fs.mkdirSync(dir, { recursive: true })
  ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=6', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
  const evs = []
  for (let i = 0; i < 60; i++) evs.push({ t: i / 10, type: 'move', x: 200 + i * 10, y: 200 + i * 4 })
  evs.push({ t: 2, type: 'down', x: 500, y: 300, button: 'left', clicks: 1 }, { t: 2.1, type: 'up', x: 500, y: 300, button: 'left', clicks: 1 })
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-12-20T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Google Chrome', title: 'Example' }, video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: 6, codec: 'h264', cursorInVideo: false }, stats: { clicks: 1, cursorSamples: 60, clickSource: 'test', droppedFrames: 0 }, events: evs, keys: [{ t: 3, label: '⌘K' }] }))
  const ce = { trim: { start: 0, end: 6 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }
  const look = { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }
  const proj = { version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: NAME, edit: ce, fit: 'blur', useTest: false, cover: { enabled: true, height: 13, theme: 'light', label: 'Example', url: 'example.com' } }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, zoom: { enabled: true, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look, comments: [], markers: [], layers: [] }
  fs.mkdirSync(PRJ, { recursive: true })
  fs.writeFileSync(path.join(PRJ, `${NAME}.json`), JSON.stringify(proj))
}
function cleanup() {
  for (const d of [REC, PRJ]) if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true })
}
const saved = () => JSON.parse(fs.readFileSync(path.join(PRJ, `${NAME}.json`), 'utf8'))

// ---- Vite -----------------------------------------------------------------------------------
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, '127.0.0.1') })
let vite = null
async function startVite() {
  if (process.env.STYLE2_URL) return process.env.STYLE2_URL.replace(/\/$/, '')
  let port = 5295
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
  const nameOf = (e) => (e.getAttribute('aria-label') || e.textContent || e.getAttribute('title') || '').replace(/\s+/g, ' ').trim()
  const col = () => document.querySelector('.side-col.left')
  const SECT = /^(Look|Canvas|Window|Frame|Cursor)$/
  const heads = () => [...(col()?.querySelectorAll('button[aria-expanded]') ?? [])].filter((b) => visible(b) && SECT.test(nameOf(b)))
  const bodyOf = (h) => { const id = h.getAttribute('aria-controls'); return (id && document.getElementById(id)) || h.nextElementSibling }
  // Opens a section by name; returns its body.
  const open = (name) => { const h = heads().find((b) => nameOf(b) === name); if (!h) return null; if (h.getAttribute('aria-expanded') !== 'true') h.click(); return h }
  // Visible text nodes in root, outside the given selector.
  const texts = (root, skip) => { const out = []; const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode());) { const t = n.textContent.trim(); const p = n.parentElement; if (t && p && visible(p) && !(skip && p.closest(skip))) out.push({ t, el: p }) } return out }
  const ctrls = (root) => [...root.querySelectorAll('button, input:not([type=hidden]), select, textarea, [role=switch], [role=slider]')].filter(visible)
  window.__s = { visible, rect, nameOf, col, heads, bodyOf, open, texts, ctrls }
}

// ---- Runner ---------------------------------------------------------------------------------
const results = []
let browser, ctx, page, BASE
const report = (id, name, ok, measured, target) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }
const ev = (fn, a) => page.evaluate(fn, a)
async function open(w = 1440, h = 900) {
  await page.setViewportSize({ width: w, height: h })
  await page.goto(BASE)
  await page.waitForSelector('.preview .stage-wrap', { timeout: 20000 })
  await sleep(1200)
}
async function mode(m) {
  await ev((m) => [...document.querySelectorAll('.mode-tabs button')].find((b) => b.textContent.trim() === m)?.click(), m)
  await sleep(350)
}
// Opens a Style section; returns the body (as "found") or throws with a reason.
async function section(name) {
  const ok = await ev((n) => !!window.__s.open(n), name)
  if (!ok) throw new Error(`no "${name}" section header (button[aria-expanded] in .side-col.left)`)
  await sleep(300)
}
const inBody = (name, fn, a) => ev(([n, fn, a]) => { const h = window.__s.heads().find((b) => window.__s.nameOf(b) === n); const body = h && window.__s.bodyOf(h); if (!body) return { err: `no body for ${n}` }; return new Function('body', 'a', `return (${fn})(body, a)`)(body, a) }, [name, fn.toString(), a])
const rect = (sel) => ev((s) => window.__s.rect(document.querySelector(s)), sel)
const near = (a, b, t) => Math.abs(a - b) <= t
const f = (n) => Number(n).toFixed(1)
async function clickIn(name, text) { // click a visible button with exactly this text inside a section body
  const ok = await inBody(name, (body, t) => { const b = [...body.querySelectorAll('button, [role=radio]')].find((x) => window.__s.visible(x) && x.textContent.trim() === t); if (b) b.click(); return !!b }, text)
  if (ok !== true) throw new Error(`no "${text}" button in ${name}`)
  await sleep(300)
}

const SECTIONS = ['Look', 'Canvas', 'Window', 'Frame']
const checks = [
  ['Video rect in Edit and Style = Edit max', `x/y/w/h within ${T.rectTol}px of ${JSON.stringify(T.rects)}`, async () => {
    const bad = []; const got = []
    for (const [w, h] of T.sizes) {
      await open(w, h)
      const want = T.rects[`${w}x${h}`]
      for (const m of ['Edit', 'Style']) {
        await mode(m)
        const r = await rect('.stage-wrap')
        got.push(`${w}:${m} ${r.x.toFixed(0)},${r.y.toFixed(0)} ${r.w.toFixed(0)}x${r.h.toFixed(0)}`)
        if (![['x', 'x'], ['y', 'y'], ['w', 'w'], ['h', 'h']].every(([a, b]) => near(r[a], want[b], T.rectTol))) bad.push(`${w}:${m}`)
      }
    }
    return [bad.length === 0, bad.length ? `off: ${bad.join(', ')} (${got.join(' | ')})` : got.join(' | ')]
  }],
  ['Column lines up with the video; headers inside it', `column top within ${T.topTol}px of video top, bottom ≤ video bottom +${T.bottomSlack}; every header inside the column`, async () => {
    await open(); await mode('Style')
    const bad = []
    for (const s of ['Look', 'Canvas', 'Window', 'Frame', 'Cursor']) {
      const ok = await ev((n) => !!window.__s.open(n), s)
      if (!ok) { if (s !== 'Cursor') bad.push(`no ${s} header`); continue }
      await sleep(300)
      const r = await ev(() => { const { rect, col, heads } = window.__s; return { c: rect(col()), v: rect(document.querySelector('.stage-wrap')), hs: heads().map((h) => ({ n: window.__s.nameOf(h), ...rect(h) })) } })
      if (Math.abs(r.c.y - r.v.y) > T.topTol) bad.push(`${s}: top Δ${f(r.c.y - r.v.y)}`)
      if (r.c.b > r.v.b + T.bottomSlack) bad.push(`${s}: column bottom ${f(r.c.b - r.v.b)} past video`)
      for (const h of r.hs) if (h.y < r.c.y - 0.5 || h.b > r.c.b + 0.5) bad.push(`${s}: header ${h.n} outside column`)
    }
    return [bad.length === 0, bad.length ? bad.slice(0, 5).join(' | ') : 'aligned, headers inside']
  }],
  ['Timeline in both modes, full width, scrubs in Style', `.ptl visible, below the video, spans left column left to right column right (±${T.edgeTol}px); ruler click moves the clock`, async () => {
    await open()
    const bad = []
    for (const m of ['Edit', 'Style']) {
      await mode(m)
      const r = await ev(() => { const { rect, visible } = window.__s; const t = document.querySelector('.ptl'); return { vis: !!t && visible(t), t: rect(t), v: rect(document.querySelector('.stage-wrap')), l: rect(document.querySelector('.side-col.left')), r: rect(document.querySelector('.side-col.right')) } })
      if (!r.vis) { bad.push(`${m}: no visible .ptl`); continue }
      if (r.t.y < r.v.b - 0.5) bad.push(`${m}: timeline above video bottom`)
      if (r.t.x > r.l.x + T.edgeTol) bad.push(`${m}: left ${f(r.t.x - r.l.x)} right of column`)
      if (r.t.r < r.r.r - T.edgeTol) bad.push(`${m}: right ${f(r.r.r - r.t.r)} short of icon column`)
    }
    if (!bad.length) {
      const rr = await rect('.tl-ruler'); const clock = () => ev(() => document.querySelector('.ptl-clock')?.textContent)
      const a = await clock(); await page.mouse.click(rr.x + rr.w * 0.6, rr.y + rr.h / 2); await sleep(300); const b = await clock()
      if (a === b) bad.push(`ruler click left clock at ${a}`)
    }
    return [bad.length === 0, bad.length ? bad.join(' | ') : 'ok']
  }],
  ['Nothing below the timeline; Auto zoom and Music inside the column', 'no page scroll, no scrolling ancestor with content past the timeline, no text below it; Auto zoom under Zoom, Music under Sound', async () => {
    const bad = []
    for (const [w, h] of T.sizes) {
      await open(w, h)
      for (const m of ['Edit', 'Style']) {
        await mode(m)
        const r = await ev(() => {
          const { rect, visible } = window.__s; const t = document.querySelector('.ptl'); const tb = t ? t.getBoundingClientRect().bottom : null
          const scrolling = []; for (let a = t?.parentElement; a && a !== document.documentElement; a = a.parentElement) { const o = getComputedStyle(a).overflowY; if (/auto|scroll/.test(o) && a.scrollHeight > a.clientHeight + 1 && a.getBoundingClientRect().bottom > tb + 1) scrolling.push(a.className || a.tagName) }
          const below = tb == null ? ['no .ptl'] : [...document.body.querySelectorAll('*')].filter((e) => visible(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !e.closest('.toast, .notice') && e.getBoundingClientRect().top >= tb - 0.5 && e.getBoundingClientRect().right > document.querySelector('.ptl').getBoundingClientRect().left + 2) /* only the editor area: the projects sidebar ("How it works") is not below the timeline */.map((e) => (e.textContent || '').trim().slice(0, 20))
          return { page: document.scrollingElement.scrollHeight - innerHeight, scrolling, below }
        })
        if (r.page > 1) bad.push(`${w}:${m} page scrolls ${r.page}px`)
        if (r.scrolling.length) bad.push(`${w}:${m} scroller ${r.scrolling[0]}`)
        if (r.below.length) bad.push(`${w}:${m} below timeline: ${r.below.slice(0, 2).join('/')}`)
      }
    }
    await open(); await mode('Edit')
    for (const [tool, find] of [['Zoom', /auto zoom/i], ['Sound', /music/i]]) {
      const clicked = await ev((t) => { const b = [...document.querySelectorAll('.preview button, .preview [role=tab]')].find((x) => window.__s.visible(x) && !x.closest('.side-col.right') && window.__s.nameOf(x).toLowerCase().startsWith(t.toLowerCase())); if (b) b.click(); return !!b }, tool)
      await sleep(400)
      const has = clicked && (await ev((src) => { const re = new RegExp(src, 'i'); const c = window.__s.col(); return !!c && ([...c.querySelectorAll('*')].some((e) => window.__s.visible(e) && re.test(e.getAttribute('aria-label') || '')) || window.__s.texts(c).some((x) => re.test(x.t))) }, find.source))
      if (!has) bad.push(clicked ? `${find.source} not in .side-col.left after ${tool}` : `no ${tool} tool button`)
    }
    return [bad.length === 0, bad.length ? `${bad.length}: ${bad.slice(0, 4).join(' | ')}` : 'ok']
  }],
  ['Style sections are an accordion', 'buttons with aria-expanded named Look, Canvas, Window, Frame (Cursor if present); exactly one expanded; opening one closes the other', async () => {
    await open(); await mode('Style')
    const st = () => ev(() => window.__s.heads().map((h) => [window.__s.nameOf(h), h.getAttribute('aria-expanded') === 'true']))
    let s = await st(); const names = s.map((x) => x[0])
    const miss = SECTIONS.filter((n) => !names.includes(n))
    if (miss.length) return [false, `missing headers: ${miss.join(', ')} (found ${names.join(', ') || 'none'})`]
    const bad = []
    if (s.filter((x) => x[1]).length !== 1) bad.push(`${s.filter((x) => x[1]).length} expanded at start`)
    for (const n of names) {
      await section(n); s = await st()
      const open = s.filter((x) => x[1]).map((x) => x[0])
      if (open.length !== 1 || open[0] !== n) bad.push(`after ${n}: open = ${open.join('/') || 'none'}`)
    }
    return [bad.length === 0, bad.length ? bad.join(' | ') : `${names.join(', ')}`]
  }],
  ['One Reset, bottom-right, in Look, Canvas, Window, Frame', `one button named Reset; no control below it (+${T.resetBottom}); its right edge within ${T.resetRight}px of the body's content right, and nothing sits right of it`, async () => {
    await open(); await mode('Style')
    const bad = []
    for (const s of SECTIONS) {
      await section(s)
      const r = await inBody(s, (body, T) => {
        const resets = [...body.querySelectorAll('button')].filter((b) => window.__s.visible(b) && /^Reset$/.test(b.textContent.trim()))
        if (resets.length !== 1) return { n: resets.length }
        const rb = resets[0].getBoundingClientRect(); const cs = getComputedStyle(body); const br = body.getBoundingClientRect()
        const content = br.right - parseFloat(cs.paddingRight) - parseFloat(cs.borderRightWidth)
        const others = window.__s.ctrls(body).filter((c) => c !== resets[0] && !resets[0].contains(c))
        return { n: 1, edge: content - rb.right, lowest: Math.max(0, ...others.map((c) => c.getBoundingClientRect().bottom - rb.bottom)), rightmost: Math.max(0, ...others.map((c) => c.getBoundingClientRect().right - rb.right)) }
      }, T)
      if (r.err) { bad.push(r.err); continue }
      if (r.n !== 1) bad.push(`${s}: ${r.n} Reset buttons`)
      else if (r.edge > T.resetRight || r.edge < -T.resetRight) bad.push(`${s}: right edge off by ${f(r.edge)}`)
      else if (r.lowest > T.resetBottom) bad.push(`${s}: a control ${f(r.lowest)} below Reset`)
      else if (r.rightmost > T.resetBottom) bad.push(`${s}: a control ${f(r.rightmost)} right of Reset`)
    }
    return [bad.length === 0, bad.length ? bad.join(' | ') : 'ok in all four']
  }],
  ['Frame: None / Browser / iPad / iPhone and compact browser options', 'segmented None·Browser·iPad·iPhone; no "Type"/"Browser bar" text; Tab title, Address, Dark browser bar toggle ≤40px, number Bar height, Browser Y offset = 0, avatar button with colours in a popover', async () => {
    await open(); await mode('Style'); await section('Frame')
    const r = await inBody('Frame', (body) => {
      const { visible, texts } = window.__s
      const want = ['None', 'Browser', 'iPad', 'iPhone']
      const seg = [...body.querySelectorAll('*')].some((e) => { const k = [...e.children]; return k.length === 4 && k.every((c, i) => c.textContent.trim() === want[i] && visible(c)) })
      return { seg, labels: texts(body).filter((x) => /^(Type|Browser bar)$/i.test(x.t)).map((x) => x.t) }
    })
    const bad = []
    if (r.err) return [false, r.err]
    if (!r.seg) bad.push('no None·Browser·iPad·iPhone segmented control')
    if (r.labels.length) bad.push(`label text: ${r.labels.join('/')}`)
    await clickIn('Frame', 'Browser').catch((e) => bad.push(e.message))
    const q = await inBody('Frame', (body) => {
      const { visible, rect, nameOf } = window.__s
      const by = (sel) => [...body.querySelectorAll(sel)].filter(visible)
      const named = (sel, re) => by(sel).filter((e) => re.test(e.getAttribute('aria-label') || ''))
      const dark = named('button', /^Dark browser bar$/i)[0]
      const num = (re) => named('input[type=number]', re)[0]
      const av = by('button').filter((b) => /profile|avatar|picture/i.test(nameOf(b)) && !/colou?r/i.test(nameOf(b)))
      const dots = () => by('button, input[type=color]').filter((b) => /picture colou?r|colou?r dot|^colou?r/i.test(b.getAttribute('aria-label') || ''))
      return { tab: named('input', /^Tab title$/i).length, addr: named('input', /^Address$/i).length, dark: dark ? { p: dark.hasAttribute('aria-pressed'), w: rect(dark).w } : null, h: !!num(/^Bar height$/i), range: by('input[type=range]').filter((e) => /height/i.test(e.getAttribute('aria-label') || '')).length, y: num(/^Browser Y offset$/i)?.value ?? null, av: av.length, dotsBefore: dots().length }
    })
    if (q.tab !== 1) bad.push('no Tab title input'); if (q.addr !== 1) bad.push('no Address input')
    if (!q.dark) bad.push('no "Dark browser bar" button'); else { if (!q.dark.p) bad.push('Dark browser bar has no aria-pressed'); if (q.dark.w > T.maxBtnW) bad.push(`Dark browser bar ${f(q.dark.w)}px wide`) }
    if (!q.h) bad.push('Bar height is not input[type=number]'); if (q.range) bad.push('Bar height still a slider')
    if (q.y !== '0') bad.push(`Browser Y offset value ${q.y}`)
    if (q.av !== 1) bad.push(`${q.av} profile picture buttons`)
    if (q.dotsBefore) bad.push(`${q.dotsBefore} colour dots visible before click`)
    if (q.av === 1) {
      await ev(() => { const b = [...document.querySelectorAll('.side-col.left button')].filter((b) => window.__s.visible(b) && /profile|avatar|picture/i.test(window.__s.nameOf(b)) && !/colou?r/i.test(window.__s.nameOf(b)))[0]; b?.click() }); await sleep(300)
      const n = await ev(() => { const pop = [...document.querySelectorAll('[role=dialog], [role=listbox], [role=menu]')].filter(window.__s.visible)[0]; return pop ? [...pop.querySelectorAll('button, [role=option], [role=menuitem], [role=radio], input[type=color]')].filter(window.__s.visible).length : -1 })
      if (n === -1) bad.push('no popover (dialog/listbox/menu) after clicking the avatar'); else if (n < 2) bad.push(`popover has ${n} choices`)
      await page.keyboard.press('Escape')
    }
    return [bad.length === 0, bad.length ? bad.join(' | ') : 'ok']
  }],
  ['Browser bar touches the recording at Y=0, overlaps by Y px', `bar bottom = media top (±${T.yTol}px); Y=-4 overlaps 4 × media width/${T.recW}`, async () => {
    await open(); await mode('Style'); await section('Frame'); await clickIn('Frame', 'Browser')
    const geo = () => ev(() => { const { rect } = window.__s; return { bar: rect(document.querySelector('[data-frame-bar]')), media: rect(document.querySelector('[data-frame-media]')) } })
    let g = await geo()
    if (!g.bar || !g.media) return [false, `missing ${!g.bar ? '[data-frame-bar]' : ''} ${!g.media ? '[data-frame-media]' : ''}`.trim()]
    const bad = []
    if (Math.abs(g.bar.b - g.media.y) > T.yTol) bad.push(`Y=0 bar bottom ${f(g.bar.b)} vs media top ${f(g.media.y)}`)
    if (g.bar.b - g.media.y > T.yTol) bad.push(`bar covers media by ${f(g.bar.b - g.media.y)}`)
    const inp = page.locator('.side-col.left input[type=number][aria-label="Browser Y offset"]')
    if (!(await inp.count())) return [false, [...bad, 'no Browser Y offset input'].join(' | ')]
    await inp.fill('-4'); await page.keyboard.press('Enter'); await sleep(400)
    g = await geo()
    const want = 4 * (g.media.w / T.recW), got = g.bar.b - g.media.y
    if (Math.abs(got - want) > T.yTol) bad.push(`Y=-4 overlap ${f(got)} vs ${f(want)}`)
    return [bad.length === 0, bad.length ? bad.join(' | ') : `Y=0 gap 0, Y=-4 overlap ${f(got)} (want ${f(want)})`]
  }],
  ['Canvas: no leftover labels, no angle, hex and two swatches', 'no text Color/From/To/Angle/Image outside the segmented buttons; no angle slider; Solid shows hex; Gradient two swatches in a row', async () => {
    await open(); await mode('Style'); await section('Canvas')
    const bad = []
    for (const kind of ['Solid', 'Gradient', 'Image']) {
      try { await clickIn('Canvas', kind) } catch (e) { bad.push(e.message); continue }
      const r = await inBody('Canvas', (body, kind) => {
        const { visible, texts, rect, ctrls } = window.__s
        const lab = texts(body, 'button, [role=radio], [role=tab], option').filter((x) => /^(Colou?r|From|To|Angle|Image)$/i.test(x.t)).map((x) => x.t)
        const angle = [...body.querySelectorAll('input[type=range]')].filter((e) => visible(e) && /angle/i.test(e.getAttribute('aria-label') || '')).length
        const hex = texts(body).some((x) => /^#[0-9a-f]{6}$/i.test(x.t)) || [...body.querySelectorAll('input')].some((i) => visible(i) && /^#[0-9a-f]{6}$/i.test(i.value))
        const sw = ctrls(body).filter((e) => e.matches('input[type=color]') || (e.matches('button') && (/^(colou?r|from|to|swatch)/i.test(e.getAttribute('aria-label') || '') || /swatch/i.test(e.className)))).map(rect)
        return { lab, angle, hex, sw: sw.length, row: sw.length < 2 || Math.max(...sw.map((s) => s.y)) - Math.min(...sw.map((s) => s.y)) <= 4 }
      }, kind)
      if (r.lab.length) bad.push(`${kind}: label ${r.lab.join('/')}`)
      if (r.angle) bad.push(`${kind}: angle slider`)
      if (kind === 'Solid' && !r.hex) bad.push('Solid: no hex text')
      if (kind === 'Gradient' && (r.sw !== 2 || !r.row)) bad.push(`Gradient: ${r.sw} swatches${r.row ? '' : ', not in a row'}`)
    }
    return [bad.length === 0, bad.length ? bad.join(' | ') : 'ok']
  }],
  ['Look: starred presets, no Default/Fades, fades in one row', 'no Default button, no "Fades"; Fade in, Fade out, Film grain tops within 4px; ≥1 aria-pressed "Star …" button; no chip truncated', async () => {
    await open(); await mode('Style'); await section('Look')
    const r = await inBody('Look', (body, T) => {
      const { visible, texts, nameOf, ctrls } = window.__s
      const c = ctrls(body)
      const pick = (re) => c.filter((e) => re.test(nameOf(e)))[0]
      const tops = [/fade in/i, /fade out/i, /film grain/i].map((re) => pick(re)?.getBoundingClientRect().top)
      const stars = c.filter((e) => /^Star /.test(e.getAttribute('aria-label') || '') && e.hasAttribute('aria-pressed')).length
      const trunc = [...body.querySelectorAll('button, button *')].filter((e) => visible(e) && e.scrollWidth > e.clientWidth + 0.5 && e.clientWidth > 0).map((e) => (e.textContent || '').trim().slice(0, 16))
      return { def: c.filter((e) => e.matches('button') && e.textContent.trim() === 'Default').length, fades: texts(body).filter((x) => /^Fades$/i.test(x.t)).length, tops, stars, trunc }
    }, T)
    const bad = []
    if (r.def) bad.push('Default button present')
    if (r.fades) bad.push('"Fades" text present')
    if (r.tops.some((t) => t == null)) bad.push(`missing fade/grain control (${r.tops.map((t) => (t == null ? 'x' : 'ok')).join(',')})`)
    else if (Math.max(...r.tops) - Math.min(...r.tops) > T.rowTol) bad.push(`not one row (spread ${f(Math.max(...r.tops) - Math.min(...r.tops))})`)
    if (!r.stars) bad.push('no aria-pressed "Star <preset>" buttons')
    if (r.trunc.length) bad.push(`truncated: ${r.trunc.slice(0, 3).join('/')}`)
    return [bad.length === 0, bad.length ? bad.join(' | ') : `${r.stars} stars`]
  }],
  ['Selected clip outline and playhead never clipped (dark and light)', 'clip rect + outline + shadow, playhead line and knob inside every overflow-clipping ancestor, at time 0 and at the end', async () => {
    const bad = []
    for (const theme of ['dark', 'light']) {
      await open(); await ev((t) => localStorage.setItem('demo-studio:timeline-theme', t), theme); await open(); await mode('Edit')
      for (const at of ['start', 'end']) {
        await page.locator('.ptl-clip').first().click({ position: { x: 20, y: 10 } }).catch(() => {}); await sleep(200)
        await page.keyboard.press(at === 'start' ? 'Home' : 'End'); await sleep(400) // moves the playhead, keeps the selection
        const r = await ev(() => {
          const clip = document.querySelector('.ptl-clip.on'); const ph = document.querySelector('.ptl .tl-playhead')
          if (!clip || !ph) return { err: !clip ? 'no .ptl-clip.on' : 'no .tl-playhead' }
          const px = (v) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : 0)
          const cs = getComputedStyle(clip); const c = clip.getBoundingClientRect()
          const out = cs.outlineStyle !== 'none' ? Math.max(0, px(cs.outlineWidth) + px(cs.outlineOffset)) : 0
          const spread = (cs.boxShadow.match(/(-?[\d.]+)px/g) || []).length >= 4 && cs.boxShadow !== 'none' ? Math.max(0, ...cs.boxShadow.split(/,(?![^(]*\))/).map((s) => px((s.match(/(-?[\d.]+)px/g) || [])[3]) + 0)) : 0
          const e = Math.max(out, spread)
          const pr = ph.getBoundingClientRect(); const kc = getComputedStyle(ph, '::before')
          const things = { clip: { l: c.left - e, r: c.right + e, t: c.top - e, b: c.bottom + e }, line: { l: pr.left, r: pr.right, t: pr.top, b: pr.bottom }, knob: { l: pr.left + px(kc.left), r: pr.left + px(kc.left) + px(kc.width), t: pr.top + px(kc.top), b: pr.top + px(kc.top) + px(kc.height) } }
          const bad = []
          for (const [n, k] of Object.entries(things)) for (let a = ph === null ? null : (n === 'clip' ? clip : ph).parentElement; a && a !== document.documentElement; a = a.parentElement) {
            const s = getComputedStyle(a); const ar = a.getBoundingClientRect()
            const L = ar.left + a.clientLeft, R = L + a.clientWidth, Tp = ar.top + a.clientTop, B = Tp + a.clientHeight
            if (s.overflowX !== 'visible' && (k.l < L - 0.5 || k.r > R + 0.5)) bad.push(`${n} x by ${Math.max(L - k.l, k.r - R).toFixed(1)} in ${a.className || a.tagName}`)
            if (s.overflowY !== 'visible' && (k.t < Tp - 0.5 || k.b > B + 0.5)) bad.push(`${n} y by ${Math.max(Tp - k.t, k.b - B).toFixed(1)} in ${a.className || a.tagName}`)
          }
          return { bad }
        })
        if (r.err) bad.push(`${theme}/${at}: ${r.err}`)
        else for (const b of r.bad) bad.push(`${theme}/${at}: ${b}`)
      }
    }
    return [bad.length === 0, bad.length ? `${bad.length}: ${[...new Set(bad)].slice(0, 4).join(' | ')}` : 'nothing clipped']
  }],
  ['Size limits and a unit test for the bar rect', `Preview.tsx ≤${T.previewMaxLines} lines; new src files ≤${T.fileMaxLines}; a test mentions Y offset / frameBar / barRect`, async () => {
    const lines = (p) => fs.readFileSync(p, 'utf8').split('\n').length
    const prev = lines(path.join(EDITOR, 'src/Preview.tsx'))
    const sh = (a) => execFileSync('git', a, { cwd: EDITOR }).toString().split('\n').filter(Boolean)
    const added = [...sh(['diff', '--name-only', '--diff-filter=A', T.since, '--', 'src']), ...sh(['ls-files', '--others', '--exclude-standard', '--', 'src'])].map((p) => path.join(ROOT, p.startsWith('editor/') ? p : `editor/${p}`))
    const big = [...new Set(added)].filter((p) => fs.existsSync(p) && lines(p) > T.fileMaxLines).map((p) => `${path.basename(p)} ${lines(p)}`)
    const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p) } else if (/\.test\.[tj]sx?$/.test(e.name)) files.push(p) } }
    walk(path.join(EDITOR, 'test')); walk(path.join(EDITOR, 'src'))
    const hit = files.filter((p) => /Y offset|frameBar|barRect/i.test(fs.readFileSync(p, 'utf8')))
    const bad = []
    if (prev > T.previewMaxLines) bad.push(`Preview.tsx ${prev} lines`)
    if (big.length) bad.push(`big new files: ${big.join(', ')}`)
    if (!hit.length) bad.push('no test mentions Y offset / frameBar / barRect')
    return [bad.length === 0, bad.length ? bad.join(' | ') : `Preview.tsx ${prev}; test ${path.basename(hit[0])}`]
  }],
]

async function main() {
  const t0 = Date.now()
  cleanup()
  try {
    setup()
    BASE = await startVite()
    browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'] })
    ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })
    await ctx.addInitScript(HELPERS)
    await ctx.addInitScript(() => localStorage.removeItem('demo-studio:viewer-height'))
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name.startsWith(PREFIX)) }) }
      if (m !== 'GET' && !decodeURIComponent(u.pathname + u.search).includes(PREFIX)) return route.abort()
      return route.continue()
    })
    page = await ctx.newPage()
    console.log(`Demo Studio style pass 2 test — ${BASE}, Chrome headless`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.STYLE2_ONLY || '').split(',').filter(Boolean).map(Number)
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
