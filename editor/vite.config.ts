import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright-core'
import { defineConfig, type Plugin } from 'vite'

const RECORDINGS = path.resolve(__dirname, '../recordings')
const PROJECTS = path.resolve(__dirname, '../projects')
const OUTPUTS = path.resolve(__dirname, '../outputs')
const CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const MAX_PROJECT_BYTES = 25 * 1024 * 1024

function recordingsPlugin(): Plugin {
  return {
    name: 'demo-studio-recordings',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (url.pathname === '/api/recordings') {
          const names = fs.existsSync(RECORDINGS)
            ? fs
                .readdirSync(RECORDINGS)
                .filter((n) => fs.existsSync(path.join(RECORDINGS, n, 'events.json')))
                .sort()
                .reverse()
            : []
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(names))
          return
        }
        // Named snapshots of a project's edit spec: projects/<name>.versions/v<N>.json
        const ver = url.pathname.match(/^\/api\/projects\/([^/]+)\/versions(?:\/(\d+))?$/)
        if (ver) {
          const name = decodeURIComponent(ver[1])
          const file = path.join(PROJECTS, `${name}.json`)
          const dir = path.join(PROJECTS, `${name}.versions`)
          if (!file.startsWith(PROJECTS + path.sep)) {
            res.statusCode = 400
            res.end('Bad name')
            return
          }
          res.setHeader('Content-Type', 'application/json')
          const nums = () =>
            fs.existsSync(dir)
              ? fs
                  .readdirSync(dir)
                  .map((f) => f.match(/^v(\d+)\.json$/)?.[1])
                  .filter((n): n is string => !!n)
                  .map(Number)
                  .sort((a, b) => a - b)
              : []
          if (req.method === 'GET' && ver[2]) {
            const f = path.join(dir, `v${ver[2]}.json`)
            if (!fs.existsSync(f)) {
              res.statusCode = 404
              res.end('null')
              return
            }
            res.end(fs.readFileSync(f))
            return
          }
          if (req.method === 'GET') {
            const list = nums().map((n) => {
              const snap = JSON.parse(fs.readFileSync(path.join(dir, `v${n}.json`), 'utf8'))
              return { n, label: snap.label ?? '', createdAt: snap.createdAt, status: snap.spec?.status, revision: snap.spec?.revision }
            })
            res.end(JSON.stringify(list.reverse()))
            return
          }
          if (req.method === 'POST') {
            const chunks: Buffer[] = []
            req.on('data', (c: Buffer) => chunks.push(c))
            req.on('end', () => {
              if (!fs.existsSync(file)) {
                res.statusCode = 409
                res.end('Nothing saved yet')
                return
              }
              let label = ''
              try {
                label = String(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}').label ?? '').slice(0, 120)
              } catch {
                /* a missing or bad body just means no label */
              }
              const n = (nums().pop() ?? 0) + 1
              fs.mkdirSync(dir, { recursive: true })
              const snap = { n, label, createdAt: new Date().toISOString(), spec: JSON.parse(fs.readFileSync(file, 'utf8')) }
              fs.writeFileSync(path.join(dir, `v${n}.json`), JSON.stringify(snap, null, 2))
              res.end(JSON.stringify({ n, label, createdAt: snap.createdAt, status: snap.spec.status, revision: snap.spec.revision }))
            })
            return
          }
        }
        const proj = url.pathname.match(/^\/api\/projects\/([^/]+)$/)
        if (proj) {
          const file = path.join(PROJECTS, `${decodeURIComponent(proj[1])}.json`)
          if (!file.startsWith(PROJECTS + path.sep)) {
            res.statusCode = 400
            res.end('Bad name')
            return
          }
          res.setHeader('Content-Type', 'application/json')
          if (req.method === 'GET') {
            if (!fs.existsSync(file)) {
              res.statusCode = 404
              res.end('null')
              return
            }
            res.end(fs.readFileSync(file))
            return
          }
          if (req.method === 'PUT') {
            const chunks: Buffer[] = []
            let size = 0
            req.on('data', (c: Buffer) => {
              size += c.length
              if (size <= MAX_PROJECT_BYTES) chunks.push(c)
            })
            req.on('end', () => {
              if (size > MAX_PROJECT_BYTES) {
                res.statusCode = 413
                res.end('Too large')
                return
              }
              let spec: Record<string, unknown>
              try {
                spec = JSON.parse(Buffer.concat(chunks).toString('utf8'))
              } catch {
                res.statusCode = 400
                res.end('Bad JSON')
                return
              }
              // The server owns revision and updatedAt: a write that changes nothing keeps both.
              // Keys are compared sorted, so the same spec written by another tool is still a no-op.
              const canon = (v: unknown): unknown =>
                Array.isArray(v)
                  ? v.map(canon)
                  : v && typeof v === 'object'
                    ? Object.fromEntries(
                        Object.keys(v as Record<string, unknown>)
                          .sort()
                          .map((k) => [k, canon((v as Record<string, unknown>)[k])]),
                      )
                    : v
              const strip = (o: Record<string, unknown>) => {
                const { revision: _r, updatedAt: _u, ...rest } = o
                return JSON.stringify(canon(rest))
              }
              let prev: Record<string, unknown> | null = null
              try {
                prev = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
              } catch {
                prev = null
              }
              const prevRev = typeof prev?.revision === 'number' ? prev.revision : 0
              // The editor says which revision its edit is based on. If someone else (the
              // review agent) saved since, refuse and send back what's on disk.
              const base = req.headers['x-base-revision']
              if (prev && typeof base === 'string' && base !== '' && Number(base) !== prevRev && strip(prev) !== strip(spec)) {
                res.statusCode = 409
                res.end(JSON.stringify(prev))
                return
              }
              if (prev && strip(prev) === strip(spec)) {
                res.end(JSON.stringify({ revision: prevRev, updatedAt: prev.updatedAt ?? null }))
                return
              }
              spec.revision = prevRev + 1
              spec.updatedAt = new Date().toISOString()
              fs.mkdirSync(PROJECTS, { recursive: true })
              fs.writeFileSync(`${file}.tmp`, JSON.stringify(spec))
              fs.renameSync(`${file}.tmp`, file)
              res.end(JSON.stringify({ revision: spec.revision, updatedAt: spec.updatedAt }))
            })
            return
          }
          if (req.method === 'DELETE') {
            if (fs.existsSync(file)) fs.rmSync(file)
            res.statusCode = 204
            res.end()
            return
          }
        }
        const del = url.pathname.match(/^\/api\/recordings\/([^/]+)$/)
        if (del && req.method === 'DELETE') {
          const dir = path.join(RECORDINGS, decodeURIComponent(del[1]))
          if (!dir.startsWith(RECORDINGS + path.sep) || !fs.existsSync(dir)) {
            res.statusCode = 404
            res.end('Not found')
            return
          }
          const trash = path.join(os.homedir(), '.Trash')
          let dest = path.join(trash, path.basename(dir))
          if (fs.existsSync(dest)) dest += `-${Date.now()}`
          fs.renameSync(dir, dest)
          res.statusCode = 204
          res.end()
          return
        }
        const ren = url.pathname.match(/^\/api\/recordings\/([^/]+)$/)
        if (ren && req.method === 'PATCH') {
          const chunks: Buffer[] = []
          req.on('data', (c: Buffer) => chunks.push(c))
          req.on('end', () => {
            const fail = (code: number, msg: string) => {
              res.statusCode = code
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: msg }))
            }
            let to = ''
            try {
              to = String((JSON.parse(Buffer.concat(chunks).toString('utf8')) as { to?: unknown }).to ?? '').trim()
            } catch {
              return fail(400, 'Bad request')
            }
            const from = decodeURIComponent(ren[1])
            const src = path.join(RECORDINGS, from)
            const dest = path.join(RECORDINGS, to)
            if (!src.startsWith(RECORDINGS + path.sep) || !fs.existsSync(src)) return fail(404, 'Recording not found')
            if (!to || to.startsWith('.') || /[\\/:]/.test(to) || to.length > 120) {
              return fail(400, "Names can't be empty, start with a dot, or contain / \\ or :")
            }
            if (!dest.startsWith(RECORDINGS + path.sep)) return fail(400, 'Bad name')
            if (to === from) {
              res.statusCode = 204
              res.end()
              return
            }
            if (fs.existsSync(dest)) return fail(409, `"${to}" already exists`)
            if (job && job.state === 'running' && job.name === from) return fail(409, 'This recording is exporting right now')
            fs.renameSync(src, dest)
            const oldProj = path.join(PROJECTS, `${from}.json`)
            if (fs.existsSync(oldProj)) fs.renameSync(oldProj, path.join(PROJECTS, `${to}.json`))
            const oldVers = path.join(PROJECTS, `${from}.versions`)
            if (fs.existsSync(oldVers)) fs.renameSync(oldVers, path.join(PROJECTS, `${to}.versions`))
            res.statusCode = 204
            res.end()
          })
          return
        }
        const m = url.pathname.match(/^\/recordings\/([^/]+)\/([^/]+)$/)
        if (!m) return next()
        const file = path.join(RECORDINGS, decodeURIComponent(m[1]), decodeURIComponent(m[2]))
        if (!file.startsWith(RECORDINGS + path.sep) || !fs.existsSync(file)) {
          res.statusCode = 404
          res.end('Not found')
          return
        }
        const size = fs.statSync(file).size
        const type = file.endsWith('.mp4') ? 'video/mp4' : 'application/json'
        const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/)
        res.setHeader('Content-Type', type)
        res.setHeader('Accept-Ranges', 'bytes')
        if (range) {
          const start = range[1] ? parseInt(range[1], 10) : 0
          const end = range[2] ? parseInt(range[2], 10) : size - 1
          res.statusCode = 206
          res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
          res.setHeader('Content-Length', end - start + 1)
          fs.createReadStream(file, { start, end }).pipe(res)
        } else {
          res.setHeader('Content-Length', size)
          fs.createReadStream(file).pipe(res)
        }
      })
    },
  }
}

