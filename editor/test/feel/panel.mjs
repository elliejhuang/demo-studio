#!/usr/bin/env node
// Demo Studio "control panel" test: the owner's 20 Dec ask (controls easy to read, beside the video, no
// long scroll, Style uses the column Edit uses, video on the right) made measurable, with the rules
// in ~/Desktop/Design/Inspiration/checks/jaezen/ref/reports/control-panels.md (P1-P13).
// FROZEN: fix the interface, not the numbers. Run: npm run test:panel
// Contract: the column beside the video is .side-col.left; in Style it holds a tablist named
// "Style sections" and one visible [role=tabpanel]. The video is .stage-wrap.
// PANEL_RECORD=1 records the parity baseline (every Style control's name) from the current build.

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
const BASELINE = path.join(HERE, 'panel-baseline.json')
// 20 Dec (the owner, style pass 2): names that left panel-baseline.json because her asks removed those controls:
//   "angle" (gradient angle fixed at 135), "default" (the Default look menu; a star on a preset replaces it),
//   "play" and "move through the video" (the Style play row; the timeline now shows in Style for scrubbing),
//   29 Dec (Glass): "reset all" -> "reset all of style"
//   "height" -> "bar height" (the browser bar's Height slider became the Bar height number field).
// 29 Dec (Glass): "colour" and "colour dot" are spelled "color" and "color dot" now.
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-panel-'
const NAME = `${PREFIX}look`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  besideGap: 24, // P1: label right edge to control left edge when side by side (px)
  aboveGap: 8, aboveAlign: 2, // P1: or label directly above, this close, left edges lined up
  colW: [260, 380], // P2: the column beside the video (px), same at 1440 and 1920
  tol: 1, // edges that should match between Edit and Style, or 1440 and 1920 (px)
  topTol: 4, // the column starts level with the video
  rightRoom: 72, // P4: video's right edge within this of the content area's right (icon stack)
  tabs: [3, 7], // P5: Style sections
  sizes: [[1440, 900], [1280, 800]], // P6: no page scroll in Style at these sizes
  target: 24, font: 12, // P12
  saveMs: 8000, // P13: a change reaches the saved project (autosave) within this
  previewMaxLines: 5100, fileMaxLines: 400, // simpler code: Preview.tsx was 5385 lines on 20 Dec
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
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, 'localhost') })
let vite = null
async function startVite() {
  if (process.env.PANEL_URL) return process.env.PANEL_URL.replace(/\/$/, '')
  let port = 5285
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
  const CTRL = 'button, input:not([type=hidden]), select, textarea, [role=switch], [role=tab], [role=slider]'
  // Everything you can operate in Style, outside the header bits (name, Edit / Style, save, export).
  // 20 Dec (the owner): the timeline (.ptl) and its play row (.transport) now show in Style for scrubbing; they are not Style controls.
  const OUT = '.side-col.right, .top-actions, .mode-tabs, .title-btn, .title-input, .view-divider, .notice, .toast, .ctx-menu, .export-panel, [aria-label="Style sections"], .ptl, .transport'
  const nameOf = (e) => {
    let n = e.getAttribute('aria-label') || ''
    if (!n && e.id) n = document.querySelector(`label[for="${e.id}"]`)?.textContent || ''
    if (!n && e.matches('input, select, textarea')) n = e.closest('label')?.textContent || e.getAttribute('placeholder') || ''
    if (!n) { const c = e.cloneNode(true); c.querySelectorAll('kbd, [aria-hidden="true"]').forEach((k) => k.remove()); n = c.textContent || '' }
    if (!n.trim()) n = e.getAttribute('title') || ''
    return n.replace(/\s+/g, ' ').trim().toLowerCase()
  }
  const controls = (root = null) => [...(root ? [root] : document.querySelectorAll('.glass-panel, .style-pop'))].flatMap((r) => [...r.querySelectorAll(CTRL)]).filter((e) => !e.closest(OUT) && (visible(e) || (e.matches('input[type=color]') && visible(e.parentElement))))
  const byText = (t, group) => {
    const root = group ? [...document.querySelectorAll(`[aria-label="${group}"]`)].find(visible) : [...document.querySelectorAll('.style-pop')].find(visible) ?? document.querySelector('.glass-panel') // what a row opened is in front
    if (!root) return null
    return [...root.querySelectorAll('button, [role=tab]')].find((e) => visible(e) && !e.closest('.side-col.right, .top-actions') && nameOf(e) === t.toLowerCase())
  }
  window.__p = { visible, rect, controls, nameOf, byText }
}

