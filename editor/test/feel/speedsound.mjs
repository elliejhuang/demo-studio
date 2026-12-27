#!/usr/bin/env node
// Playing at 2× and 4× (L again) keeps every sound: music used to go silent above 1×.
// Run: npm run test:speedsound. Own Vite on a free port (never 5173).
// Fixtures are zz-speed-* recordings, a project and an audio file, deleted at the end.
//   At 1×, 2×, 4×, and 1× again after a pause: the music is heard at its own pitch, the clip's own
//   sound, its detached sound and a layer's sound all play, at that speed, in step with the
//   picture and without seeking over and over; the sound effect is heard at its moment.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const EDITOR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const ROOT = path.resolve(EDITOR, '..')
const REC = path.join(ROOT, 'recordings')
const PRJ = path.join(ROOT, 'projects')
const AUDIO = path.join(ROOT, 'audio')
const CHROME = process.env.FEEL_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const PREFIX = 'zz-speed-'
const NAME = `${PREFIX}main`
const TRACK = `${PREFIX}track.mp3`
// The music's pitch climbs, so what is heard says where in the track it is: 200 Hz + 8 Hz a second.
// It is 30 tracks end to end (a vlog has that many), each starting part way into the file.
const INTO = 5
const MUSIC = Array.from({ length: 30 }, (_, i) => { const at = i < 4 ? i * 10 : 40 + (i - 4) * 0.75; return { id: `m${i}`, sound: `library/${TRACK}`, start: at, end: i < 4 ? at + 10 : at + 0.75, volume: 0.5, fadeIn: 0, fadeOut: 0, offset: at + INTO } })
const LEN = 60
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const ff = (a) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...a], { stdio: ['ignore', 'ignore', 'pipe'] })

function cleanup() {
  for (const d of [REC, PRJ, AUDIO]) if (fs.existsSync(d)) for (const n of fs.readdirSync(d)) if (n.startsWith(PREFIX)) fs.rmSync(path.join(d, n), { recursive: true, force: true })
}
function setup() {
  cleanup()
  for (const d of [PRJ, AUDIO]) fs.mkdirSync(d, { recursive: true })
  for (const [k, hz] of [['clip', 440], ['detached', 550], ['layer', 660]]) {
    const media = PREFIX + k
    const dir = path.join(REC, media)
    fs.mkdirSync(dir, { recursive: true })
    ff(['-f', 'lavfi', '-i', `testsrc2=size=640x360:rate=30:duration=${LEN}`, '-f', 'lavfi', '-i', `sine=frequency=${hz}:sample_rate=48000:duration=${LEN}`, '-c:a', 'aac', '-ac', '2', '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-g', '15', '-movflags', '+faststart', path.join(dir, 'recording.mp4')])
    fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-12-27T00:00:00Z', recorder: 'import', source: { kind: 'import', title: media, file: `${media}.mp4`, clip: true }, video: { file: 'recording.mp4', width: 640, height: 360, fps: 30, duration: LEN, codec: 'h264', cursorInVideo: true, hasAudio: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: [] }))
  }
  ff(['-f', 'lavfi', '-i', `aevalsrc=0.25*sin(2*PI*(200*t+4*t*t)):d=${LEN + 10}`, path.join(AUDIO, TRACK)])
  fs.writeFileSync(path.join(PRJ, `${NAME}.json`), JSON.stringify({
    version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(),
    clips: [{ id: 'c1', media: `${PREFIX}clip`, edit: { trim: { start: 0, end: LEN }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }, fit: 'blur', useTest: false, cover: { enabled: false, height: 13, theme: 'light', label: 'x', url: 'example.com' } }],
    edit: { overlays: [], boxes: [], sounds: Array.from({ length: 29 }, (_, i) => ({ id: `s${i}`, t: 2 + i * 2, sound: 'builtin/ding', volume: 1 })), music: MUSIC, audio: [{ id: 'a1', media: `${PREFIX}detached`, start: 0, end: LEN, offset: 0, rate: 1, volume: 0.8 }] },
    zoom: { enabled: false, level: 1.8, easeIn: 0.6, hold: 1, easeOut: 0.7, easing: 'smooth', follow: false },
    look: { kind: 'gradient', colorA: '#7f7fd5', colorB: '#86a8e7', angle: 135, solid: '#1f1f28', image: null, blur: 0, ratio: 'auto', padding: 6, radius: 1.2, shadow: 0.5, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } },
    comments: [], markers: [],
    layers: [{ id: 'l1', media: `${PREFIX}layer`, start: 0, end: LEN, offset: 0, rate: 1, box: { x: 0.6, y: 0.6, w: 0.3, h: 0.3 }, fit: 'fill', radius: 0, shadow: 0, opacity: 1, sound: { on: true, volume: 0.7 } }],
  }))
}

