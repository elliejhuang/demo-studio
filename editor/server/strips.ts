// The timeline's small pictures, made in bulk: one for every keyframe of a recording (about one a second), pulled out by
// ffmpeg in a single pass over a stretch of it. Asking the browser for them one by one, each a jump inside a file of
// gigabytes, took minutes on a long project. Made once, a stretch at a time as the timeline asks, and kept in
// ~/Library/Caches (nothing is written to recordings/).
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Plugin } from 'vite'
import { STRIP_H, STRIP_SECONDS } from '../src/stripFrames.ts'
import { videoFile } from './plainFootage.ts'

const STORE = process.env.DEMO_STUDIO_STRIPS || path.join(os.homedir(), 'Library/Caches/demo-studio/strips')
const AT_ONCE = 2
const MOST_RECORDINGS = 60 // the ones used longest ago go first

export function stripArgs(file: string, chunk: number, dir: string, hardware: boolean): string[] {
  return ['-nostdin', '-v', 'error', ...(hardware ? ['-hwaccel', 'videotoolbox'] : []), '-discard', 'nokey', '-skip_frame', 'nokey', '-ss', String(chunk * STRIP_SECONDS), '-t', String(STRIP_SECONDS), '-i', file,
    '-an', '-vf', `scale=-2:${STRIP_H}:flags=fast_bilinear,settb=1/1000`, '-fps_mode', 'passthrough', '-enc_time_base', '1/1000', '-frame_pts', '1', '-q:v', '6', path.join(dir, '%d.jpg')]
}

const run = (args: string[]) =>
  new Promise<boolean>((resolve) => {
    const p = spawn('ffmpeg', args, { stdio: 'ignore' })
    try {
      if (p.pid) os.setPriority(p.pid, 10) // never in the way of the video itself
    } catch {
      /* it only runs at the usual priority */
    }
    p.on('error', () => resolve(false))
    p.on('close', (c) => resolve(c === 0))
  })

const folderOf = (file: string) => {
  const s = fs.statSync(file)
  return path.join(STORE, crypto.createHash('sha1').update(`${file}|${s.size}|${s.mtimeMs}|${STRIP_H}|${STRIP_SECONDS}`).digest('hex'))
}

// Newest first: what was just scrolled into view.
const queue: (() => Promise<void>)[] = []
let busy = 0
const next = () => {
  while (busy < AT_ONCE && queue.length) {
    busy++
    void queue.pop()!().finally(() => {
      busy--
      next()
    })
  }
}

const making = new Map<string, Promise<string>>()
// The folder with a stretch's pictures, each named by its time in milliseconds from the stretch's start.
function stripDir(file: string, chunk: number): Promise<string> {
  const folder = folderOf(file)
  const dir = path.join(folder, String(chunk))
  if (fs.existsSync(dir)) return Promise.resolve(dir)
  let p = making.get(dir)
  if (!p) {
    p = new Promise<string>((resolve, reject) => {
      queue.push(async () => {
        const tmp = `${dir}.${process.pid}.tmp`
        try {
          const fresh = !fs.existsSync(folder)
          fs.mkdirSync(tmp, { recursive: true })
          if (fresh) tidy()
          if (!(await run(stripArgs(file, chunk, tmp, true))) && !(await run(stripArgs(file, chunk, tmp, false)))) throw new Error("This recording's pictures couldn't be read.")
          if (!fs.existsSync(dir)) fs.renameSync(tmp, dir)
          resolve(dir)
        } catch (e) {
          reject(e)
        } finally {
          fs.rmSync(tmp, { recursive: true, force: true })
        }
      })
      next()
    }).finally(() => making.delete(dir))
    making.set(dir, p)
  }
  return p
}

function tidy() {
  try {
    const all = fs.readdirSync(STORE).filter((f) => /^[0-9a-f]{40}$/.test(f)).map((f) => ({ f: path.join(STORE, f), t: fs.statSync(path.join(STORE, f)).mtimeMs }))
    for (const x of all.sort((a, b) => b.t - a.t).slice(MOST_RECORDINGS)) fs.rmSync(x.f, { recursive: true, force: true })
  } catch {
    /* only a cache */
  }
}

export function stripsPlugin({ recordings }: { recordings: string }): Plugin {
  return {
    name: 'demo-studio-strips',
    configureServer(server) {
      server.middlewares.use((req, res, go) => {
        const m = new URL(req.url ?? '/', 'http://localhost').pathname.match(/^\/api\/recordings\/([^/]+)\/strip\/(\d{1,5})(?:\/(\d{1,7})\.jpg)?$/)
        if (!m || req.method !== 'GET') return go()
        const file = videoFile(recordings, decodeURIComponent(m[1]))
        const fail = (code: number) => {
          res.statusCode = code
          res.end()
        }
        if (!file) return fail(404)
        if (m[3]) {
          let jpg: Buffer
          try {
            jpg = fs.readFileSync(path.join(folderOf(file), m[2], `${m[3]}.jpg`))
          } catch {
            return fail(404)
          }
          res.setHeader('Content-Type', 'image/jpeg')
          res.setHeader('Cache-Control', 'max-age=31536000, immutable') // the address carries the file's version
          return void res.end(jpg)
        }
        stripDir(file, Number(m[2])).then(
          (dir) => {
            const at = fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).map((f) => parseInt(f, 10)).sort((a, b) => a - b)
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ v: path.basename(path.dirname(dir)).slice(0, 10), at }))
          },
          () => fail(500),
        )
      })
    },
  }
}
