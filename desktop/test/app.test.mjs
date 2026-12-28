// Opens the real app on an empty folder and uses it: import, save, export, record, comments to Claude, quit. The recorder and
// Claude Code are stand-ins, so this needs no permissions and no account. Run `npm run bundle` first, then `npm test`.
// APP_PATH=<path to Demo Studio.app> tests a built app instead. Recording is only tested on Linux: macOS wants permission first.
// Set DEMO_STUDIO_CHROME where Chrome isn't in /Applications. On Linux: xvfb-run -a npm test
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { after, before, test } from 'node:test'
import { findOn, recordArgs, screenList, toolPath } from '../home.mjs'

const APP = path.resolve(import.meta.dirname, '..')
const require = createRequire(import.meta.url)
const { _electron } = createRequire(path.join(APP, '../editor/package.json'))('playwright-core')
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-studio-app-'))
const HOME = path.join(TMP, 'home')
const TOOLS = path.join(TMP, 'tools')
const BUILT = process.env.APP_PATH && path.resolve(APP, '..', process.env.APP_PATH)
const BIN = BUILT ? path.join(BUILT, 'Contents/Resources/studio/bin') : path.join(APP, 'build/studio/bin')
const RECORDER = path.join(BIN, 'demo-recorder')
const LINUX = process.platform === 'linux'
const until = async (what, fn, seconds = 30) => {
  const end = Date.now() + seconds * 1000
  for (;;) {
    const got = await fn()
    if (got) return got
    if (Date.now() > end) throw new Error(`Waited ${seconds} s for ${what}`)
    await new Promise((r) => setTimeout(r, 150))
  }
}
const script = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text, { mode: 0o755 })
}

let app
let page
let url
let keptRecorder
const open = async () => {
  app = await _electron.launch({
    executablePath: BUILT ? path.join(BUILT, 'Contents/MacOS/Demo Studio') : require('electron'),
    args: [...(LINUX ? ['--no-sandbox'] : []), ...(BUILT ? [] : [APP])],
    env: { ...process.env, PATH: `${TOOLS}:/usr/bin:/bin`, SHELL: '/bin/false', DEMO_STUDIO_HOME: HOME, DEMO_STUDIO_DATA: path.join(TMP, 'data'), DEMO_STUDIO_PORT: '47699' },
  })
  page = await app.firstWindow()
  await page.waitForLoadState('load')
  url = new URL(page.url()).origin
}
const menu = (top, label) =>
  app.evaluate(({ Menu }, [t, l]) => {
    const item = Menu.getApplicationMenu().items.find((i) => i.label === t).submenu.items.find((i) => i.label === l)
    if (!item.enabled) throw new Error(`${l} is off`)
    item.click()
  }, [top, label])
const specOf = (name) => JSON.parse(fs.readFileSync(path.join(HOME, 'projects', `${name}.json`), 'utf8'))

