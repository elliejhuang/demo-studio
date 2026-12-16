// Dev-server routes for the demo extras (see docs/edit-spec.md):
//   GET/PUT/DELETE /api/default-look           the look new projects start with (projects/.default-look.json)
//   GET  /api/recordings/<name>/motion         how much the picture changes, for "Speed up quiet parts"
//   POST /api/export/copy?file=                puts an exported file on the clipboard (to paste in Slack, Figma)
//   GET  /outputs/<file>.gif                   an exported GIF
// and makeGif, which the export uses to turn its rendered frames into a GIF.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { gifArgs } from './src/gif.ts'

const HERE = import.meta.dirname
const RECORDINGS = path.resolve(HERE, '../recordings')
const PROJECTS = path.resolve(HERE, '../projects')
const OUTPUTS = path.resolve(HERE, '../outputs')
const DEFAULT_LOOK = path.join(PROJECTS, '.default-look.json')
const MAX_LOOK_BYTES = 8 * 1024 * 1024

function ffmpeg(args: string[]) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => (err += d))
    p.on('error', reject)
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(err.trim().split('\n').pop() || 'ffmpeg failed'))))
  })
}

// The export's rendered video (no sound) as a looping GIF, `width` pixels wide.
export async function makeGif(video: string, out: string, width: number) {
  const palette = `${out}.palette.png`
  const [a, b] = gifArgs(video, palette, out, { width })
  try {
    await ffmpeg(a)
    await ffmpeg(b)
  } finally {
    fs.rmSync(palette, { force: true })
  }
}

// How much the picture changes: a 64x36 grey copy, 10 times a second; each value is the mean
// change (0 to 255) from the sample before. Kept in memory per file, size and time.
const MOTION_STEP = 0.1
const MW = 64
const MH = 36
const motionCache = new Map<string, Promise<{ step: number; diffs: number[] }>>()
function motionOf(file: string) {
  const st = fs.statSync(file)
  const key = `${file}|${st.size}|${st.mtimeMs}`
  let p = motionCache.get(key)
  if (p) return p
  p = new Promise((resolve, reject) => {
    const N = MW * MH
    const proc = spawn('ffmpeg', ['-hide_banner', '-nostats', '-loglevel', 'error', '-i', file, '-an', '-sn', '-dn', '-vf', `fps=${1 / MOTION_STEP},scale=${MW}:${MH}:flags=area,format=gray`, '-f', 'rawvideo', '-'], {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const diffs: number[] = []
    let prev: Buffer | null = null
    let carry = Buffer.alloc(0)
    proc.stdout.on('data', (d: Buffer) => {
      const b = carry.length ? Buffer.concat([carry, d]) : d
      let o = 0
      while (b.length - o >= N) {
        const f = b.subarray(o, o + N)
        o += N
        let sad = 0
        if (prev) for (let i = 0; i < N; i++) sad += Math.abs(f[i] - prev[i])
        diffs.push(prev ? Math.round((sad / N) * 100) / 100 : 0)
        prev = Buffer.from(f)
      }
      carry = Buffer.from(b.subarray(o))
    })
    proc.on('error', reject)
    proc.on('close', (c) => (c === 0 ? resolve({ step: MOTION_STEP, diffs }) : reject(new Error('Reading the picture failed'))))
  })
  motionCache.set(key, p)
  p.catch(() => motionCache.delete(key))
  return p
}

function videoFile(name: string): string | null {
  if (!name || /[\\/]/.test(name) || name.startsWith('.')) return null
  const dir = path.join(RECORDINGS, name)
  try {
    const ev = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as { video: { file: string } }
    const f = path.join(dir, ev.video.file)
    return dir.startsWith(RECORDINGS + path.sep) && f.startsWith(dir + path.sep) && fs.existsSync(f) ? f : null
  } catch {
    return null
  }
}

export function extrasPlugin(): Plugin {
  return {
    name: 'demo-studio-extras',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const json = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        if (url.pathname === '/api/default-look') {
          if (req.method === 'GET') {
            try {
              return json(200, JSON.parse(fs.readFileSync(DEFAULT_LOOK, 'utf8')))
            } catch {
              return json(200, null)
            }
          }
          if (req.method === 'DELETE') {
            fs.rmSync(DEFAULT_LOOK, { force: true })
            return json(200, { ok: true })
          }
          if (req.method === 'PUT') {
            const chunks: Buffer[] = []
            let size = 0
            req.on('data', (c: Buffer) => {
              size += c.length
              if (size <= MAX_LOOK_BYTES) chunks.push(c)
            })
            req.on('end', () => {
              if (size > MAX_LOOK_BYTES) return json(413, { error: 'Too big' })
              try {
                const v = JSON.parse(Buffer.concat(chunks).toString('utf8'))
                if (!v || typeof v !== 'object' || !v.look || typeof v.look !== 'object') return json(400, { error: 'Needs a look' })
                fs.mkdirSync(PROJECTS, { recursive: true })
                fs.writeFileSync(DEFAULT_LOOK, JSON.stringify(v, null, 2))
                json(200, { ok: true })
              } catch {
                json(400, { error: 'Not JSON' })
              }
            })
            return
          }
        }
        const mo = url.pathname.match(/^\/api\/recordings\/([^/]+)\/motion$/)
        if (mo && req.method === 'GET') {
          const f = videoFile(decodeURIComponent(mo[1]))
          if (!f) return json(404, { error: 'No such recording' })
          motionOf(f).then(
            (v) => json(200, v),
            (e: Error) => json(500, { error: e.message }),
          )
          return
        }
        if (url.pathname === '/api/export/copy' && req.method === 'POST') {
          const file = path.join(OUTPUTS, path.basename(url.searchParams.get('file') ?? ''))
          if (!file.startsWith(OUTPUTS + path.sep) || !fs.existsSync(file)) return json(404, { error: 'File not found.' })
          // The path goes in as an argument, never as script text.
          const p = spawn('osascript', ['-e', 'on run argv', '-e', 'set the clipboard to (POSIX file (item 1 of argv))', '-e', 'end run', file], { stdio: 'ignore' })
          p.on('error', () => json(500, { error: "Couldn't reach the clipboard." }))
          p.on('close', (c) => (c === 0 ? json(200, { ok: true }) : json(500, { error: "Couldn't copy it." })))
          return
        }
        const gif = url.pathname.match(/^\/outputs\/([^/]+\.gif)$/)
        if (gif) {
          const file = path.join(OUTPUTS, decodeURIComponent(gif[1]))
          if (!file.startsWith(OUTPUTS + path.sep) || !fs.existsSync(file)) {
            res.statusCode = 404
            return res.end('Not found')
          }
          res.setHeader('Content-Type', 'image/gif')
          res.setHeader('Content-Length', fs.statSync(file).size)
          fs.createReadStream(file).pipe(res)
          return
        }
        next()
      })
    },
  }
}
