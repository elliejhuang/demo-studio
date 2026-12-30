// The font picker in the text pop-up, in the real editor: npm run test:font. Makes its own throwaway recording and project, and removes them.
// FONT_SHOT=<file.png> also saves a picture of the pop-up.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `font-test-${process.pid}`
const REC = path.join(ROOT, 'recordings', NAME), PRJ = path.join(ROOT, 'projects', `${NAME}.json`), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const saved = () => JSON.parse(fs.readFileSync(PRJ, 'utf8')).edit.overlays[0], until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(150) } return false }
fs.mkdirSync(REC, { recursive: true }); fs.mkdirSync(path.dirname(PRJ), { recursive: true })
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0x88aacc:size=1280x720:rate=30:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(REC, 'recording.mp4')])
fs.writeFileSync(path.join(REC, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: 4, codec: 'h264', cursorInVideo: false }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
const ce = { trim: { start: 0, end: 4 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }
fs.writeFileSync(PRJ, JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: NAME, edit: ce, fit: 'blur', useTest: false }], edit: { overlays: [{ id: 't1', start: 0, end: 4, text: 'Opening title', x: 0.5, y: 0.5, size: 5, weight: 'regular', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0 }, ...['First line', 'Second line'].map((text, i) => ({ id: `cap${i}`, start: i * 2, end: i * 2 + 1.9, text, x: 0.5, y: 0.87, size: 3.4, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0, caption: true }))], sounds: [], music: [], boxes: [] }, look: { kind: 'solid', colorA: '#777777', colorB: '#777777', angle: 0, solid: '#777777', image: null, blur: 0, ratio: 'auto', padding: 0, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] }))
let vite, browser, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5385; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(60000)
  await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); const text = page.locator('.stage-wrap').getByText('Opening title').first(); await text.waitFor()
  await text.click(); const pick = page.getByLabel('Font', { exact: true }); await pick.waitFor()
  const face = () => text.evaluate((e) => getComputedStyle(e).fontFamily), before = await face()
  const wide = (f) => page.evaluate((f) => { const c = document.createElement('canvas').getContext('2d'), w = (x) => { c.font = `80px ${x}`; return c.measureText('Opening title, 1–3 pm').width }; return [w(`"${f}", monospace`), w('monospace'), w(`"${f}", serif`), w('serif')] }, f)
  const list = await pick.locator('option').evaluateAll((o) => o.map((x) => x.value).filter(Boolean)), missing = []
  for (const f of list) { const [a, b, c, d] = await wide(f); if (a === b && c === d) missing.push(f) }
  ok('every font offered is on this Mac', !missing.length, missing.length ? `missing ${missing}` : `${list.length} fonts`)
  ok('starts on the system font', (await pick.inputValue()) === '' && /^(system-ui|-apple-system|BlinkMacSystemFont)/.test(before), before)
  // Boldness: a stop for each weight the font really has, drawn and compared pixel by pixel for every font offered.
  const bold = page.locator('.text-pop').getByRole('slider', { name: 'Boldness', exact: true }), off = [], stops = []
  const faces = await page.evaluate((list) => list.map((f) => new Set([100, 200, 300, 400, 500, 600, 700, 800, 900].map((w) => { const c = document.createElement('canvas'); c.width = 900; c.height = 120; const x = c.getContext('2d'); x.font = `${w} 80px "${f}"`; x.fillText('Opening title, 1–3 pm', 4, 90); return c.toDataURL() })).size), list)
  for (const [i, f] of list.entries()) { await pick.selectOption(f); await until(async () => (await pick.inputValue()) === f); const n = +(await bold.getAttribute('max')) + 1; stops.push(`${f} ${n}`); if (n !== faces[i]) off.push(`${f}: ${n} stops, ${faces[i]} weights`) }
  ok('Boldness has one stop for each weight a font has', !off.length, off.join('; ') || stops.join(', '))
  await pick.selectOption('Helvetica Neue'); await until(async () => (await pick.inputValue()) === 'Helvetica Neue')
  const heavy = () => text.evaluate((e) => getComputedStyle(e).fontWeight), names = []
  await bold.focus(); await page.keyboard.press('Home')
  for (let i = 0; i <= +(await bold.getAttribute('max')); i++) { names.push(`${await bold.getAttribute('aria-valuetext')} ${await heavy()}`); await page.keyboard.press('ArrowRight') }
  ok('sliding it makes the text on the video bolder, stop by stop', names.join() === 'Ultra light 100,Thin 200,Light 300,Regular 400,Medium 500,Bold 700', names.join(', '))
  await page.keyboard.press('ArrowLeft'); ok('it is saved', await until(() => saved().weight === 500), saved().weight)
  if (process.env.FONT_SHOT) await page.screenshot({ path: process.env.FONT_SHOT.replace('.png', '-bold.png') })
  await pick.selectOption('Helvetica')
  ok('the text on the video changes', await until(async () => /^"?Helvetica"?,/.test(await face())), await face())
  ok('it is saved', await until(() => saved().font === 'Helvetica'), JSON.stringify(saved().font))
  const [f, s, p] = await page.evaluate(() => { const q = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, r: r.right - (e.matches('.numbox') ? parseFloat(getComputedStyle(e.querySelector('input')).paddingRight) + parseFloat(getComputedStyle(e).paddingRight) : 0), t: r.top, h: r.height } }, pop = document.querySelector('.text-pop'); return [q(pop.querySelector('.text-font select')), q([...pop.querySelectorAll('.pop-trio input')].at(-1).parentElement), q(pop)] })
  ok('it lines up with Spacing on the right, inside the pop-up', Math.abs(f.r - s.r) <= 1 && Math.abs(f.h - s.h) <= 1 && f.l >= p.l && f.r <= p.r, `right ${f.r.toFixed(0)} and ${s.r.toFixed(0)}, height ${f.h.toFixed(0)} and ${s.h.toFixed(0)}, ${(p.r - f.r).toFixed(0)} px from the edge`)
  if (process.env.FONT_SHOT) await page.screenshot({ path: process.env.FONT_SHOT })
  await pick.selectOption(''); ok('System font puts it back and leaves nothing in the file', (await until(() => !('font' in saved()))) && (await face()) === before, JSON.stringify(saved().font ?? null))
  // Typing a letter in the Font menu picks a font. It must not also run the editor's shortcut (T adds a text, M a marker).
  const file = () => JSON.parse(fs.readFileSync(PRJ, 'utf8')), tally = () => [file().edit.overlays.length, (file().markers ?? []).length], n0 = tally()
  await pick.focus(); for (const k of ['t', 'm']) await pick.press(k); await sleep(5500) // past the autosave
  ok('letters typed in the Font menu stay there', tally().join() === n0.join(), `texts and markers ${n0} then ${tally()}`)
  // Captions: one menu sets the font of them all, and leaves other text alone.
  await page.keyboard.press('Escape'); await page.locator('.stage-wrap').getByText('First line').first().click(); const cp = page.locator('.caption-pop').getByLabel('Font', { exact: true }); await cp.waitFor()
  const title = saved().font; await cp.selectOption('Avenir Next')
  ok('a caption sets the font of every caption, and only captions', await until(() => { const o = file().edit.overlays; return o.filter((x) => x.caption).every((x) => x.font === 'Avenir Next') && o[0].font === title }), JSON.stringify(file().edit.overlays.map((x) => x.font ?? null)))
  const [cf, cpop] = await page.evaluate(() => ['.caption-pop .text-font', '.caption-pop'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { l: r.left, r: r.right, b: r.bottom, w: r.width } }))
  ok('it sits inside the caption pop-up', cf.l >= cpop.l && cf.r <= cpop.r && cf.b < cpop.b, `${cf.w.toFixed(0)} wide in ${cpop.w.toFixed(0)}`)
  if (process.env.FONT_SHOT) await page.screenshot({ path: process.env.FONT_SHOT.replace('.png', '-captions.png') })
  // In a short window the video and the whole pop-up are on screen together (it floats over the video), and nothing scrolls away.
  for (const [w, h] of [[1024, 700], [1024, 600]]) {
    await page.setViewportSize({ width: w, height: h }); await page.reload(); await text.waitFor(); await sleep(500); await text.click(); await pick.waitFor(); await pick.focus(); await sleep(400)
    const [t, q, k] = await page.evaluate(() => { const b = (e) => { const r = e.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)] }, e = document.querySelector('.text-pop'); return [b(document.querySelector('.stage-wrap')), b(e), b(e.querySelector('.text-font select'))] })
    ok(`in a ${w}×${h} window the video and the pop-up are both in view`, t[0] >= 0 && t[1] <= h && q[0] >= 0 && q[1] <= h && k[0] >= q[0] && k[1] <= q[1], `video ${t.join('–')}, pop-up ${q.join('–')}, Font ${k.join('–')}`)
  }
} catch (e) { ok('ran to the end', false, String(e.message).split('\n')[0]) } finally {
  await browser?.close(); vite?.kill(); fs.rmSync(REC, { recursive: true, force: true }); for (const f of fs.readdirSync(path.dirname(PRJ))) if (f.startsWith(NAME)) fs.rmSync(path.join(path.dirname(PRJ), f), { recursive: true, force: true })
}
process.exit(bad ? 1 : 0)
