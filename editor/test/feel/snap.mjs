// Lining an overlay up with a cut: npm run test:snap. Makes its own throwaway recording and project, and removes them.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `snap-test-${process.pid}`
const REC = path.join(ROOT, 'recordings', NAME), FILE = path.join(ROOT, 'projects', `${NAME}.json`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(150) } return false }
let vite, browser, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }

fs.mkdirSync(REC, { recursive: true })
fs.mkdirSync(path.dirname(FILE), { recursive: true })
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(REC, 'video.mp4')])
fs.writeFileSync(path.join(REC, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'video.mp4', width: 320, height: 180, fps: 30, duration: 30 }, events: [] }))
// Two long clips whose cuts are not on a whole hundredth, then six cuts 0.21 s apart, then a long one.
const lens = [4.1234, 5.3017, 0.2101, 0.2101, 0.2101, 0.2101, 0.2101, 0.2101, 9.4567]
const cuts = lens.reduce((a, l) => [...a, a[a.length - 1] + l], [0])
let at = 0
const clips = lens.map((l, i) => { const start = at; at += l; return { id: `c${i}`, media: NAME, edit: { trim: { start, end: start + l }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: false, volume: 1 } }, fit: 'blur', useTest: false } })
const layer = (start, end) => ({ id: 'ly1', media: NAME, start, end, offset: 3, rate: 1, box: { x: 0.55, y: 0.55, w: 0.4, h: 0.4 }, fit: 'fit', radius: 2, shadow: 0, opacity: 1, sound: { on: false, volume: 1 }, layout: 'pip-bottom-right', track: 0 })
const write = (l) => fs.writeFileSync(FILE, JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips, edit: { overlays: [], sounds: [], music: [], boxes: [] }, comments: [], markers: [], layers: [l] }))
write(layer(1, 3))