// ---- Runner ---------------------------------------------------------------------------------
const results = []
let browser, ctx, page, BASE
const report = (id, name, ok, measured, target) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }
const ev = (fn, a) => page.evaluate(fn, a)
async function open() {
  await page.goto(BASE)
  await page.waitForSelector('.preview .stage-wrap', { timeout: 20000 })
  await sleep(1200)
}
async function mode(m) {
  if (m === 'Style') await tab(0)
  await sleep(350)
}
// 29 Dec (Glass, picked by the owner): Style is a group of rows on the left; pressing one opens its settings in a panel floating
// over the video (.glass-panel), one at a time. There are no Edit / Style tabs. tabs() and tab() read and press those rows.
// 20 Dec (the owner): the section tabs became an accordion (header buttons with aria-expanded in .side-col.left), so
// tabs() / tab() read and open those headers. Same helper names, so the walks below are unchanged.
const SECTION_HEADS = `.g-group[aria-label="Style"] .g-tool`
const tabs = () => ev((sel) => [...document.querySelectorAll(sel)].filter((b) => window.__p.visible(b)).map((t) => t.querySelector('.g-label').textContent.trim()), SECTION_HEADS)
async function tab(i) {
  await ev(([sel, i]) => { const h = [...document.querySelectorAll(sel)].filter((b) => window.__p.visible(b))[i]; if (h && h.getAttribute('aria-expanded') !== 'true') h.click() }, [SECTION_HEADS, i])
  await sleep(300)
}
async function click(text, group) {
  const ok = await ev(([t, g]) => { const b = window.__p.byText(t, g); if (b) b.click(); return !!b }, [text, group])
  if (ok) await sleep(250)
  return ok
}
// Every state that shows more controls, in an order that keeps them showing.
// 20 Dec (the owner): the profile picture choices (Colour dot, Initial) live in a pop-over now, so the walk opens it first.
const WALK = [['Solid'], ['Image'], ['Gradient'], ['Browser', 'Frame around this clip'], ['Profile picture'], ['Color dot'], ['Initial'], ['More'], ['iPhone', 'Frame around this clip'], ['iPad', 'Frame around this clip'], ['Browser', 'Frame around this clip'], ['Profile picture'], ['Initial']]
// Visits every Style section (or the one long page, before the redesign) and every state, and runs `each` there.
async function everywhere(each, walk = true) {
  const n = Math.max(1, (await tabs()).length)
  for (let i = 0; i < n; i++) {
    if (n > 1) await tab(i)
    await each(`section ${i + 1}`)
    if (walk) for (const [t, g] of WALK) if (await click(t, g)) await each(`section ${i + 1} after ${t}`)
  }
}
async function styleNames() {
  const names = new Set()
  await everywhere(async () => { for (const n of await ev(() => window.__p.controls().map(window.__p.nameOf))) names.add(n) })
  return [...names].filter((n) => n && !/^(less|more) /.test(n)).sort()
}
const colRects = () => ev(() => ({ col: window.__p.rect(document.querySelector('.side-col.left')), stage: window.__p.rect(document.querySelector('.stage-wrap')), area: window.__p.rect(document.querySelector('.preview')), right: window.__p.rect(document.querySelector('.side-col.right')), first: window.__p.rect(document.querySelector('.side-col.left .g-top')) }))

// P1 in the page: every .field (label + control) and every switch row, measured.
const PAIRS = () => {
  const { visible } = window.__p
  const out = []
  const scope = [...document.querySelectorAll('.glass-panel .field, .glass-panel [role=switch]')].filter((e) => visible(e) && !e.closest('.side-col.right, .top-actions, .export-panel, .ctx-menu'))
  for (const f of scope) {
    let label, ctl
    if (f.matches('[role=switch]')) {
      const kids = [...f.children].filter(visible)
      if (kids.length < 2) continue
      label = kids[0].getBoundingClientRect(); ctl = kids[kids.length - 1].getBoundingClientRect()
      const [a, b] = [label, ctl].sort((x, y) => x.width - y.width), row = f.getBoundingClientRect() // Glass: names on the left, switches on the right
      out.push({ t: (f.textContent || '').trim().slice(0, 24), beside: Math.abs((a.top + a.bottom - b.top - b.bottom) / 2) <= 1 && a.right <= row.right + 1 && b.left >= row.left - 1 ? 0 : 99, above: 0, align: 0, sameRow: true })
      continue
    } else {
      const kids = [...f.children].filter(visible)
      if (kids.length < 2) continue
      label = kids[0].getBoundingClientRect()
      const rs = kids.slice(1).map((k) => k.getBoundingClientRect())
      ctl = { left: Math.min(...rs.map((r) => r.left)), top: Math.min(...rs.map((r) => r.top)), right: Math.max(...rs.map((r) => r.right)), bottom: Math.max(...rs.map((r) => r.bottom)) }
    }
    const beside = ctl.left - label.right
    const above = ctl.top - label.bottom
    const sameRow = ctl.top < label.bottom && ctl.bottom > label.top
    out.push({ t: (f.textContent || '').trim().slice(0, 24), beside, above, align: Math.abs(ctl.left - label.left), sameRow })
  }
  return out
}

