// From feedback: trimming a clip from the front "feels a little bit off because the background changes with it, zooms with
// it, so then it always looks like you're in the same place". Real drags of a clip's front edge, in a throwaway folder: only the
// edge moves; the ruler, the other clips, the text and the clip's own pictures stay where they are until you let go.
// Also the sidebar: last edited first, and Delete on the right when it asks. `npm run test:front`; FRONT_SHOT=<path> keeps pictures.
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { chromium } from 'playwright-core'

const EDITOR = path.resolve(import.meta.dirname, '../..')
const HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-studio-front-'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const until = async (fn, ms = 30000) => { const end = Date.now() + ms; while (Date.now() < end) { try { const v = await fn(); if (v) return v } catch { /* not yet */ } await sleep(150) } return null }
let bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }

const NAME = 'Front trim'
for (const d of ['recordings', 'projects', 'outputs', 'audio', 'models']) fs.mkdirSync(path.join(HOME, d), { recursive: true })
const rec = path.join(HOME, 'recordings', 'Film')
fs.mkdirSync(rec)
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=640x360:rate=30:duration=60', '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '15', '-pix_fmt', 'yuv420p', path.join(rec, 'recording.mp4')])
fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'recording.mp4', width: 640, height: 360, fps: 30, duration: 60, codec: 'h264', cursorInVideo: false }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
const ce = (start, end) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } })
const project = (updatedAt) => ({
  version: 3, status: 'draft', revision: 1, updatedAt,
  clips: [['c1', 5, 13], ['c2', 20, 32], ['c3', 40, 48]].map(([id, a, b]) => ({ id, media: 'Film', edit: ce(a, b), useTest: false })),
  edit: { overlays: [['early', 1, 4], ['late', 22, 26]].map(([id, start, end]) => ({ id, start, end, text: id, x: 0.5, y: 0.8, size: 3, weight: 'regular' })), sounds: [], music: [], boxes: [] },
  comments: [], markers: [], layers: [],
})
const save = (name, at) => fs.writeFileSync(path.join(HOME, 'projects', `${name}.json`), JSON.stringify(project(at)))
save('Old one', '2026-01-02T00:00:00Z'); save(NAME, '2026-03-01T00:00:00Z'); save('In between', '2026-02-01T00:00:00Z')

