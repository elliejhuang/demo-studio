// Replacing the export's Chromes doesn't change the video: npm run test:long. Exports one project normally, then with a fresh Chrome every
// 25 pictures (and the project edited meanwhile), with one Chrome or three, with a Chrome killed, and with one frozen, and compares every frame. Also motion blur, a GIF,
// the thumbnail and Cancel. Its own throwaway files, removed after. The checks run a few at a time
// (LONG_JOBS, by default up to 3, fewer on a busy machine; each export uses 2 Chromes). LONG_ONLY=kill,cancel runs some of them.
import { spawn, execFileSync } from 'node:child_process'
import fs from 'node:fs'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
const EDITOR = path.resolve(import.meta.dirname, '../..'), ROOT = path.dirname(EDITOR), NAME = `long-test-${process.pid}`, sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const PRJ = path.join(ROOT, 'projects'), OUT = path.join(ROOT, 'outputs'), RECS = path.join(ROOT, 'recordings')
for (const d of [RECS, PRJ, OUT]) fs.mkdirSync(d, { recursive: true })
const until = async (f, ms, every = 100) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true } catch { /* not yet */ } await sleep(every) } return false }
const only = process.env.LONG_ONLY?.split(',')
let fail = 0
const say = (ok, what) => { if (!ok) fail = 1; console.log(`${ok ? 'PASS' : 'FAIL'}  ${what}`) }