// ---- MP4 export --------------------------------------------------------------
// Renders the real editor page (the "?export=" view) in headless Chrome one frame
// at a time, so the file matches the preview exactly, and pipes the frames into
// ffmpeg. Chrome (not Playwright's Chromium) is used because it can play H.264.
interface ExportJob {
  name: string
  state: 'running' | 'done' | 'error' | 'cancelled'
  done: number
  total: number
  file?: string
  error?: string
  cancelled: boolean
}
let job: ExportJob | null = null

function uniqueOutput(name: string) {
  fs.mkdirSync(OUTPUTS, { recursive: true })
  let file = path.join(OUTPUTS, `${name}.mp4`)
  for (let i = 2; fs.existsSync(file); i++) file = path.join(OUTPUTS, `${name}-${i}.mp4`)
  return file
}

async function runExport(j: ExportJob, origin: string, width: number, fps: number) {
  let browser: Awaited<ReturnType<typeof chromium.launch>> | null = null
  let ffmpeg: ReturnType<typeof spawn> | null = null
  const out = uniqueOutput(j.name)
  const tmp = `${out}.part.mp4`
  try {
    if (!fs.existsSync(CHROME)) throw new Error('Google Chrome was not found in /Applications.')
    browser = await chromium.launch({ executablePath: CHROME, headless: true })
    const page = await browser.newPage({ viewport: { width, height: 400 }, deviceScaleFactor: 1 })
    await page.goto(`${origin}/?export=${encodeURIComponent(j.name)}`)
    await page.waitForFunction('window.__studio', null, { timeout: 30000 })
    const info = (await page.evaluate(
      `(async () => { const s = window.__studio; await s.ready; return { times: s.frameTimes(${fps}), aspect: s.aspect } })()`,
    )) as { times: number[]; aspect: number }
    const height = Math.round(width / info.aspect / 2) * 2
    await page.setViewportSize({ width, height })
    j.total = info.times.length
    if (!j.total) throw new Error('Nothing to export: the trim and cuts leave no video.')

    ffmpeg = spawn(
      'ffmpeg',
      ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'mjpeg', '-i', '-',
       '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmp],
      { stdio: ['pipe', 'ignore', 'pipe'] },
    )
    let ffErr = ''
    ffmpeg.stderr?.on('data', (d) => (ffErr += d))
    const closed = new Promise<number>((resolve) => ffmpeg!.on('close', (c) => resolve(c ?? 1)))
    ffmpeg.stdin?.on('error', () => {})

    for (let i = 0; i < info.times.length; i++) {
      if (j.cancelled) throw new Error('cancelled')
      await page.evaluate(`window.__studio.renderAt(${info.times[i]})`)
      const jpg = await page.screenshot({ type: 'jpeg', quality: 95 })
      if (!ffmpeg.stdin!.write(jpg)) await new Promise((r) => ffmpeg!.stdin!.once('drain', r))
      j.done = i + 1
    }
    ffmpeg.stdin!.end()
    const code = await closed
    if (code !== 0) throw new Error(`ffmpeg failed: ${ffErr.trim().split('\n').pop()}`)
    fs.renameSync(tmp, out)
    j.file = path.basename(out)
    j.state = 'done'
  } catch (e) {
    ffmpeg?.kill('SIGKILL')
    fs.rmSync(tmp, { force: true })
    if (j.cancelled) j.state = 'cancelled'
    else {
      j.state = 'error'
      j.error = e instanceof Error ? e.message : String(e)
    }
  } finally {
    await browser?.close().catch(() => {})
  }
}

