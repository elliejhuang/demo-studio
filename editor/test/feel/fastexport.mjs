// The export's short cut gives the same video as drawing every frame: npm run test:fast. Exports one project both ways and compares every
// frame: the same moment of the recording (each frame carries its number as 10 black or white blocks) and the same picture.
// Its own throwaway files, removed after.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `fast-test-${process.pid}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const PRJ = path.join(ROOT, 'projects'), OUT = path.join(ROOT, 'outputs'), RECS = path.join(ROOT, 'recordings')
for (const d of [RECS, PRJ, OUT]) fs.mkdirSync(d, { recursive: true })
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(250) } return false }
const W = 1280, H = 720, SZ = (W * H * 3) / 2, tags = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
// A moving picture with soft and hard edges, and its frame number across the top.
function recording(name, fps, seconds) {
  const dir = path.join(RECS, name), n = Math.round(fps * seconds); fs.mkdirSync(dir, { recursive: true })
  const blocks = Array.from({ length: 10 }, (_, b) => `drawbox=x=${b * 128}:y=0:w=128:h=96:t=fill:c=white:enable='gt(mod(floor(n/${2 ** b})\\,2)\\,0)'`).join(',')
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=${fps}:d=${seconds + 1}`, '-frames:v', String(n), '-vf', `drawbox=x=0:y=0:w=1280:h=96:t=fill:c=black,${blocks},scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709`, '-c:v', 'libx264', '-crf', '12', '-g', '50', ...tags, path.join(dir, 'recording.mp4')])
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'import', title: 'Test' }, video: { file: 'recording.mp4', width: W, height: H, fps, duration: n / fps, codec: 'h264', cursorInVideo: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
}
const edit = (start, end, more = {}) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 }, ...more })
const A = `${NAME}-a`, B = `${NAME}-b`, EXTRA = `${NAME}-drawn`
const project = JSON.stringify({
  version: 3, status: 'draft', revision: 1, updatedAt: new Date().toISOString(),
  clips: [
    { id: 'c1', media: A, edit: edit(0, 7, { cuts: [{ id: 'k', start: 2.013, end: 3.21 }], speeds: [{ id: 's', start: 4, end: 6, rate: 2 }] }), fit: 'blur', useTest: false }, // a cut, then twice as fast
    { id: 'c2', media: B, edit: edit(1.007, 5.5, { zooms: [{ id: 'z', t: 4, hold: 0.5, easeIn: 0.4, easeOut: 0.4, x: 0.3, y: 0.4, level: 1.6 }] }), fit: 'blur', useTest: false }, // another frame rate, and a zoom
    { id: 'c3', media: A, edit: edit(6, 9), fit: 'blur', useTest: false, transition: { kind: 'dissolve', duration: 0.5 } },
  ],
  edit: { overlays: [{ id: 't', preset: 'plain', text: 'Hello', x: 0.5, y: 0.6, align: 'center', size: 6, color: '#ffffff', start: 1, end: 1.7, fadeIn: 0.2, fadeOut: 0.2 }], sounds: [], music: [], boxes: [{ id: 'b', kind: 'blur', start: 5.4, end: 5.9, x: 0.4, y: 0.4, w: 0.2, h: 0.3 }] },
  look: { kind: 'solid', colorA: '#777777', colorB: '#777777', angle: 0, solid: '#777777', image: null, blur: 0, ratio: 'auto', padding: 0, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } },
  fades: { in: 0.4, out: 0.4 }, comments: [], markers: [],
  layers: [ // footage over the video: filling it, and in a corner with the video moved over for it
    { id: 'l1', media: B, start: 2.5, end: 3, offset: 1, rate: 1, box: { x: 0, y: 0, w: 1, h: 1 }, fit: 'fill', radius: 0, shadow: 0, opacity: 1, sound: { on: false, volume: 1 }, track: 0 },
    { id: 'l2', media: A, start: 11.2, end: 12.2, offset: 2, rate: 1, box: { x: 0.55, y: 0.1, w: 0.4, h: 0.4 }, mainBox: { x: 0.05, y: 0.1, w: 0.45, h: 0.45 }, fit: 'fill', radius: 0, shadow: 0, opacity: 1, sound: { on: false, volume: 1 }, track: 0 },
  ],
})
const servers = []
let fail = 0
const say = (ok, what) => { if (!ok) fail = 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`) }
async function exported(name, env, from) {
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, 'localhost') })
  let port = from; while (!(await free(port))) port++
  servers.push(spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(port), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: 'ignore', env: { ...process.env, EXPORT_WORKERS: '2', ...env } }))
  const api = `http://localhost:${port}/api/export`; if (!(await until(async () => (await fetch(api)).ok, 90000))) throw new Error('Vite did not start')
  const t = Date.now(); let j
  await fetch(`${api}?name=${name}&width=${W}&fps=30`, { method: 'POST' })
  if (!(await until(async () => ((j = await (await fetch(api)).json()), j.state !== 'running'), 240000)) || j.state !== 'done') throw new Error(`export: ${JSON.stringify(j)}`)
  const got = execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', path.join(OUT, j.file), '-pix_fmt', 'yuv420p', '-f', 'rawvideo', '-'], { maxBuffer: 2 ** 31 - 1 })
  return { j, got, s: (Date.now() - t) / 1000 }
}
const number = (buf, k) => { let n = 0; for (let b = 0; b < 10; b++) if (buf[k * SZ + 48 * W + b * 128 + 64] > 125) n += 2 ** b; return n }
try {
  recording(A, 30, 10); recording(B, 24, 6)
  fs.writeFileSync(path.join(PRJ, `${NAME}.json`), project); fs.writeFileSync(path.join(PRJ, `${EXTRA}.json`), project)
  const [fast, drawn] = await Promise.all([exported(NAME, {}, 5441), exported(EXTRA, { EXPORT_DRAW_ALL: '1' }, 5471)])
  const n = drawn.got.length / SZ
  say(fast.got.length === drawn.got.length, `same length: ${fast.got.length / SZ} and ${n} frames`)
  say(fast.j.straight > n * 0.4 && !drawn.j.straight, `${fast.j.straight} of ${n} frames came straight from the recording`)
  const moved = [], off = []
  let sum = 0
  for (let k = 0; k < n; k++) {
    const a = number(fast.got, k), b = number(drawn.got, k); if (a !== b) moved.push(`${k}: ${a} not ${b}`)
    let d = 0, c = 0
    for (let i = k * SZ; i < (k + 1) * SZ; i += 37) { d += Math.abs(fast.got[i] - drawn.got[i]); c++ }
    d /= c; sum += d; if (d > 3) off.push(`${k}: ${d.toFixed(1)}`)
  }
  say(!moved.length, `every frame shows the same moment${moved.length ? `; ${moved.length} don't: ${moved.slice(0, 12).join(', ')}` : ''}`)
  say(!off.length, `every frame is the same picture (average difference ${(sum / n).toFixed(2)} of 255, limit 3 in any frame)${off.length ? `; not: ${off.slice(0, 12).join(', ')}` : ''}`)
  console.log(`      time: ${fast.s.toFixed(0)} s, drawing everything ${drawn.s.toFixed(0)} s (both at once, so only a rough guide)`)
} catch (e) { say(false, String(e.message).split('\n')[0]) } finally {
  for (const s of servers) s.kill()
  if (!process.env.KEEP) for (const d of [RECS, PRJ, OUT]) for (const f of fs.readdirSync(d)) if (f.startsWith(NAME)) fs.rmSync(path.join(d, f), { recursive: true, force: true })
}
process.exit(fail)
