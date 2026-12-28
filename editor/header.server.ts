// Dev-server route: GET /api/recordings/<name>/header → { px }, where the real browser's own header
// ends in a recording, in its pixels from the top (null: no clear edge). Kept in the recording's folder.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { HOME } from './server/home.ts'
import { headerEdge, headerRange } from './src/headerEdge.ts'

const RECORDINGS = path.join(HOME, 'recordings')
const COLS = 120 // the picture is squeezed to this many columns; its rows stay as they are
const VERSION = 1

function topOf(file: string, t: number, rows: number): Promise<Uint8Array | null> {
  return new Promise((resolve) => {
    const p = spawn('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=iw:${rows}:0:0,scale=${COLS}:${rows}:flags=area`, '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'], { stdio: ['ignore', 'pipe', 'ignore'] })
    const out: Buffer[] = []
    p.stdout.on('data', (d: Buffer) => out.push(d))
    p.on('error', () => resolve(null))
    p.on('close', () => {
      const b = Buffer.concat(out)
      resolve(b.length >= COLS * rows * 3 ? b : null)
    })
  })
}

const running = new Map<string, Promise<number | null>>()
async function headerOf(dir: string): Promise<number | null> {
  const ev = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as { video: { file: string; width: number; height: number; duration: number }; source?: { kind?: string; scale?: number } }
  const file = path.join(dir, ev.video.file)
  if (!file.startsWith(dir + path.sep)) return null
  const st = fs.statSync(file)
  const key = `${VERSION}|${st.size}|${Math.round(st.mtimeMs)}`
  const saved = path.join(dir, 'header.json')
  try {
    const v = JSON.parse(fs.readFileSync(saved, 'utf8')) as { key: string; px: number | null }
    if (v.key === key) return v.px
  } catch {
    /* not looked at yet */
  }
  const { width, height, duration } = ev.video
  const range = headerRange(width, height, ev.source?.kind === 'window' ? ev.source.scale : undefined)
  const rows = Math.min(height, range.max + 8)
  const at = ev.source?.kind === 'image' ? [0] : [0.02, 0.25, 0.5, 0.75, 0.95].map((k) => Math.round(duration * k * 100) / 100)
  const frames = await Promise.all(at.map((t) => topOf(file, t, rows)))
  const good = frames.filter((f): f is Uint8Array => !!f)
  // Too few frames read to be sure: say nothing, and don't keep it.
  if (good.length < Math.min(3, at.length)) return null
  const px = headerEdge(good, COLS, range)
  try {
    fs.writeFileSync(saved, JSON.stringify({ key, px }))
  } catch {
    /* it is worked out again next time */
  }
  return px
}

export function headerPlugin(): Plugin {
  return {
    name: 'demo-studio-header',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const m = new URL(req.url ?? '/', 'http://localhost').pathname.match(/^\/api\/recordings\/([^/]+)\/header$/)
        if (!m || req.method !== 'GET') return next()
        const reply = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        const name = decodeURIComponent(m[1])
        const dir = path.join(RECORDINGS, name)
        if (!name || name.startsWith('.') || /[\\/]/.test(name) || !fs.existsSync(path.join(dir, 'events.json'))) return reply(404, { error: 'No such recording' })
        let p = running.get(dir)
        if (!p) {
          p = headerOf(dir).finally(() => running.delete(dir))
          running.set(dir, p)
        }
        p.then(
          (px) => reply(200, { px }),
          () => reply(500, { error: "Couldn't read the recording" }),
        )
      })
    },
  }
}