const W = 1280, H = 720, A = `${NAME}-a`, B = `${NAME}-b`, tags = ['-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
function recording(name, fps, seconds) {
  const dir = path.join(RECS, name); fs.mkdirSync(dir, { recursive: true })
  execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-y', '-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=${fps}:d=${seconds}`, '-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709', '-c:v', 'libx264', '-crf', '14', '-g', '50', ...tags, path.join(dir, 'recording.mp4')])
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify({ version: 1, createdAt: '2026-01-01T00:00:00Z', recorder: 'window', source: { kind: 'import', title: 'Test' }, video: { file: 'recording.mp4', width: W, height: H, fps, duration: seconds, codec: 'h264', cursorInVideo: true }, stats: { clicks: 0, cursorSamples: 0, clickSource: 'test', droppedFrames: 0 }, events: [], keys: [] }))
}
const edit = (start, end, more = {}) => ({ trim: { start, end }, splits: [], cuts: [], speeds: [], zooms: [], clickSound: { on: false, sound: 'builtin/click', volume: 0.6 }, videoSound: { on: true, volume: 1 }, ...more })
const layer = (id, x, y) => ({ id, media: B, start: 6.2, end: 7.4, offset: 0.5, rate: 1, box: { x, y, w: 0.3, h: 0.3 }, fit: 'fit', radius: 2, shadow: 0.4, opacity: 1, sound: { on: false, volume: 1 } })
// Layers turn the footage short cut off, so they are left out where that is what's checked. A blur box is on when the zoom starts, and the zoomed clip has a browser header.
const project = (text, layers = true) => JSON.stringify({
  version: 3, status: 'draft', revision: 1, updatedAt: '2026-01-01T00:00:00Z',
  clips: [
    { id: 'c1', media: A, edit: edit(0, 4, { cuts: [{ id: 'k', start: 1.013, end: 2.01 }], speeds: [{ id: 's', start: 3, end: 4, rate: 2 }] }), fit: 'blur', useTest: false },
    { id: 'c2', media: B, edit: edit(1.007, 4.5, { zooms: [{ id: 'z', t: 3, hold: 0.5, easeIn: 0.6, easeOut: 0.6, x: 0.3, y: 0.4, level: 2 }] }), fit: 'blur', useTest: false, cover: { enabled: true, height: 6, theme: 'light', label: 'Test page', url: 'example.com/test' } },
    { id: 'c3', media: A, edit: edit(5, 7), fit: 'blur', useTest: false, transition: { kind: 'dissolve', duration: 0.5 } },
  ],
  edit: { overlays: [{ id: 't', preset: 'plain', text, x: 0.5, y: 0.6, align: 'center', size: 6, color: '#ffffff', start: 0.8, end: 2.8, fadeIn: 0.2, fadeOut: 0.2 }], sounds: [], music: [], boxes: [{ id: 'b', kind: 'blur', start: 3.3, end: 4.8, x: 0.4, y: 0.4, w: 0.2, h: 0.3 }] },
  look: { kind: 'solid', colorA: '#777777', colorB: '#777777', angle: 0, solid: '#777777', image: null, blur: 0, ratio: 'auto', padding: 0, radius: 0, shadow: 0, cursor: { smoothing: 'off', size: 1, hideIdle: false, press: false } },
  fades: { in: 0.4, out: 0.4 }, comments: [], markers: [], layers: !layers ? [] : [layer('l1', 0.05, 0.05), layer('l2', 0.35, 0.05), layer('l3', 0.65, 0.05), layer('l4', 0.05, 0.5), layer('l5', 0.65, 0.5)],
})

const servers = new Set()
// The Chromes a server opened itself: nothing else on this Mac is touched.
const chromesOf = (pid) => execFileSync('ps', ['-axo', 'pid=,ppid=,comm=']).toString().split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter((m) => m && Number(m[2]) === pid && m[3].includes('Google Chrome')).map((m) => Number(m[1]))
let port = 5501 + (process.pid % 50) * 20, made = 0
async function run(env, query, during = async () => {}, want = 'done', layers = true) {
  const name = `${NAME}-p${++made}`, file = path.join(PRJ, `${name}.json`)
  fs.writeFileSync(file, project('Hello', layers))
  const free = (p) => new Promise((r) => { const s = net.createServer(); s.once('error', () => r(false)); s.once('listening', () => s.close(() => r(true))); s.listen(p, '127.0.0.1') })
  let mine = port++
  while (!(await free(mine))) mine = port++
  const vite = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--port', String(mine), '--strictPort', '--bypass-lock'], { cwd: EDITOR, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, EXPORT_WORKERS: '2', EXPORT_PICTURES: '100000', EXPORT_NO_KEPT: '1', EXPORT_PIECE: '30', ...env } })
  servers.add(vite)
  let log = ''
  for (const s of [vite.stdout, vite.stderr]) s.on('data', (d) => (log += d))
  const api = `http://localhost:${mine}/api/export`
  if (!(await until(async () => (await fetch(api)).ok, 90000))) throw new Error('Vite did not start')
  const seen = new Set(), state = async () => { for (const p of chromesOf(vite.pid)) seen.add(p); return (await fetch(api)).json() }
  const t = Date.now()
  await fetch(`${api}?name=${name}&width=${W}&fps=30${query}`, { method: 'POST' })
  await during({ file, api, state, chromes: () => chromesOf(vite.pid), at: (n) => until(async () => (await state()).done >= n, 120000) })
  let j
  if (!(await until(async () => ((j = await state()), j.state !== 'running'), 240000)) || j.state !== want) throw new Error(`export: ${JSON.stringify(j)} ${log.split('\n').filter((l) => l.includes('[export]')).join(' ')}`)
  const s = (Date.now() - t) / 1000
  const left = !(await until(() => chromesOf(vite.pid).length === 0, 45000))
  vite.kill(); servers.delete(vite)
  const f = j.file && path.join(OUT, j.file), thumb = f?.replace(/\.\w+$/, '-thumbnail.png')
  return { j, s, left, chromes: seen.size, log, thumb: thumb && fs.existsSync(thumb) ? fs.readFileSync(thumb).toString('base64') : null,
    frames: f ? execFileSync('ffmpeg', ['-nostdin', '-v', 'error', '-i', f, '-map', '0:v', '-f', 'framemd5', '-'], { maxBuffer: 1e8 }).toString().split('\n').filter((l) => l && l[0] !== '#').map((l) => l.split(',').pop().trim()) : [] }
}
const same = (a, b, what) => {
  const off = a.frames.map((x, k) => (x === b.frames[k] ? -1 : k)).filter((k) => k >= 0)
  say(a.frames.length > 0 && a.frames.length === b.frames.length && a.frames.length === b.j.total && !off.length && a.thumb === b.thumb && !b.left,
    `${what}: ${b.frames.length} of ${a.frames.length} frames${off.length ? `, ${off.length} differ: ${off.slice(0, 10).join(', ')}` : ', all identical'}${a.thumb === b.thumb ? (a.thumb ? ', same thumbnail' : '') : ', another thumbnail'}; ${b.chromes} Chromes, ${b.s.toFixed(0)} s (normally ${a.chromes}, ${a.s.toFixed(0)} s)${b.left ? '; a Chrome was left running' : ''}`)
}
const small = { EXPORT_PICTURES: '25' }, all = { EXPORT_DRAW_ALL: '1' }
const signal = (sig) => async (x) => { await x.at(60); process.kill(x.chromes()[0], sig) }
const both = async (query, what, layers) => {
  const [a, b] = await Promise.all([run({}, query, undefined, 'done', layers), run(small, query, undefined, 'done', layers)])
  same(a, b, `${what}, a fresh Chrome every 25 pictures`)
  return [a, b]
}
const cancel = async (what, frozen) => {
  let t = 0
  const got = await run({ ...all, EXPORT_PICTURES: frozen ? '100000' : '5' }, '', async (x) => {
    await x.at(60)
    if (frozen) { for (const p of x.chromes()) process.kill(p, 'SIGSTOP'); await sleep(1000) }
    t = Date.now(); await fetch(x.api, { method: 'DELETE' }); await until(async () => (await x.state()).state !== 'running', 60000); t = Date.now() - t
  }, 'cancelled')
  say(t < 10000 && !got.left, `Cancel ${what}: ended in ${(t / 1000).toFixed(1)} s, ${got.left ? 'a Chrome was left running' : 'no Chrome left'}`)
  const files = fs.readdirSync(OUT).filter((f) => f.startsWith(got.j.name)); say(!files.length, `nothing left in outputs${files.length ? `: ${files.join(', ')}` : ''}`)
}
try {
  recording(A, 30, 10); recording(B, 24, 6)
  let first
  const ref = () => (first ??= run(all, '&thumb=5'))
  const checks = {
    workers: async () => same(await ref(), await run({ ...all, EXPORT_WORKERS: '1' }, '&thumb=5'), 'one Chrome drawing everything'),
    small: async () => {
      const got = await run({ ...all, ...small }, '&thumb=5', async (x) => { await x.at(30); fs.writeFileSync(x.file, project('Edited while exporting')) })
      same(await ref(), got, 'a fresh Chrome every 25 pictures, the project edited meanwhile')
      say(got.chromes > 5, `Chromes were replaced (${got.chromes} in all)`)
    },
    kill: async () => {
      const got = await run(all, '&thumb=5', signal('SIGKILL'))
      same(await ref(), got, 'a Chrome killed part way')
      say(/being replaced/.test(got.log), 'the killed Chrome was noticed and replaced')
    },
    freeze: async () => {
      const got = await run({ ...all, EXPORT_STALL: '15' }, '&thumb=5', signal('SIGSTOP'))
      same(await ref(), got, 'a Chrome frozen part way')
      say(/stopped answering/.test(got.log), 'the frozen Chrome was noticed and replaced')
    },
    mixed: async () => {
      const [a, b] = await both('&thumb=5', 'footage straight from the recording', false)
      say(a.j.straight > 0 && a.j.straight === b.j.straight, `${a.j.straight} frames came straight from the recording`)
    },
    blur: async () => {
      const [a, b] = await both('&blur=1', 'motion blur')
      say(a.j.blurred > 0 && a.j.blurred === b.j.blurred, `${a.j.blurred} frames were blurred`)
    },
    gif: async () => {
      const [a] = await both('&format=gif', 'a GIF')
      same(a, await run({ EXPORT_WORKERS: '3' }, '&format=gif'), 'a GIF from three Chromes')
    },
    cancel: () => cancel('while Chromes are being replaced', false),
    cancelfrozen: () => cancel('with a frozen Chrome', true),
  }
  const todo = Object.entries(checks).filter(([k]) => !only || only.includes(k))
  await Promise.all(Array.from({ length: Number(process.env.LONG_JOBS) || Math.max(1, Math.min(3, Math.floor((os.cpus().length - os.loadavg()[0]) / 3))) }, async () => {
    for (let c; (c = todo.shift()); ) await c[1]().catch((e) => say(false, `${c[0]}: ${String(e.message).split('\n')[0]}`))
  }))
} catch (e) { say(false, String(e.message).split('\n')[0]) } finally {
  for (const s of servers) { for (const p of chromesOf(s.pid)) try { process.kill(p, 'SIGKILL') } catch { /* gone */ } s.kill() }
  if (!process.env.KEEP) for (const d of [RECS, PRJ, OUT]) for (const f of fs.readdirSync(d)) if (f.startsWith(NAME)) fs.rmSync(path.join(d, f), { recursive: true, force: true })
}
process.exit(fail)
