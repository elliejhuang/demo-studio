// An exported video has the same colours as the recording in it: npm run test:colour. Exports a colour chart that fills the frame and compares
// each patch with the original, with every frame drawn (footage taken straight from the recording is test:fast's job). Limit: 3 of 255 per patch (Chrome's JPEG and the encoder cost about 1). Its own throwaway files, removed after.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
const LIMIT = 3, GIF_LIMIT = 8
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `colour-test-${process.pid}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const REC = path.join(ROOT, 'recordings', NAME), PRJ = path.join(ROOT, 'projects', `${NAME}.json`), OUT = path.join(ROOT, 'outputs')
for (const d of [REC, path.dirname(PRJ), OUT]) fs.mkdirSync(d, { recursive: true })
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(300) } return false }
// 16 greys from black to white, then 16 colours a screen can show (8 strong, 8 softer), each 160 x 180, written as HD (BT.709, limited range) video like a real recording.
const RGB = [[230, 30, 30], [235, 140, 25], [225, 215, 40], [40, 180, 60], [30, 190, 200], [40, 80, 225], [140, 50, 215], [225, 50, 160], [215, 160, 135], [245, 205, 185], [110, 70, 50], [120, 130, 90], [170, 200, 180], [90, 110, 140], [200, 190, 230], [60, 45, 70]]
const yuv = ([r, g, b]) => { const y = 0.2126 * r + 0.7152 * g + 0.0722 * b; return [16 + (219 * y) / 255, 128 + (224 * (b - y)) / 1.8556 / 255, 128 + (224 * (r - y)) / 1.5748 / 255].map(Math.round) }
const YUV = [...Array.from({ length: 16 }, (_, i) => [16 + Math.round((219 * i) / 15), 128, 128]), ...RGB.map(yuv)]
// What the editor's page shows for a video colour: decoded as gamma 1.961, drawn as sRGB.
const screen = ([y, u, v]) => { const l = (y - 16) / 219, r = l + (1.5748 * (v - 128)) / 224, b = l + (1.8556 * (u - 128)) / 224, g = (l - 0.2126 * r - 0.0722 * b) / 0.7152; return [r, g, b].map((x) => { const L = Math.min(1, Math.max(0, x)) ** 1.961; return Math.round(255 * (L <= 0.0031308 ? 12.92 * L : 1.055 * L ** (1 / 2.4) - 0.055)) }) }
const W = 1280, H = 720, frame = Buffer.alloc((W * H * 3) / 2)
const patch = (x, y) => (y < H / 2 ? 0 : 16) + Math.floor(y % (H / 2) / (H / 4)) * 8 + Math.floor(x / (W / 8))
for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) frame[y * W + x] = YUV[patch(x, y)][0]
for (let y = 0; y < H / 2; y++) for (let x = 0; x < W / 2; x++) for (const c of [0, 1]) frame[W * H + c * ((W * H) / 4) + (y * W) / 2 + x] = YUV[patch(x * 2, y * 2)][c + 1]
const tags = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-r', '30', ...tags, '-i', '-', '-vf', 'loop=loop=29:size=1', '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', ...tags, path.join(REC, 'recording.mp4')], { input: frame })
fs.writeFileSync(path.join(REC, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'window', app: 'Test', title: 'Test' }, video: { file: 'recording.mp4', width: W, height: H, fps: 30, duration: 1, codec: 'h264', cursorInVideo: false }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
const ce = { trim: { start: 0, end: 1 }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 } }
fs.writeFileSync(PRJ, JSON.stringify({ version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(), clips: [{ id: 'c1', media: NAME, edit: ce, fit: 'blur', useTest: false }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, look: { kind: 'solid', colorA: '#777777', colorB: '#777777', angle: 0, solid: '#777777', image: null, blur: 0, ratio: 'auto', padding: 0, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } }, comments: [], markers: [], layers: [] }))
let vite, fail = 0
try {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, '127.0.0.1') })
  let port = 5435; while (!(await free(port))) port++
  vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', env: { ...process.env, EXPORT_WORKERS: '1', EXPORT_DRAW_ALL: '1' } })
  const api = `http://localhost:${port}/api/export`; if (!(await until(async () => (await fetch(api)).ok, 90000))) throw new Error('Vite did not start')
  for (const kind of ['mp4', 'gif']) {
    // A GIF is smaller, has 256 colours and is read as screen colours (RGB); its limit is the one the MP4 has plus what the palette costs.
    const gif = kind === 'gif', limit = gif ? GIF_LIMIT : LIMIT; let j
    await fetch(`${api}?name=${NAME}&width=${gif ? 960 : W}&fps=30${gif ? '&format=gif' : ''}`, { method: 'POST' })
    if (!(await until(async () => ((j = await (await fetch(api)).json()), j.state === 'done' || j.state === 'failed' || j.state === 'error'), 150000)) || j.state !== 'done') throw new Error(`export: ${JSON.stringify(j)}`)
    const file = path.join(OUT, j.file), [w, h] = execFileSync('ffprobe', ['-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', file]).toString().trim().split(',').map(Number)
    const got = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-ss', '0.5', '-i', file, '-frames:v', '1', '-pix_fmt', gif ? 'rgb24' : 'yuv420p', '-f', 'rawvideo', '-'], { maxBuffer: 1e8 })
    let worst = [0], sum = 0
    YUV.forEach((yuv, n) => {
      const cx = Math.round(((n % 8) + 0.5) * (w / 8)), cy = Math.round((Math.floor(n / 8) + 0.5) * (h / 4))
      const want = gif ? screen(yuv) : yuv, at = gif ? [0, 1, 2].map((c) => (cy * w + cx) * 3 + c) : [cy * w + cx, w * h + ((cy >> 1) * w) / 2 + (cx >> 1), w * h * 1.25 + ((cy >> 1) * w) / 2 + (cx >> 1)]
      const d = at.map((k, c) => got[k] - want[c]), m = Math.max(...d.map(Math.abs)); sum += m
      if (m > worst[0]) worst = [m, n < 16 ? `grey ${n}` : `colour ${n - 16}`, want, d]
    })
    const pass = worst[0] <= limit; if (!pass) fail = 1
    console.log(`${pass ? 'PASS' : 'FAIL'}  ${gif ? 'a GIF has the colours the editor shows' : "an MP4 has the recording's own colours"}: worst patch off by ${worst[0]} of 255 (limit ${limit}), average ${(sum / YUV.length).toFixed(1)}${worst[1] ? `; ${worst[1]}, wanted ${worst[2]}, off by ${worst[3]}` : ''}`)
  }
} catch (e) { console.log('FAIL ', String(e.message).split('\n')[0]); fail = 1 } finally {
  vite?.kill(); fs.rmSync(REC, { recursive: true, force: true }); for (const d of [path.dirname(PRJ), OUT]) for (const f of fs.readdirSync(d)) if (f.startsWith(NAME)) fs.rmSync(path.join(d, f), { recursive: true, force: true })
}
process.exit(fail)
