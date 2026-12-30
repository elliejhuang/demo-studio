// New footage with a face no blur covers is pointed out, checked in the real editor: npm run test:faces.
// Makes its own throwaway recording and project, and removes them. SHOTS=<folder> keeps pictures.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `faces-test-${process.pid}`
const REC = path.join(ROOT, 'recordings', NAME), FILE = path.join(ROOT, 'projects', `${NAME}.json`), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(100) } return false }
let vite, browser, page, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
const near = (a, b, tol) => Math.abs(a - b) <= tol
fs.mkdirSync(REC, { recursive: true }); fs.mkdirSync(path.dirname(FILE), { recursive: true })
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30:duration=40', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '15', '-pix_fmt', 'yuv420p', path.join(REC, 'video.mp4')])
fs.writeFileSync(path.join(REC, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'video.mp4', width: 640, height: 360, fps: 30, duration: 40, hasAudio: false }, events: [[4, 0.3, 0.3], [15, 0.6, 0.6]].flatMap(([t, x, y]) => [{ t, type: 'down', x, y, button: 'left', clicks: 1 }, { t: t + 0.1, type: 'up', x, y, button: 'left', clicks: 1 }]) }))
const edit = (start, end) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const doc = () => ({
  version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), comments: [], markers: [],
  clips: [[2, 8], [12, 18], [22, 30]].map(([a, b], i) => ({ id: `c${i}`, media: NAME, edit: edit(a, b), fit: 'blur', useTest: false })),
  edit: { overlays: [{ id: 't1', kind: 'text', start: 1, end: 5, text: 'Hello', x: 0.5, y: 0.5, size: 6 }], sounds: [], music: [], boxes: [], audio: [] },
  layers: [{ id: 'l1', media: NAME, start: 1, end: 5, offset: 3, rate: 1, box: { x: 0.6, y: 0.1, w: 0.3, h: 0.3 }, fit: 'fit', radius: 0, shadow: 0, opacity: 1, sound: { on: false, volume: 1 }, track: 0 }],
})
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5490; while (!(await free(port))) port++
  fs.writeFileSync(FILE, JSON.stringify(doc()))
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] })
  const errors = []
  const open = async (width = 1440, height = 900) => {
    await page?.close(); fs.writeFileSync(FILE, JSON.stringify(doc()))
    page = await browser.newPage({ viewport: { width, height } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await page.locator('.tl-block.layer').waitFor(); await page.waitForTimeout(900)
  }
  const shot = async (n) => { if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) }) }
  const tile = (i) => page.locator('.ptl-clip').nth(i)
  const clock = () => page.evaluate(() => { const m = document.querySelector('.ptl-clock')?.textContent.match(/(\d+):(\d+\.\d)/); return m ? +m[1] * 60 + +m[2] : null })
  const only = process.env.ONLY?.split(',')
  const step = async (name, f) => { if (only && !only.some((o) => name.includes(o))) return; try { await f() } catch (e) { ok(name, false, `did not finish: ${String(e.message).split('\n').slice(0, 4).join(' | ')}`) } }

  // Clip 1 shows 12 to 18 s of the recording. You are in all of it (x 0.4); from 18.3 s someone else is too (x 0.75).
  let asked = 0
  const load = async (boxes, stub = true) => {
    await page?.evaluate(() => window.__studioSave()); await page?.close(); await sleep(300) // or its last save lands on the next one's file
    const d = doc(); d.edit.boxes = boxes; d.layers = []; fs.writeFileSync(FILE, JSON.stringify(d)); asked = 0
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    page.on('request', (r) => { if (/\/faces\?/.test(r.url())) asked++ })
    if (stub) await page.route(/\/faces\?/, (r) => r.fulfill({ json: Array.from({ length: 60 }, (_, k) => 10 + k / 4).flatMap((t) => [{ t, x: 0.4, y: 0.3, w: 0.12, h: 0.2, c: 0.9 }, ...(t > 18.2 ? [{ t, x: 0.75, y: 0.3, w: 0.12, h: 0.2, c: 0.9 }] : [])]) }))
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(2).waitFor(); await page.waitForTimeout(900)
  }
  const longer = async (by) => { const c = await tile(1).boundingBox(); await page.mouse.move(c.x + c.width - 2, c.y + 50); await page.mouse.down(); await page.mouse.move(c.x + c.width - 2 + by, c.y + 50, { steps: 6 }); await page.mouse.up() }
  const said = async (ms = 4000) => { await until(async () => (await page.locator('.toast').count()) > 0, ms); return page.locator('.toast').innerText({ timeout: 300 }).catch(() => '') }
  const blur = (start, end, x = 0.1, w = 0.1) => ({ id: `b${start}`, kind: 'blur', start, end, x, y: 0.2, w, h: 0.5 })

  await step('a face in new footage', async () => {
    await load([blur(1, 3)]); await page.waitForTimeout(2500); const quiet = asked
    await longer(90); const msg = await said(); await shot('faces'); ok('opening a project looks for nothing; a clip made longer says someone\'s face may show, and when', quiet === 0 && /face may show without a blur at 0:12\.\d/.test(msg), `${quiet} looks before, "${msg.replace(/\n/g, ' ')}"`)
    await page.locator('.toast').getByRole('button', { name: 'Show' }).click(); await page.waitForTimeout(500); const t = await clock(); ok('Show goes there', t >= 12 && t < 13, `${t} s`)
  })
  await step('quiet when it should be', async () => {
    await load([]); const start = JSON.parse(fs.readFileSync(FILE, 'utf8')).edit.boxes.length; await longer(90); const none = await said(2800); const n = asked
    await load([blur(1, 3)]); await longer(-90); const cut = await said(2800); const m = asked
    await page.keyboard.press('Meta+z'); const undone = await said(2800)
    ok('no message in a project with no blurs, when a clip is made shorter, or on undo', start === 0 && !none && n === 0 && !cut && m === 0 && !undone && asked === 0, JSON.stringify([start, none, n, cut, m, undone, asked]))
    await load([blur(1, 3), blur(6, 12, 0.7, 0.25)]); await longer(90); const covered = await said(2800); ok('no message when the blur at the end of the clip grows over them', !covered && asked === 1, JSON.stringify([covered, asked]))
  })
  await step('the real finder', async () => {
    await load([blur(1, 3)], false); const r = await page.evaluate(async (n) => { const x = await fetch(`/api/recordings/${encodeURIComponent(n)}/faces?fps=2&spans=1-3,5-6`); return [x.status, await x.json()] }, NAME)
    ok('the face finder runs on this Mac and finds none in a test card', r[0] === 200 && Array.isArray(r[1]) && !r[1].length, JSON.stringify(r))
    const bad = await page.evaluate(async (n) => Promise.all([`${encodeURIComponent(n)}/faces?spans=x`, 'nope/faces?spans=1-2', '..%2F..%2Fetc/faces?spans=1-2'].map(async (u) => (await fetch(`/api/recordings/${u}`)).status)), NAME); ok('and says no to nonsense', bad[0] === 400 && bad[1] === 404 && bad[2] >= 400, bad.join())
  })
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  for (const x of fs.readdirSync(path.dirname(REC))) if (x.startsWith(NAME)) fs.rmSync(path.join(path.dirname(REC), x), { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(NAME)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
