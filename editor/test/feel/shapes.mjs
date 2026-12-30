// The shapes a blur can have, checked in the real editor: npm run test:shapes.
// Makes its own throwaway recording and project, and removes them. SHOTS=<folder> keeps pictures.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `shapes-test-${process.pid}`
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
  let port = 5530; while (!(await free(port))) port++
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

  // "make diff shapes of blurs"
  const face = { id: 'b1', kind: 'blur', start: 1, end: 5, x: 0.4, y: 0.3, w: 0.2, h: 0.4444, shape: 'ellipse', amount: 15 }
  const load = async (boxes, width, height) => {
    await page?.close(); const d = doc(); d.edit.boxes = boxes; d.edit.overlays = []; d.layers = []; fs.writeFileSync(FILE, JSON.stringify(d))
    page = await browser.newPage({ viewport: { width: width ?? 1440, height: height ?? 900 } }); page.setDefaultTimeout(15000); page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(`${url}?project=${encodeURIComponent(NAME)}`); await tile(2).waitFor(); await page.waitForTimeout(900)
  }
  const saved = async () => { await page.waitForTimeout(300); await page.evaluate(() => window.__studioSave()); await sleep(200); return JSON.parse(fs.readFileSync(FILE, 'utf8')).edit.boxes[0] }
  const NAMES = ['Oval', 'Circle', 'Box', 'Pill', 'Heart', 'Star', 'Flower', 'Cloud']
  const btn = (n) => page.locator('.mask-pop .shape-chips button[aria-label="' + n + '"]')
  // How much of a spot in the picture's fractions is still sharp: the test picture's detail there, blurred or not.
  const detail = async (spots) => {
    const png = await page.screenshot()
    const box = await page.locator('.content').first().boundingBox()
    return page.evaluate(async ([b64, box, spots]) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode()
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0)
      return spots.map(([x, y]) => { const d = g.getImageData(Math.round(box.x + x * box.width) - 6, Math.round(box.y + y * box.height) - 6, 12, 12).data; let s = 0; for (let i = 0; i < d.length - 4; i += 4) if ((i / 4) % 12 < 11) s = Math.max(s, Math.abs(d[i] - d[i + 4]) + Math.abs(d[i + 1] - d[i + 5]) + Math.abs(d[i + 2] - d[i + 6])); return s })
    }, [png.toString('base64'), box, spots])
  }
  const same = (a, b) => ['x', 'y', 'w', 'h'].every((k) => near(a[k], b[k], 0.001))

  await step('pop-up', async () => {
    await load([face]); await page.locator('.tl-mask').first().click(); await page.locator('.mask-pop').waitFor()
    const got = await page.locator('.mask-pop .shape-chips button').evaluateAll((b) => b.map((x) => [x.getAttribute('aria-label'), x.getBoundingClientRect().top, x.getBoundingClientRect().width]))
    ok('eight shapes, all one size, in two rows of four', JSON.stringify(got.map((g) => g[0])) === JSON.stringify(NAMES) && new Set(got.map((g) => Math.round(g[1]))).size === 2 && new Set(got.map((g) => Math.round(g[2]))).size === 1 && got.every((g) => g[2] >= 26), got.map((g) => `${g[0]} ${Math.round(g[2])}px`).join(', '))
    ok('the oval is picked', (await btn('Oval').getAttribute('aria-pressed')) === 'true' && (await page.locator('.mask-pop [aria-pressed="true"]').count()) === 1, 'Oval')
    for (const n of ['Circle', 'Box', 'Pill', 'Heart', 'Star', 'Flower', 'Cloud']) {
      await btn(n).click(); await page.waitForTimeout(150)
      const b = await saved(), want = { Circle: 'ellipse', Box: 'rect' }[n] ?? n.toLowerCase()
      const css = await page.locator('.mask.blur .mask-glass').first().evaluate((e) => { const s = getComputedStyle(e); return { m: s.maskImage.slice(0, 24), id: (s.maskImage.match(/#([^"]+)"/) ?? [])[1], f: s.backdropFilter } })
      const drawn = css.id ? await page.evaluate((id) => { const m = document.getElementById(id); return !!m && m.querySelectorAll('path').length === 12 }, css.id) : want === 'ellipse' || want === 'rect'
      ok(`${n} is picked, saved and drawn`, b.shape === want && drawn && (await btn(n).getAttribute('aria-pressed')) === 'true' && css.f.startsWith('blur('), `${b.shape}, ${css.m}`)
      await shot(`shape-${n}`)
    }
    await btn('Oval').click(); const back = await saved()
    ok('back to Oval still covers the face', back.shape === 'ellipse' && near(back.x + back.w / 2, 0.5, 0.01) && back.w > 0.19 && back.h > 0.43, JSON.stringify(back))
  })
  await step('soft edge', async () => {
    await load([{ ...face, shape: 'rect' }]); await page.locator('.tl-mask').first().click()
    const field = page.locator('.mask-pop .pop-fields input').last(), glass = page.locator('.mask.blur .mask-glass').first(), box = page.locator('.mask.blur').first()
    const over = async () => (await glass.boundingBox()).width - (await box.boundingBox()).width
    const soft = await over(); await field.fill('0'); await field.press('Enter'); await page.waitForTimeout(200); const crisp = await over(), b = await saved(); await shot('crisp-box')
    ok('Soft edge at 0 stops at the box', soft > 5 && crisp < 0.5 && b.feather === 0, `${soft.toFixed(1)}px past the box → ${crisp.toFixed(1)}px, saved as ${b.feather}`)
  })
  await step('undo', async () => {
    await load([face]); await page.locator('.tl-mask').first().click(); await btn('Star').click(); const s = await saved()
    await page.keyboard.press('Meta+z'); const u = await saved()
    ok('one undo brings the oval back', s.shape === 'star' && s.w > 0.25 && u.shape === 'ellipse' && same(u, face), `${s.shape} ${s.w} → ${u.shape} ${u.w}`)
  })
  await step('cover', async () => {
    for (const shape of ['heart', 'star', 'flower', 'cloud', 'pill']) {
      await load([{ ...face, shape, x: 0.2, y: 0.05, w: 0.5, h: 0.9 }]); await page.locator('.ptl-ruler, .tl-ruler').first().click({ position: { x: 120, y: 8 } }).catch(() => {}); await page.waitForTimeout(500)
      await page.mouse.move(5, 5); await page.waitForTimeout(200)
      const vis = await page.locator('.mask.blur').first().evaluate((e) => getComputedStyle(e).visibility)
      await shot(`cover-${shape}`)
      const [mid] = await detail([[0.45, 0.5]])
      ok(`${shape}: the middle is blurred`, vis === 'visible' && mid < 40, `${vis}, sharpest edge ${mid}`)
    }
  })
  await step('small window', async () => {
    await load([face], 1024, 700); await page.locator('.tl-mask').first().click(); await page.locator('.mask-pop').waitFor()
    const r = await page.locator('.mask-pop .shape-chips').evaluate((e) => { const p = e.closest('.mask-pop').getBoundingClientRect(); return [...e.children].every((b) => { const x = b.getBoundingClientRect(); return x.right <= p.right && x.left >= p.left }) })
    ok('the shapes fit the pop-up in a small window', r, r)
  })
  await step('a new blur', async () => {
    await load([], 1900, 1050); await page.locator('[data-tool="blur"]').click(); await page.locator('.mask.on .mask-hit').waitFor(); await page.waitForTimeout(400)
    const [a, b] = [await page.locator('.mask.on .mask-hit').boundingBox(), await page.locator('.glass-panel').boundingBox()]
    const over = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
    ok('the settings open clear of a blur you just added', a.width > 20 && over === 0, `box ${Math.round(a.x)} to ${Math.round(a.x + a.width)}, panel ${Math.round(b.x)} to ${Math.round(b.x + b.width)}, ${Math.round(over)}px² shared`)
  })
  ok('no page errors', !errors.length, errors.join(' | ') || 'none')
} catch (e) { ok('ran to the end', false, String(e.message).split('\n').slice(0, 3).join(' | ')) } finally {
  await browser?.close(); vite?.kill()
  for (const x of fs.readdirSync(path.dirname(REC))) if (x.startsWith(NAME)) fs.rmSync(path.join(path.dirname(REC), x), { recursive: true, force: true })
  for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(NAME)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
}
process.exit(bad ? 1 : 0)
