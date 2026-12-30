#!/usr/bin/env node
// Demo Studio "Jaezen polish" test: does the editor's own interface (not the video it makes)
// meet the bar set by Jaezen's product demos in Design/Inspiration? Thresholds come from what
// five research reports (not in this repo) AGREE on, expressed as counts, sets, ratios and
// opacities, never absolute px read off a 3900px screen recording. They are FROZEN: when a check
// fails, fix the interface, not the number. Run: npm run test:polish (from editor/).
//
// Scope: the editor chrome (sidebar, top bar, toolbar, timeline, pop-ups). Not measured: the
// video stage, the fake Chrome header, thumbnails, waveforms and canvases, which are the user's
// content. It starts its own Vite on a free port, makes its own fixture project (zz-polish-*,
// deleted at the end) and blocks every write to real projects. Same line format as feel.mjs.

import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const EDITOR = path.resolve(HERE, '../..')
const ROOT = path.resolve(EDITOR, '..')
const RECORDINGS = path.join(ROOT, 'recordings')
const PROJECTS = path.join(ROOT, 'projects')
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-polish-'
const NAME = `${PREFIX}project`
const MAIN = `${PREFIX}main`
const SHORT = `${PREFIX}short`
const PROJ_FILE = path.join(PROJECTS, `${NAME}.json`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- FROZEN THRESHOLDS ---------------------------------------------------------------------
const T = {
  maxFontSizes: 6, // j2 j4: at most 6 sizes per screen
  minFont: 11, // j1 j4: smallest text is 11px
  weights: [400, 500, 600], // j2: only these weights
  maxRadii: 5, // j1 j2 j4: a short radius set (pills excluded), whole px only
  hairlineBlur: 3, hairlineAlpha: 0.12, // a hairline ring or edge
  softBlur: 16, softAlpha: 0.16, // a soft floating shadow (j1 j2 j4: blur >= 16-20, opacity <= 8-15%)
  maxShadowed: 12, // shadows only on a few elements
  maxBorder: 1, // 1px hairlines only
  borderContrastMax: 1.6, // a border is barely darker than its surface
  maxHueBuckets: 3, hueBucket: 45, hueMinArea: 300, // saturated colour families (j2 j4: <= 3 accents)
  // 17 Dec: the owner asked for the Jaezen product-demo scheme, a plain grey page under white panels,
  // in place of the warm off-white. So the page is neutral (R-B within 3), never tinted.
  warmMin: -3, warmMax: 3, // page background R-B (neutral grey)
  bgMinLuma: 0.84,
  inkMaxLuma: 0.12, // near-black, never pure #000
  contrastShare: 0.95, contrast: 4.5, inkContrast: 10,
  rhythmShare: 0.7, // padding and gaps on a 4px base (j1 j4)
  centreTol: 2, // the preview is centred over the timeline (j3: within 2px)
  maxControls: 60, /* was 40; 29 Dec, Glass: the owner asked for every tool "always visible" */ maxPrimary: 1, // restraint (j2: one primary button; few visible controls)
  durMin: 0.1, durMax: 0.35, durShare: 0.9, // transitions 150-350ms ease-out (j4)
  popMax: 0.35, // a pop-up settles within 350ms, entering with opacity AND scale
}

// ---- Fixtures (one 6 s clip and one 3 s clip, so the timeline has its lanes) -----------------
function ff(args) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', ...args], { stdio: ['ignore', 'ignore', 'pipe'] })
}
const events = (title, duration) => ({
  version: 1, createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), recorder: 'import',
  source: { kind: 'import', title, file: `${title}.mp4`, clip: true },
  video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration, codec: 'h264', cursorInVideo: true, hasAudio: true },
  stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [],
})
function makeFixtures() {
  for (const [name, dur, hz] of [[MAIN, 6, 440], [SHORT, 3, 660]]) {
    const d = path.join(RECORDINGS, name)
    fs.mkdirSync(d, { recursive: true })
    ff(['-f', 'lavfi', '-i', `testsrc2=size=1280x720:rate=30:duration=${dur}`, '-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=48000:duration=${dur}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15', '-c:a', 'aac', '-b:a', '96k', '-ac', '2', '-shortest', '-movflags', '+faststart', path.join(d, 'recording.mp4')])
    fs.writeFileSync(path.join(d, 'events.json'), JSON.stringify(events(name, dur), null, 2))
  }
}
const clipEdit = (trim, extra = {}) => ({ trim, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 }, ...extra })
const cover = (label) => ({ enabled: false, height: 13, theme: 'light', label, url: 'example.com' })
const FIXTURE = {
  version: 3, status: 'draft',
  clips: [
    { id: 'c1', media: MAIN, edit: clipEdit({ start: 0, end: 6 }, { zooms: [{ id: 'zm1', t: 2, x: 0.5, y: 0.5, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7 }], speeds: [{ id: 'sp1', start: 3.5, end: 5, rate: 2 }] }), fit: 'blur', useTest: false, cover: cover(MAIN) },
    { id: 'c2', media: SHORT, edit: clipEdit({ start: 0, end: 3 }), fit: 'blur', useTest: false, cover: cover(SHORT) },
  ],
  edit: { overlays: [{ id: 'tx1', start: 1, end: 3, text: 'Polish test', x: 0.5, y: 0.85, size: 3, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0.3, fadeOut: 0.3 }], sounds: [], music: [], boxes: [] },
  zoom: { enabled: true, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false },
  look: { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } },
  comments: [], markers: [{ id: 'mk1', t: 4, label: 'Intro' }], layers: [],
}
function cleanup() {
  for (const dir of [RECORDINGS, PROJECTS]) {
    if (!fs.existsSync(dir)) continue
    for (const n of fs.readdirSync(dir)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(dir, n), { recursive: true, force: true })
  }
}

