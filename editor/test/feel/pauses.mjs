// Remove pauses on phone footage, where the room is never silent, in the real editor: npm run test:pauses.
// Makes its own throwaway recordings and project, and removes them.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR)
const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 150)) } return false }
const id = `pause-test-${process.pid}`, made = [`${id}-one`, `${id}-two`]
// Talking over a room that hisses (about -30 dB, louder than any fixed line for silence): a 0.8 s pause at 4 s, and 0.5 s of nothing at each end.
const talk = () => `aevalsrc=0.4*sin(2*PI*300*t)*between(t\\,0.5\\,7.5)*(0.6+0.4*sin(2*PI*4*t))*(1-between(t\\,4\\,4.8))+0.045*sin(2*PI*500*t)*(0.8+0.2*sin(2*PI*31*t)):s=48000:d=8`
fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true })
for (const name of made) {
  const rec = path.join(ROOT, 'recordings', name)
  fs.mkdirSync(rec, { recursive: true })
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30:duration=8`, '-f', 'lavfi', '-i', talk(), '-c:a', 'aac', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(rec, 'video.mp4')])
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'video.mp4', width: 640, height: 360, fps: 30, duration: 8, hasAudio: true }, events: [] }))
}
const FILE = path.join(ROOT, 'projects', `${id}.json`)
const edit = () => ({ trim: { start: 0, end: 8 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
fs.writeFileSync(FILE, JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: made.map((media, i) => ({ id: `c${i}`, media, edit: edit(), fit: 'blur', useTest: false })),
  edit: { overlays: [], sounds: [], music: [], boxes: [{ id: 'b1', kind: 'blur', start: 10, end: 11, x: 0.4, y: 0.4, w: 0.1, h: 0.1, shape: 'ellipse', amount: 12, feather: 0.1 }] },
  look: { kind: 'solid', colorA: '#dddddd', colorB: '#dddddd', angle: 0, solid: '#dddddd', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] }))
const saved = () => JSON.parse(fs.readFileSync(FILE, 'utf8'))
let vite, browser, page, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
const near = (a, b, e = 0.06) => Math.abs(a - b) <= e
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5470; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 120000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(20000)
  const errors = []; page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(`${url}?project=${encodeURIComponent(id)}`); await page.locator('.stage-wrap').waitFor(); await page.waitForTimeout(1500)
  const shot = (n) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) })
  const toast = async (re) => { const l = page.getByText(re).first(); await l.waitFor(); return l.innerText() }

  const run = async (mode) => {
    await page.locator('button.tool-more[aria-label^="Tools"], button:has-text("Tools")').first().click()
    await page.getByRole('group', { name: 'Which pauses to remove' }).getByRole('button', { name: mode }).click(); await shot('pauses')
    await page.getByRole('menuitem', { name: /Remove pauses/ }).click(); return toast(/^Removed|^No /)
  }
  const total = (d) => d.clips.reduce((n, c) => n + c.edit.trim.end - c.edit.trim.start - c.edit.cuts.reduce((m, k) => m + k.end - k.start, 0), 0)
  const said = await run('Tight'); await until(() => saved().clips[0].edit.cuts.length); const d = saved()
  ok('Tight takes out the pause inside each clip, 0.15 s left', d.clips.every((c) => c.edit.cuts.length === 1 && near(c.edit.cuts[0].start, 4.075) && near(c.edit.cuts[0].end, 4.725)), `${said} ${JSON.stringify(d.clips.map((c) => c.edit.cuts.map((k) => [k.start, k.end])))}`)
  ok('and the quiet between the two clips, 0.3 s left; the start and end of the video stay', near(d.clips[0].edit.trim.end, 7.65) && near(d.clips[1].edit.trim.start, 0.35) && d.clips[0].edit.trim.start === 0 && d.clips[1].edit.trim.end === 8, JSON.stringify(d.clips.map((c) => c.edit.trim)))
  const b = d.edit.boxes[0]
  ok('the blur stays on its footage', near(b.start, 10 - 0.65 - 0.35 - 0.35, 0.12), `blur at ${b.start}`)
  await page.keyboard.press('Meta+z'); await until(() => near(total(saved()), 16, 0.001))
  ok('one undo brings it all back', near(total(saved()), 16, 0.001) && saved().edit.boxes[0].start === 10, `${total(saved())} s`)
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { process.env.SHOTS && await page?.screenshot({ path: path.join(process.env.SHOTS, 'stuck.png') }).catch(() => {}); ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  for (const name of made) fs.rmSync(path.join(ROOT, 'recordings', name), { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(id)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
