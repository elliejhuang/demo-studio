#!/usr/bin/env node
// Demo Studio "edit a comment" test: a comment can be changed after it's posted, in the Comments panel and in its
// note on the video. Run: npm run test:comments. Own Vite on a free port (never 5173), or CM_URL. Its project and
// recording are zz-comments, deleted at the end. Nothing is saved to any other project.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const EDITOR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ROOT = path.resolve(EDITOR, '..')
const NAME = 'zz-comments'
const DIR = path.join(ROOT, 'recordings', NAME)
const FILE = path.join(ROOT, 'projects', `${NAME}.json`)
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const FIRST = 'make this part shorter'
const LONG = 'a much longer note about this shot that has to wrap over several lines in the panel and still leave the buttons where a hand can reach them'

function setup() {
  fs.mkdirSync(DIR, { recursive: true })
  fs.mkdirSync(path.dirname(FILE), { recursive: true })
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=12', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', path.join(DIR, 'recording.mp4')])
  const video = { file: 'recording.mp4', width: 1280, height: 720, fps: 30, duration: 12, codec: 'h264', cursorInVideo: true, hasAudio: false }
  fs.writeFileSync(path.join(DIR, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-12-27T00:00:00Z', recorder: 'import', source: { kind: 'import', title: NAME, file: `${NAME}.mp4`, clip: true }, video, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] }))
  const c = (id, t, text, more = {}) => ({ id, t, x: 0.4, y: 0.4, text, createdAt: '2026-12-27T00:00:00.000Z', resolved: false, ...more })
  const edit = { trim: { start: 0, end: 12 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }
  const cover = { enabled: false, height: 13, theme: 'light', label: NAME, url: 'example.com' }
  const base = {
    zoom: { enabled: false, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false },
    look: { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } },
  }
  fs.writeFileSync(FILE, JSON.stringify({ ...base, version: 3, status: 'draft', revision: 1, clips: [{ id: 'c1', media: NAME, edit, fit: 'blur', useTest: false, cover }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, comments: [c('one', 2, FIRST), c('two', 6, 'louder music'), c('three', 9, 'done one', { resolved: true, resolvedAt: '2026-12-27T00:00:00.000Z', reply: 'Cut it.' })], markers: [], layers: [] }))
}
const cleanup = () => { fs.rmSync(DIR, { recursive: true, force: true }); fs.rmSync(FILE, { force: true }); fs.rmSync(FILE.replace(/\.json$/, '.versions'), { recursive: true, force: true }) }
const free = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, 'localhost') })
let vite = null
async function base() {
  if (process.env.CM_URL) return process.env.CM_URL.replace(/\/$/, '')
  let port = 5495
  while (!(await free(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`http://localhost:${port}/api/projects`)).ok) return `http://localhost:${port}` } catch { /* wait */ } }
  throw new Error('Vite did not start')
}
const R = []
const ok = (name, pass, got = '') => { R.push(pass); console.log(`${pass ? 'PASS' : 'FAIL'}  ${R.length} ${name}${got === '' ? '' : ` [${got}]`}`) }
const saved = () => JSON.parse(fs.readFileSync(FILE, 'utf8')).comments
const savedText = async (id, want) => { for (let i = 0; i < 40; i++) { if (saved().find((c) => c.id === id)?.text === want) return true; await sleep(150) } return false }

