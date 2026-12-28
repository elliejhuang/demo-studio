// Sound in one press, and blurs that follow a range delete, in the real editor: npm run test:voice.
// Makes its own throwaway recordings and project, and removes them.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR)
const until = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 150)) } return false }
const id = `voice-test-${process.pid}`, made = [`${id}-montage`, `${id}-loud`, `${id}-soft`]
// Talking: a tone that comes and goes like words, after 1.5 s of nothing, with a breath at 3 s.
const talk = (g) => `aevalsrc=${g}*sin(2*PI*300*t)*gt(t\\,1.5)*(0.6+0.4*sin(2*PI*4*t))*(1-between(t\\,2.85\\,3.15))+0.0005*sin(2*PI*120*t):s=48000:d=8`
fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true })
for (const [i, name] of made.entries()) {
  const rec = path.join(ROOT, 'recordings', name)
  fs.mkdirSync(rec, { recursive: true })
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30:duration=8`, ...(i ? ['-f', 'lavfi', '-i', talk(i === 1 ? 0.5 : 0.05), '-c:a', 'aac'] : []), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(rec, 'video.mp4')])
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'video.mp4', width: 640, height: 360, fps: 30, duration: 8, hasAudio: i > 0 }, events: [] }))
}
const FILE = path.join(ROOT, 'projects', `${id}.json`)
const edit = () => ({ trim: { start: 0, end: 8 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
fs.writeFileSync(FILE, JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: made.map((media, i) => ({ id: `c${i}`, media, edit: edit(), fit: 'blur', useTest: false })),
  edit: { overlays: [], sounds: [], music: [{ id: 'm1', sound: 'builtin/ding', start: 0, end: 12, volume: 0.3, fadeIn: 0.4, fadeOut: 0.6, offset: 0 }], boxes: [{ id: 'b1', kind: 'blur', start: 18, end: 20, x: 0.4, y: 0.4, w: 0.1, h: 0.1, shape: 'ellipse', amount: 12, feather: 0.1 }] },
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
  // Listens to whatever the page sends to the speakers through Web Audio.
  await page.addInitScript(() => { window.taps = []; const c = AudioNode.prototype.connect; AudioNode.prototype.connect = function (d, ...r) { if (d === this.context.destination) { const a = this.context.createAnalyser(); c.call(this, a); window.taps.push(a) } return c.call(this, d, ...r) } })
  await page.goto(`${url}?project=${encodeURIComponent(id)}`); await page.locator('.stage-wrap').waitFor(); await page.waitForTimeout(1500)
  const shot = (n) => process.env.SHOTS && page.screenshot({ path: path.join(process.env.SHOTS, `${n}.png`) })
  const toast = async (re) => { const l = page.getByText(re).first(); await l.waitFor(); return l.innerText() }

  // Delete a range (I, O, Delete) in the montage: the blur over the last clip moves up with it.
  const seek = async (n) => { await page.keyboard.press('Home'); for (let i = 0; i < n; i++) await page.keyboard.press('Shift+ArrowRight') }
  await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {})
  await seek(1); await page.keyboard.press('i'); await seek(3); await page.keyboard.press('o'); await page.keyboard.press('Delete')
  const took = parseFloat((await toast(/^Took out/)).match(/[\d.]+/)[0])
  await until(() => saved().revision > 1 && saved().edit.boxes[0].start < 18)
  ok('deleting a range moves the blur after it by as much', near(saved().edit.boxes[0].start, 18 - took, 0.08), `${took} s out, blur from 18 to ${saved().edit.boxes[0].start}`)
  await page.keyboard.press('Meta+z'); await until(() => saved().edit.boxes[0].start === 18)
  ok('one undo brings it all back', saved().edit.boxes[0].start === 18 && saved().clips.length === 3, `blur at ${saved().edit.boxes[0].start}, ${saved().clips.length} clips`)

  // Audio panel: the Voice row.
  const row = page.locator('.panel.audio .audio-row', { hasText: 'Voice' })
  if (!(await row.isVisible().catch(() => false))) await page.locator('button.tool-more[aria-label^="Audio"]').first().click()
  await row.waitFor(); await shot('voice-row')
  await row.getByRole('button', { name: 'Fade music' }).click(); await toast(/fades? out as you start talking/)
  await until(() => near(saved().edit.music[0].end, 11.1, 0.15))
  let m = saved().edit.music[0]
  ok('Fade music: it stops 1.6 s after the first word (at 9.5), fading for 2 s', near(m.end, 11.1, 0.1) && m.fadeOut === 2 && m.start === 0, `${m.start} to ${m.end}, fade ${m.fadeOut}`)
  await row.getByRole('button', { name: 'Even out' }).click(); const said = await toast(/^Evened out/)
  await until(() => saved().clips.some((c) => c.edit.videoSound.volume !== 1))
  const [, loud, soft] = saved().clips.map((c) => c.edit.videoSound.volume), db = 20 * Math.log10((loud * 0.5) / (soft * 0.05))
  ok('Even out: a voice 20 dB louder now plays as loud as the soft one', Math.abs(db) < 1, `${said}; volumes ${loud} and ${soft}, ${db.toFixed(1)} dB apart`)
  // Over 100% the preview has to be louder too, or the change is only heard after an export.
  await seek(18); await page.keyboard.press('ArrowRight'); await page.keyboard.press('Space')
  const loudest = async () => { let most = 0; for (let i = 0; i < 25; i++) { most = Math.max(most, await page.evaluate(() => Math.max(0, ...window.taps.map((a) => { const b = new Float32Array(2048); a.getFloatTimeDomainData(b); return Math.max(...b.map(Math.abs)) })))); await page.waitForTimeout(60) } return most }
  const top = await loudest(); await page.keyboard.press('Space')
  ok('the preview plays it that loud', soft > 1.5 && near(top, 0.05 * soft, 0.05 * soft * 0.25), `volume ${soft}: peaks at ${top.toFixed(3)}, ${(0.05 * soft).toFixed(3)} expected, 0.050 at 100%`)
  await page.keyboard.press('Meta+z'); await until(() => saved().clips.every((c) => c.edit.videoSound.volume === 1))
  ok('one undo puts the volumes back', saved().clips.every((c) => c.edit.videoSound.volume === 1), saved().clips.map((c) => c.edit.videoSound.volume).join(' '))

  // Audio transition, from a right-click on the clip.
  const clips = page.locator('.ptl-clip'); const n = await clips.count()
  await clips.nth(1).click({ button: 'right' }); await shot('menu')
  await page.getByRole('menuitem', { name: 'Audio transition' }).click(); const t = await toast(/^Its sound now starts/)
  await until(() => saved().clips[1].transition?.soundEarly > 0)
  const c = saved().clips[1], e = c.transition?.soundEarly
  ok('Audio transition: the quiet before the first word is gone and the picture comes in at the breath', near(c.edit.trim.start, 3, 0.08) && near(e, 1.55, 0.08), `${t} (${n} clips); picture from ${c.edit.trim.start}, sound ${e} early`)
  ok('the blur stayed on its footage', near(saved().edit.boxes[0].start, 18 - c.edit.trim.start, 0.05), `blur at ${saved().edit.boxes[0].start}`)
  // Every tool in a row, then undo all the way back and redo all the way forward.
  // Saved after each one, so what's on disk is what's on screen.
  const what = async () => { await page.waitForTimeout(400); await page.evaluate(() => window.__studioSave()); const d = saved(); return JSON.stringify([d.clips, d.edit]) }, states = [await what()], did = []
  const settled = async (name) => { let w; await until(async () => (w = await what()) !== states.at(-1), 8000); if (w !== states.at(-1)) { states.push(w); did.push(name) } }
  await row.getByRole('button', { name: 'Even out' }).click(); await settled('Even out')
  await row.getByRole('button', { name: 'Fade music' }).click(); await settled('Fade music')
  await clips.nth(2).click({ button: 'right' }); await page.getByRole('menuitem', { name: 'Audio transition' }).click(); await settled('Audio transition')
  await clips.nth(0).click({ button: 'right' }); await page.getByRole('menuitem', { name: 'Swap shot' }).click(); await page.locator('.swap-board').waitFor(); const shots = page.locator('.swap-shot:not(.on)')
  if (await shots.count()) { await shots.last().click(); await settled('Swap shot') } await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  const steps = states.length - 1, back = [], again = []
  for (let i = steps - 1; i >= 0; i--) { await page.keyboard.press('Meta+z'); back.push((await what()) === states[i]) }
  for (let i = 1; i <= steps; i++) { await page.keyboard.press('Meta+Shift+z'); again.push((await what()) === states[i]) }
  ok('every tool in a row: undo goes back one at a time to the start, redo comes back to the end', steps >= 3 && back.every(Boolean) && again.every(Boolean), `${did.join(', ')}: back ${back}, again ${again}`)
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { process.env.SHOTS && await page?.screenshot({ path: path.join(process.env.SHOTS, 'stuck.png') }).catch(() => {}); ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  for (const name of made) fs.rmSync(path.join(ROOT, 'recordings', name), { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(id)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
