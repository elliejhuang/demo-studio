// The editor keeps versions by itself, and one of them undoes a bad save, in the real editor: npm run test:versions.
// Makes its own throwaway recording and project, and removes them. SHOTS=<folder> keeps pictures.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `versions-test-${process.pid}`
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

  const disk = () => JSON.parse(fs.readFileSync(FILE, 'utf8')), DIR = FILE.replace(/\.json$/, '.versions')
  const kept = () => (fs.existsSync(DIR) ? fs.readdirSync(DIR).filter((f) => /^v\d+\.json$/.test(f)).sort().map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))) : [])
  const cut = async (i, left) => { const c = await tile(i).boundingBox(); await tile(i).click({ position: { x: c.width / 2, y: 40 } }); await page.waitForTimeout(150); await page.keyboard.press('Delete'); await page.evaluate(() => window.__studioSave()); return until(() => disk().clips.length === left) }

  await step('kept by itself', async () => {
    await open(); await page.waitForTimeout(1500)
    ok('only looking at a project keeps nothing', kept().length === 0, `${kept().length} versions`)
    const saved = await cut(2, 2); const v = kept()
    ok('the first edit keeps the project as it was', saved && v.length === 1 && v[0].auto === true && v[0].spec.clips.length === 3, `${v.length} versions, the first with ${v[0]?.spec.clips.length} clips`)
    await cut(1, 1); ok('an edit right after keeps no second one', kept().length === 1, `${kept().length} versions`)
  })
  await step('undoing a bad save', async () => {
    await page.getByRole('button', { name: 'Versions', exact: true }).click(); const row = page.locator('.glass-panel .version-list li').first(); await row.waitFor(); await shot('versions-menu')
    ok('the menu says how long it is and how many clips, and its tooltip that it was kept by itself', /0:\d\d.*3 clips/s.test(await row.innerText()) && (await row.locator('.muted').first().getAttribute('title')) === 'Saved by itself', (await row.innerText()).replace(/\s+/g, ' '))
    await row.getByRole('button', { name: 'Restore' }).click(); await row.getByRole('button', { name: 'Replace current' }).click()
    ok('Restore brings the project back', await until(async () => disk().clips.length === 3 && (await page.locator('.ptl-clip').count()) === 3), `${disk().clips.length} clips on disk, ${await page.locator('.ptl-clip').count()} on screen`)
    const v = kept(); ok('what it wrote over is kept too, however soon', v.length === 2 && v[1].auto === true && v[1].spec.clips.length === 1, v.map((x) => `v${x.n} ${x.spec.clips.length} clips`).join(', '))
  })
  await step('one saved by hand', async () => {
    await page.keyboard.press('Escape'); if (!(await page.locator('.glass-panel .version-list').count())) await page.getByRole('button', { name: 'Versions', exact: true }).click()
    await page.getByRole('button', { name: 'Save version' }).click(); await page.getByLabel('Version name').fill('mine'); await page.keyboard.press('Enter'); await until(() => kept().length === 3)
    const v = kept(); ok('a version saved by hand gets its own number and is not marked as kept by itself', v.length === 3 && v[2].label === 'mine' && !v[2].auto && v[2].n === 3, v.map((x) => `v${x.n} ${x.label}`).join(', '))
  })
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  for (const x of fs.readdirSync(path.dirname(REC))) if (x.startsWith(NAME)) fs.rmSync(path.join(path.dirname(REC), x), { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(NAME)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
