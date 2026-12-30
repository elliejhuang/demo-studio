// An edit is never lost when the page closes or a save fails, checked in the real editor: npm run test:unsaved.
// Makes its own throwaway recording and project, and removes them. SHOTS=<folder> keeps pictures.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `unsaved-test-${process.pid}`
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

  // A long project (over the 60 KB a closing page is sure to get out): 90 notes of a thousand letters.
  const load = async (long = true) => {
    await page?.close(); const d = doc(); d.layers = []; if (long) d.comments = Array.from({ length: 90 }, (_, k) => ({ id: `n${k}`, t: k / 10, text: 'x'.repeat(1000), author: 'ellie', resolved: true, createdAt: '2026-01-01T00:00:00Z' }))
    fs.writeFileSync(FILE, JSON.stringify(d)); page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message)); await visit()
  }
  const visit = async () => { await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(0).waitFor(); await page.waitForTimeout(900) }
  const disk = () => JSON.parse(fs.readFileSync(FILE, 'utf8'))
  const blockSaves = () => page.route('**/api/projects/**', (r) => (r.request().method() === 'PUT' ? r.abort() : r.continue()))
  const cutOne = async () => { const c = await tile(2).boundingBox(); await tile(2).click({ position: { x: c.width / 2, y: 40 } }); await page.waitForTimeout(150); await page.keyboard.press('Delete'); await until(async () => (await page.locator('.ptl-clip').count()) === 2) }

  // The editor took its own slow save for someone else's, and asked which version to keep.
  await step('two saves in a row', async () => {
    await open(); let slow = 0
    await page.route('**/api/projects/**', async (r) => { if (r.request().method() !== 'PUT') return r.continue(); const res = await r.fetch(); slow++; await sleep(1500); await r.fulfill({ response: res }) })
    for (const y of [40, 60]) { await tile(0).click({ position: { x: 40, y } }); await page.keyboard.press('Meta+d'); void page.evaluate(() => void window.__studioSave()); await page.waitForTimeout(400) }
    await page.waitForTimeout(4500)
    const n = JSON.parse(fs.readFileSync(FILE, 'utf8')).clips.length, banner = await page.locator('.notice.warn').count()
    ok('an edit made while a slow save is on its way is saved, with no question', slow >= 2 && n === 5 && !banner, `${slow} saves, ${n} clips on disk, ${banner} banners`)
    await page.unroute('**/api/projects/**')
  })

  await step('closing right after an edit', async () => {
    let kept = 0; for (let n = 0; n < 4; n++) { await load(); await cutOne(); await page.goto('about:blank'); await sleep(500); await visit(); if (await until(() => disk().clips.length === 2, 7000)) kept++ }
    ok('a long project closed right after an edit keeps the edit', kept === 4, `${kept} of 4`)
  })
  await step('a failed save tries again', async () => {
    await load(false); await blockSaves(); await cutOne(); await page.evaluate(() => window.__studioSave()); await page.waitForTimeout(300)
    const held = await page.evaluate((k) => JSON.parse(localStorage.getItem(k) ?? 'null'), `studio-unsaved:${NAME}`)
    const said = (await page.getByText('Not saved').count()) + (await page.getByLabel('Not saved. Retry').count()); await page.unroute('**/api/projects/**')
    ok('and the browser holds the change from that moment on, with the page still open', !!held && JSON.parse(held.body).clips.length === 2, held ? `${JSON.parse(held.body).clips.length} clips held` : 'nothing held')
    ok('a failed save says so, then saves by itself once it can', said > 0 && disk().clips.length === 3 && (await until(() => disk().clips.length === 2, 9000)), `said so: ${said > 0}, clips on disk: ${disk().clips.length}`)
  })
  await step('closed while nothing could be saved', async () => {
    await load(); await blockSaves(); await cutOne(); await page.evaluate(() => window.__studioSave()); await page.goto('about:blank'); await page.unroute('**/api/projects/**'); const before = disk().clips.length
    await visit(); const told = await page.getByText('brought back').count(), shown = await page.locator('.ptl-clip').count(); await shot('back')
    const got = await until(() => disk().clips.length === 2, 9000); ok('an edit that never got saved is back the next time, and says so', before === 3 && shown === 2 && told === 1 && got, `${shown} clips shown, told: ${told}, on disk: ${disk().clips.length}`)
    await page.keyboard.press('Meta+z'); await page.waitForTimeout(400); ok('undo still goes back past it', (await page.locator('.ptl-clip').count()) === 3, `${await page.locator('.ptl-clip').count()} clips`)
    await page.keyboard.press('Meta+z'); await page.evaluate(() => window.__studioSave()); await page.goto('about:blank'); await visit(); ok('and it says it only once', (await page.getByText('brought back').count()) === 0, 'quiet the next time')
  })
  await step('undone after a failed save', async () => {
    await load(false); await blockSaves(); await cutOne(); await page.evaluate(() => window.__studioSave()); await page.keyboard.press('Meta+z'); await until(async () => (await page.locator('.ptl-clip').count()) === 3); await page.waitForTimeout(400)
    await page.goto('about:blank'); await page.unroute('**/api/projects/**'); await visit(); await page.waitForTimeout(5000)
    ok('an edit that was undone does not come back', (await page.locator('.ptl-clip').count()) === 3 && disk().clips.length === 3, `${await page.locator('.ptl-clip').count()} clips shown, ${disk().clips.length} on disk`)
  })
  await step('closed while a save is still on its way', async () => {
    let kept = 0; for (const long of [false, true]) {
      await load(long); let sent = 0; await page.route('**/api/projects/**', async (r) => { if (r.request().method() !== 'PUT' || sent++) return r.continue().catch(() => {}); const res = await r.fetch(); await sleep(1500); await r.fulfill({ response: res }).catch(() => {}) })
      await cutOne(); void page.evaluate(() => void window.__studioSave()); await until(() => disk().clips.length === 2)
      const c = await tile(1).boundingBox(); await tile(1).click({ position: { x: c.width / 2, y: 40 } }); await page.waitForTimeout(150); await page.keyboard.press('Delete'); await until(async () => (await page.locator('.ptl-clip').count()) === 1, 2000)
      await page.goto('about:blank'); await page.unroute('**/api/projects/**'); await visit(); if (await until(() => disk().clips.length === 1, 9000)) kept++
    }
    ok('an edit made while the one before it was still being saved is kept too', kept === 2, `${kept} of 2`)
  })
  await step('a newer file wins', async () => {
    await load(); await blockSaves(); await cutOne(); await page.evaluate(() => window.__studioSave()); await page.goto('about:blank'); await page.unroute('**/api/projects/**')
    const d = disk(); d.revision = 9; d.clips = d.clips.slice(0, 1); fs.writeFileSync(FILE, JSON.stringify(d)); await visit(); await page.waitForTimeout(5000)
    ok('if the file changed since, the newer file is kept', (await page.locator('.ptl-clip').count()) === 1 && disk().clips.length === 1, `${disk().clips.length} clip`)
  })
  await step('another file with the same number wins', async () => {
    await load(); await blockSaves(); await cutOne(); await page.evaluate(() => window.__studioSave()); await page.goto('about:blank'); await page.unroute('**/api/projects/**')
    const d = disk(); d.updatedAt = '2027-01-01T00:00:00Z'; d.clips = d.clips.slice(0, 1); fs.writeFileSync(FILE, JSON.stringify(d)); await visit(); await page.waitForTimeout(5000)
    ok('a file put in its place with the same revision number is left alone', (await page.locator('.ptl-clip').count()) === 1 && disk().clips.length === 1, `${disk().clips.length} clip`)
  })
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  for (const x of fs.readdirSync(path.dirname(REC))) if (x.startsWith(NAME)) fs.rmSync(path.join(path.dirname(REC), x), { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(NAME)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
