#!/usr/bin/env node
// Demo Studio "fixes 3" test: the owner's 20 Dec reports made measurable. FROZEN: fix the interface, not the numbers.
//  1. One box with a device frame: with Browser, iPad or iPhone on, nothing but the frame paints a background,
//     border or shadow behind it (no "double background"). The frame's own rect is the union of [data-frame-bar]
//     and [data-frame-media] (the device's body for iPad/iPhone).
//  2. Look section has room: chips >=32px tall, >=8px between chips, >=14px between the three groups, body padding
//     >=14px, Reset >=8px below the last control.
//  3. Playhead in the gap between two clips: first half holds at the end of the previous clip, second half snaps to
//     the start of the next (ruler click, playhead drag).
// Run: npm run test:fixes3. FIXES3_ONLY=<n>[,<n>] runs only those checks. Own Vite on a free port (never 5173).
import { spawn, execFileSync } from 'node:child_process'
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
const PREFIX = 'zz-fixes3-'
const NAME = `${PREFIX}p`
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  boxTol: 1, // 1: px a painting element may stick out of the frame, and the shadow element's rect tolerance
  chipH: 32, chipGap: 8, groupGap: 14, bodyPad: 14, resetGap: 8, // 2
  gapFrameTol: 0.1, // 3: seconds; the clock shows tenths. Which clip owns the frame is read from the picture.
}

