// Cutting and speeding up what isn't a main clip (overlays, detached audio, music, titles, blurs), in the real editor:
// npm run test:cut. Makes its own throwaway recording and project, and removes them. CUT_SHOT=<file.png> keeps a picture.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `cut-test-${process.pid}`
const REC = path.join(ROOT, 'recordings', NAME), FILE = path.join(ROOT, 'projects', `${NAME}.json`)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(150) } return false }
let vite, browser, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }

fs.mkdirSync(REC, { recursive: true })
fs.mkdirSync(path.dirname(FILE), { recursive: true })
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=30:duration=30', '-f', 'lavfi', '-i', 'sine=frequency=300:duration=30', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(REC, 'video.mp4')])
fs.writeFileSync(path.join(REC, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'video.mp4', width: 320, height: 180, fps: 30, duration: 30, hasAudio: true }, events: [] }))
let at = 0
const clips = [6, 6, 0.5, 7.5].map((l, i) => { const start = at; at += l; return { id: `c${i}`, media: NAME, edit: { trim: { start, end: start + l }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: false, volume: 1 } }, fit: 'blur', useTest: false } })
const text = (id, start, end) => ({ id, text: `title ${id}`, start, end, x: 0.5, y: 0.5, size: 4, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0 })
const note = (id, resolved) => ({ id, t: 1, x: 0.5, y: 0.5, text: `note ${id}`, createdAt: '2026-01-01T00:00:00Z', resolved })
const doc = () => ({
  version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips,
  edit: {
    overlays: [text('t1', 2, 4), text('t2', 5, 7), text('t3', 14, 16)],
    sounds: [{ id: 's1', sound: 'builtin/click', t: 3, volume: 0.6 }],
    music: [{ id: 'm1', sound: 'builtin/click', start: 2, end: 8, volume: 0.4, fadeIn: 0, fadeOut: 0, offset: 0 }],
    boxes: [{ id: 'b1', kind: 'blur', start: 3, end: 6, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }],
    audio: [{ id: 'a1', media: NAME, start: 2, end: 8, offset: 2, rate: 1, volume: 0.8 }],
  },
  comments: [note('n1', true), note('n2', true), note('n3', false)], markers: [{ id: 'k1', t: 4.5 }],
  layers: [{ id: 'l1', media: NAME, start: 3, end: 5.5, offset: 3, rate: 1, box: { x: 0.55, y: 0.55, w: 0.4, h: 0.4 }, fit: 'fit', radius: 2, shadow: 0, opacity: 1, sound: { on: false, volume: 1 }, layout: 'pip-bottom-right', track: 0 }],
})