function exportPlugin(): Plugin {
  return {
    name: 'demo-studio-export',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const json = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        if (url.pathname === '/api/export') {
          if (req.method === 'GET') {
            if (!job) return json(200, { state: 'idle' })
            const { cancelled: _c, ...rest } = job
            return json(200, rest)
          }
          if (req.method === 'POST') {
            if (job?.state === 'running') return json(409, { error: 'An export is already running.' })
            const name = url.searchParams.get('name') ?? ''
            const width = Math.min(3840, Math.max(640, Math.round(Number(url.searchParams.get('width')) || 1920)))
            const fps = [24, 30, 60].includes(Number(url.searchParams.get('fps'))) ? Number(url.searchParams.get('fps')) : 30
            const dir = path.join(RECORDINGS, name)
            if (!name || !dir.startsWith(RECORDINGS + path.sep) || !fs.existsSync(path.join(dir, 'events.json'))) {
              return json(404, { error: 'Recording not found.' })
            }
            job = { name, state: 'running', done: 0, total: 0, cancelled: false }
            void runExport(job, `http://${req.headers.host}`, width, fps)
            return json(202, { ok: true })
          }
          if (req.method === 'DELETE') {
            if (job?.state === 'running') job.cancelled = true
            return json(202, { ok: true })
          }
        }
        if (url.pathname === '/api/export/reveal' && req.method === 'POST') {
          const file = path.join(OUTPUTS, path.basename(url.searchParams.get('file') ?? ''))
          if (!fs.existsSync(file)) return json(404, { error: 'File not found.' })
          spawn('open', ['-R', file], { stdio: 'ignore' }).unref()
          return json(200, { ok: true })
        }
        const m = url.pathname.match(/^\/outputs\/([^/]+\.mp4)$/)
        if (m) {
          const file = path.join(OUTPUTS, decodeURIComponent(m[1]))
          if (!file.startsWith(OUTPUTS + path.sep) || !fs.existsSync(file)) {
            res.statusCode = 404
            res.end('Not found')
            return
          }
          res.setHeader('Content-Type', 'video/mp4')
          res.setHeader('Content-Length', fs.statSync(file).size)
          fs.createReadStream(file).pipe(res)
          return
        }
        next()
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), recordingsPlugin(), exportPlugin()],
})
