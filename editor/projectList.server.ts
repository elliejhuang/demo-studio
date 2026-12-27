// Dev-server routes for the sidebar's project list (see docs/edit-spec.md):
//   GET /api/projects/<name>/thumb?v=          a small frame of the project's longest clip (JPEG)
//   GET /api/projects/<name>/thumb?part=bg&v=  its background picture, small
//   GET/PUT /api/project-folders               the folders (projects/.folders.json)
// and thumbInfo, which GET /api/projects adds to each project.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { Plugin } from 'vite'
import { cleanFolders, renameInFolders, type Folder } from './src/folders.ts'

const HERE = import.meta.dirname
const RECORDINGS = path.resolve(HERE, '../recordings')
const PROJECTS = path.resolve(HERE, '../projects')
const FOLDERS = path.join(PROJECTS, '.folders.json')
const THUMBS = path.join(PROJECTS, '.thumbs')
const W = 192 // the tile is 64 px wide; enough for a sharp screen
const MAX_FOLDERS_BYTES = 1024 * 1024

interface ClipLike {
  media?: unknown
  edit?: { trim?: { start?: number; end?: number } }
  cover?: { enabled?: boolean }
  device?: unknown
  box?: unknown
}
type SpecLike = Record<string, unknown> | null

export interface ThumbInfo {
  v: string // changes when the frame does, so the browser can keep the picture
  padded: boolean // the video sits on its background instead of filling the frame
  bg: string | null // the background as CSS; null: a picture (part=bg), or none
  bgV: string | null // set when the background is a picture
}

const hash = (s: string) => createHash('sha1').update(s).digest('hex').slice(0, 16)
const okName = (n: string) => !!n && !n.startsWith('.') && !/[\\/]/.test(n)

function videoOf(media: string): { file: string; duration: number } | null {
  if (!okName(media)) return null
  const dir = path.join(RECORDINGS, media)
  try {
    const v = (JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as { video: { file: string; duration?: number } }).video
    const file = path.join(dir, v.file)
    return file.startsWith(dir + path.sep) && fs.existsSync(file) ? { file, duration: v.duration ?? 0 } : null
  } catch {
    return null
  }
}

// The longest clip says the most about a project (its first is often a title card). A quarter in
// is past any fade or empty start.
export function thumbClip<C extends ClipLike>(clips: C[], durationOf: (media: string) => number): { clip: C; t: number } | null {
  let best: { clip: C; t: number; len: number } | null = null
  for (const clip of clips) {
    const start = clip.edit?.trim?.start ?? 0
    const len = Math.max(0, (clip.edit?.trim?.end ?? durationOf(String(clip.media))) - start)
    if (!best || len > best.len) best = { clip, t: Math.round((start + len * 0.25) * 10) / 10, len }
  }
  return best && { clip: best.clip, t: best.t }
}

function frameOf(name: string, spec: SpecLike) {
  const clips = (Array.isArray(spec?.clips) ? spec.clips : [{ media: name, edit: spec?.edit }]) as ClipLike[]
  const usable = clips.filter((c) => c && videoOf(String(c.media)))
  const pick = thumbClip(usable, (m) => videoOf(m)?.duration ?? 0)
  if (!pick) return null
  const { file } = videoOf(String(pick.clip.media))!
  const st = fs.statSync(file)
  return { file, t: pick.t, clip: pick.clip, v: hash(`${file}|${st.size}|${st.mtimeMs}|${pick.t}|${W}`) }
}

const COLOR = /^#[0-9a-f]{3,8}$/i
const colorOr = (c: unknown, d: string) => (typeof c === 'string' && COLOR.test(c) ? c : d)

// Never throws: a project whose thumbnail can't be worked out still has to be in the list.
export function thumbInfo(name: string, spec: SpecLike): ThumbInfo | null {
  try {
    const f = frameOf(name, spec)
    if (!f) return null
    const look = spec?.look as Record<string, unknown> | undefined
    const padded = !!look && (Number(look.padding) > 0 || !!f.clip.cover?.enabled || !!f.clip.device || !!f.clip.box)
    const image = padded && look?.kind === 'image' && typeof look.image === 'string' && look.image ? look.image : null
    const bg =
      !padded || image
        ? null
        : look?.kind === 'solid'
          ? colorOr(look.solid, '#1f1f28')
          : `linear-gradient(${Number(look?.angle ?? 135) || 0}deg, ${colorOr(look?.colorA, '#7f7fd5')}, ${colorOr(look?.colorB, '#86a8e7')})`
    return { v: f.v, padded, bg, bgV: image ? hash(`${image}|${W}`) : null }
  } catch {
    return null
  }
}

// A background picture as a file ffmpeg can read, or the SVG itself (which ffmpeg can't).
function backgroundSource(image: string): { file: string } | { data: Buffer; svg: boolean } | null {
  const m = /^data:(image\/[\w.+-]+)(?:;[\w=-]+)*?(;base64)?,(.*)$/s.exec(image)
  if (m) return { data: m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3])), svg: m[1] === 'image/svg+xml' }
  if (!image.startsWith('/recordings/')) return null
  const file = path.resolve(RECORDINGS, decodeURIComponent(image.slice('/recordings/'.length).split('?')[0]))
  return file.startsWith(RECORDINGS + path.sep) && fs.existsSync(file) ? { file } : null
}

