// The editor with only the keyboard: npm run test:keys. Makes its own throwaway recording and project, and removes them.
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
  const name = `keys-test-${process.pid}-${w}`, rec = path.join(ROOT, 'recordings', name); made.push([name, w, h])
  fs.mkdirSync(rec, { recursive: true })
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=0xbbccdd:size=${w}x${h}:rate=30:duration=4`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(rec, 'recording.mp4')])
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'recording.mp4', width: w, height: h, fps: 30, duration: 4, codec: 'h264', cursorInVideo: false }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
  fs.writeFileSync(path.join(ROOT, 'projects', `${name}.json`), JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: name, edit: ce, fit: 'blur', useTest: false }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, look: { kind: 'solid', colorA: '#dddddd', colorB: '#dddddd', angle: 0, solid: '#dddddd', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] }))
}
let vite, browser, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5425; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  for (const [name, w, h] of made) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }); page.setDefaultTimeout(60000)
    await page.goto(`${url}?project=${encodeURIComponent(name)}`); await page.locator('.stage-wrap').waitFor()
    await until(() => page.evaluate(() => [...document.querySelectorAll('.stage video')].some((v) => v.readyState >= 2 && getComputedStyle(v).visibility === 'visible'))); await sleep(600)

    await page.setViewportSize({ width: 1440, height: 900 }); await sleep(400)
    const at = () => page.evaluate(() => { const e = document.activeElement; return (e?.getAttribute('aria-label') || e?.innerText || e?.tagName || '').trim().replace(/\s+/g, ' ').slice(0, 24) }), key = (k) => page.keyboard.press(k)
    const marked = () => page.evaluate(async () => { const e = document.activeElement, look = async () => { await new Promise((r) => setTimeout(r, 250)); const c = getComputedStyle(e); return [c.outlineStyle === 'none' ? '' : c.outlineWidth, c.backgroundColor, c.boxShadow].join() }, on = await look(); e.blur(); const off = await look(); e.focus(); return on !== off })
    for (const [n, q] of [['Text', '[data-tool="text"]']]) {
      await page.locator(q).focus(); await key('Tab'); await key('Shift+Tab'); await key('Enter'); await sleep(400)
      const seen = [], bare = []; for (let k = 0; k < 4; k++) { seen.push(await at()); if (!(await marked())) bare.push(seen.at(-1)); await key('ArrowDown') }
      ok(`${n}: Enter goes into its menu, and the arrows move through it`, new Set(seen).size === 4 && !seen.includes('BODY'), seen.join(' > '))
      ok(`${n}: you can see which item you're on`, !bare.length, bare.length ? `no mark on ${bare.join(', ')}` : 'every item marked')
      await key('Escape'); await sleep(300); ok(`${n}: Esc closes it and goes back to its button`, (await at()).startsWith(n) && !(await page.locator('[role=menu]').count()), await at())
    }
    await page.locator('[data-tool="pauses"]').focus(); await key('Enter'); await sleep(400)
    const inside = await page.evaluate(() => !!document.activeElement?.closest('.glass-panel')); await key('Tab'); const next = await marked(); await key('Escape'); await sleep(300)
    ok('Remove pauses: Enter goes into its settings, Tab moves on, and Esc goes back to its row', inside && next && (await at()).startsWith('Remove pauses') && !(await page.locator('.glass-panel').count()), `inside ${inside}, marked ${next}, then ${await at()}`)
    await page.locator('.help-btn').focus(); await key('Enter'); await sleep(500); const card = await at(); await key('Tab'); await key('Escape'); await sleep(500)
    ok('How it works: the same', card.startsWith('How it works') && (await at()) === 'How it works' && !(await page.locator('.help-pop').count()), `${card}, then ${await at()}`)
    // With no mouse at all: move the playhead a second, split there, add a title, save.
    await page.evaluate(() => document.activeElement?.blur()); await key('ArrowRight'); await key('Shift+ArrowRight'); await key('Meta+b'); await sleep(300); await key('t'); await sleep(400); await page.keyboard.type('Hello'); await key('Enter'); await key('Meta+s')
    const spec = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'projects', `${name}.json`), 'utf8'))
    ok('split, add a title and save without a mouse', await until(() => spec().clips.length === 2 && spec().edit.overlays[0]?.text === 'Hello'), `${spec().clips.length} clips, "${spec().edit.overlays[0]?.text}"`)
    // E picks what is at the playhead: the clip, then the title. Then it can be deleted. In a text box, E is just a letter.
    const told = () => page.locator('.toast').innerText().catch(() => '')
    await page.evaluate(() => document.activeElement?.blur()); await key('Escape'); await key('e'); await sleep(250); const one = await told(); await key('e'); await sleep(250); const two = await told()
    ok('E picks the clip here, then the title', one.startsWith('Clip (1 of 2') && two.startsWith('Text, “Hello” (2 of 2'), `${one} > ${two}`)
    await key('Delete'); await key('Meta+s'); ok('and Delete takes it out', await until(() => !spec().edit.overlays.length), `${spec().edit.overlays.length} titles`)
    await key('t'); await sleep(400); await page.keyboard.type('Seen'); await key('Enter'); await key('Meta+s'); ok('E still types an e', await until(() => spec().edit.overlays[0]?.text === 'Seen'), spec().edit.overlays[0]?.text)
    // Small window, transcript open: each menu is all on screen, and Esc closes the menu and nothing else.
    await page.keyboard.press('Escape'); await page.setViewportSize({ width: 1024, height: 600 }); await page.locator('.g-three button', { hasText: 'Transcript' }).click(); await sleep(500)
    for (const [n, q] of [['Text', '[data-tool="text"]']]) { // the transcript stands in for the right column here, so Clean up is behind it
      await page.locator(q).click(); await sleep(400)
      const b = await page.evaluate(() => { const r = document.querySelector('.glass-panel').getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, innerHeight - r.bottom].map(Math.round) })
      ok(`${n} at 1024x600: the whole menu is on screen`, Math.min(...b) >= 0, `room left ${b[0]}, top ${b[1]}, right ${b[2]}, bottom ${b[3]}`)
      await key('Escape'); await sleep(300); const left = await page.evaluate(() => [document.querySelectorAll('.glass-panel').length, document.querySelectorAll('.tr-words, .transcript').length])
      ok(`${n}: Esc closes the menu and leaves the transcript open`, !left[0] && left[1] > 0, `${left[0]} menus, transcript ${left[1] ? 'open' : 'closed'}`)
    }
    await page.close()
    // A slow video (every jump takes 0.4 s): the playhead still goes, and stays, where you sent it.
    const slow = await browser.newPage({ viewport: { width: 1440, height: 900 } }); slow.setDefaultTimeout(60000)
    await slow.addInitScript(() => {
      const M = HTMLMediaElement.prototype, d = Object.getOwnPropertyDescriptor(M, 'currentTime'), busy = new WeakMap()
      Object.defineProperty(M, 'currentTime', { ...d, set(v) { d.set.call(this, v); busy.set(this, performance.now() + 400); setTimeout(() => this.dispatchEvent(new Event('seeked')), 410) } })
      Object.defineProperty(M, 'seeking', { configurable: true, get() { return performance.now() < (busy.get(this) ?? 0) } })
      window.addEventListener('seeked', (e) => { if (e.isTrusted) e.stopImmediatePropagation() }, true)
    })
    const was = spec(); fs.writeFileSync(path.join(ROOT, 'projects', `${name}-slow.json`), JSON.stringify({ ...was, revision: 1, clips: [{ id: 'c1', media: name, edit: ce, fit: 'blur', useTest: false }], edit: { ...was.edit, overlays: [] } }))
    await slow.goto(`${url}?project=${encodeURIComponent(`${name}-slow`)}`); await slow.locator('.stage-wrap').waitFor()
    await until(() => slow.evaluate(() => [...document.querySelectorAll('.stage video')].some((v) => v.readyState >= 2 && getComputedStyle(v).visibility === 'visible'))); await sleep(1200)
    await slow.evaluate(() => document.activeElement?.blur()); await slow.keyboard.press('ArrowRight'); await slow.keyboard.press('Shift+ArrowRight'); await sleep(120); await slow.keyboard.press('Meta+b'); await sleep(1200); await slow.keyboard.press('Meta+s')
    const cutAt = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'projects', `${name}-slow.json`), 'utf8')).clips.map((c) => c.edit.trim.end)
    await until(() => cutAt().length === 2, 8000)
    ok('on a slow video, a split lands where the playhead was sent', cutAt().length === 2 && Math.abs(cutAt()[0] - 31 / 30) < 0.02, `clip ends ${cutAt().map((t) => t.toFixed(3)).join(', ')}`)
    await slow.close()
  }
} catch (e) { ok('ran to the end', false, String(e.message).split('\n')[0]) } finally {
  await browser?.close(); vite?.kill()
  for (const [name] of made) { fs.rmSync(path.join(ROOT, 'recordings', name), { recursive: true, force: true }); for (const f of fs.readdirSync(path.join(ROOT, 'projects'))) if (f.startsWith(name)) fs.rmSync(path.join(ROOT, 'projects', f), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