let browser
const errors = []
try {
  setup()
  const URL_ = await base()
  browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio'] })
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } })

  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(URL_)
  await page.locator('li', { hasText: NAME }).first().locator('button.pick').click({ timeout: 30000 })
  if (errors.length) throw new Error(errors[0])
  await page.locator('.g-three button', { hasText: 'Comments' }).click({ timeout: 30000 })
  await page.waitForSelector('.comment-list li', { timeout: 30000 })
  const row = (n) => page.locator('.comment-list li').nth(n)
  const btn = (where, name) => where.getByRole('button', { name, exact: true })
  const box = page.locator('textarea.comment-edit')
  const clock = () => page.evaluate(() => document.querySelector('.ptl-clock')?.textContent.match(/\d+:\d+(\.\d)?/)?.[0])

  ok('every comment has an Edit button', (await page.locator('.comment-list').getByRole('button', { name: 'Edit', exact: true }).count()) === 3)
  await btn(row(0), 'Edit').click()
  ok('Edit opens a box with the words in it, ready to type at the end', (await box.inputValue()) === FIRST && (await box.evaluate((e) => e === document.activeElement && e.selectionStart === e.value.length)))
  const t0 = await clock()
  await page.keyboard.type(' by 1 s, c b z')
  await page.waitForTimeout(300)
  ok('typing in it runs no shortcuts (space, c, b, z)', (await box.inputValue()) === `${FIRST} by 1 s, c b z` && (await clock()) === t0 && !(await page.locator('.pins.placing').count()))
  await page.keyboard.press('Escape')
  await page.waitForTimeout(900)
  ok('Esc leaves the comment as it was', !(await box.count()) && (await row(0).locator('.comment-body p').first().innerText()) === FIRST && saved()[0].text === FIRST)

  await btn(row(0), 'Edit').click()
  await box.fill(LONG)
  await page.keyboard.press('Enter')
  ok('Enter saves it, to the file too', !(await box.count()) && (await savedText('one', LONG)))
  const one = saved().find((c) => c.id === 'one')
  ok('its time, pin and state stay', one.t === 2 && one.x === 0.4 && one.y === 0.4 && one.resolved === false && saved().length === 3)
  await page.keyboard.press('Meta+z')
  ok('⌘Z puts the old words back', await savedText('one', FIRST))

  await row(1).locator('.comment-body p').first().dblclick()
  await box.fill('   ')
  ok('an empty comment can’t be saved', await btn(row(1), 'Save').isDisabled())
  await box.fill('softer music\nand a second line')
  await btn(row(1), 'Save').click()
  ok('double-click also edits, Save works, and a line break stays', await savedText('two', 'softer music\nand a second line'))

  await row(0).locator('.comment-time').click()
  const note = page.locator('.pin-note')
  await note.waitFor({ timeout: 15000 })
  await btn(note, 'Edit').click()
  await box.fill('changed on the video')
  const fits = await page.evaluate(() => { const n = document.querySelector('.pin-note').getBoundingClientRect(); return n.left >= 0 && n.top >= 0 && n.right <= innerWidth && n.bottom <= innerHeight && [...document.querySelectorAll('.pin-note button, .pin-note textarea')].every((b) => { const r = b.getBoundingClientRect(); return r.left >= n.left - 0.5 && r.right <= n.right + 0.5 }) })
  if (process.env.CM_SHOTS) await page.screenshot({ path: path.join(process.env.CM_SHOTS, 'note.png') })
  await page.keyboard.press('Enter')
  ok('the note on the video edits the same way and fits the window', fits && (await savedText('one', 'changed on the video')) && (await row(0).innerText()).includes('changed on the video'))
  const plain = await page.evaluate(() => { const n = document.querySelector('.pin-note').getBoundingClientRect(); return [...document.querySelectorAll('.pin-note button')].every((b) => { const r = b.getBoundingClientRect(); return r.right <= n.right + 0.5 && r.height < 34 }) })
  ok('Mark done, Edit and Delete fit in the note', plain)

  await btn(row(2), 'Edit').click()
  if (process.env.CM_SHOTS) { await row(2).scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(process.env.CM_SHOTS, 'list.png') }) }
  await box.fill('done one, reworded')
  await page.keyboard.press('Enter')
  const three = (await savedText('three', 'done one, reworded')) && saved().find((c) => c.id === 'three')
  ok('a done comment stays done and keeps its reply', !!three && three.resolved === true && three.reply === 'Cut it.')

  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: new URL(URL_).origin })
  const send = page.getByRole('button', { name: 'Copy for Claude (2)', exact: true })
  await send.click()
  const said = page.locator('.comments .waiting')
  ok('Copy for Claude says it copied, and claims no agent is working', (await said.innerText()).startsWith('Copied') && !/working/i.test(await page.locator('.g-dock .comments').innerText()))
  const clip = await page.evaluate(() => navigator.clipboard.readText())
  ok('it copies the open comments with the project and their times', clip === `Comments on "${NAME}" in Demo Studio (2 open):\n1. 0:02.0 changed on the video\n2. 0:06.0 softer music / and a second line`, JSON.stringify(clip).slice(0, 160))
  if (process.env.CM_SHOTS) { await send.scrollIntoViewIfNeeded(); await page.screenshot({ path: path.join(process.env.CM_SHOTS, 'copied.png') }) }
  let st = ''
  for (let i = 0; i < 30 && st !== 'changes_requested'; i++) { await sleep(150); st = JSON.parse(fs.readFileSync(FILE, 'utf8')).status }
  ok('the video is marked Changes requested', st === 'changes_requested', st)
  await btn(row(0), 'Edit').click()
  await box.fill('changed again')
  await page.keyboard.press('Enter')
  ok('a changed comment takes the Copied note away, and the button stays', !(await said.count()) && (await send.isVisible()))
  await page.evaluate(() => { Object.defineProperty(navigator.clipboard, 'writeText', { value: () => Promise.reject(new Error('no')), configurable: true }) })
  await send.click()
  ok('when copying is blocked, the text is there to copy by hand', (await said.locator('textarea').inputValue()).includes('changed again'))

  await page.locator('[data-tool="text"]').click()
  await page.locator('.text-menu [role="menuitem"]', { hasText: 'Vlog caption' }).click()
  let cap
  for (let i = 0; i < 30 && !cap; i++) { await sleep(150); cap = JSON.parse(fs.readFileSync(FILE, 'utf8')).edit.overlays[0] }
  ok('Vlog caption adds plain white Helvetica Neue in the middle', !!cap && cap.font === 'Helvetica Neue' && cap.weight === 'regular' && cap.preset === 'plain' && cap.x === 0.5 && cap.shadow === false, JSON.stringify(cap)?.slice(0, 200))
  ok('no errors on the page', !errors.length, errors[0] ?? '')
} catch (e) { if (process.env.CM_SHOTS) await browser?.contexts()[0]?.pages()[0]?.screenshot({ path: path.join(process.env.CM_SHOTS, 'stuck.png') }).catch(() => {}); ok('the test ran to the end', false, [e.message.split('\n')[0], ...errors].join(' | ')) } finally {
  await browser?.close()
  if (vite) try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ }
  cleanup()
}
console.log(`\n${R.filter(Boolean).length}/${R.length} passed`)
if (R.length < 19) console.log('some checks did not run')
process.exit(R.every(Boolean) ? 0 : 1)
