// A copied, pasted or frozen clip keeps its blurs, checked in the real editor: npm run test:copyblur.
// Makes its own throwaway recording and project, and removes them. SHOTS=<folder> keeps pictures.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `copyblur-test-${process.pid}`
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

  // "blur the close up faces": a copy of a clip, or a held frame of it, has to hide them too.
  const blur = (id, start, end, keys) => ({ id, kind: 'blur', start, end, x: keys ? keys[0][1] : 0.4, y: 0.4, w: 0.1, h: 0.1, shape: 'ellipse', amount: 15, ...(keys ? { keys: keys.map(([t, x]) => ({ t, x, y: 0.4, w: 0.1, h: 0.1 })) } : {}) })
  const load = async (boxes) => {
    await page?.close(); const d = doc(); d.edit.boxes = boxes; d.layers = []; fs.writeFileSync(FILE, JSON.stringify(d))
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(2).waitFor(); await page.waitForTimeout(900)
  }
  const saved = async () => { await page.waitForTimeout(300); await page.evaluate(() => window.__studioSave()); await sleep(200); return JSON.parse(fs.readFileSync(FILE, 'utf8')) }
  const spans = (d) => (d.edit.boxes ?? []).map((b) => [+b.start.toFixed(2), +b.end.toFixed(2)]).sort((a, b) => a[0] - b[0])
  const pick = async (i) => { const c = await tile(i).boundingBox(); await tile(i).click({ position: { x: c.width / 2, y: 40 } }); await page.waitForTimeout(200) }
  const same = (got, want) => JSON.stringify(got) === JSON.stringify(want)

  // clips play at 0 to 6, 6 to 12 and 12 to 20
  await step('duplicate keeps the blur', async () => {
    await load([blur('b1', 7, 10), blur('b2', 13, 14)]); await pick(1); await page.keyboard.press('Meta+d')
    const d = await saved(); ok('a duplicated clip has its blur, and later blurs stay with their clips', d.clips.length === 4 && same(spans(d), [[7, 10], [13, 16], [19, 20]]) && new Set(d.edit.boxes.map((b) => b.id)).size === 3, JSON.stringify(spans(d)))
    await page.keyboard.press('Meta+z'); const u = await saved(); ok('one undo takes the copy and its blur away', u.clips.length === 3 && same(spans(u), [[7, 10], [13, 14]]), `${u.clips.length} clips, ${JSON.stringify(spans(u))}`)
  })
  await step('paste keeps a moving blur', async () => {
    await load([blur('b1', 6, 12, [[6, 0.1], [12, 0.7]])]); await pick(1); await page.keyboard.press('Meta+c'); await page.keyboard.press('End'); await page.waitForTimeout(200); await page.keyboard.press('Meta+v')
    const d = await saved(), last = d.edit.boxes.find((b) => b.start > 12), k = last?.keys ?? []
    ok('a pasted clip has its moving blur, on the same path', d.clips.length === 4 && last && near(last.end - last.start, 6, 0.01) && near(k[0]?.x, 0.1, 0.001) && near(k.at(-1)?.x, 0.7, 0.001) && near(k.at(-1).t - k[0].t, 6, 0.01), JSON.stringify([spans(d), k.map((q) => [q.t, q.x])]))
  })
  await step('paste between two pieces of a clip', async () => {
    await load([blur('b1', 8, 11)]); await page.close(); const f = JSON.parse(fs.readFileSync(FILE, 'utf8')); f.clips[1].edit.cuts = [{ id: 'k', start: 14, end: 15 }]; fs.writeFileSync(FILE, JSON.stringify(f))
    page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message)); await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(3).waitFor(); await page.waitForTimeout(900)
    await pick(2); await page.keyboard.press('Meta+c'); const c = await tile(1).boundingBox(); await tile(1).click({ position: { x: c.width * 0.8, y: 40 } }); await page.waitForTimeout(200); await page.keyboard.press('Meta+v')
    const d = await saved(); ok('the copy and the piece it came from are both blurred', d.clips.length === 5 && same(spans(d), [[8, 11], [11, 14]]), `${d.clips.length} clips, ${JSON.stringify(spans(d))}`)
  })
  await step('freeze frame keeps the blur', async () => {
    await load([blur('b1', 7, 11), blur('b2', 13, 14)]); const c = await tile(1).boundingBox(); await tile(1).click({ position: { x: c.width / 2, y: 40 } }); await page.waitForTimeout(300)
    await page.keyboard.press('Alt+f'); await until(async () => (await page.locator('.ptl-clip').count()) === 5, 20000)
    const d = await saved(); ok('a freeze frame is blurred from start to end, by the same blur', d.clips.length === 5 && same(spans(d), [[7, 13], [15, 16]]), JSON.stringify(spans(d))); await page.waitForTimeout(500); await shot('freeze')
    const over = await page.locator('.mask.blur .mask-glass').evaluateAll((e) => e.filter((x) => x.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && x.getBoundingClientRect().width > 5).length); ok('the blur is drawn over the still', over === 1, `${over} showing at ${await clock()} s`)
    await page.keyboard.press('Meta+z'); const u = await saved(); ok('one undo takes the still out', u.clips.length === 3 && same(spans(u), [[7, 11], [13, 14]]), `${u.clips.length} clips, ${JSON.stringify(spans(u))}`)
  })
  await step('cut and paste, and pick every clip', async () => {
    await load([blur('b1', 7, 10)]); await pick(1); await page.keyboard.press('Meta+x'); const gone = await saved()
    await page.keyboard.press('End'); await page.waitForTimeout(200); await page.keyboard.press('Meta+v'); const back = await saved()
    ok('⌘X takes the clip and its blur out, ⌘V puts both back somewhere else', gone.clips.length === 2 && same(spans(gone), []) && back.clips.length === 3 && same(spans(back), [[15, 18]]) && back.clips[2].edit.trim.start === 12, JSON.stringify([gone.clips.length, spans(gone), back.clips.length, spans(back)]))
    await page.keyboard.press('Meta+a'); await page.waitForTimeout(200); const n = await page.locator('.ptl-clip.on, .ptl-clip.sel, .ptl-clip[aria-selected="true"], .ptl-clip.selected').count(), words = await page.evaluate(() => getSelection().toString().length)
    ok('⌘A picks every clip and highlights no text', n === 3 && words === 0, `${n} picked, ${words} letters highlighted`); await shot('all')
  })
  ok('no page errors', !errors.length, errors[0] ?? 'none')
} catch (e) { ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  for (const x of fs.readdirSync(path.dirname(REC))) if (x.startsWith(NAME)) fs.rmSync(path.join(path.dirname(REC), x), { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(NAME)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
