// Faces in a stretch of a recording, for "someone's face may show without a blur" (src/faces.ts).
//   GET /api/recordings/<name>/faces?spans=a-b,a-b&fps=3 → [{ t, x, y, w, h, c }]
// Apple's own face finder, on this Mac: faces.swift, compiled the first time it's needed (swiftc is
// already needed for the recorder) and kept in ~/Library/Caches. Without swiftc it answers 501 and
// the editor says nothing. Nothing leaves the Mac, and no picture or name is kept.
import { spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Plugin } from 'vite'
import { videoFile } from './plainFootage.ts'

// In the Mac app this code is bundled one folder up, and faces.swift stays in server/.
const SOURCE = ['faces.swift', 'server/faces.swift'].map((f) => path.join(import.meta.dirname, f)).find((f) => fs.existsSync(f)) ?? ''
const STORE = path.join(os.homedir(), 'Library/Caches/demo-studio/tools')

const run = (cmd: string, args: string[]) =>
  new Promise<string>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'ignore'] })
    let out = ''
    try {
      if (p.pid) os.setPriority(p.pid, 10) // never in the way of the video itself
    } catch {
      /* it only runs at the usual priority */
    }
    p.stdout.on('data', (d) => (out += d))
    p.on('error', reject)
    p.on('close', (c) => (c === 0 ? resolve(out) : reject(new Error(`${path.basename(cmd)} failed`))))
  })

let tool: Promise<string> | null = null
function finder(): Promise<string> {
  tool ??= (async () => {
    const bin = path.join(STORE, `faces-${crypto.createHash('sha1').update(fs.readFileSync(SOURCE)).digest('hex').slice(0, 12)}`)
    if (fs.existsSync(bin)) return bin
    fs.mkdirSync(STORE, { recursive: true })
    const tmp = `${bin}.${process.pid}.tmp`
    await run('swiftc', ['-O', SOURCE, '-o', tmp])
    fs.renameSync(tmp, bin)
    return bin
  })()
  tool.catch(() => (tool = null))
  return tool
}

export const goodSpans = (s: string) => /^\d+(\.\d+)?-\d+(\.\d+)?(,\d+(\.\d+)?-\d+(\.\d+)?){0,199}$/.test(s)

let queue: Promise<unknown> = Promise.resolve() // one at a time

export function facesPlugin({ recordings }: { recordings: string }): Plugin {
  return {
    name: 'demo-studio-faces',
    configureServer(server) {
      server.middlewares.use((req, res, go) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const m = url.pathname.match(/^\/api\/recordings\/([^/]+)\/faces$/)
        if (!m || req.method !== 'GET') return go()
        const reply = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        const file = videoFile(recordings, decodeURIComponent(m[1]))
        if (!file) return reply(404, { error: 'No such recording' })
        const spans = url.searchParams.get('spans') ?? ''
        const fps = Math.min(5, Math.max(0.2, Number(url.searchParams.get('fps')) || 3))
        if (!goodSpans(spans)) return reply(400, { error: 'spans is a list of from-to in seconds' })
        const job = queue.then(async () => {
          const bin = await finder().catch(() => null)
          if (!bin) return reply(501, { error: 'No swiftc on this Mac' })
          const out = await run(bin, [file, spans, String(fps)])
          reply(200, out.split('\n').filter(Boolean).map((l) => JSON.parse(l)))
        })
        queue = job.catch(() => reply(500, { error: "Couldn't look for faces" }))
      })
    },
  }
}