// ---- Fixtures: two solid-colour recordings (A blue, B red), 4 s each --------------------------
const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })
const DUR = 4
function rec(name, color) {
  const dir = path.join(REC, name)
  fs.mkdirSync(dir, { recursive: true })
  ff(['-f', 'lavfi', '-i', `color=c=${color}:size=1280x720:rate=30:duration=${DUR}`, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
  const evs = [{ t: 0.5, type: 'move', x: 300, y: 300 }, { t: 1, type: 'move', x: 400, y: 320 }]
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-12-20T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Google Chrome', title: 'Example' }, video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: DUR, codec: 'h264', cursorInVideo: false }, stats: { clicks: 0, cursorSamples: 2, clickSource: 'test', droppedFrames: 0 }, events: evs, keys: [] }))
}
const A = `${PREFIX}a`, B = `${PREFIX}b`
function setup() { rec(A, 'blue') }
function cleanup() { for (const d of [REC, PRJ]) if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true }) }
const edit = () => ({ trim: { start: 0, end: DUR }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const LOOK = { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }
// frame: 'none' | 'browser' | 'browser-y' | 'ipad' | 'iphone'; clips: 1 or 2
function write({ frame = 'none', clips = 1, box = false } = {}) {
  const cover = { enabled: frame.startsWith('browser'), height: 13, theme: 'light', label: 'Example', url: 'example.com', ...(frame === 'browser-y' ? { y: -4 } : {}) }
  const mk = (id, media) => ({ id, media, edit: edit(), fit: 'blur', useTest: false, cover: { ...cover }, ...(box ? { box: { x: 0.2757, y: 0, w: 0.7243, h: 0.7243 } } : {}), ...(frame === 'ipad' || frame === 'iphone' ? { device: { kind: frame, color: 'dark' } } : {}) })
  // A recording that isn't a clip of the project would show up as a project of its own.
  if (clips === 2) rec(B, 'red'); else fs.rmSync(path.join(REC, B), { recursive: true, force: true })
  const cs = clips === 2 ? [mk('c1', A), mk('c2', B)] : [mk('c1', A)]
  const proj = { version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: cs, edit: { overlays: [], sounds: [], music: [], boxes: [] }, zoom: { enabled: false, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look: LOOK, comments: [], markers: [], layers: [] }
  fs.mkdirSync(PRJ, { recursive: true })
  fs.writeFileSync(path.join(PRJ, `${NAME}.json`), JSON.stringify(proj))
}

// ---- Vite -----------------------------------------------------------------------------------
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, '127.0.0.1') })
let vite = null
async function startVite() {
  if (process.env.FIXES3_URL) return process.env.FIXES3_URL.replace(/\/$/, '')
  let port = 5315
  while (port === 5173 || !(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const stopVite = () => { if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } } }

// ---- Runner ---------------------------------------------------------------------------------
const results = []
let browser, ctx, page, BASE
const report = (id, name, ok, measured, target) => { results.push({ id, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`) }
const ev = (fn, a) => page.evaluate(fn, a)
async function open(scn, w = 1440, h = 900) {
  if (scn) { await page.goto('about:blank'); write(scn) }
  await page.setViewportSize({ width: w, height: h })
  await page.goto(BASE)
  await page.waitForSelector('.preview .stage-wrap', { timeout: 20000 })
  await sleep(1500)
}
async function mode(m) { await ev((m) => [...document.querySelectorAll('.mode-tabs button')].find((b) => b.textContent.trim() === m)?.click(), m); await sleep(350) }
const f = (n) => Number(n).toFixed(1)

// 1. one box -------------------------------------------------------------------------------------
async function boxes() {
  return ev(() => {
    const stage = document.querySelector('.stage')
    const vis = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let x = e; x && x !== stage.parentElement; x = x.parentElement) { const cs = getComputedStyle(x); if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.02) return false } return true }
    const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom } }
    const parts = [...stage.querySelectorAll('[data-frame-bar], [data-frame-media], .device-bezel, .device-shadow')].filter(vis)
    const isPart = (e) => parts.some((p) => p === e || p.contains(e))
    const media = stage.querySelector('[data-frame-media]')
    const device = stage.querySelector('.device-bezel')
    let ref
    if (device && vis(device)) ref = [device]
    else if (stage.querySelector('[data-frame-bar]') && vis(stage.querySelector('[data-frame-bar]'))) ref = [stage.querySelector('[data-frame-bar]'), media]
    else ref = [stage.querySelector('.main-box[data-split]') || stage.querySelector('.screen')]
    const rs = ref.map(R)
    const u = { l: Math.min(...rs.map((r) => r.l)), t: Math.min(...rs.map((r) => r.t)), r: Math.max(...rs.map((r) => r.r)), b: Math.max(...rs.map((r) => r.b)) }
    const paints = (cs) => {
      const bg = cs.backgroundImage !== 'none' || !/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)|transparent/.test(cs.backgroundColor)
      const bd = ['Top', 'Right', 'Bottom', 'Left'].some((s) => parseFloat(cs[`border${s}Width`]) > 0 && cs[`border${s}Style`] !== 'none' && !/rgba\(\s*\d+,\s*\d+,\s*\d+,\s*0\s*\)/.test(cs[`border${s}Color`]))
      const sh = cs.boxShadow !== 'none'
      return { bg, bd, sh }
    }
    const out = []; const shadows = []
    for (const e of stage.querySelectorAll('*')) {
      if (!vis(e) || e.closest('.bg-image') || e.classList.contains('bg-image')) continue
      const cs = getComputedStyle(e); const p = paints(cs)
      if (!p.bg && !p.bd && !p.sh) continue
      const r = R(e)
      const cls = `${e.tagName.toLowerCase()}.${String(e.className).trim().replace(/\s+/g, '.')}`
      if (p.sh && !isPart(e)) shadows.push({ cls, d: Math.max(Math.abs(r.l - u.l), Math.abs(r.t - u.t), Math.abs(r.r - u.r), Math.abs(r.b - u.b)) })
      if (isPart(e) && !e.matches('.device-shadow')) continue
      if (ref.length === 1 && ref[0] === e) continue
      const over = Math.max(u.l - r.l, u.t - r.t, r.r - u.r, r.b - u.b)
      if (over > 0) out.push({ cls, over, kind: `${p.bg ? 'bg ' : ''}${p.bd ? 'border ' : ''}${p.sh ? 'shadow' : ''}`.trim() })
    }
    return { u, out, shadows, parts: parts.length }
  })
}
const SCN = [['None', { frame: 'none' }], ['Browser', { frame: 'browser' }], ['Browser Y=-4', { frame: 'browser-y' }], ['iPad', { frame: 'ipad' }], ['iPhone', { frame: 'iphone' }], ['Browser in a layout box', { frame: 'browser', box: true }], ['iPad in a layout box', { frame: 'ipad', box: true }], ['None in a layout box', { frame: 'none', box: true }]]

// 3. gap ------------------------------------------------------------------------------------------
async function clockAndColour() {
  await sleep(900)
  return ev(() => {
    const t = document.querySelector('.ptl-clock')?.firstChild?.textContent?.trim() ?? ''
    const m = /^(\d+):([\d.]+)/.exec(t); const s = m ? +m[1] * 60 + +m[2] : NaN
    const v = [...document.querySelectorAll('.stage video')].find((e) => getComputedStyle(e).visibility === 'visible')
    const src = decodeURIComponent(v?.src ?? '')
    return { s, px: /-a\b/.test(src) || /-a\//.test(src) ? 'A' : /-b\b/.test(src) || /-b\//.test(src) ? 'B' : '?', src: src.slice(-40) }
  })
}
const owner = (px) => px

const checks = [
  ['One box: nothing paints behind the frame (None, Browser, Browser Y=-4, iPad, iPhone)', `no element but the frame's own parts paints a background/border/shadow beyond the frame's rect by >${T.boxTol}px; the shadow element is the frame's rect ±${T.boxTol}px`, async () => {
    const bad = []; const got = []
    for (const [label, scn] of SCN) {
      await open(scn); await mode('Style')
      const r = await boxes()
      got.push(`${label}: ${r.parts} parts, ${r.shadows.length} shadow`)
      if (process.env.FIXES3_DEBUG) console.log(label, JSON.stringify(r))
      for (const o of r.out.filter((o) => o.over > T.boxTol)) bad.push(`${label}: ${o.cls} (${o.kind}) sticks out ${f(o.over)}px`)
      if (!r.shadows.length && !label.startsWith('iP')) bad.push(`${label}: no shadow element found`)
      for (const s of r.shadows.filter((s) => s.d > T.boxTol)) bad.push(`${label}: shadow on ${s.cls} is ${f(s.d)}px off the frame`)
    }
    // The bar changed from the Frame section after load (height, then Y): still one box.
    await open({ frame: 'browser' }); await mode('Style')
    await ev(() => { const h = [...document.querySelectorAll('.side-col.left button[aria-expanded]')].find((b) => b.textContent.trim() === 'Frame'); if (h && h.getAttribute('aria-expanded') !== 'true') h.click() })
    await sleep(300)
    for (const [label, val] of [['Bar height', '160'], ['Browser Y offset', '30'], ['Browser Y offset', '-6']]) {
      const inp = page.locator(`input[aria-label="${label}"]`).first()
      await inp.fill(val); await inp.press('Enter'); await sleep(500)
      const r = await boxes()
      if (process.env.FIXES3_DEBUG) console.log(label, val, JSON.stringify(r))
      for (const o of r.out.filter((o) => o.over > T.boxTol)) bad.push(`${label}=${val}: ${o.cls} (${o.kind}) sticks out ${f(o.over)}px`)
      for (const s of r.shadows.filter((s) => s.d > T.boxTol)) bad.push(`${label}=${val}: shadow on ${s.cls} is ${f(s.d)}px off the frame`)
    }
    return [bad.length === 0, bad.length ? `${bad.length}: ${[...new Set(bad)].slice(0, 5).join(' | ')}` : got.join('; ')]
  }],
  ['Look has room', `chips >=${T.chipH}px tall, >=${T.chipGap}px between chips, >=${T.groupGap}px between groups, body padding >=${T.bodyPad}px, Reset >=${T.resetGap}px below the last control`, async () => {
    await open({ frame: 'browser' }); await mode('Style')
    const ok = await ev(() => { const h = [...document.querySelectorAll('.side-col.left button[aria-expanded]')].find((b) => b.textContent.trim() === 'Look'); if (!h) return false; if (h.getAttribute('aria-expanded') !== 'true') h.click(); return true })
    if (!ok) throw new Error('no Look section header')
    await sleep(400)
    const r = await ev(() => {
      const h = [...document.querySelectorAll('.side-col.left button[aria-expanded]')].find((b) => b.textContent.trim() === 'Look')
      const body = (h.getAttribute('aria-controls') && document.getElementById(h.getAttribute('aria-controls'))) || h.nextElementSibling
      const R = (e) => e.getBoundingClientRect()
      // the scroller is the body or an ancestor/descendant of it; scroll it to the end
      for (const e of [body, ...body.querySelectorAll('*'), ...(function* () { for (let a = body.parentElement; a && !a.matches('.side-col'); a = a.parentElement) yield a })()]) if (e.scrollHeight > e.clientHeight + 2 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = e.scrollHeight
      const groups = [['presets', '.preset-chips', '.preset'], ['colours', '.look-chips', 'button'], ['effects', '.pill-row', 'button']].map(([n, g, c]) => { const el = body.querySelector(g); return el && { n, el, chips: [...el.querySelectorAll(c)] } })
      if (groups.some((g) => !g)) return { err: 'missing a chip group (.preset-chips, .look-chips, .pill-row)' }
      const out = { chipH: Infinity, chipGap: Infinity, groupGap: Infinity, pad: Infinity, reset: null, nchips: 0 }
      for (const g of groups) {
        const rs = g.chips.map(R)
        out.nchips += rs.length
        for (const r of rs) out.chipH = Math.min(out.chipH, r.height)
        for (let i = 0; i < rs.length; i++) for (let j = i + 1; j < rs.length; j++) {
          const a = rs[i], b = rs[j]
          const hOver = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top), vOver = Math.min(a.right, b.right) - Math.max(a.left, b.left)
          if (hOver > 1) out.chipGap = Math.min(out.chipGap, Math.max(a.left - b.right, b.left - a.right))
          else if (vOver > 1) out.chipGap = Math.min(out.chipGap, Math.max(a.top - b.bottom, b.top - a.bottom))
        }
      }
      const gr = groups.map((g) => R(g.el))
      for (let i = 0; i < gr.length - 1; i++) out.groupGap = Math.min(out.groupGap, gr[i + 1].top - gr[i].bottom)
      const br = R(body); const cs = getComputedStyle(body)
      // padding: the space between the body's edges and the nearest chip, counting the body's own padding and its ancestors' up to the column
      let left = Infinity, right = -Infinity
      for (const g of groups) { const r = R(g.el); left = Math.min(left, r.left); right = Math.max(right, r.right) }
      const col = body.closest('.side-col') ? R(body.closest('.side-col')) : br
      out.pad = Math.min(parseFloat(cs.paddingLeft), parseFloat(cs.paddingRight), parseFloat(cs.paddingTop))
      const resets = [...body.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Reset')
      if (resets.length === 1) {
        const rr = R(resets[0])
        const above = [...body.querySelectorAll('button, input, select, [role=switch]')].filter((e) => e !== resets[0] && !resets[0].contains(e) && R(e).width > 0 && R(e).bottom <= rr.bottom && R(e).bottom > br.top && R(e).top < rr.top + 1).map((e) => R(e).bottom)
        out.reset = rr.top - Math.max(...above)
      }
      return out
    })
    if (r.err) throw new Error(r.err)
    if (process.env.FIXES3_DEBUG) console.log(JSON.stringify(await ev(() => { const sc = document.querySelector('.acc.open .acc-scroll'); const b = sc.closest('.acc-body'); const c = document.querySelector('.side-col.left'); return { scroll: sc.scrollHeight, client: sc.clientHeight, body: b.getBoundingClientRect().height, col: c.getBoundingClientRect().height, foot: b.querySelector('.acc-foot').getBoundingClientRect().height } })))
    const bad = []
    if (r.chipH < T.chipH) bad.push(`chip height ${f(r.chipH)}`)
    if (r.chipGap < T.chipGap) bad.push(`chip gap ${f(r.chipGap)}`)
    if (r.groupGap < T.groupGap) bad.push(`group gap ${f(r.groupGap)}`)
    if (r.pad < T.bodyPad) bad.push(`body padding ${f(r.pad)}`)
    if (r.reset === null) bad.push('no single Reset'); else if (r.reset < T.resetGap) bad.push(`Reset gap ${f(r.reset)}`)
    return [bad.length === 0, bad.length ? bad.join(' | ') : `${r.nchips} chips; h ${f(r.chipH)}, gap ${f(r.chipGap)}, groups ${f(r.groupGap)}, pad ${f(r.pad)}, reset ${f(r.reset)}`]
  }],
  ['Playhead in a gap: first half holds the end of the previous clip, second half the start of the next', `click 25% and 75% of the gap and drag across it: first half = clip A (blue) at its end (${DUR}.0 s), second half = clip B (red) at ${DUR}.0 s of the project`, async () => {
    await open({ frame: 'none', clips: 2 }); await mode('Edit')
    const gap = await ev(() => { const ts = [...document.querySelectorAll('.ptl-clip')].map((e) => e.getBoundingClientRect()).filter((r) => r.width > 0).sort((a, b) => a.left - b.left); if (ts.length < 2) return null; const ru = document.querySelector('.tl-ruler').getBoundingClientRect(); return { l: ts[0].right, r: ts[1].left, y: ru.top + ru.height / 2 } })
    if (!gap) throw new Error('fewer than 2 clip tiles')
    if (gap.r - gap.l < 3) throw new Error(`no visible gap between the clips (${f(gap.r - gap.l)}px)`)
    const bad = []; const got = []
    const at = (p) => gap.l + (gap.r - gap.l) * p
    for (const [p, want] of [[0.25, 'A'], [0.75, 'B']]) {
      await page.mouse.move(at(p), gap.y); await page.mouse.down(); await page.mouse.up()
      const r = await clockAndColour()
      if (false) console.log('at', await ev(([x, y]) => { const e = document.elementFromPoint(x, y); const q = (s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height].map(Math.round).join(',') : null }; return `${e?.className} ${document.querySelector('.ptl-clock')?.textContent} ruler ${q('.tl-ruler')} grip ${q('.tl-ph-grip')} ph ${q('.tl-playhead')} clips ${[...document.querySelectorAll('.ptl-clip')].map((c) => c.getBoundingClientRect()).map((r) => [r.left, r.top, r.width].map(Math.round).join(',')).join(' | ')}` }, [at(p), gap.y]))
      if (process.env.FIXES3_DEBUG) console.log('click', p, JSON.stringify(r), JSON.stringify(gap))
      await page.mouse.up()
      got.push(`click ${p * 100}%: ${r.s}s ${owner(r.px)}`)
      if (owner(r.px) !== want) bad.push(`click ${p * 100}% shows ${owner(r.px)} not ${want}`)
    }
    // drag the playhead from inside clip A across the gap and stop at 25%, then at 75%
    for (const [p, want] of [[0.25, 'A'], [0.75, 'B']]) {
      await page.mouse.move(gap.l - 60, gap.y); await page.mouse.down()
      for (let i = 1; i <= 12; i++) await page.mouse.move(gap.l - 60 + ((at(p) - (gap.l - 60)) * i) / 12, gap.y)
      const r = await clockAndColour()
      await page.mouse.up()
      got.push(`drag to ${p * 100}%: ${r.s}s ${owner(r.px)}`)
      if (owner(r.px) !== want) bad.push(`drag to ${p * 100}% shows ${owner(r.px)} not ${want}`)
      if (!(Math.abs(r.s - DUR) <= T.gapFrameTol)) bad.push(`drag to ${p * 100}% clock ${r.s}`)
    }
    return [bad.length === 0, bad.length ? `${bad.join(' | ')} (${got.join('; ')})` : got.join('; ')]
  }],
  // Added 20 Dec after grader round 1: room was measured after scrolling, so a Look that hides rows under a scroll passed.
  ['Look shows everything at rest', 'at 1440x900 and 1280x800, the open Look section shows every control and Reset without scrolling (each inside the visible column, no scroller with hidden content)', async () => {
    const bad = []; const got = []
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      await open({ frame: 'browser' }, w, h); await mode('Style')
      await ev(() => { const b = [...document.querySelectorAll('.side-col.left button[aria-expanded]')].find((b) => b.textContent.trim() === 'Look'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click() })
      await sleep(400)
      const r = await ev(() => {
        const hd = [...document.querySelectorAll('.side-col.left button[aria-expanded]')].find((b) => b.textContent.trim() === 'Look')
        if (!hd) return { err: 'no Look header' }
        const body = (hd.getAttribute('aria-controls') && document.getElementById(hd.getAttribute('aria-controls'))) || hd.nextElementSibling
        const col = document.querySelector('.side-col.left').getBoundingClientRect()
        let hiddenScroll = 0
        for (const e of [body, ...body.querySelectorAll('*')]) if (/auto|scroll/.test(getComputedStyle(e).overflowY) && e.scrollHeight > e.clientHeight + 1) hiddenScroll = Math.max(hiddenScroll, e.scrollHeight - e.clientHeight)
        const ctrls = [...body.querySelectorAll('button, input, select, [role=switch]')].filter((e) => e.getBoundingClientRect().width > 0)
        let out = 0
        for (const e of ctrls) {
          const rr = e.getBoundingClientRect(); let top = col.top, bot = col.bottom
          for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const cs = getComputedStyle(a); if (/auto|scroll|hidden|clip/.test(cs.overflowY)) { const ar = a.getBoundingClientRect(); top = Math.max(top, ar.top); bot = Math.min(bot, ar.bottom) } }
          if (rr.top < top - 1 || rr.bottom > bot + 1) out++
        }
        return { n: ctrls.length, out, hiddenScroll }
      })
      if (r.err) throw new Error(r.err)
      if (r.out || r.hiddenScroll) bad.push(`${w}: ${r.out} of ${r.n} controls clipped, ${f(r.hiddenScroll)}px hidden under a scroll`)
      else got.push(`${w}: all ${r.n} visible`)
    }
    return [bad.length === 0, bad.length ? bad.join(' | ') : got.join('; ')]
  }],
  ['Unit tests cover the single-box rect and the gap snap; size limits', 'a test mentions single-box / frameBox and one mentions gapSnap; Preview.tsx <=5100 lines; new src files <=400', async () => {
    const lines = (p) => fs.readFileSync(p, 'utf8').split('\n').length
    const files = []; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'node_modules') walk(p) } else if (/\.test\.[tj]sx?$/.test(e.name)) files.push(p) } }
    walk(path.join(EDITOR, 'test'))
    const has = (re) => files.some((p) => re.test(fs.readFileSync(p, 'utf8')))
    const sh = (a) => execFileSync('git', a, { cwd: EDITOR }).toString().split('\n').filter(Boolean)
    const added = [...sh(['diff', '--name-only', '--diff-filter=A', 'ce52954', '--', 'src']), ...sh(['ls-files', '--others', '--exclude-standard', '--', 'src'])].map((p) => path.join(ROOT, p.startsWith('editor/') ? p : `editor/${p}`))
    const big = [...new Set(added)].filter((p) => fs.existsSync(p) && lines(p) > 400).map((p) => `${path.basename(p)} ${lines(p)}`)
    const prev = lines(path.join(EDITOR, 'src/Preview.tsx'))
    const bad = []
    if (!has(/single-box|frameBox/i)) bad.push('no unit test for the single-box rect')
    if (!has(/gapSnap/)) bad.push('no unit test for gapSnap')
    if (prev > 5100) bad.push(`Preview.tsx ${prev} lines`)
    if (big.length) bad.push(`big new files: ${big.join(', ')}`)
    return [bad.length === 0, bad.length ? bad.join(' | ') : `Preview.tsx ${prev}`]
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
    await ctx.addInitScript(() => localStorage.removeItem('demo-studio:viewer-height'))
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name.startsWith(PREFIX)) }) }
      if (m !== 'GET' && !decodeURIComponent(u.pathname + u.search).includes(PREFIX)) return route.abort()
      return route.continue()
    })
    page = await ctx.newPage()
    console.log(`Demo Studio fixes 3 test — ${BASE}, Chrome headless`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.FIXES3_ONLY || '').split(',').filter(Boolean).map(Number)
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
