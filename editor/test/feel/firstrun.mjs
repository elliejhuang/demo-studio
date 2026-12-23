#!/usr/bin/env node
// Demo Studio "first minute" test (23 Dec): the clearest problems a review panel found, as pass/fail
// checks. Run: npm run test:firstrun. Starts its own Vite on a free port, makes one zz-first- project
// (deleted at the end), and never writes to real projects or runs a real export.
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
const NAME = 'zz-first-run'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const cleanup = () => { for (const d of [REC, PRJ]) if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n.startsWith('zz-first-')) fs.rmSync(path.join(d, n), { recursive: true, force: true }) }
function setup() {
  const dir = path.join(REC, NAME)
  fs.mkdirSync(dir, { recursive: true }); fs.mkdirSync(PRJ, { recursive: true })
  execFileSync('ffmpeg', ['-nostdin', '-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=8', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(dir, 'recording.mp4')])
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-12-23T00:00:00Z', recorder: 'import', source: { kind: 'import', title: NAME, file: `${NAME}.mp4`, clip: true }, video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: 8, codec: 'h264', cursorInVideo: true, hasAudio: false }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] }))
  const look = { kind: 'solid', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: '16:9', padding: 6, radius: 1.2, shadow: 0.5 }
  fs.writeFileSync(path.join(PRJ, `${NAME}.json`), JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: '2026-12-23T00:00:00Z', clips: [{ id: 'c1', media: NAME, edit: { trim: { start: 0, end: 8 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: false, volume: 1 } }, fit: 'blur', useTest: false }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, zoom: { enabled: true, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false }, look, comments: [], markers: [], layers: [] }))
}
const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, '127.0.0.1') })
let vite = null
async function startVite() {
  let port = 5335
  while (!(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  for (let i = 0; i < 240; i++) { await sleep(250); try { if ((await fetch(`http://localhost:${port}/api/projects`)).ok) return `http://localhost:${port}` } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const stopVite = () => { if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } } }

let list = [] // what the page is told its projects are
let slow = 0 // ms before the project list answers
let exp = { state: 'idle' }
const SOUNDS = ['Click', 'A longer sound name, second take'].map((title, i) => ({ title, kind: 'sound', license: i ? 'cc0' : 'by', creator: 'test', credit: i ? '' : 'Click by test, CC BY 4.0', sourceUrl: '', file: `zz-first-${i}.wav`, duration: 1 }))
const posted = []
async function main() {
  const t0 = Date.now()
  cleanup(); setup()
  const BASE = await startVite()
  const b = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'] })
  const results = []
  try {
    const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    p.setDefaultTimeout(9000)
    await p.route('**/api/**', async (r) => {
      const q = r.request(), u = new URL(q.url()), m = q.method()
      if (u.pathname === '/api/projects' && m === 'GET') { if (slow) await sleep(slow); const res = await r.fetch(); return r.fulfill({ response: res, json: (await res.json()).filter((x) => list.includes(x.name)) }) }
      if (u.pathname === '/api/export' && m === 'GET') return r.fulfill({ json: exp })
      if (u.pathname === '/api/audio' && m === 'GET') return r.fulfill({ json: SOUNDS })
      if (m !== 'GET') posted.push(`${m} ${u.pathname}`)
      if (m !== 'GET' && !decodeURIComponent(u.pathname + u.search).includes('zz-first-')) return r.fulfill({ status: 500, json: { error: 'blocked by the test' } })
      return r.continue()
    })
    const check = async (id, name, target, run) => { let ok = false, got; try { [ok, got] = await run() } catch (e) { got = `error: ${String(e?.message ?? e).split('\n')[0]}` } results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${String(id).padStart(2)} ${name} — measured: ${got} (target: ${target})`) }
    const text = (s) => p.evaluate((s) => document.querySelector(s)?.innerText ?? '', s)

    await check(1, 'No projects: the main area invites you in', 'one block centred in the main area (within 60px), with a drop line, an Import button, the record command and where files stay', async () => {
      list = []; await p.goto(BASE); await p.waitForSelector('[data-first-run]', { timeout: 8000 })
      const o = await p.evaluate(() => { const m = document.querySelector('main').getBoundingClientRect(), r = document.querySelector('[data-first-run]').getBoundingClientRect(); const b = getComputedStyle(document.querySelector('[data-first-run] button.primary')); return { btn: parseFloat(b.height) >= 32 && b.borderTopWidth === '0px' && parseFloat(b.borderRadius) >= 6, dx: Math.abs(r.left + r.width / 2 - m.left - m.width / 2), dy: Math.abs(r.top + r.height / 2 - m.top - m.height / 2) } })
      const t = await text('main'), has = [/drop/i, /import/i, /demo-recorder/, /on this mac/i].filter((x) => !x.test(t))
      return [o.dx < 60 && o.dy < 60 && !has.length && o.btn, `button styled ${o.btn}, ${o.dx.toFixed(0)}px and ${o.dy.toFixed(0)}px off centre; missing: ${has.join(' ') || 'nothing'}`]
    })
    await check(2, 'Dropping a file on the main area imports it', 'an import request, and a visible drop state', async () => {
      posted.length = 0
      const lit = await p.evaluate(async () => { const el = document.querySelector('[data-first-run]'), d = new DataTransfer(); d.items.add(new File([new Uint8Array(8)], 'clip.mp4', { type: 'video/mp4' })); const f = (t) => el.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: d })); const before = el.className; f('dragover'); await new Promise((r) => setTimeout(r, 60)); const on = el.className !== before; f('drop'); return on })
      await sleep(600)
      return [lit && posted.some((x) => /import/.test(x)), `drop state ${lit}, requests: ${posted.join(', ') || 'none'}`]
    })
    await check(3, 'It never flashes before your projects load', 'not shown while the list is on its way, nor once a project is open', async () => {
      list = [NAME]; slow = 1500; await p.goto(BASE); await sleep(700)
      const early = await p.locator('[data-first-run]').count(); slow = 0
      await p.waitForSelector('.ptl', { timeout: 12000 }); const late = await p.locator('[data-first-run]').count()
      return [!early && !late, `while loading ${early}, with a project ${late}`]
    })
    await check(4, 'Comment says what to do on the video itself', 'a one-line hint inside the video and the window; a click on the video still opens the note box; Esc clears the hint', async () => {
      await p.keyboard.press('c'); await sleep(300)
      const q = () => p.evaluate(() => { const h = document.querySelector('[data-stage-hint]'); if (!h) return null; const r = h.getBoundingClientRect(), s = document.querySelector('.stage').getBoundingClientRect(); return { in: r.left >= s.left && r.right <= s.right && r.top >= s.top && r.bottom <= Math.min(s.bottom, innerHeight), h: Math.round(r.height), t: h.innerText.replace(/\s+/g, ' ') } })
      const h = await q(); await p.keyboard.press('Escape'); await sleep(200); const gone = !(await q())
      await p.keyboard.press('c'); await sleep(200)
      const c = await p.evaluate(() => { const r = (document.querySelector('[data-stage-hint]') ?? document.querySelector('.stage')).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] })
      await p.mouse.click(...c); await sleep(300)
      const box = await p.evaluate(() => /TEXTAREA|INPUT/.test(document.activeElement?.tagName ?? '')); await p.keyboard.press('Escape'); await p.keyboard.press('Escape')
      return [!!h?.in && h.h < 40 && gone && box, `${JSON.stringify(h)}, gone after Esc ${gone}, typing after a click ${box}`]
    })
    await check(5, 'The export panel says where the file goes', '“outputs” and that nothing is uploaded, without opening More', async () => {
      await p.click('button[aria-label="Export"]'); await sleep(300); const t = await text('.export-panel'); await p.keyboard.press('Escape')
      return [/outputs/i.test(t) && /nothing is uploaded/i.test(t), t.replace(/\s+/g, ' ').slice(0, 140)]
    })
    await check(6, 'While exporting, the button shows how far it is', '“42%” readable in the same 32px slot; the cross on hover; the tooltip has the percent', async () => {
      const at = await p.evaluate(() => { const r = document.querySelector('button[aria-label="Export"]').getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round) })
      exp = { state: 'running', name: NAME, done: 420, total: 1000 }; await p.goto(BASE); await p.waitForSelector('button[aria-label="Cancel export"]', { timeout: 12000 }); await sleep(500)
      const f = () => p.evaluate(() => { const e = document.querySelector('button[aria-label="Cancel export"]'), r = e.getBoundingClientRect(), v = (s) => { const x = e.querySelector(s); return x ? +getComputedStyle(x).opacity : 0 }; return { at: [r.left, r.top, r.width, r.height].map(Math.round), pct: e.innerText.trim(), shown: v('.export-pct'), cross: v('.export-cross'), title: e.title || e.dataset.tip || '' } })
      const a = await f(); await p.hover('button[aria-label="Cancel export"]'); await sleep(300); const h = await f(); exp = { state: 'idle' }
      return [a.pct === '42%' && a.shown === 1 && a.cross === 0 && h.cross === 1 && h.shown === 0 && JSON.stringify(a.at) === JSON.stringify(at) && /42%/.test(a.title + h.title), `${JSON.stringify(a)}, hovered cross ${h.cross}, slot before ${at}`]
    })
    await check(7, 'Each of your sounds sits on one line', 'every row 48px tall or less, its buttons on one line, inside the panel, with a named plus that adds the sound at the playhead', async () => {
      await p.goto(BASE); await p.waitForSelector('.ptl', { timeout: 12000 }); await p.getByRole('button', { name: /^Music/ }).first().click(); await p.waitForSelector('.audio-list.mine li')
      const rows = await p.evaluate(() => { const pr = document.querySelector('.audio-list.mine').closest('section').getBoundingClientRect(); return [...document.querySelectorAll('.audio-list.mine li')].map((li) => { const b = [...li.querySelectorAll('button')].map((x) => x.getBoundingClientRect()); const mid = b.map((r) => r.top + r.height / 2); return { h: Math.round(li.getBoundingClientRect().height), line: Math.max(...mid) - Math.min(...mid) < 4, in: b.every((r) => r.right <= pr.right + 1), names: [...li.querySelectorAll('button')].map((x) => x.getAttribute('aria-label') || x.innerText) } }) })
      const add = p.getByRole('button', { name: /^Add Click at the playhead$/ }); const has = await add.count(); posted.length = 0
      const saved = () => { const j = JSON.parse(fs.readFileSync(path.join(PRJ, `${NAME}.json`), 'utf8')); return (j.edit?.sounds ?? j.sounds ?? []).length }
      if (has) { await add.click(); for (let i = 0; i < 25 && !saved(); i++) await sleep(200) }
      const got = saved()
      return [rows.length === 2 && rows.every((r) => r.h <= 48 && r.line && r.in) && has === 1 && got === 1, `${JSON.stringify(rows)}, plus buttons ${has}, sounds saved ${got}`]
    })
  } finally { await b.close(); stopVite(); cleanup() }
  console.log(`\n${results.filter(Boolean).length}/${results.length} passed (${((Date.now() - t0) / 1000).toFixed(0)} s)`)
  process.exitCode = results.every(Boolean) ? 0 : 1
}
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => { stopVite(); cleanup(); process.exit(130) })
main().catch((e) => { console.error(e); stopVite(); cleanup(); process.exitCode = 1 })