const checks = [
  ['Nothing lost: every Style control is still there', 'every control name in the 20 Dec baseline is present (steppers aside)', async () => {
    await open(); await mode('Style')
    const now = await styleNames()
    if (process.env.PANEL_RECORD) { fs.writeFileSync(BASELINE, JSON.stringify(now, null, 1)); return [true, `recorded ${now.length} names`] }
    const base = JSON.parse(fs.readFileSync(BASELINE, 'utf8'))
    const missing = base.filter((n) => !now.includes(n))
    return [missing.length === 0, missing.length ? `missing ${missing.length}: ${missing.slice(0, 8).join(' | ')}` : `all ${base.length} present`]
  }],
  ['Style opens from the column, over the video', 'Style rows are in .side-col.left; every Style control is in the one floating panel, inside the window', async () => {
    await open(); await mode('Style')
    if (!(await tabs()).length) return [false, 'no Style section headers']
    const bad = []
    await everywhere(async (w) => {
      const r = await ev(() => { const p = document.querySelectorAll('.glass-panel'); return window.__p.controls().map((c) => { const r = c.getBoundingClientRect(); return { n: window.__p.nameOf(c), one: p.length === 1, in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight } }) })
      for (const c of r) if (!c.one || !c.in) bad.push(`${c.n} (${w})`)
    })
    return [bad.length === 0, bad.length ? `${bad.length} outside: ${[...new Set(bad)].slice(0, 5).join(' | ')}` : 'all in one panel, on screen']
  }],
  ['Video between the columns, and still', `the left column ends before the video and the right one starts after it; the video moves ≤${T.tol}px when settings open`, async () => {
    await open()
    const e = await colRects(); await mode('Style'); const s = await colRects()
    const right = e.right.x - e.stage.r
    const move = Math.max(Math.abs(e.stage.x - s.stage.x), Math.abs(e.stage.y - s.stage.y), Math.abs(e.stage.w - s.stage.w))
    return [right >= 8 && e.stage.x >= e.col.r + 8 && move <= T.tol, `gap on the right ${right.toFixed(0)}px, column ends ${e.col.r.toFixed(0)} / video starts ${e.stage.x.toFixed(0)}, moves ${move.toFixed(1)}px`]
  }],
  ['One column, one width', `with Projects closed: column ${T.colW[0]}–${T.colW[1]}px; same left edge and width in Edit and Style, and at 1440 and 1920 (±${T.tol}px); starts level with the video (±${T.topTol}px)`, async () => {
    await open(); await page.locator('.side-toggle:visible').first().click(); await sleep(500) // Projects pushes everything over while it's open
    const e = await colRects(); await mode('Style'); const s = await colRects()
    await page.setViewportSize({ width: 1920, height: 1080 }); await sleep(500); const w = await colRects()
    await page.setViewportSize({ width: 1440, height: 900 }); await page.locator('.side-toggle:visible').first().click(); await sleep(300)
    const ok = e.col.w >= T.colW[0] && e.col.w <= T.colW[1] && Math.abs(e.col.x - s.col.x) <= T.tol && Math.abs(e.col.w - s.col.w) <= T.tol && Math.abs(w.col.w - e.col.w) <= T.tol && Math.abs(e.first.y - e.stage.y) <= T.topTol
    return [ok, `edit ${e.col.x.toFixed(0)}+${e.col.w.toFixed(0)}, style ${s.col.x.toFixed(0)}+${s.col.w.toFixed(0)}, 1920 width ${w.col.w.toFixed(0)}, top Δ${(e.first.y - e.stage.y).toFixed(1)}`]
  }],
  // 20 Dec (the owner): was "section tabs + one tabpanel". Now an accordion: header buttons (aria-expanded), exactly one body open
  // under its header, the open header filled. Same bar (3-7 sections, one open, picking swaps it, shown by fill).
  ['One section at a time', `${T.tabs[0]}–${T.tabs[1]} rows; exactly one open; pressing a row lights only it, by fill, and swaps the panel`, async () => {
    await open(); await mode('Style')
    const names = await tabs()
    if (names.length < T.tabs[0] || names.length > T.tabs[1]) return [false, `${names.length} headers`]
    const bad = []
    let prev = ''
    for (let i = 0; i < names.length; i++) {
      await tab(i)
      const r = await ev((sel) => {
        const hs = [...document.querySelectorAll(sel)].filter((b) => window.__p.visible(b))
        const bodies = hs.filter((h) => h.getAttribute('aria-expanded') === 'true').map(() => document.querySelector('.glass-panel'))
        const bg = (e) => getComputedStyle(e).backgroundColor
        const on = hs.findIndex((h) => h.getAttribute('aria-expanded') === 'true')
        return { sel: hs.map((t) => t.getAttribute('aria-expanded') === 'true'), fillOn: on < 0 ? '' : bg(hs[on]), fillOff: bg(hs[(on + 1) % hs.length]), panels: bodies.filter((b) => b && window.__p.visible(b)).length, text: bodies[0]?.textContent.slice(0, 200) ?? '' }
      }, SECTION_HEADS)
      if (r.sel.filter(Boolean).length !== 1 || !r.sel[i]) bad.push(`${names[i]}: selection`)
      if (r.fillOn === r.fillOff) bad.push(`${names[i]}: no fill`)
      if (r.panels !== 1) bad.push(`${names[i]}: ${r.panels} bodies`)
      if (r.text === prev) bad.push(`${names[i]}: same content`)
      prev = r.text
    }
    return [bad.length === 0, bad.length ? bad.join(' | ') : `${names.length} sections: ${names.join(', ')}`]
  }],
  ['No scrolling in Style', `at ${T.sizes.map((s) => s.join('×')).join(' and ')}, in every section and state: no page scroll, every control and the whole video on screen`, async () => {
    const bad = []
    for (const [w, h] of T.sizes) {
      await page.setViewportSize({ width: w, height: h })
      await open(); await mode('Style')
      await everywhere(async (where) => {
        const r = await ev(() => {
          const off = window.__p.controls().filter((c) => { const b = c.getBoundingClientRect(); return b.bottom > innerHeight + 0.5 || b.top < -0.5 }).map(window.__p.nameOf)
          const s = document.querySelector('.stage-wrap').getBoundingClientRect()
          return { over: document.scrollingElement.scrollHeight - innerHeight, off, stage: s.top >= -0.5 && s.bottom <= innerHeight + 0.5 }
        })
        if (r.over > 1 || r.off.length || !r.stage) bad.push(`${w}×${h} ${where}: scroll ${r.over}px${r.off.length ? `, off ${r.off.slice(0, 3).join('/')}` : ''}${r.stage ? '' : ', video cut'}`)
      })
    }
    await page.setViewportSize({ width: 1440, height: 900 })
    return [bad.length === 0, bad.length ? `${bad.length}: ${bad.slice(0, 4).join(' | ')}` : 'fits everywhere']
  }],
  ['Labels sit by their controls', `every field and switch: side by side ≤${T.besideGap}px apart (a switch: at the other end of its row, level with its label), or label above ≤${T.aboveGap}px with left edges within ${T.aboveAlign}px (Style, and Edit's panels)`, async () => {
    const bad = []
    const judge = (list, where) => { for (const p of list) { const ok = p.sameRow ? p.beside >= -1 && p.beside <= T.besideGap : p.above >= -1 && p.above <= T.aboveGap && p.align <= T.aboveAlign; if (!ok) bad.push(`${p.t} (${where}: ${p.sameRow ? `beside ${p.beside.toFixed(0)}` : `above ${p.above.toFixed(0)}, Δx ${p.align.toFixed(0)}`})`) } }
    await open()
    // 20 Dec (the owner): Audio and Auto zoom are settings pages in Edit's column, reached by the arrows on the Zoom and Sound rows; open each so they are still measured.
    for (const h of ['zooms', 'music', 'clicks', 'clip']) { await page.locator(`[data-tool="${h}"]`).click(); await sleep(250); judge(await ev(PAIRS), h); await page.keyboard.press('Escape'); await sleep(200) }
    await mode('Style')
    let n = 0
    await everywhere(async (w) => { const l = await ev(PAIRS); n += l.length; judge(l, w) })
    const uniq = [...new Set(bad)]
    return [uniq.length === 0 && n > 0, uniq.length ? `${uniq.length} apart: ${uniq.slice(0, 5).join(' | ')}` : `${n} pairs measured`]
  }],
  ['Comfortable targets and text', `Style controls ≥${T.target}px tall, text ≥${T.font}px, each named`, async () => {
    await open(); await mode('Style')
    const bad = []
    await everywhere(async () => {
      const r = await ev(([tg, fs]) => window.__p.controls().filter((c) => !c.matches('input[type=color]')).filter((c) => { const b = c.getBoundingClientRect(); return b.height < tg - 0.5 || parseFloat(getComputedStyle(c).fontSize) < fs || !window.__p.nameOf(c) }).map((c) => `${window.__p.nameOf(c) || c.className} ${c.getBoundingClientRect().height.toFixed(0)}px/${getComputedStyle(c).fontSize}`), [T.target, T.font])
      bad.push(...r)
    })
    const uniq = [...new Set(bad)]
    return [uniq.length === 0, uniq.length ? `${uniq.length}: ${uniq.slice(0, 5).join(' | ')}` : 'all fine']
  }],
  ['Changes save straight away', `picking Solid and typing Padding 9 reach the saved project within ${T.saveMs / 1000}s`, async () => {
    await open(); await mode('Style')
    let found = false
    await everywhere(async () => { if (!found && (await click('Solid'))) found = true }, false)
    let padded = false
    await everywhere(async () => {
      if (padded) return
      const ok = await ev(() => { const i = [...document.querySelectorAll('input')].find((x) => window.__p.visible(x) && (x.getAttribute('aria-label') || '').toLowerCase() === 'padding'); if (!i) return false; i.focus(); return true })
      if (ok) { await page.keyboard.press('Meta+A'); await page.keyboard.type('9'); await page.keyboard.press('Enter'); padded = true }
    }, false)
    const t0 = Date.now()
    let doc = saved()
    while (Date.now() - t0 < T.saveMs && !(doc.look.kind === 'solid' && doc.look.padding === 9)) { await sleep(300); doc = saved() }
    return [doc.look.kind === 'solid' && doc.look.padding === 9, `kind ${doc.look.kind}, padding ${doc.look.padding}${found ? '' : ' (no Solid)'}${padded ? '' : ' (no Padding box)'}`]
  }],
  ['Simpler code', `Preview.tsx ≤${T.previewMaxLines} lines; no src file over ${T.fileMaxLines} lines added`, async () => {
    const lines = (f) => fs.readFileSync(f, 'utf8').split('\n').length
    const prev = lines(path.join(EDITOR, 'src/Preview.tsx'))
    const tracked = new Set(execFileSync('git', ['ls-tree', '-r', '--name-only', 'b6d9d58', 'editor/src'], { cwd: ROOT }).toString().split('\n').filter(Boolean).map((f) => path.basename(f)))
    const big = fs.readdirSync(path.join(EDITOR, 'src')).filter((f) => /\.(tsx?|css)$/.test(f) && !tracked.has(f) && lines(path.join(EDITOR, 'src', f)) > T.fileMaxLines)
    return [prev <= T.previewMaxLines && big.length === 0, `Preview.tsx ${prev} lines${big.length ? `; big new files: ${big.join(', ')}` : ''}`]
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
    console.log(`Demo Studio control panel test — ${BASE}, Chrome headless`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.PANEL_ONLY || '').split(',').filter(Boolean).map(Number)
    if (process.env.PANEL_SHOTS_DIR) {
      const dir = process.env.PANEL_SHOTS_DIR
      fs.mkdirSync(dir, { recursive: true })
      await open(); await page.screenshot({ path: path.join(dir, 'edit.png') })
      await mode('Style')
      const n = Math.max(1, (await tabs()).length)
      for (let i = 0; i < n; i++) { if (n > 1) await tab(i); await page.screenshot({ path: path.join(dir, `style-${i + 1}.png`) }) }
      await page.setViewportSize({ width: 1100, height: 800 }); await open(); await mode('Style'); await page.screenshot({ path: path.join(dir, 'style-narrow.png') })
      await page.setViewportSize({ width: 1440, height: 900 })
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
