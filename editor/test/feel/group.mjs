// Lengths on the selected block, selecting an area, moving and deleting it as one, sound fades, and Clear done:
// npm run test:group. Makes its own throwaway recording and project, and removes them. GROUP_SHOT=<file.png> keeps a picture.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `group-test-${process.pid}`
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
  let port = 5460; while (!(await free(port))) port++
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
  const drag = async (x0, y0, x1, y1, { keys = [], drop = true } = {}) => {
    for (const k of keys) await page.keyboard.down(k)
    await page.mouse.move(x0, y0); await page.mouse.down(); await page.mouse.move(x1, y1, { steps: 10 }); await page.waitForTimeout(60)
    if (drop) await page.mouse.up()
    for (const k of keys) await page.keyboard.up(k)
    await page.waitForTimeout(drop ? 450 : 0)
  }
  const none = async () => { await page.keyboard.press('Escape'); await page.waitForTimeout(150) }
  const undo = async () => { await page.keyboard.press('Meta+z'); await page.waitForTimeout(300) }
  const starts = (d) => ({ t1: d.edit.overlays.find((x) => x.id === 't1')?.start, t2: d.edit.overlays.find((x) => x.id === 't2')?.start, t3: d.edit.overlays.find((x) => x.id === 't3')?.start, s1: d.edit.sounds?.[0]?.t, m1: d.edit.music?.[0]?.start, b1: d.edit.boxes?.[0]?.start, a1: d.edit.audio?.[0]?.start, l1: d.layers?.[0]?.start, k1: d.markers?.[0]?.t })
  const lens = () => page.locator('.ptl-len').allInnerTexts()

  // ---- Lengths
  await open()
  ok('nothing selected, no lengths show', (await lens()).length === 0, `${(await lens()).length} shown`)
  const tile = page.locator('.ptl-clip')
  await tile.nth(0).click(); await page.waitForTimeout(500)
  ok('a clicked clip shows its length', (await lens()).join() === '6.00s', await lens())
  await tile.nth(2).click(); await page.waitForTimeout(500)
  ok('a narrow clip shows it too, where it can be read', (await lens()).join() === '0.50s', await lens())
  const tag = await page.locator('.ptl-len').boundingBox(), root = await page.locator('div.tl').boundingBox()
  const seen = await page.evaluate(([x, y]) => { const e = document.querySelector('.ptl-len'); const s = getComputedStyle(e); e.style.pointerEvents = 'auto'; const hit = document.elementFromPoint(x, y); e.style.pointerEvents = ''; return hit === e && +s.opacity > 0.9 }, [tag.x + tag.width / 2, tag.y + tag.height / 2])
  ok('and nothing covers it', seen && tag.x >= root.x && tag.x + tag.width <= root.x + root.width + 1, `${Math.round(tag.x)}, ${Math.round(tag.width)} wide`)
  const l1 = await bx(B.l1); await page.mouse.click(l1.x + l1.width / 2, l1.y + l1.height / 2); await page.waitForTimeout(500)
  ok('a clicked overlay shows its length', /2\.50s/.test(await pick(B.l1).innerText() + (await lens()).join()), `${await pick(B.l1).innerText()} ${await lens()}`)

  // ---- The box
  await open()
  const row = await page.locator('.tl-lane.text').boundingBox()
  const t1 = await bx(B.t1), t2 = await bx(B.t2), pps = (t2.x - t1.x) / 3
  const X = (t) => t1.x + (t - 2) * pps
  const ty = t1.y + t1.height / 2
  await drag(X(0.6), ty, X(7.5), ty + 4)
  let p = await picked()
  ok('a box across the titles picks every one it touches', p.includes(B.t1) && p.includes(B.t2) && !p.includes(B.t3), p)
  ok('and opens no pop-up', (await page.locator('.tl-pop').count()) === 0, `${await page.locator('.tl-pop').count()} open`)
  await page.keyboard.down('Shift'); const t3 = await bx(B.t3); await page.mouse.click(t3.x + t3.width / 2, ty); await page.keyboard.up('Shift'); await page.waitForTimeout(200)
  ok('Shift-click adds a title', (await picked()).includes(B.t3), await picked())
  await none()
  const all = await page.evaluate(() => { const r = [...document.querySelectorAll('[data-pick]')].map((e) => e.getBoundingClientRect()); return { top: Math.min(...r.map((x) => x.top)), bottom: Math.max(...r.map((x) => x.bottom)) } })
  const everything = () => drag(X(8.6), all.bottom - 2, X(1.2), all.top - 4)
  await everything()
  p = await picked()
  const want = [B.t1, B.t2, B.s1, B.m1, B.b1, B.a1, B.l1, B.k1, 'clip||c0#0', 'clip||c1#0'].sort()
  ok('a box over everything picks everything: titles, sound, music, audio, blur, overlay, marker, clips', want.every((k) => p.includes(k)) && !p.includes(B.t3), p.join(' '))
  if (process.env.GROUP_SHOT) await page.screenshot({ path: process.env.GROUP_SHOT })

  // ---- Moving them
  const was = starts(await saved())
  let b = await bx(B.t1)
  await drag(b.x + b.width / 2, b.y + b.height / 2, b.x + b.width / 2 + pps * 1.5, b.y + b.height / 2)
  let now = starts(await saved())
  const by = now.t1 - was.t1
  ok('dragging one moves them all by the same time', by > 1.3 && by < 1.7 && ['t2', 's1', 'm1', 'b1', 'a1', 'l1', 'k1'].every((k) => Math.abs(now[k] - was[k] - by) < 0.002) && now.t3 === was.t3, JSON.stringify(now))
  p = await picked(); ok('they are all still picked', want.every((k) => p.includes(k)), p.length)
  await undo(); now = starts(await saved())
  ok('one undo puts them all back', JSON.stringify(now) === JSON.stringify(was), JSON.stringify(now))
  await none(); await everything()
  b = await bx(B.t1)
  await drag(b.x + b.width / 2, b.y + b.height / 2, b.x + b.width / 2 + pps, b.y + b.height / 2, { drop: false })
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.waitForTimeout(300)
  now = starts(await saved())
  ok('Esc in the middle of the drag puts them back', JSON.stringify(now) === JSON.stringify(was), JSON.stringify(now))
  await none(); await everything()
  await page.keyboard.press('Shift+>'); await page.waitForTimeout(300)
  now = starts(await saved())
  ok('Shift+period moves them all 10 frames', ['t1', 't2', 's1', 'm1', 'b1', 'a1', 'l1', 'k1'].every((k) => Math.abs(now[k] - was[k] - 1 / 3) < 0.003), JSON.stringify(now))
  await undo()
  await none(); await everything()
  b = await bx(B.t2); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(400)
  ok('a click without a drag picks just that one', (await picked()).join() === B.t2, await picked())

  // ---- Right-click and Delete
  await none(); await drag(X(0.6), ty, X(7.5), ty + 4)
  b = await bx(B.t1); await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: 'right' }); await page.waitForTimeout(300)
  p = await picked(); ok('a right-click on one of them keeps them all picked', p.includes(B.t1) && p.includes(B.t2), p)
  await page.keyboard.press('Escape'); await none(); await everything()
  const d0 = await saved()
  await page.keyboard.press('Delete'); await page.waitForTimeout(500)
  let d = await saved()
  ok('Delete removes everything picked, and only that', d.clips.length === 2 && d.edit.overlays.map((x) => x.id).join() === 't3' && !d.edit.sounds?.length && !d.edit.music?.length && !d.edit.boxes?.length && !d.edit.audio?.length && !d.layers?.length && !d.markers?.length, `${d.clips.length} clips, titles ${d.edit.overlays.map((x) => x.id)}`)
  await undo(); d = await saved()
  ok('one undo brings it all back', JSON.stringify([d.clips.length, starts(d)]) === JSON.stringify([d0.clips.length, starts(d0)]), `${d.clips.length} clips, ${JSON.stringify(starts(d))}`)
  await none(); await drag(X(19.6), all.bottom - 2, X(0.05), all.top - 4)
  await page.keyboard.press('Delete'); await page.waitForTimeout(400); d = await saved()
  ok('with every clip picked, nothing is deleted (a video needs one)', d.clips.length === 4 && d.edit.overlays.length === 3 && d.layers.length === 1, `${d.clips.length} clips, ${d.edit.overlays.length} titles`)

  // ---- Fades on a clip's own sound
  await open()
  const a1 = await bx(B.a1); await page.mouse.move(a1.x + a1.width / 2, a1.y + a1.height - 6); await page.waitForTimeout(300)
  const dot = pick(B.a1).locator('.fade-dot.in'), dbox = await dot.boundingBox()
  ok('hovering a clip’s sound shows its fade dots', (await dot.evaluate((e) => +getComputedStyle(e).opacity)) > 0.9, `opacity ${await dot.evaluate((e) => getComputedStyle(e).opacity)}`)
  await drag(dbox.x + dbox.width / 2, dbox.y + dbox.height / 2, dbox.x + dbox.width / 2 + pps * 2, dbox.y + dbox.height / 2)
  d = await saved(); const fi = d.edit.audio[0].fadeIn
  ok('dragging the left dot right fades it in', fi > 1.6 && fi < 2.4 && d.edit.audio[0].start === 2, `${fi}s`)
  ok('its pop-up has Volume, Fade in and Fade out', /Volume[\s\S]*Fade in[\s\S]*Fade out/.test(await page.locator('.tl-pop').innerText()), (await page.locator('.tl-pop').innerText()).replace(/\s+/g, ' '))
  await page.reload(); await page.locator('.tl-block.caudio').waitFor(); await page.waitForTimeout(1200)
  ok('and it is still there after a reload', (await saved()).edit.audio[0].fadeIn === fi, `${(await saved()).edit.audio[0].fadeIn}s`)
  const rl = await page.locator('.tl-ruler').boundingBox(); await page.mouse.click(X(1.7), rl.y + rl.height / 2); await page.waitForTimeout(300)
  await page.evaluate(() => { window.__vols = [] }); await page.mouse.move(5, 5); await page.keyboard.press('Space'); await page.waitForTimeout(3500); await page.keyboard.press('Space')
  const vols = (await page.evaluate(() => window.__vols)).filter((v) => v[1] <= 0.801).map((v) => v[1])
  const low = vols.filter((v) => v > 0.02 && v < 0.6).length
  ok('playing it, the sound comes up bit by bit to its volume', low >= 4 && Math.abs(Math.max(...vols) - 0.8) < 0.02, `${low} steps on the way, up to ${Math.max(...vols).toFixed(2)}`)

  // ---- Clear done
  await open(); await page.locator('.g-three button', { hasText: 'Comments' }).click()
  const clear = page.getByRole('button', { name: 'Clear done (2)', exact: true })
  await clear.click(); await page.waitForTimeout(300)
  d = await saved()
  ok('Clear done removes the done comments and keeps the open one', d.comments.map((c) => c.id).join() === 'n3', d.comments.map((c) => c.id))
  ok('and then goes away', (await page.getByRole('button', { name: /Clear done/ }).count()) === 0, 'gone')
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click(); await page.waitForTimeout(300)
  d = await saved(); ok('Undo brings them back', d.comments.length === 3, `${d.comments.length} comments`)
  ok('no page errors', !errors.length, errors.join(' | ') || 'none')
  void row
} catch (e) { console.log('FAIL  the test stopped:', e.message); bad++ } finally {
  await browser?.close(); vite?.kill()
  fs.rmSync(REC, { recursive: true, force: true }); fs.rmSync(FILE, { force: true }); fs.rmSync(FILE.replace(/\.json$/, '.versions'), { recursive: true, force: true })
}
console.log(bad ? `${bad} failed` : 'all passed')
process.exit(bad ? 1 : 0)
