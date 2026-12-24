// No dark line between the recording and its background, at any window size or export size: npm run test:edge.
// A light recording on a light background, so any dark pixel is a gap where the black behind the video shows.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(150) } return false }
const SHAPES = [[1280, 720], [1512, 982], [1470, 956]], made = []
const ce = { trim: { start: 0, end: 4 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }
fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true })
for (const [w, h] of SHAPES) {
  const name = `edge-test-${process.pid}-${w}`, rec = path.join(ROOT, 'recordings', name); made.push([name, w, h])
  fs.mkdirSync(rec, { recursive: true })
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `color=0xbbccdd:size=${w}x${h}:rate=30:duration=4`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(rec, 'recording.mp4')])
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'recording.mp4', width: w, height: h, fps: 30, duration: 4, codec: 'h264', cursorInVideo: false }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
  fs.writeFileSync(path.join(ROOT, 'projects', `${name}.json`), JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: name, edit: ce, fit: 'blur', useTest: false }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, look: { kind: 'solid', colorA: '#dddddd', colorB: '#dddddd', angle: 0, solid: '#dddddd', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] }))
}
let vite, browser, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, '127.0.0.1') })
  let port = 5425; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  const reader = await browser.newPage()
  // The darkest pixel in the middle half of the picture's rows and columns (so the page around it can't count).
  const dark = async (page, box) => {
    const png = (await page.screenshot({ clip: box })).toString('base64')
    return reader.evaluate(async (b64) => { const i = new Image(); i.src = `data:image/png;base64,${b64}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); let low = 255, at = ''; const look = (X, Y, w, h) => { const d = x.getImageData(X, Y, w, h).data; for (let k = 0; k < d.length; k += 4) if (d[k + 1] < low) { low = d[k + 1]; at = `${X + ((k / 4) % w)},${Y + Math.floor(k / 4 / w)}` } }; look(Math.floor(i.width / 4), 4, 1, i.height - 8); look(4, Math.floor(i.height / 4), i.width - 8, 1); return [low, at] }, png)
  }
  for (const [name, w, h] of made) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 }); page.setDefaultTimeout(60000)
    await page.goto(`${url}?project=${encodeURIComponent(name)}`); await page.locator('.stage-wrap').waitFor()
    await until(() => page.evaluate(() => [...document.querySelectorAll('.stage video')].some((v) => v.readyState >= 2 && getComputedStyle(v).visibility === 'visible'))); await sleep(600)
    let worst = [255, '', 0], seam = [255, '', 0]
    for (let vw = 1100; vw <= 1500; vw += 23) { await page.setViewportSize({ width: vw, height: 900 - (vw % 7) * 9 }); await sleep(180); const b = await page.locator('.stage').first().boundingBox(); const [low, at] = await dark(page, b); if (low < worst[0]) worst = [low, at, vw]
      // The pictures along the clip on the timeline meet without a gap too.
      const f = await page.locator('.ptl-strip').first().boundingBox(), [sl, sa] = await dark(page, { x: f.x + 12, y: f.y + 8, width: Math.min(f.width, vw - f.x) - 24, height: f.height - 16 }); if (sl < seam[0]) seam = [sl, sa, vw] }
    ok(`${w}×${h}: no gap between the clip's pictures on the timeline`, seam[0] > 150, `darkest ${seam[0]} at ${seam[1]}, window ${seam[2]} wide`)
    ok(`${w}×${h}: no dark line in the editor at 18 window sizes`, worst[0] > 180, `darkest ${worst[0]} at ${worst[1]}, window ${worst[2]} wide`)
    if (process.env.EDGE_SHOT) { await page.setViewportSize({ width: worst[2] || 1100, height: 900 - ((worst[2] || 1100) % 7) * 9 }); await sleep(300); await page.screenshot({ path: `${process.env.EDGE_SHOT}-${w}.png` }) }
    await page.close()
    // The page the exporter photographs, at the widths it uses.
    const out = await browser.newPage({ viewport: { width: 1920, height: 400 }, deviceScaleFactor: 1 }), seen = []; out.setDefaultTimeout(60000)
    await out.goto(`${url}?export=${encodeURIComponent(name)}`); await out.waitForFunction('window.__studio'); await out.evaluate('window.__studio.ready'); await sleep(400)
    for (const width of [1280, 1600, 1920, 2560, 3840]) {
      await out.setViewportSize({ width, height: 400 }); await sleep(200); const b = await out.locator('.stage').first().boundingBox(); await out.setViewportSize({ width, height: Math.ceil(b.height) }); await sleep(400)
      seen.push([width, ...(await dark(out, { x: 0, y: 0, width, height: Math.floor(b.height) }))])
    }
    ok(`${w}×${h}: no dark line in an export at 5 sizes`, seen.every((x) => x[1] > 180), seen.map((x) => `${x[0]}: ${x[1]}`).join(', ')); await out.close()
  }
} catch (e) { ok('ran to the end', false, String(e.message).split('\n')[0]) } finally {
  await browser?.close(); vite?.kill()
  for (const [name] of made) { fs.rmSync(path.join(ROOT, 'recordings', name), { recursive: true, force: true }); for (const f of fs.readdirSync(path.join(ROOT, 'projects'))) if (f.startsWith(name)) fs.rmSync(path.join(ROOT, 'projects', f), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