let vite, browser
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = 5465
  while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', env: { ...process.env, DEMO_STUDIO_HOME: HOME } })
  const url = `http://localhost:${port}/`
  if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: process.env.DEMO_STUDIO_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(url)
  await until(() => page.evaluate(() => document.querySelectorAll('.ptl-clip').length === 3))
  await until(() => page.evaluate(() => [...document.querySelectorAll('.ptl-clip .ptl-frame')].every((f) => f.style.backgroundImage)))
  await sleep(500)

  // ---- The sidebar ----
  const names = await page.evaluate(() => [...document.querySelectorAll('aside .pick-name')].map((e) => e.textContent))
  ok('last edited first', names.join() === `${NAME},In between,Old one`, names.join(', '))
  ok('the one last edited opens', new URL(page.url()).searchParams.get('project') === NAME, page.url())
  await page.locator('aside .pick', { hasText: 'Old one' }).click({ button: 'right' })
  await page.locator('.project-menu button.danger').click()
  const ask = await page.evaluate(() => { const r = document.querySelector('.confirm-row'), b = [...r.querySelectorAll('button')].map((x) => [x.textContent, x.getBoundingClientRect()]), li = r.closest('li').getBoundingClientRect(); return { order: b.map((x) => x[0]), gap: li.right - b.at(-1)[1].right } })
  ok('Delete is on the right, after Cancel', ask.order.join() === 'Cancel,Delete' && ask.gap <= 12, `${ask.order.join(', ')}; ${ask.gap.toFixed(0)}px from the row's right edge`)
  if (process.env.FRONT_SHOT) await page.screenshot({ path: `${process.env.FRONT_SHOT}-delete.png`, clip: { x: 0, y: 0, width: 300, height: 500 } })
  await page.locator('.confirm-row button', { hasText: 'Cancel' }).click()

  // ---- The front edge ----
  const look = () => page.evaluate(() => {
    const L = document.querySelector('.ptl-clips').getBoundingClientRect().left
    const at = (e) => { const r = e.getBoundingClientRect(); return [r.left - L, r.right - L] }
    const clip = (k) => at(document.querySelector(`.ptl-clip[data-key="${k}#0"]`))
    const mid = document.querySelector('.ptl-clip[data-key="c2#0"]')
    const [ml, mr] = at(mid)
    // The clip's own pictures, by where they are on screen: those that show in the clip as it is now.
    const pics = Object.fromEntries([...mid.querySelectorAll(':scope > .ptl-strip > .ptl-frame')].map((f) => [Math.round(at(f)[0]), at(f), f.style.backgroundImage]).filter(([, [l, r]]) => r > ml + 2 && l < mr - 2).map(([x, , u]) => [x, u]))
    const taken = document.querySelector('.ptl-taken')
    return {
      ruler: [...document.querySelectorAll('.tl-ruler .tl-label')].map((e) => `${e.textContent}@${Math.round(at(e)[0])}`).join(' '),
      c1: clip('c1'), c2: [ml, mr], c3: clip('c3'),
      text: [...document.querySelectorAll('.tl-block.text')].map((e) => at(e)[0]),
      pics, taken: taken ? at(taken) : null, said: document.querySelector('.ptl-trim-readout')?.textContent ?? null,
    }
  })
  const near = (a, b, by = 1.5) => Math.abs(a - b) <= by
  const box = async (k) => page.locator(`.ptl-clip[data-key="${k}#0"]`).boundingBox()
  const samePics = (a, b) => { const k = Object.keys(b.pics).filter((x) => [-1, 0, 1].some((d) => a.pics[+x + d])); return [k.length, k.filter((x) => [-1, 0, 1].some((d) => a.pics[+x + d] === b.pics[x])).length, Object.keys(b.pics).length] }
  const still = (a, b) => a.ruler === b.ruler && near(a.c1[0], b.c1[0]) && near(a.c1[1], b.c1[1]) && near(a.c2[1], b.c2[1]) && near(a.c3[0], b.c3[0]) && near(a.c3[1], b.c3[1]) && a.text.every((x, i) => near(x, b.text[i]))
  const drag = async (k, dx, name) => {
    const b = await box(k), x = b.x + 3, y = b.y + b.height / 2
    await page.mouse.click(b.x + b.width / 2, y); await page.mouse.move(b.x + b.width / 2, y - 200); await sleep(300)
    const before = await look()
    await page.mouse.move(x, y); await page.keyboard.down('Alt'); await page.mouse.down()
    const seen = []
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x + (dx * i) / 10, y); await sleep(60); seen.push(await look()) }
    if (process.env.FRONT_SHOT) await page.screenshot({ path: `${process.env.FRONT_SHOT}-${name}.png` })
    return { before, seen, end: seen.at(-1), drop: async () => { await page.mouse.up(); await page.keyboard.up('Alt'); await sleep(700); return look() } }
  }

  const a = await drag('c2', 150, 'shorter')
  ok('shorter: the edge follows the pointer', a.seen.every((s, i) => near(s.c2[0], a.before.c2[0] + 15 * (i + 1), 3)), `moved ${(a.end.c2[0] - a.before.c2[0]).toFixed(1)}px of 150`)
  ok('shorter: the ruler, the other clips and the text hold still at every step', a.seen.every((s) => still(a.before, s)), `clip before ${a.before.c1.map(Math.round)} -> ${a.end.c1.map(Math.round)}, its end ${a.before.c2[1].toFixed(0)} -> ${a.end.c2[1].toFixed(0)}, clip after ${a.before.c3[0].toFixed(0)} -> ${a.end.c3[0].toFixed(0)}`)
  const p1 = samePics(a.before, a.end)
  ok('shorter: the pictures in the clip hold still', p1[2] >= 2 && p1[1] === p1[2], `${p1[1]} of ${p1[2]} are the same picture in the same place`)
  ok('shorter: what is taken off stays in its place, faded', !!a.end.taken && near(a.end.taken[0], a.before.c2[0], 2) && near(a.end.taken[1], a.end.c2[0], 2), a.end.taken ? `${a.end.taken.map(Math.round)}; the clip was from ${Math.round(a.before.c2[0])}` : 'not there')
  ok('the change is said', /−\d/.test(a.end.said ?? ''), a.end.said)
  const a2 = await a.drop()
  ok('let go: the gap closes', near(a2.c2[0], a.before.c2[0], 2) && near(a2.c3[0], a.before.c3[0] - 150, 5) && !a2.taken, `clip back at ${a2.c2[0].toFixed(0)}, the one after moved ${(a2.c3[0] - a.before.c3[0]).toFixed(0)}px`)

  const b = await drag('c2', -100, 'longer')
  ok('longer: the edge follows, everything else holds still', near(b.end.c2[0], b.before.c2[0] - 100, 3) && b.seen.every((s) => still(b.before, s)), `edge moved ${(b.end.c2[0] - b.before.c2[0]).toFixed(1)}px of -100`)
  const p2 = samePics(b.before, b.end)
  ok('longer: the pictures hold still', p2[0] >= 2 && p2[0] === p2[1], `${p2[1]} of the ${p2[0]} that were there`)
  const b2 = await b.drop()
  ok('let go: the clips after make room', near(b2.c2[0], b.before.c2[0], 2) && near(b2.c3[0], b.before.c3[0] + 100, 5), `the one after moved ${(b2.c3[0] - b.before.c3[0]).toFixed(0)}px`)

  const c = await drag('c1', -80, 'first')
  ok('first clip, longer: it stays in view and the rest moves over', near(c.end.c1[0], c.before.c1[0], 2) && near(c.end.c1[1], c.before.c1[1] + 80, 4) && !/-|−/.test(c.end.ruler), `end moved ${(c.end.c1[1] - c.before.c1[1]).toFixed(0)}px`)
  await page.keyboard.press('Escape'); await page.mouse.up(); await page.keyboard.up('Alt'); await sleep(500)
  const c2 = await look()
  ok('Esc puts it back', still(c.before, c2), `end ${c.before.c1[1].toFixed(0)} -> ${c2.c1[1].toFixed(0)}`)
  ok('no errors', errors.length === 0, errors.join(' | ') || 'none')
} catch (e) {
  ok('ran to the end', false, String(e.message).split('\n')[0])
} finally {
  await browser?.close()
  vite?.kill()
  fs.rmSync(HOME, { recursive: true, force: true })
}
process.exit(bad ? 1 : 0)