// At most three at a time, so a long list's first load doesn't take over the Mac.
let running = 0
const waiting: (() => void)[] = []
async function ffmpeg(args: string[], input?: Buffer) {
  if (running >= 3) await new Promise<void>((r) => waiting.push(r))
  running++
  try {
    await new Promise<void>((resolve, reject) => {
      const p = spawn('ffmpeg', ['-v', 'error', '-y', ...args], { stdio: [input ? 'pipe' : 'ignore', 'ignore', 'ignore'] })
      p.stdin?.on('error', () => {}) // it can stop reading once it has the picture
      p.stdin?.end(input)
      p.on('error', reject)
      p.on('close', (c) => (c === 0 ? resolve() : reject(new Error('ffmpeg failed'))))
    })
  } finally {
    running--
    waiting.shift()?.()
  }
}

const making = new Map<string, Promise<string>>()
function thumbFile(v: string, input: string[], data?: Buffer): Promise<string> {
  const out = path.join(THUMBS, `${v}.jpg`)
  if (fs.existsSync(out)) return Promise.resolve(out)
  let p = making.get(v)
  if (!p) {
    p = (async () => {
      fs.mkdirSync(THUMBS, { recursive: true })
      const tmp = `${out}.${process.pid}.tmp`
      try {
        await ffmpeg([...input, '-frames:v', '1', '-vf', `scale=${W}:-2`, '-q:v', '4', '-f', 'mjpeg', tmp], data)
        fs.renameSync(tmp, out)
      } finally {
        fs.rmSync(tmp, { force: true })
      }
      return out
    })().finally(() => making.delete(v))
    making.set(v, p)
  }
  return p
}

export function readFolders(): Folder[] {
  try {
    return cleanFolders(JSON.parse(fs.readFileSync(FOLDERS, 'utf8')))
  } catch {
    return []
  }
}
function writeFolders(f: Folder[]) {
  fs.mkdirSync(PROJECTS, { recursive: true })
  const tmp = `${FOLDERS}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(f, null, 2))
  fs.renameSync(tmp, FOLDERS)
}
// A project was renamed (to) or deleted (null): its folder follows.
export function folderFollows(from: string, to: string | null) {
  const all = readFolders()
  if (!all.some((f) => f.projects.includes(from))) return
  writeFolders(to === null ? all.map((f) => ({ ...f, projects: f.projects.filter((p) => p !== from) })) : renameInFolders(all, from, to))
}

export function projectListPlugin(): Plugin {
  return {
    name: 'demo-studio-project-list',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const json = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        if (url.pathname === '/api/project-folders') {
          if (req.method === 'GET') return json(200, readFolders())
          if (req.method === 'PUT') {
            const chunks: Buffer[] = []
            let size = 0
            req.on('data', (c: Buffer) => {
              size += c.length
              if (size <= MAX_FOLDERS_BYTES) chunks.push(c)
            })
            req.on('end', () => {
              if (size > MAX_FOLDERS_BYTES) return json(413, { error: 'Too big' })
              try {
                const v = JSON.parse(Buffer.concat(chunks).toString('utf8'))
                if (!Array.isArray(v)) return json(400, { error: 'Needs a list of folders' })
                const folders = cleanFolders(v)
                writeFolders(folders)
                json(200, folders)
              } catch {
                json(400, { error: "Couldn't save the folders" })
              }
            })
            return
          }
        }
        const th = url.pathname.match(/^\/api\/projects\/([^/]+)\/thumb$/)
        if (th && req.method === 'GET') {
          const send = (type: string, body: Buffer) => {
            res.setHeader('Content-Type', type)
            // An address with its own `v` never changes what it shows.
            res.setHeader('Cache-Control', url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache')
            res.setHeader('Content-Security-Policy', "default-src 'none'; img-src data:; style-src 'unsafe-inline'")
            res.end(body)
          }
          void (async () => {
            const name = decodeURIComponent(th[1])
            if (!okName(name)) return json(400, { error: 'Bad name' })
            let spec: SpecLike = null
            try {
              spec = JSON.parse(fs.readFileSync(path.join(PROJECTS, `${name}.json`), 'utf8'))
            } catch {
              /* a recording with no project file yet */
            }
            if (url.searchParams.get('part') === 'bg') {
              const image = (spec?.look as { image?: unknown } | undefined)?.image
              const src = typeof image === 'string' ? backgroundSource(image) : null
              if (!src) return json(404, { error: 'No background picture' })
              if ('data' in src && src.svg) return send('image/svg+xml', src.data)
              const v = hash(`${String(image)}|${W}`)
              const f = 'file' in src ? await thumbFile(v, ['-i', src.file]) : await thumbFile(v, ['-i', 'pipe:0'], src.data)
              return send('image/jpeg', fs.readFileSync(f))
            }
            const f = frameOf(name, spec)
            if (!f) return json(404, { error: 'No picture' })
            send('image/jpeg', fs.readFileSync(await thumbFile(f.v, ['-ss', String(f.t), '-i', f.file])))
          })().catch(() => json(500, { error: "Couldn't make the thumbnail" }))
          return
        }
        next()
      })
    },
  }
}

/** The recordings a project only plays the sound of (edit.audio). Without these, trashing such a
    recording from the sidebar silenced that part of the project. */
export function soundMediaOf(spec: unknown): string[] {
  const audio = (spec as { edit?: { audio?: unknown } } | null)?.edit?.audio
  if (!Array.isArray(audio)) return []
  return [...new Set(audio.map((a) => (a as { media?: unknown } | null)?.media).filter((m): m is string => typeof m === 'string'))]
}