const portFree = (p) => new Promise((res) => { const s = net.createServer(); s.once('error', () => res(false)); s.once('listening', () => s.close(() => res(true))); s.listen(p, '127.0.0.1') })
let vite = null
async function startVite() {
  let port = 5485
  while (!(await portFree(port))) port++
  vite = spawn('npx', ['vite', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', detached: true })
  const url = `http://localhost:${port}`
  for (let i = 0; i < 120; i++) { await sleep(250); try { if ((await fetch(`${url}/api/projects`)).ok) return url } catch { /* wait */ } }
  throw new Error('Vite did not start')
}

// Everything that reaches the speakers through Web Audio is also read by an analyser, and every
// media element that plays is remembered.
const SPY = () => {
  const s = (window.__s = { els: new Set(), an: null, made: 0 })
  const make = AudioContext.prototype.createMediaElementSource
  AudioContext.prototype.createMediaElementSource = function (e) { s.made++; return make.call(this, e) }
  const connect = AudioNode.prototype.connect
  AudioNode.prototype.connect = function (to, ...a) {
    if (to instanceof AudioDestinationNode) {
      if (!s.an) { s.an = to.context.createAnalyser(); s.an.fftSize = 16384; s.an.smoothingTimeConstant = 0 }
      connect.call(this, s.an)
    }
    return connect.call(this, to, ...a)
  }
  const play = HTMLMediaElement.prototype.play
  HTMLMediaElement.prototype.play = function () {
    if (!s.els.has(this)) { s.els.add(this); this.__seeks = 0; this.addEventListener('seeking', () => this.__seeks++) }
    return play.call(this)
  }
  s.read = () => {
    let music = -200, other = -200, hz0 = 0
    if (s.an) {
      const d = new Float32Array(s.an.frequencyBinCount); s.an.getFloatFrequencyData(d)
      const hz = s.an.context.sampleRate / s.an.fftSize
      d.forEach((v, i) => { const f = i * hz; if (f > 190 && f < 520) { if (v > music) { music = v; hz0 = f } } else if (f > 600) other = Math.max(other, v) })
    }
    const el = (k) => { const e = [...s.els].filter((e) => e.currentSrc.includes(`zz-speed-${k}`) && !e.paused)[0]; return e ? { t: e.currentTime, rate: e.playbackRate, vol: e.muted ? 0 : e.volume, seeks: e.__seeks } : null }
    return { now: performance.now(), music, other, hz: hz0, made: s.made, clip: el('clip'), detached: el('detached'), layer: el('layer') }
  }
}

const fails = []
const check = (ok, what) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`); if (!ok) fails.push(what) }
let browser
try {
  setup()
  const base = process.env.SPEED_URL || (await startVite())
  browser = await chromium.launch({ executablePath: CHROME, args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] })
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  await ctx.addInitScript(SPY)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => check(false, `page error: ${e.message}`))
  await page.goto(`${base}/?project=${encodeURIComponent(NAME)}`)
  await page.waitForSelector('.ptl', { timeout: 20000 })
  await sleep(1500)
  const measure = async (label, mul) => {
    await sleep(1500)
    const a = await page.evaluate(() => window.__s.read())
    const reads = [a]
    for (let i = 0; i < 20; i++) { await sleep(100); reads.push(await page.evaluate(() => window.__s.read())) }
    const b = reads.at(-1)
    const music = reads.map((x) => x.music).sort((x, y) => x - y)[10]
    const spot = reads.map((x) => (x.hz - 200) / 8 - INTO - (x.clip?.t ?? NaN)).sort((x, y) => x - y)[10]
    check(music > -45 && Math.abs(spot) < 0.6 * mul, `${label}: music heard, at its own pitch and place (${music.toFixed(0)} dB, ${spot.toFixed(2)} s from the picture)`)
    check(b.made - a.made <= 2, `${label}: music isn't restarted over and over (${b.made - a.made} players made)`)
    check(Math.max(...reads.map((x) => x.other)) > -60, `${label}: sound effect heard (${Math.max(...reads.map((x) => x.other)).toFixed(0)} dB)`)
    for (const k of ['clip', 'detached', 'layer']) {
      const p = a[k], q = b[k]
      if (!p || !q) { check(false, `${label}: ${k} sound is not playing`); continue }
      const speed = (q.t - p.t) / ((b.now - a.now) / 1000)
      const off = b.clip ? q.t - b.clip.t : NaN
      check(q.vol > 0 && Math.abs(speed / mul - 1) < 0.15 && Math.abs(off) < 0.2 * mul && q.seeks - p.seeks <= 1, `${label}: ${k} sound plays (volume ${q.vol.toFixed(2)}, speed ${speed.toFixed(2)}, ${off.toFixed(2)} s from the picture, ${q.seeks - p.seeks} seeks)`)
    }
  }
  await page.keyboard.press('l'); await measure('1×', 1)
  await page.keyboard.press('l'); await measure('2×', 2)
  await page.keyboard.press('l'); await measure('4×', 4)
  await page.keyboard.press('k'); await sleep(500)
  const still = await page.evaluate(() => window.__s.read())
  check(!still.clip && !still.detached && !still.layer && still.music < -80, `paused: silent (music ${still.music.toFixed(0)} dB)`)
  await page.keyboard.press('Space'); await measure('1× again', 1)
} finally {
  await browser?.close()
  if (vite && vite.exitCode === null) { try { process.kill(-vite.pid, 'SIGTERM') } catch { /* gone */ } }
  cleanup()
}
console.log(fails.length ? `\n${fails.length} failed` : '\nAll passed')
process.exit(fails.length ? 1 : 0)
