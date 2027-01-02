// A project file written by hand or by an AI helper, with a mistake in it: the editor must open, show no "NaN" and
// not crash: npm run test:mistakes. (A picture written into a style is random letters, which can spell NaN: those don't count.)
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(150) } return false }
const name = `zz mistakes ${process.pid}`, rec = path.join(ROOT, 'recordings', name), file = path.join(ROOT, 'projects', `${name}.json`)
const good = () => ({ version: 3, status: 'draft', revision: 1, updatedAt: '2026-01-01T00:00:00Z', comments: [], layers: [], clips: [{ id: 'c1', media: name, edit: { trim: { start: 0, end: 6 }, splits: [], cuts: [{ id: 'k', start: 1, end: 2 }], speeds: [{ id: 's', start: 3, end: 4, rate: 2 }], zooms: [{ id: 'z', t: 4.5, x: 0.5, y: 0.5 }], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } } }], edit: { overlays: [{ id: 't', start: 0.5, end: 2, text: 'Hello' }], sounds: [{ id: 'q', t: 1, sound: 'builtin/click', volume: 0.6 }], music: [] } })
const e = (p) => p.clips[0].edit
const CASES = {
  'a text with no start or end': (p) => { p.edit.overlays[0] = { id: 't', t: 0.5, text: 'Hello' } },
  'a text with times as words': (p) => { p.edit.overlays[0] = { id: 't', start: '0.5', end: '0:02', text: 'Hello' } },
  'a text that ends before it starts': (p) => { p.edit.overlays[0].end = 0.2 },
  'an empty entry among the texts': (p) => { p.edit.overlays.push(null) },
  'two texts with no id': (p) => { p.edit.overlays = [{ start: 0, end: 1, text: 'One' }, { start: 2, end: 3, text: 'Two' }] },
  'a sound with no time': (p) => { p.edit.sounds[0] = { id: 'q', at: 1, sound: 'builtin/click' } },
  'an empty entry among the sounds': (p) => { p.edit.sounds.push(null) },
  'a cut with no end': (p) => { e(p).cuts = [{ id: 'k', start: 1 }] },
  'a cut written backwards': (p) => { e(p).cuts = [{ id: 'k', start: 2, end: 1 }] },
  'a speed of 0': (p) => { e(p).speeds[0].rate = 0 },
  'a speed called speed': (p) => { e(p).speeds = [{ id: 's', start: 3, end: 4, speed: 2 }] },
  'a zoom with no place': (p) => { e(p).zooms = [{ id: 'z', t: 4.5 }] },
  'a zoom with no time': (p) => { e(p).zooms = [{ id: 'z', start: 4.5, x: 0.5, y: 0.5 }] },
  'edits with the lists left out': (p) => { p.clips[0].edit = { trim: { start: 0, end: 6 } } },
  'a trim past the end of the video': (p) => { e(p).trim = { start: 0, end: 60 } },
  'a comment with no time': (p) => { p.comments = [{ id: 'c', text: 'Shorter' }] },
}
fs.mkdirSync(rec, { recursive: true }); fs.mkdirSync(path.dirname(file), { recursive: true })
let vite, browser, bad = 0
const ok = (what, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${what}: ${got}`); if (!pass) bad++ }
try {
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0xbbccdd:size=1280x720:rate=30:duration=6', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=6', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(rec, 'recording.mp4')])
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'import', source: { kind: 'import', title: name, file: 'x.mp4' }, video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: 6, codec: 'h264', cursorInVideo: true, hasAudio: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] }))
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5445; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  for (const [what, spoil] of [['nothing wrong', () => {}], ...Object.entries(CASES)]) {
    const p = good(); spoil(p); fs.writeFileSync(file, JSON.stringify(p))
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }), errs = []
    page.on('pageerror', (x) => errs.push(x.message)); page.on('console', (m) => m.type() === 'error' && /NaN|same key|unique "key"/.test(m.text()) && errs.push(m.text()))
    await page.goto(`${url}?project=${encodeURIComponent(name)}`)
    const open = await until(() => page.locator('.stage-wrap').isVisible(), 8000); await sleep(700)
    if (open) for (const q of ['.stage-wrap', '.tl-text, [data-lane="text"] button']) await page.locator(q).first().click({ timeout: 800 }).catch(() => {})
    const nan = open ? await page.evaluate(() => { const t = document.body.innerText.match(/.{0,20}NaN.{0,10}/); const s = [...document.querySelectorAll('[style*="NaN"]')].filter((e) => e.getAttribute('style').replace(/url\("data:[^"]*"\)/g, '').includes('NaN')).length; return t?.[0] ?? (s ? `${s} styles with NaN` : '') }) : ''
    const time = open ? (await page.locator('.ptl-total').first().innerText()).match(/\d+:\d+\.\d/)?.[0] ?? 'no length shown' : ''
    ok(what, open && !nan && !errs.length && time !== 'no length shown', !open ? `did not open; ${(errs[0] ?? '').slice(0, 110)}` : [nan, errs[0]?.slice(0, 110), time].filter(Boolean).join('; '))
    await page.close()
  }
} catch (x) { ok('the test ran', false, String(x).slice(0, 200)) } finally {
  await browser?.close().catch(() => {}); vite?.kill('SIGTERM'); await sleep(400)
  fs.rmSync(rec, { recursive: true, force: true }); for (const f of fs.readdirSync(path.dirname(file))) if (f.startsWith(name)) fs.rmSync(path.join(path.dirname(file), f), { recursive: true, force: true })
}
console.log(bad ? `${bad} failed` : 'all passed'); process.exit(bad ? 1 : 0)
