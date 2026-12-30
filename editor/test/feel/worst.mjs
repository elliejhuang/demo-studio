// The hardest things to fit: a very long project name, unbreakable words, other alphabets, emoji: npm run test:worst.
// OUT=<folder> also saves pictures.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(150) } return false }
const SHAPES = [[1280, 720]], made = []
const ce = { trim: { start: 0, end: 4 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }
fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true })
for (const [w, h] of SHAPES) {
  const name = `zz The quarterly onboarding walkthrough with every settings page, final FINAL v12 (approved by legal) ${process.pid}`, rec = path.join(ROOT, 'recordings', name); made.push([name, w, h])
  fs.mkdirSync(rec, { recursive: true })
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=0xbbccdd:size=${w}x${h}:rate=30:duration=4`, '-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(rec, 'recording.mp4')])
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'recording.mp4', width: w, height: h, fps: 30, duration: 4, codec: 'h264', cursorInVideo: false, hasAudio: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
  fs.writeFileSync(path.join(ROOT, 'projects', `${name}.json`), JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: name, edit: ce, fit: 'blur', useTest: false }], edit: { overlays: [{ id: 't1', start: 0, end: 4, text: 'Donaudampfschifffahrtsgesellschaftskapitänswitwenrentenauszahlungsstelle and a title that somebody pasted a whole paragraph into because nobody stopped them', x: 0.5, y: 0.4, size: 5, weight: 'regular', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0 }, ...['مرحبا بكم في الورشة اليوم', '今日は小さな木の椅子を塗ります。準備はいいですか', 'pneumonoultramicroscopicsilicovolcanoconiosispneumonoultramicroscopic', '👩‍👩‍👧‍👦🎨🪑 ok'].map((text, i) => ({ id: `cap${i}`, start: i, end: i + 0.98, text, x: 0.5, y: 0.87, size: 3.4, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0, caption: true, ...(i ? {} : { font: 'A Font Nobody Has Installed On This Mac Regular' }) }))], sounds: [], music: [], boxes: [] }, look: { kind: 'solid', colorA: '#dddddd', colorB: '#dddddd', angle: 0, solid: '#dddddd', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] }))
}
let vite, browser, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5425; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })

  const [name] = made[0]
  const words = ['Welcome', 'pneumonoultramicroscopicsilicovolcanoconiosispneumonoultramicroscopicsilico', 'to', 'مرحبا', 'بكم', '今日は小さな木の椅子を塗ります。', '👩‍👩‍👧‍👦', 'https://example.com/a/very/long/link/that/never/ends/and/ends/and/ends?with=query&and=more', 'end.', 'a', 'a', 'a'].map((text, i) => ({ t: i * 0.33, end: i * 0.33 + 0.3, text }))
  for (const [w, h] of [[1440, 900], [1024, 700]]) {
    const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 }); page.setDefaultTimeout(30000); const errs = []; page.on('pageerror', (e) => errs.push(e.message))
    await page.route('**/transcribe', (r) => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(r.request().method() === 'GET' ? { state: 'idle' } : { words, source: 'video' }) }))
    await page.goto(`${url}?project=${encodeURIComponent(name)}`); await page.locator('.stage-wrap').waitFor(); await sleep(1200)
    const spill = (q) => page.evaluate((q) => { const out = []; for (const root of document.querySelectorAll(q)) { const b = root.getBoundingClientRect(); for (const e of [root, ...root.querySelectorAll('*')]) { const r = e.getBoundingClientRect(); if (r.width && (r.right > b.right + 1 || r.left < b.left - 1)) out.push(`${e.tagName.toLowerCase()}.${String(e.className).slice(0, 24)} ${Math.round(r.left - b.left)}..${Math.round(r.right - b.right)}`) } if (root.scrollWidth > root.clientWidth + 1) out.push(`${q} scrolls sideways ${root.scrollWidth}>${root.clientWidth}`) } return out.slice(0, 5) }, q)
    const shot = (n) => process.env.OUT && page.screenshot({ path: `${process.env.OUT}/${n}-${w}.png` })
    const inside = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => /^(Export|Versions|Transcript|Comments)$/.test((b.getAttribute('aria-label') || b.innerText).trim())).map((b) => { const r = b.getBoundingClientRect(); return [(b.getAttribute('aria-label') || b.innerText).trim(), r.left >= 0 && r.right <= innerWidth && r.width > 0] }))
    ok(`${w} wide, a very long project name: the buttons stay on screen`, inside.length >= 4 && inside.every((x) => x[1]), inside.map((x) => x.join(' ')).join(', ')); await shot('open')
    await page.getByRole('button', { name: 'Transcript' }).first().click(); await sleep(1200); const words2 = await spill('[role=listbox]'); await shot('transcript')
    ok(`${w} wide, long words, Arabic, Japanese, emoji and a link stay inside the transcript`, !words2.length, words2.join('; ') || 'nothing sticks out')
    const back = page.locator('.g-dock .dock-close'); if (await back.count()) await back.click()
    const off = [], pops = []
    for (let i = 0; i < 4; i++) {
      await page.evaluate(() => document.activeElement?.blur()); await page.keyboard.press('Escape'); if (i) await page.keyboard.press('Shift+ArrowRight'); await sleep(300)
      off.push(...await page.evaluate(() => { const f = document.querySelector('.stage').getBoundingClientRect(); return [...document.querySelectorAll('.stage-wrap .ov')].filter((e) => getComputedStyle(e).visibility === 'visible').filter((e) => { const r = e.getBoundingClientRect(); return r.left < f.left || r.right > f.right }).map((e) => e.innerText.slice(0, 20)) }))
      await page.locator('.stage-wrap .ov').last().click({ force: true }); await sleep(400); pops.push(...await spill('.caption-pop')); await shot(`caption${i}`)
    }
    ok(`${w} wide, text too long for the picture wraps instead of running off it`, !off.length, off.length ? `runs off: ${off.join(', ')}` : 'all inside')
    ok(`${w} wide, nothing sticks out of the caption pop-up`, !pops.length, pops.join('; ') || 'nothing')
    // Text that fits is laid out exactly as it was before wrapping: same size as one unbroken line.
    const same = await page.evaluate(() => { const e = [...document.querySelectorAll('.stage-wrap .ov')].at(-1), a = e.getBoundingClientRect(), w = [a.width, a.height]; e.style.whiteSpace = 'pre'; e.style.maxWidth = 'none'; const b = e.getBoundingClientRect(); e.style.whiteSpace = e.style.maxWidth = ''; return [w, [b.width, b.height]] })
    ok(`${w} wide, text that fits is untouched`, same[0].join() === same[1].join(), same.map((x) => x.map((n) => n.toFixed(1)).join('×')).join(' and '))
    ok(`${w} wide, no errors`, !errs.length, errs.join('; ') || 'none'); await page.close()
  }
} catch (e) { ok('ran to the end', false, String(e.message).split('\n')[0]) } finally {
  await browser?.close(); vite?.kill()
  for (const [name] of made) { fs.rmSync(path.join(ROOT, 'recordings', name), { recursive: true, force: true }); for (const f of fs.readdirSync(path.join(ROOT, 'projects'))) if (f.startsWith(name)) fs.rmSync(path.join(ROOT, 'projects', f), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