// ---- Vite ----------------------------------------------------------------------------------
const portFree = (port) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(port, 'localhost') })
let vite = null
async function startVite() {
  if (process.env.POLISH_URL) return process.env.POLISH_URL.replace(/\/$/, '')
  let port = Number(process.env.POLISH_PORT) || 5215
  while (port === 5173 || !(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
  let log = ''
  vite.stdout.on('data', (b) => (log += b)); vite.stderr.on('data', (b) => (log += b))
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) {
    await sleep(250)
    if (vite.exitCode !== null) throw new Error(`Vite exited: ${log.slice(-600)}`)
    try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* not up yet */ }
  }
  throw new Error(`Vite didn't start on ${port}: ${log.slice(-600)}`)
}
function stopVite() {
  if (!vite || vite.exitCode !== null) return
  try { process.kill(-vite.pid, 'SIGTERM') } catch { try { vite.kill('SIGTERM') } catch { /* gone */ } }
}

// ---- In-page measuring ---------------------------------------------------------------------
const PAGE_HELPERS = () => {
  const SKIP = '.stage, canvas, video, img, svg, .ptl-strip, .ptl-wave, [class*="thumb"]'
  const parse = (c) => {
    if (!c) return null
    let m = c.match(/^rgba?\(([^)]+)\)/)
    if (m) { const p = m[1].split(/[ ,/]+/).filter(Boolean).map(parseFloat); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 } }
    m = c.match(/^color\(srgb ([^)]+)\)/)
    if (m) { const p = m[1].split(/[ /]+/).filter(Boolean).map(parseFloat); return { r: p[0] * 255, g: p[1] * 255, b: p[2] * 255, a: p.length > 3 ? p[3] : 1 } }
    return null
  }
  const lin = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4) }
  const luma = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
  const ratio = (a, b) => { const x = luma(a), y = luma(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const over = (top, bot) => { const a = top.a + bot.a * (1 - top.a); if (!a) return { r: 0, g: 0, b: 0, a: 0 }; return { r: (top.r * top.a + bot.r * bot.a * (1 - top.a)) / a, g: (top.g * top.a + bot.g * bot.a * (1 - top.a)) / a, b: (top.b * top.a + bot.b * bot.a * (1 - top.a)) / a, a } }
  const hsl = (c) => { const r = c.r / 255, g = c.g / 255, b = c.b / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; if (!d) return { h: 0, s: 0, l }; const s = d / (1 - Math.abs(2 * l - 1)); let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return { h: (h * 60 + 360) % 360, s, l } }
  const visible = (el) => { const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let e = el; e && e !== document.documentElement; e = e.parentElement) { const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.05) return false } return r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth }
  const chrome = () => [...document.querySelectorAll('body *')].filter((e) => !e.closest(SKIP) && visible(e))
  // The colour behind an element: its ancestors' backgrounds laid over white. null if a gradient/image is in the way.
  const bgOf = (el) => {
    const chain = []
    for (let e = el; e; e = e.parentElement) {
      const cs = getComputedStyle(e)
      if (cs.backgroundImage && cs.backgroundImage !== 'none') return null
      const c = parse(cs.backgroundColor)
      if (c && c.a > 0) { chain.push(c); if (c.a >= 0.999) break }
    }
    let out = { r: 255, g: 255, b: 255, a: 1 }
    for (let i = chain.length - 1; i >= 0; i--) out = over(chain[i], out)
    return out
  }
  const layers = (s) => {
    const out = []; let depth = 0, cur = ''
    for (const ch of s) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { out.push(cur.trim()); cur = '' } else cur += ch }
    if (cur.trim()) out.push(cur.trim())
    return out
  }
  const shadowLayers = (s) => s && s !== 'none' ? layers(s).map((l) => {
    const col = (l.match(/rgba?\([^)]*\)|color\([^)]*\)/) || [''])[0]
    const nums = l.replace(col, '').replace('inset', '').trim().split(/\s+/).map(parseFloat).filter((n) => !isNaN(n))
    const c = parse(col)
    return { x: nums[0] || 0, y: nums[1] || 0, blur: nums[2] || 0, spread: nums[3] || 0, alpha: c ? c.a : 1, inset: l.includes('inset') }
  }) : []
  const desc = (e) => `${e.tagName.toLowerCase()}${e.classList.length ? '.' + [...e.classList].slice(0, 2).join('.') : ''}`
  window.__p = { desc, parse, luma, ratio, over, hsl, visible, chrome, bgOf, shadowLayers, SKIP }
}