try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5440; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  let page, spp
  const open = async (l, prefs = {}) => {
    await page?.close(); write(l)
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(60000)
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await page.locator('.tl-block.layer').waitFor(); await page.waitForTimeout(1200)
    if (prefs.off) { await page.keyboard.press('n'); await page.waitForTimeout(200) }
    const b = await box(); spp = (l.end - l.start) / b.width
  }
  const box = () => page.locator('.tl-block.layer').boundingBox()
  const now = async () => { await page.evaluate(() => window.__studioSave()); await sleep(200); return JSON.parse(fs.readFileSync(FILE, 'utf8')).layers[0] }
  // Press at the edge (or the middle), go to `t` in small steps, and report what shows there; let go unless told not to.
  const drag = async (from, t, { alt = false, part = 'r', keep = false } = {}) => {
    const b = await box(), y = b.y + b.height / 2, x = part === 'r' ? b.x + b.width - 2 : part === 'l' ? b.x + 2 : b.x + b.width / 2
    await page.mouse.move(x, y); await page.mouse.down()
    if (alt) await page.keyboard.down('Alt')
    await page.mouse.move(x + (t - from) / spp, y, { steps: 12 }); await page.waitForTimeout(80)
    const line = await page.locator('.tl-snap.hit').count()
    if (!keep) { await page.mouse.up(); if (alt) await page.keyboard.up('Alt'); await page.waitForTimeout(250) }
    return { line, go: async (t2) => { await page.mouse.move(x + (t2 - from) / spp, y, { steps: 6 }); await page.waitForTimeout(80) }, drop: async () => { await page.mouse.up(); await page.waitForTimeout(250) } }
  }
  const exact = (a, b) => Math.abs(a - b) < 1e-6, px = (s) => `${(s / spp).toFixed(1)}px`
  const C = cuts[1]

  await open(layer(1, 3))
  let r = await drag(3, C - 16 * spp), l = await now()
  ok('the end, dropped 16px before a cut, lands exactly on it', exact(l.end, C) && l.start === 1, `${l.end} (cut ${C})`)
  ok('a line shows it has landed', r.line === 1, `${r.line} line`)
  r = await drag(l.end, C + 6 * spp); l = await now()
  ok('nudged again it stays exactly on the cut, not on the playhead beside it', exact(l.end, C), `${l.end}`)
  r = await drag(l.end, C + 32 * spp); l = await now()
  ok('pulled 32px past the cut, it goes past', Math.abs(l.end - (C + 32 * spp)) <= 1.5 * spp && r.line === 0, `${px(l.end - C)} past, ${r.line} line`)
  r = await drag(l.end, C - 32 * spp); l = await now()
  ok('and 32px short of it, it stays short', Math.abs(l.end - (C - 32 * spp)) <= 1.5 * spp, `${px(C - l.end)} short`)

  await open(layer(1, 3))
  r = await drag(3, C - 3 * spp, { alt: true }); l = await now()
  ok('Option skips the snapping', !exact(l.end, C) && Math.abs(l.end - (C - 3 * spp)) <= 1.5 * spp && r.line === 0, `${px(C - l.end)} short, ${r.line} line`)

  await open(layer(1, 3), { off: true })
  r = await drag(3, C - 3 * spp); l = await now()
  ok('with snapping off it does not snap', !exact(l.end, C) && r.line === 0, `${px(C - l.end)} short, ${r.line} line`)
  await page.keyboard.press('n')

  await open(layer(5, 7))
  r = await drag(5, C + 6 * spp, { part: 'l' }); l = await now()
  ok('the start lands exactly on a cut, showing the same picture', exact(l.start, C) && Math.abs(l.offset - (3 - (5 - C))) < 0.002 && l.end === 7, `${l.start}, offset ${l.offset}`)

  await open(layer(1, 3))
  r = await drag(3, C + 6 * spp, { part: 'm' }); l = await now()
  ok('moved along, its end lands exactly on the cut', exact(l.end, C) && Math.abs(l.end - l.start - 2) < 1e-6, `${l.start} to ${l.end}`)
  r = await drag(l.end, C + 32 * spp, { part: 'm' }); l = await now()
  ok('moved on, it goes past the cut', Math.abs(l.end - (C + 32 * spp)) <= 1.5 * spp, `${px(l.end - C)} past`)
  await open(layer(1, 3))
  r = await drag(1, C + 5 * spp, { part: 'm' }); l = await now()
  ok('moved along, its start lands exactly on the cut', exact(l.start, C), `${l.start}`)

  // Nothing in the middle of a clip pulls, the playhead included.
  await open(layer(1, 3)); const mid = C - 60 * spp, ruler = await page.locator('.tl-ruler').boundingBox(), b0 = await box()
  await page.mouse.click(b0.x + (mid - 1) / spp, ruler.y + ruler.height / 2); await page.waitForTimeout(200)
  r = await drag(3, mid + 5 * spp); l = await now()
  ok('the playhead in the middle of a clip does not pull', Math.abs(l.end - (mid + 5 * spp)) <= 1.5 * spp && Math.abs(l.end - mid) > 2 * spp && r.line === 0, `${px(l.end - mid)} from it, ${r.line} line`)

  // Cuts close together: it can land on each one, and rest between them.
  const D = cuts.slice(3, 6)
  await open(layer(6, 8.5))
  const gap = 0.2101 / spp
  r = await drag(8.5, D[0] + 0.5, { keep: true })
  const seen = []
  for (const t of [D[0] + 0.03, D[0] + 0.105, D[1] + 0.03, D[1] + 0.105]) { await r.go(t); const b = await box(); seen.push([t, await page.locator('.tl-snap.hit').count(), 6 + b.width * spp]) }
  await r.drop()
  ok(`cuts ${gap.toFixed(0)}px apart: it lands on each and rests in between`, seen.map((s) => s[1]).join('') === '1010', seen.map((s) => `${s[1] ? 'on' : 'free'} ${s[2].toFixed(2)}`).join(', '))

  // A picture dragged on the video finds the middle of the frame, even with the timeline's snapping off (N).
  for (const off of [false, true]) {
    await open(layer(1, 3), { off })
    const rul = await page.locator('.tl-ruler').boundingBox(), b1 = await box()
    await page.mouse.click(b1.x + b1.width / 2, b1.y + b1.height / 2); await page.mouse.click(b1.x + b1.width / 2, rul.y + rul.height / 2); await page.waitForTimeout(300)
    const mover = page.locator('.box-mover'); await mover.waitFor()
    const toMiddle = async (px8, alt) => {
      const m = await mover.boundingBox(), one = m.width / (await now()).box.w, tall = m.height / (await now()).box.h, was = (await now()).box
      const dx = (0.5 - was.x - was.w / 2) * one + px8, dy = (0.5 - was.y - was.h / 2) * tall - px8, x = m.x + m.width / 2, y = m.y + m.height / 2
      await page.mouse.move(x, y); await page.mouse.down(); if (alt) await page.keyboard.down('Alt')
      await page.mouse.move(x + dx, y + dy, { steps: 12 }); await page.waitForTimeout(120); await page.mouse.up(); if (alt) await page.keyboard.up('Alt'); await page.waitForTimeout(250)
      const b = (await now()).box; return { x: (b.x + b.w / 2 - 0.5) * one, y: (b.y + b.h / 2 - 0.5) * tall }
    }
    let at2 = await toMiddle(8)
    ok(`dropped 8px from the middle of the video, it lands dead centre (timeline snapping ${off ? 'off' : 'on'})`, Math.abs(at2.x) < 0.1 && Math.abs(at2.y) < 0.1, `${at2.x.toFixed(2)}, ${at2.y.toFixed(2)}px off`)
    at2 = await toMiddle(20)
    ok('20px away it stays where it is put', Math.abs(at2.x) > 13 && Math.abs(at2.y) > 13, `${at2.x.toFixed(1)}, ${at2.y.toFixed(1)}px off`)
    at2 = await toMiddle(6, true)
    ok('Option skips it', Math.abs(at2.x) > 3 && Math.abs(at2.y) > 3, `${at2.x.toFixed(1)}, ${at2.y.toFixed(1)}px off`)
    if (off) { await page.keyboard.press('n') }
  }

  const err = await page.evaluate(() => document.body.innerText.includes('Something went wrong'))
  ok('no errors on the page', !err, err)
} catch (e) { ok('ran to the end', false, String(e.message).split('\n')[0]) } finally {
  await browser?.close(); vite?.kill()
  fs.rmSync(REC, { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(NAME)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