before(async () => {
  if (LINUX && fs.existsSync(RECORDER)) fs.renameSync(RECORDER, (keptRecorder = `${RECORDER}.kept`))
  // Claude Code: does what the skill says, through the same command.
  script(
    path.join(TOOLS, 'claude'),
    `#!/bin/sh
set -e
test -f .claude/skills/apply-comments/SKILL.md
node scripts/review.mjs show clip > /dev/null
d=$(node scripts/review.mjs draft clip)
node -e 'const fs=require("fs"),f=process.argv[1],s=JSON.parse(fs.readFileSync(f));for(const c of s.comments){c.resolved=true;c.reply="Done."}fs.writeFileSync(f,JSON.stringify(s))' "$d"
node scripts/review.mjs apply clip
`,
  )
  execFileSync(path.join(BIN, 'ffmpeg'), ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=2', '-f', 'lavfi', '-i', 'sine=d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', path.join(TMP, 'clip.mp4')])
  await open()
})
after(async () => {
  await app?.close().catch(() => {})
  if (LINUX) fs.rmSync(RECORDER, { force: true })
  if (keptRecorder) fs.renameSync(keptRecorder, RECORDER)
  fs.rmSync(TMP, { recursive: true, force: true })
})

test('the first screen points at the menu, not Terminal', async () => {
  await page.waitForSelector('[data-first-run]')
  const text = await page.locator('[data-first-run]').innerText()
  assert.match(text, /Record menu/)
  assert.doesNotMatch(text, /Terminal/)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
})

test('only the editor’s own page gets an answer', async () => {
  const ask = (headers) => new Promise((r) => http.get(`${url}/api/projects`, { headers }, (res) => r(res.resume().statusCode)))
  assert.equal(await ask({}), 200)
  assert.equal(await ask({ origin: 'https://example.com' }), 403)
  assert.equal(await ask({ host: 'example.com' }), 403)
  assert.equal(await ask({ 'sec-fetch-site': 'cross-site' }), 403)
  assert.equal((await fetch(`${url}/%2e%2e/server.mjs`)).status, 404)
})

test('a video can be imported and exported', async () => {
  await page.locator('input[type=file]').first().setInputFiles(path.join(TMP, 'clip.mp4'))
  await until('the import', () => fs.existsSync(path.join(HOME, 'recordings/clip/events.json')))
  await page.waitForFunction(() => !document.querySelector('[data-first-run]'))
  await page.evaluate(() => fetch('/api/export?name=clip&width=640&fps=30', { method: 'POST' }))
  const job = await until('the export', async () => {
    const j = await (await fetch(`${url}/api/export`)).json()
    return j.state !== 'running' && j
  }, 90)
  assert.equal(job.state, 'done', job.error)
  const file = fs.readdirSync(path.join(HOME, 'outputs')).find((f) => f.endsWith('.mp4'))
  const out = spawnSync(path.join(BIN, 'ffprobe'), ['-v', 'error', '-show_entries', 'stream=codec_type,width,nb_frames', '-of', 'csv=p=0', path.join(HOME, 'outputs', file)], { encoding: 'utf8' }).stdout
  assert.match(out, /video,640,6[01]/)
  assert.match(out, /audio/)
})

test('recording from the menu hides the window, stops, and shows the recording', { skip: !LINUX }, async () => {
  script(
    RECORDER,
    `#!/bin/sh
echo "$@" > "${TMP}/args"
read line
d="${HOME}/recordings/2026-01-01_00-00-00_test"
cp -R "${HOME}/recordings/clip" "$d"
`,
  )
  const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible())
  await menu('Record', 'Microphone')
  await menu('Record', 'Record Screen')
  await until('the recorder', () => fs.existsSync(path.join(TMP, 'args')))
  assert.match(fs.readFileSync(path.join(TMP, 'args'), 'utf8'), /^record --display \S+ --out .*recordings --mic\n$/)
  assert.equal(await visible(), false)
  await menu('Record', 'Stop Recording')
  await until('the window', visible)
  await until('the recording in the list', () => page.evaluate(() => fetch('/api/projects').then((r) => r.json()).then((l) => l.some((p) => p.name.startsWith('2026-01-01')))).catch(() => false))
})

test('a comment handed over is applied by Claude Code', async () => {
  await page.evaluate(async () => {
    const r = await fetch('/api/projects/clip').then((x) => x.json()).catch(() => null)
    const spec = r?.clips ? r : { version: 3, status: 'draft', revision: 1, clips: [{ id: 'c1', media: 'clip' }], edit: { overlays: [], sounds: [], music: null }, comments: [] }
    spec.comments = [{ id: 'k1', t: 1, x: 0.5, y: 0.5, text: 'Zoom in here', resolved: false, createdAt: new Date().toISOString() }]
    spec.status = 'changes_requested'
    await fetch('/api/projects/clip', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(spec) })
  })
  assert.equal(specOf('clip').status, 'changes_requested')
  await new Promise((r) => setTimeout(r, 4000))
  assert.equal(specOf('clip').status, 'changes_requested', 'nothing happens until it is switched on')
  await app.evaluate(({ dialog }) => (dialog.showMessageBox = async () => ({ response: 0 })))
  await menu('Claude', 'Apply Comments Automatically')
  await until('Claude', () => specOf('clip').status === 'in_review')
  assert.equal(specOf('clip').comments[0].reply, 'Done.')
})

test('quitting ends everything, and settings are kept', async () => {
  const running = app.process()
  await app.evaluate(({ app: a }) => a.quit()).catch(() => {})
  await until('the app to quit', () => running.exitCode !== null || running.signalCode !== null)
  await until('the server to stop', () => fetch(`${url}/api/projects`).then(() => false, () => true))
  await open()
  const on = await app.evaluate(({ Menu }) => Menu.getApplicationMenu().items.flatMap((i) => i.submenu.items).filter((i) => i.type === 'checkbox' && i.checked).map((i) => i.label))
  assert.deepEqual(on, [...(LINUX ? ['Microphone'] : []), 'Apply Comments Automatically'])
})

test('where tools are looked for', () => {
  assert.equal(toolPath('/a', '/x:/usr/bin', '/u').split(':').filter((p) => p === '/usr/bin').length, 1)
  assert.equal(findOn('/nowhere', 'sh'), null)
  assert.deepEqual(recordArgs('window:42:0', '', '/h', { sound: true }), ['record', '--window', '42', '--out', '/h/recordings', '--system-audio'])
})

test('screens: the main one first, each asked for by its own number', () => {
  const list = screenList([{ id: 7, label: '' }, { id: 3, label: 'Built-in Display' }], 3)
  assert.deepEqual(list.map((s) => s.name), ['Built-in Display', 'Screen 2'])
  assert.deepEqual(recordArgs(list[0].id, list[0].display_id, '/h', {}), ['record', '--display', '3', '--out', '/h/recordings'])
  assert.deepEqual(screenList([], 3), [])
})