// ---- Checks --------------------------------------------------------------------------------
const results = []
let page, BASE
function report(id, name, ok, measured, target) {
  results.push({ id, ok })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${measured} (target: ${target})`)
}
const ev = (fn, arg) => page.evaluate(fn, arg)
const fmt = (o) => Object.entries(o).map(([k, v]) => `${k}×${v}`).join(' ')
const tally = (arr) => arr.reduce((o, k) => ((o[k] = (o[k] || 0) + 1), o), {})

const checks = [
  ['Type scale', `≤${T.maxFontSizes} sizes, whole px, ≥${T.minFont}px`, async () => {
    const sizeRows = await ev(() => [...window.__p.chrome()].filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => [getComputedStyle(e).fontSize, window.__p.desc(e)]).filter((r) => r[0] !== '0px')) // 29 Dec (Glass): the timeline's row names are tooltips now, their words are kept at size 0
    const sizes = sizeRows.map((r) => r[0])
    if (process.env.POLISH_VERBOSE) for (const k of Object.keys(tally(sizes))) console.log(`    ${k}: ${[...new Set(sizeRows.filter((r) => r[0] === k).map((r) => r[1]))].join(' ')}`)
    const t = tally(sizes); const keys = Object.keys(t)
    const ok = keys.length <= T.maxFontSizes && keys.every((k) => Number.isInteger(parseFloat(k)) && parseFloat(k) >= T.minFont)
    return [ok, `${keys.length} sizes: ${fmt(t)}`]
  }],
  ['Weights', `only ${T.weights.join('/')}`, async () => {
    const w = await ev(() => window.__p.chrome().filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())).map((e) => getComputedStyle(e).fontWeight))
    const t = tally(w)
    return [Object.keys(t).every((k) => T.weights.includes(+k)), fmt(t)]
  }],
  ['Radius set', `≤${T.maxRadii} whole-px radii (pills excluded)`, async () => {
    const r = await ev(() => window.__p.chrome().map((e) => { const cs = getComputedStyle(e), b = e.getBoundingClientRect(); const v = Math.max(...['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map((c) => (cs[`border${c}Radius`].includes('%') ? 9999 : parseFloat(cs[`border${c}Radius`]) || 0))); return v >= Math.min(b.width, b.height) / 2 - 0.5 ? 0 : v }).filter((v) => v > 0))
    const t = tally(r.map((v) => +v.toFixed(1))); const keys = Object.keys(t)
    return [keys.length <= T.maxRadii && keys.every((k) => Number.isInteger(+k)), `${keys.length} radii: ${fmt(t)}`]
  }],
  ['Shadows', `hairline (blur≤${T.hairlineBlur}, α≤${T.hairlineAlpha}) or soft (blur≥${T.softBlur}, α≤${T.softAlpha}); ≤${T.maxShadowed} elements`, async (_, t = T) => {
    const rows = await ev((t) => window.__p.chrome().flatMap((e) => { const ls = window.__p.shadowLayers(getComputedStyle(e).boxShadow); return ls.length ? [{ cls: String(e.className).slice(0, 30) || e.tagName, ls }] : [] }).map((x) => ({ ...x, bad: x.ls.some((l) => !((l.blur <= t.hairlineBlur && l.alpha <= t.hairlineAlpha) || (l.blur >= t.softBlur && l.alpha <= t.softAlpha))) })), t)
    const bad = rows.filter((r) => r.bad)
    const ex = bad.slice(0, 3).map((b) => `${b.cls}:${b.ls.map((l) => `${l.blur}px/${l.alpha}`).join('+')}`).join(' ')
    return [!bad.length && rows.length <= t.maxShadowed, `${rows.length} shadowed, ${bad.length} off-spec ${ex}`]
  }],
  ['Borders', `≤${T.maxBorder}px, faint (contrast ≤${T.borderContrastMax}:1)`, async (_, t = T) => {
    const r = await ev((t) => { const out = { thick: 0, loud: 0, n: 0, ex: [], exl: [] }; for (const e of window.__p.chrome()) { const cs = getComputedStyle(e); for (const s of ['Top', 'Right', 'Bottom', 'Left']) { const w = parseFloat(cs[`border${s}Width`]); if (!w || cs[`border${s}Style`] === 'none' || cs[`border${s}Style`] === 'dashed' || cs[`border${s}Style`] === 'dotted') continue; const c = window.__p.parse(cs[`border${s}Color`]); if (!c || c.a < 0.02) continue; out.n++; if (w > t.maxBorder + 0.01) { out.thick++; out.ex.push(String(e.className).slice(0, 24)) } const bg = window.__p.bgOf(e); if (bg && window.__p.ratio(window.__p.over(c, bg), bg) > t.borderContrastMax) { out.loud++; out.exl.push(window.__p.desc(e) + ' ' + cs[`border${s}Color`]) } } } return out }, t)
    if (process.env.POLISH_VERBOSE) console.log(`    loud borders: ${[...new Set(r.exl)].join(' | ')}`)
    return [!r.thick && r.loud <= r.n * 0.1, `${r.n} borders, ${r.thick} thick, ${r.loud} loud ${r.ex.slice(0, 3).join(',')}`]
  }],
  ['Accent budget', `≤${T.maxHueBuckets} saturated hue families`, async (_, t = T) => {
    const r = await ev((t) => { const b = {}; for (const e of window.__p.chrome()) { const c = window.__p.parse(getComputedStyle(e).backgroundColor); if (!c || c.a < 0.5) continue; const h = window.__p.hsl(c); if (h.s < 0.35 || h.l < 0.15 || h.l > 0.9) continue; const r = e.getBoundingClientRect(); const k = Math.floor(h.h / t.hueBucket); b[k] = (b[k] || 0) + r.width * r.height } return b }, t)
    const fam = Object.entries(r).filter(([, a]) => a >= t.hueMinArea)
    return [fam.length <= t.maxHueBuckets, `${fam.length} families: ${fam.map(([k, a]) => `${k * t.hueBucket}°+ (${Math.round(a)}px²)`).join(' ')}`]
  }],
  // 29 Dec (Glass, the owner's pick): was a neutral grey page with near-black ink. The page is glass tinted by the video now, so
  // what matters is that its words read on it: the ink against the page as it's really drawn, at its worst spot.
  ['Ink reads on the glass', `the page's ink ≥${T.inkContrast}:1 against every part of the glass beside and under the video, measured from the picture`, async (_, t = T) => {
    const boxes = await ev(() => ['.side-col.left', '.side-col.right', '.g-add', 'aside.projects'].map((q) => document.querySelector(q)).filter(Boolean).map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } }).filter((r) => r.w > 20))
    await page.addStyleTag({ content: '.side-col *, .g-add *, aside.projects * { visibility: hidden !important }' })
    const b64 = (await page.screenshot({ type: 'png' })).toString('base64')
    const r = await ev(async ({ b64, boxes }) => {
      for (const s of document.querySelectorAll('style')) if (/visibility: hidden !important/.test(s.textContent)) s.remove()
      const bmp = await createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob()), k = bmp.width / innerWidth
      const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height
      const g = c.getContext('2d'); g.drawImage(bmp, 0, 0)
      const lin = (v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4), L = (a, b, d) => 0.2126 * lin(a) + 0.7152 * lin(b) + 0.0722 * lin(d)
      const ink = window.__p.parse(getComputedStyle(document.querySelector('.g-tool .g-label')).color), li = L(ink.r, ink.g, ink.b)
      let worst = Infinity, n = 0
      for (const q of boxes) for (let y = q.y + 8; y < q.y + q.h - 8; y += 12) for (let x = q.x + 8; x < q.x + q.w - 8; x += 12) { const d = g.getImageData(x * k, y * k, 1, 1).data, l = L(d[0], d[1], d[2]); worst = Math.min(worst, (Math.max(l, li) + 0.05) / (Math.min(l, li) + 0.05)); n++ }
      return { worst, n }
    }, { b64, boxes })
    return [r.n > 200 && r.worst >= t.inkContrast, `worst ${r.worst.toFixed(1)}:1 over ${r.n} spots`]
  }],
  ['Text contrast', `≥${T.contrastShare * 100}% of text ≥${T.contrast}:1; main ink ≥${T.inkContrast}:1`, async (_, t = T) => {
    const r = await ev(() => { const out = []; for (const e of window.__p.chrome()) { if (e.closest('[disabled], [aria-disabled="true"]')) continue; if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue; const cs = getComputedStyle(e); const fg = window.__p.parse(cs.color); const bg = window.__p.bgOf(e); if (!fg || !bg) continue; let op = 1; for (let x = e; x; x = x.parentElement) op *= parseFloat(getComputedStyle(x).opacity); const f = window.__p.over({ ...fg, a: fg.a * op }, bg); out.push({ ratio: window.__p.ratio(f, bg), color: cs.color, txt: e.textContent.trim().slice(0, 18), d: window.__p.desc(e), bg: `${Math.round(bg.r)},${Math.round(bg.g)},${Math.round(bg.b)}` }) } return out })
    if (process.env.POLISH_VERBOSE) { for (const x of r.filter((x) => x.ratio < t.contrast)) console.log(`    low contrast ${x.ratio.toFixed(1)} "${x.txt}" ${x.d} ${x.color} on ${x.bg}`); console.log(`    colours: ${JSON.stringify(Object.entries(tally(r.map((x) => x.color))).sort((a, b) => b[1] - a[1]).slice(0, 5))}`) }
    const pass = r.filter((x) => x.ratio >= t.contrast).length
    const worst = [...r].sort((a, b) => a.ratio - b.ratio).slice(0, 2).map((x) => `"${x.txt}" ${x.ratio.toFixed(1)}`).join(', ')
    const top = Object.entries(tally(r.map((x) => x.color))).sort((a, b) => b[1] - a[1])[0]
    const inkRatio = Math.max(...r.filter((x) => x.color === top[0]).map((x) => x.ratio))
    return [pass / r.length >= t.contrastShare && inkRatio >= t.inkContrast, `${pass}/${r.length} pass; worst ${worst}; main ink ${inkRatio.toFixed(1)}:1`]
  }],
  ['4px rhythm', `≥${T.rhythmShare * 100}% of paddings and gaps are multiples of 4`, async (_, t = T) => {
    const v = await ev(() => { const out = []; for (const e of window.__p.chrome()) { if (!e.children.length) continue; const cs = getComputedStyle(e); for (const k of ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'rowGap', 'columnGap']) { const n = parseFloat(cs[k]); if (n > 0) out.push([+n.toFixed(2), window.__p.desc(e)]) } } return out }).then((a) => { globalThis.__rhythm = a; return a.map((x) => x[0]) })
    const detail = {}; for (const [n, d] of globalThis.__rhythm) if (n % 4 !== 0) (detail[n] ||= new Set()).add(d)
    if (process.env.POLISH_VERBOSE) for (const [n, ds] of Object.entries(detail)) console.log(`    off-grid ${n}px: ${[...ds].join(' ')}`)
    const ok4 = v.filter((n) => n % 4 === 0).length
    const off = tally(v.filter((n) => n % 4 !== 0)); const top = Object.entries(off).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k, c]) => `${k}×${c}`).join(' ')
    return [ok4 / v.length >= t.rhythmShare, `${ok4}/${v.length} = ${((ok4 / v.length) * 100).toFixed(0)}%; most common off-grid: ${top}`]
  }],
  // 20 Dec (the owner): the video moved to the right, beside the icon column, so this no longer asks for it centred.
  ['Preview between the columns', `the video is centred between the two columns, which are the same width (±${T.centreTol}px)`, async (_, t = T) => {
    const r = await ev(() => { const s = document.querySelector('.stage-wrap')?.getBoundingClientRect(); const c = document.querySelector('.side-col.right')?.getBoundingClientRect(); const l = document.querySelector('.side-col.left')?.getBoundingClientRect(); return s && c && l ? { s: s.right, sl: s.left, c: c.left, l: l.right, cw: c.width, lw: l.width } : null })
    if (!r) return [false, 'no .stage-wrap or side columns']
    const gap = r.c - r.s
    return [gap >= 0 && Math.abs(gap - (r.sl - r.l)) <= t.centreTol && Math.abs(r.cw - r.lw) <= t.centreTol, `gaps ${(r.sl - r.l).toFixed(1)} and ${gap.toFixed(1)}, columns ${r.lw.toFixed(0)} and ${r.cw.toFixed(0)}`]
  }],
  ['Restraint', `≤${T.maxControls} visible controls (outside timeline blocks); ≤${T.maxPrimary} solid-accent button`, async (_, t = T) => {
    const r = await ev(() => { const c = window.__p.chrome().filter((e) => e.matches('button, input, select, textarea, [role="tab"]') && !e.closest('.ptl')); const prim = c.filter((e) => { const b = window.__p.parse(getComputedStyle(e).backgroundColor); if (!b || b.a < 0.9) return false; const h = window.__p.hsl(b); const r = e.getBoundingClientRect(); return h.s > 0.35 && h.l > 0.15 && h.l < 0.9 && r.width * r.height >= 400 }); return { n: c.length, prim: prim.map((e) => (e.textContent || e.getAttribute('aria-label') || e.className).trim().slice(0, 16)) } })
    return [r.n <= t.maxControls && r.prim.length <= t.maxPrimary, `${r.n} controls; ${r.prim.length} solid-accent: ${r.prim.join(', ')}`]
  }],
  ['Transitions', `≥${T.durShare * 100}% of controls ease ${T.durMin * 1000}–${T.durMax * 1000}ms; none linear/ease-in; no overshoot`, async (_, t = T) => {
    const r = await ev((t) => { const els = window.__p.chrome().filter((e) => e.matches('button, a[href], [role="tab"], [role="menuitem"], input, select, summary')); let inRange = 0, badFn = [], snap = 0; for (const e of els) { const cs = getComputedStyle(e); const d = Math.max(...cs.transitionDuration.split(',').map((s) => (s.includes('ms') ? parseFloat(s) / 1000 : parseFloat(s)))); if (d >= t.durMin - 1e-6 && d <= t.durMax + 1e-6) inRange++; else if (d === 0) snap++; const fns = cs.transitionTimingFunction.split(/,(?![^(]*\))/).map((s) => s.trim()); for (const f of fns) { const m = f.match(/cubic-bezier\(([^)]+)\)/); if (f === 'linear' || f === 'ease-in' || (m && m[1].split(',').map(parseFloat).some((n, i) => (i === 1 || i === 3) && (n < 0 || n > 1)))) badFn.push(f) } } return { n: els.length, inRange, snap, badFn } }, t)
    return [r.inRange / r.n >= t.durShare && !r.badFn.length, `${r.inRange}/${r.n} in range, ${r.snap} snap (0ms), bad easing: ${[...new Set(r.badFn)].join(' ') || 'none'}`]
  }],
  ['Hover feedback', 'controls react to hover, eased (mid-value 25ms in); ≥80% eased', async () => {
    const sel = 'aside button, .ptl-tools button, .ptl-bar button, main button'
    const hs = await page.$$(sel)
    const cand = []
    for (const h of hs) { if (cand.length >= 8) break; if (await h.isVisible()) cand.push(h) }
    let react = 0, eased = 0
    const snap = (h) => h.evaluate((e) => { const cs = getComputedStyle(e); return `${cs.backgroundColor}|${cs.color}|${cs.opacity}|${cs.transform}|${cs.boxShadow}` })
    for (const h of cand) {
      await page.mouse.move(2, 2); await sleep(450)
      const before = await snap(h)
      const box = await h.boundingBox(); if (!box) continue
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await sleep(25); const mid = await snap(h); await sleep(550); const after = await snap(h)
      if (after !== before) { react++; if (mid !== after) eased++ }
    }
    return [react >= 3 && eased / react >= 0.8, `${cand.length} tried, ${react} react, ${eased} eased`]
  }],
  ['Pop-up entrance', `a settings panel fades in AND scales, settled ≤${T.popMax * 1000}ms`, async (_, t = T) => {
    await page.mouse.move(2, 2); await page.keyboard.press('Escape')
    const sampler = page.evaluate(() => new Promise((res) => { const rows = []; const t0 = performance.now(); const tick = () => { const m = document.querySelector('.glass-panel'); if (m) { const cs = getComputedStyle(m); const tr = cs.transform; const sc = tr && tr !== 'none' ? Math.sqrt(Math.abs(new DOMMatrix(tr).a * new DOMMatrix(tr).d)) : 1; rows.push({ t: performance.now() - t0, op: parseFloat(cs.opacity), sc }) } if (performance.now() - t0 < 900) requestAnimationFrame(tick); else res(rows) }; requestAnimationFrame(tick) }))
    await sleep(60); await page.click('[data-tool="text"]').catch(() => {})
    const rows = await sampler
    if (!rows.length) return [false, 'menu never appeared']
    const first = rows[0]; const settled = rows.find((r) => r.op >= 0.99 && r.sc >= 0.995)
    const ms = settled ? settled.t - first.t : Infinity
    await page.keyboard.press('Escape'); await page.mouse.click(2, 2)
    return [first.op < 0.9 && first.sc < 0.995 && ms <= t.popMax * 1000, `first frame opacity ${first.op.toFixed(2)}, scale ${first.sc.toFixed(3)}; settled in ${Number.isFinite(ms) ? ms.toFixed(0) + 'ms' : 'never'}`]
  }],
  ['Reduced motion', 'prefers-reduced-motion: no transform movement on controls or pop-ups', async () => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); await sleep(100)
    const r = await ev(() => { const els = window.__p.chrome().filter((e) => e.matches('button, a[href], [role="tab"], [role="menuitem"], input, select, summary')); let moves = 0; const ex = []; for (const e of els) { const cs = getComputedStyle(e); const props = cs.transitionProperty.split(',').map((s) => s.trim()); const d = Math.max(...cs.transitionDuration.split(',').map((s) => (s.includes('ms') ? parseFloat(s) / 1000 : parseFloat(s)))); if (d > 0.001 && props.some((p) => p === 'all' || p === 'transform' || p === 'translate' || p === 'scale')) { moves++; if (ex.length < 3) ex.push(String(e.className).slice(0, 20)) } } return { n: els.length, moves, ex } })
    await page.click('[data-tool="text"]').catch(() => {}); await sleep(30)
    const pop = await ev(() => { const m = document.querySelector('.glass-panel'); if (!m) return { sc: -1 }; const tr = getComputedStyle(m).transform; return { sc: tr && tr !== 'none' ? new DOMMatrix(tr).a : 1 } })
    await page.keyboard.press('Escape'); await page.mouse.click(2, 2)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    return [r.moves === 0 && pop.sc === 1, `${r.moves}/${r.n} controls transition transform/all ${r.ex.join(',')}; pop-up scale at 30ms = ${pop.sc.toFixed(3)}`]
  }],
]