try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5520; while (!(await free(port))) port++
  fs.writeFileSync(FILE, JSON.stringify(doc()))
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--mute-audio', '--autoplay-policy=no-user-gesture-required'] })
  let page
  const errors = []
  const open = async () => {
    await page?.close(); fs.writeFileSync(FILE, JSON.stringify(doc()))
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } }); page.setDefaultTimeout(30000)
    page.on('pageerror', (e) => errors.push(e.message))
    // Every volume a sound element is set to, to hear a fade in the preview.
    await page.addInitScript(() => {
      window.__vols = []
      const d = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'volume')
      Object.defineProperty(HTMLMediaElement.prototype, 'volume', { ...d, set(v) { if (!this.paused) window.__vols.push([this.tagName, v]); d.set.call(this, v) } })
    })
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await page.locator('.tl-block.layer').waitFor(); await page.waitForTimeout(1200)
  }
  const saved = async () => { await page.evaluate(() => window.__studioSave()); await sleep(200); return JSON.parse(fs.readFileSync(FILE, 'utf8')) }
  const pick = (k) => page.locator(`[data-pick="${k}"]`)
  const B = { t1: 'text||t1', t2: 'text||t2', t3: 'text||t3', s1: 'sound||s1', m1: 'music||m1', b1: 'mask||b1', a1: 'audio||a1', l1: 'layer||l1', k1: 'marker||k1' }
  const picked = () => page.evaluate(() => [...document.querySelectorAll('[data-pick].on')].map((e) => e.dataset.pick).sort())
  const bx = (k) => pick(k).boundingBox()
  const undo = async () => { await page.keyboard.press('Meta+z'); await page.waitForTimeout(300) }

  const t1 = await (async () => { await open(); return bx(B.t1) })(), pps = ((await bx(B.t2)).x - t1.x) / 3
  const X = (t) => t1.x + (t - 2) * pps
  const near = (a, b, by = 0.03) => Math.abs(a - b) <= by
  const list = { l1: (d) => d.layers, a1: (d) => d.edit.audio, m1: (d) => d.edit.music, t2: (d) => d.edit.overlays.filter((x) => !['t1', 't3'].includes(x.id)), b1: (d) => d.edit.boxes }
  const at = { l1: 4, a1: 7, m1: 7, t2: 6, b1: 4.2 }
  // Presses the block at that moment: it's picked and the playhead goes there.
  const press = async (k, t = at[k]) => { const b = await bx(B[k]); await page.mouse.click(X(t), b.y + b.height * 0.7); await page.waitForTimeout(400) }
  const when = (x) => [x.id, x.start, x.end, x.t, x.offset, x.rate, x.edit?.trim, x.edit?.speeds]
  const rest = (d, k) => JSON.stringify([d.clips, d.markers, d.edit.sounds, ...Object.keys(list).filter((x) => x !== k).map((x) => list[x](d)), d.edit.overlays.filter((x) => ['t1', 't3'].includes(x.id))].map((l) => l.map(when)))
  const before = await saved()

  const why = (a, b) => { const x = JSON.parse(a), y = JSON.parse(b), i = x.findIndex((v, n) => JSON.stringify(v) !== JSON.stringify(y[n])); return i < 0 ? 'the same' : `part ${i}: ${JSON.stringify(x[i]).slice(0, 420)} was ${JSON.stringify(y[i]).slice(0, 420)}` }
  // ---- Cutting
  for (const [k, name] of [['l1', 'an overlay'], ['a1', 'detached audio'], ['m1', 'music'], ['t2', 'a title'], ['b1', 'a blur']]) {
    await open(); await press(k); await page.keyboard.press('Meta+b'); await page.waitForTimeout(300)
    const d = await saved(), [o] = list[k](before), p = list[k](d).sort((a, b) => a.start - b.start), cut = p[0].end
    const moves = o.offset === undefined || (p.length === 2 && near(p[1].offset, o.offset + (cut - o.start) * (o.rate ?? 1), 0.002))
    ok(`⌘B cuts ${name} in two where the playhead is`, p.length === 2 && near(cut, at[k], 0.06) && p[1].start === cut && p[0].start === o.start && p[1].end === o.end && moves, p.map((x) => `${x.start}–${x.end}${x.offset === undefined ? '' : ` from ${x.offset}`}`).join(' and '))
    ok('  and nothing else changes, the clips included', rest(d, k) === rest(before, k), why(rest(d, k), rest(before, k)))
    await undo(); ok('  one undo joins it again', JSON.stringify(list[k](await saved()).map(when)) === JSON.stringify(list[k](before).map(when)), `${list[k](await saved()).length} left`)
  }
  await open(); await press('l1'); await page.getByRole('button', { name: /^Split/ }).first().click(); await page.waitForTimeout(300)
  ok('the Split button cuts what is selected too', (await saved()).layers.length === 2, `${(await saved()).layers.length} overlays`)
  if (process.env.CUT_SHOT) await page.screenshot({ path: process.env.CUT_SHOT })
  await page.keyboard.press('Delete'); await page.waitForTimeout(300); let d = await saved()
  ok('Delete then takes out just the first half', d.layers.length === 1 && near(d.layers[0].start, 4, 0.06) && d.clips.length === 4, d.layers.map((x) => `${x.start}–${x.end}`))
  await open(); const m = await bx(B.m1); await page.mouse.click(X(5), m.y + m.height * 0.7, { button: 'right' }); await page.locator('.ctx-menu').getByText('Split', { exact: true }).click(); await page.waitForTimeout(300); d = await saved()
  ok('right-click, Split cuts music where you clicked', d.edit.music.length === 2 && near(d.edit.music[0].end, 5, 0.06) && d.clips.length === 4, d.edit.music.map((x) => `${x.start}–${x.end}`))
  await open(); const s = await bx(B.s1); await page.mouse.click(s.x + 6, s.y + s.height / 2); await page.waitForTimeout(300); await page.keyboard.press('Meta+b'); await page.waitForTimeout(300); d = await saved()
  ok('a sound effect can’t be cut, and it says so', d.clips.length === 4 && (await page.getByText(/plays once/).count()) > 0, `${d.clips.length} clips`)
  await open(); await page.keyboard.press('Escape'); const rl = await page.locator('.tl-ruler').boundingBox(); await page.mouse.click(X(4), rl.y + rl.height / 2); await page.keyboard.press('Meta+b'); await page.waitForTimeout(300); d = await saved()
  ok('with nothing selected, ⌘B still cuts the main clip', d.clips.length === 5 && d.layers.length === 1, `${d.clips.length} clips`)

  // ---- Speed
  const speed = async (k, label) => { const b = await bx(B[k]); await page.mouse.click(b.x + Math.min(b.width / 2, 60), b.y + b.height * 0.7, { button: 'right' }); await page.locator('.ctx-menu').getByText(label, { exact: true }).click(); await page.waitForTimeout(400); return saved() }
  for (const [k, name] of [['l1', 'an overlay'], ['a1', 'detached audio']]) {
    await open(); const [o] = list[k](before); d = await speed(k, '2×'); const [x] = list[k](d)
    ok(`right-click, 2× plays ${name} twice as fast, half as long, from the same start`, x.rate === 2 && x.start === o.start && near(x.end - x.start, (o.end - o.start) / 2, 0.002) && x.offset === o.offset, `${o.end - o.start}s to ${(x.end - x.start).toFixed(2)}s`)
    ok('  and the rest of the timeline stays put', rest(d, k) === rest(before, k), why(rest(d, k), rest(before, k)))
    await page.keyboard.press('Escape'); d = await speed(k, '0.5×'); const [y] = list[k](d)
    ok('  0.5× makes it twice as long as it was', y.rate === 0.5 && near(y.end - y.start, (o.end - o.start) * 2, 0.004), `${(y.end - y.start).toFixed(2)}s`)
    await undo(); await undo(); ok('  two undos bring it back', JSON.stringify(list[k](await saved()).map(when)) === JSON.stringify(list[k](before).map(when)), 'as it was')
  }
  await open(); const c0 = await page.locator('.ptl-clip').nth(0).boundingBox(); await page.mouse.click(c0.x + 30, c0.y + c0.height / 2, { button: 'right' }); await page.locator('.ctx-menu').getByText('2×', { exact: true }).click(); await page.waitForTimeout(300); d = await saved()
  ok('a main clip still has its own Speed', d.clips[0].edit.speeds[0]?.rate === 2 && d.layers[0].rate === 1, JSON.stringify(d.clips[0].edit.speeds.map((x) => x.rate)))
  ok('no page errors', !errors.length, errors.join(' | ') || 'none')
} catch (e) { console.log('FAIL  the test stopped:', e.message); bad++ } finally {
  await browser?.close(); vite?.kill()
  fs.rmSync(REC, { recursive: true, force: true }); fs.rmSync(FILE, { force: true }); fs.rmSync(FILE.replace(/\.json$/, '.versions'), { recursive: true, force: true })
}
console.log(bad ? `${bad} failed` : 'all passed')
process.exit(bad ? 1 : 0)
