// Export just the sound: npm run test:sound. Makes its own throwaway recordings, projects and files, and removes them.
import { spawn, execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { chromium } from 'playwright-core'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), OUT = path.join(ROOT, 'outputs')
const until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await new Promise((r) => setTimeout(r, 150)) } return false }
const made = [`sound-test-${process.pid}-loud`, `sound-test-${process.pid}-silent`]
fs.mkdirSync(path.join(ROOT, 'projects'), { recursive: true })
for (const name of made) {
  const rec = path.join(ROOT, 'recordings', name), quiet = name.endsWith('silent')
  fs.mkdirSync(rec, { recursive: true })
  // Eight seconds; beeps at a low level, so the loudness step has something to do.
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=0xbbccdd:size=640x360:rate=30:duration=8',
    ...(quiet ? [] : ['-f', 'lavfi', '-i', 'aevalsrc=0.04*sin(2*PI*440*t)*gt(mod(t\\,1)\\,0.4):s=48000:d=8', '-c:a', 'aac']), '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', path.join(rec, 'video.mp4')])
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'video.mp4', width: 640, height: 360, fps: 30, duration: 8, hasAudio: !quiet }, events: [] }))
  const edit = { trim: { start: 0, end: 8 }, splits: [], cuts: [{ id: 'x1', start: 3, end: 5 }], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }
  fs.writeFileSync(path.join(ROOT, 'projects', `${name}.json`), JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: name, edit, fit: 'blur', useTest: false }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, look: { kind: 'solid', colorA: '#dddddd', colorB: '#dddddd', angle: 0, solid: '#dddddd', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] }))
}
let vite, browser, bad = 0
const ok = (name, pass, got) => { console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}: ${got}`); if (!pass) bad++ }
const level = (f) => { const e = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-nostdin', '-i', f, '-af', 'ebur128=peak=true:framelog=quiet', '-f', 'null', '-'], { encoding: 'utf8' }).stderr; const s = e.slice(e.lastIndexOf('Summary:')); return [+s.match(/I:\s+(-?[\d.]+) LUFS/)?.[1], +s.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1]] }
const pcm = (f) => { const b = spawnSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', f, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 26 }).stdout; return new Int16Array(b.buffer, b.byteOffset, b.length >> 1) }
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, '127.0.0.1') })
  let port = 5440; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore' })
  const url = `http://localhost:${port}/`; if (!(await until(async () => (await fetch(`${url}api/projects`)).ok, 90000))) throw new Error('Vite did not start')
  browser = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } }); page.setDefaultTimeout(60000)
  await page.goto(`${url}?project=${encodeURIComponent(made[0])}`); await page.locator('.stage-wrap').waitFor(); await page.waitForTimeout(1500)
  await page.getByRole('button', { name: /^Export/ }).first().click(); await page.getByRole('button', { name: 'More', exact: true }).click()
  await page.getByRole('button', { name: 'Save sound as M4A' }).click()
  const f = path.join(OUT, `${made[0]}.m4a`)
  await until(async () => (await page.getByText(`Saved ${made[0]}.m4a`).count()) > 0, 60000)
  ok('the button makes a sound file and says so', fs.existsSync(f) && (await page.getByText(`Saved ${made[0]}.m4a`).count()) > 0, fs.existsSync(f) ? `${Math.round(fs.statSync(f).size / 1024)} KB` : 'no file')
  const streams = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name:format=duration', '-of', 'json', f]))
  ok('it is sound only', streams.streams.length === 1 && streams.streams[0].codec_name === 'aac', streams.streams.map((s) => s.codec_name).join(', '))
  ok('it is as long as the edit (8 s with 2 s cut)', Math.abs(streams.format.duration - 6) < 0.1, `${(+streams.format.duration).toFixed(2)} s`)
  const [I, peak] = level(f); ok('it is at -14 LUFS, peaks under -1', Math.abs(I + 14) <= 1 && peak <= -1, `${I} LUFS, ${peak} dBFS`)
  // Against the video's own sound.
  await fetch(`${url}api/export?name=${encodeURIComponent(made[0])}&width=640&fps=30`, { method: 'POST' })
  let j; await until(async () => { j = await (await fetch(`${url}api/export`)).json(); return j.state !== 'running' }, 90000)
  const a = pcm(f), b = pcm(path.join(OUT, j.file)); let diff = 0; for (let i = 0; i < Math.min(a.length, b.length); i++) diff = Math.max(diff, Math.abs(a[i] - b[i]))
  ok("it is the video's own sound", j.state === 'done' && a.length > 40000 && Math.abs(a.length - b.length) < 400 && diff < 300, `${a.length} and ${b.length} samples, furthest apart ${diff} of 32768`)
  const r = await fetch(`${url}api/export/sound?name=${encodeURIComponent(made[1])}`, { method: 'POST' }), e = await r.json()
  ok('a silent project says so, and leaves no file', r.status === 500 && e.error === 'This project has no sound.' && !fs.existsSync(path.join(OUT, `${made[1]}.m4a`)), e.error ?? JSON.stringify(e))
} catch (e) { ok('ran to the end', false, String(e.message).split('\n')[0]) } finally {
  await browser?.close(); vite?.kill()
  for (const name of made) {
    fs.rmSync(path.join(ROOT, 'recordings', name), { recursive: true, force: true })
    for (const dir of ['projects', 'outputs']) { const d = path.join(ROOT, dir); if (fs.existsSync(d)) for (const x of fs.readdirSync(d)) if (x.startsWith(name)) fs.rmSync(path.join(d, x), { recursive: true, force: true }) }
  }
}
process.exit(bad ? 1 : 0)