async function main() {
  const t0 = Date.now()
  cleanup()
  try {
    makeFixtures()
    fs.mkdirSync(PROJECTS, { recursive: true })
    fs.writeFileSync(PROJ_FILE, JSON.stringify({ ...FIXTURE, revision: 1, updatedAt: new Date().toISOString() }))
    BASE = await startVite()
    const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'] })
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 })
    await ctx.addInitScript(PAGE_HELPERS)
    await ctx.route('**/api/**', async (route) => {
      const req = route.request(); const u = new URL(req.url()); const m = req.method()
      if (u.pathname === '/api/projects' && m === 'GET') { const res = await route.fetch(); return route.fulfill({ response: res, json: (await res.json()).filter((p) => p.name === NAME) }) }
      if (m !== 'GET' && !/zz-polish-/.test(decodeURIComponent(u.pathname + u.search))) return route.abort()
      return route.continue()
    })
    page = await ctx.newPage()
    // TIMELINE_THEME=light runs the checks on the light timeline (the owner's), dark is the default.
    if (process.env.TIMELINE_THEME) await page.addInitScript((t) => localStorage.setItem('demo-studio:timeline-theme', t), process.env.TIMELINE_THEME)
    await page.goto(BASE)
    await page.waitForSelector('.ptl', { timeout: 20000 }).catch(() => {})
    await sleep(1500)
    if (process.env.POLISH_LIGHT) { await page.click('[aria-label="Light timeline"]'); await sleep(500) }
    if (process.env.POLISH_SHOT) await page.screenshot({ path: process.env.POLISH_SHOT })
    console.log(`Demo Studio Jaezen polish test — ${BASE}, Chrome headless 1440x900 @2x${process.env.POLISH_LIGHT ? ', light timeline' : ''}`)
    console.log(`Frozen thresholds: ${JSON.stringify(T)}\n`)
    const only = (process.env.POLISH_ONLY || '').split(',').filter(Boolean).map(Number)
    for (const [i, [name, target, run]] of checks.entries()) {
      const id = i + 1
      if (only.length && !only.includes(id)) continue
      try { const [ok, measured] = await run(); report(id, name, ok, measured, target) } catch (e) { report(id, name, false, `error: ${String(e?.message ?? e).split('\n')[0]}`, target) }
    }
    await browser.close()
  } finally {
    stopVite(); cleanup()
  }
  const passed = results.filter((r) => r.ok).length
  console.log(`\n${passed}/${results.length} passed (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  process.exitCode = passed === results.length ? 0 : 1
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { stopVite(); cleanup(); process.exit(130) })
main().catch((e) => { console.error(e); stopVite(); cleanup(); process.exitCode = 1 })
