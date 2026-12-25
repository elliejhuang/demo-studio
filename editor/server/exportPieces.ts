// How an export is shared out. The finished video is cut into pieces: stretches of untouched footage, encoded straight
// from the recording by ffmpeg, and stretches with something on them, drawn frame by frame in Chrome. Several of each are
// made at once, every piece is a file of its own, and they are joined without encoding again. Finished pieces are kept, so
// exporting the same project after a change only makes the pieces that changed.
import { execFile, spawn } from 'node:child_process'
import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import type { PlainRun } from '../src/plainRun.ts'
import { MIN_RUN } from './plainFootage.ts'
import { mustHave } from './exportPages.ts'

export const DRAWN_FRAMES = 240 // the most one drawn piece has: small, so browsers share the work evenly
export const PLAIN_FRAMES = 1800 // and one straight from the recording

export interface Piece {
  from: number // first frame
  to: number // one past the last
  run?: PlainRun // straight from this footage; left out: drawn
}

// The whole video in order as pieces. `runs` are the untouched stretches, in order.
export function planPieces(runs: PlainRun[], total: number, fps: number, most = { drawn: DRAWN_FRAMES, plain: PLAIN_FRAMES }): Piece[] {
  const out: Piece[] = []
  const split = (from: number, to: number, size: number, run?: PlainRun) => {
    // Untouched footage is cut every `size` frames from its start, so a longer or shorter stretch keeps its first pieces.
    const n = Math.ceil((to - from) / size)
    for (let k = 0; k < n; k++) {
      const a = run ? from + k * size : from + Math.floor((k * (to - from)) / n)
      const b = run ? Math.min(to, a + size) : from + Math.floor(((k + 1) * (to - from)) / n)
      out.push({ from: a, to: b, ...(run ? { run: { ...run, from: a, to: b, t: run.t + ((a - run.from) / fps) * run.rate } } : {}) })
    }
  }
  let at = 0
  for (const run of runs) {
    if (run.to - run.from < MIN_RUN) continue
    if (run.from > at) split(at, run.from, most.drawn)
    split(run.from, run.to, most.plain, run)
    at = run.to
  }
  if (at < total) split(at, total, most.drawn)
  return out
}

// How many browsers draw at once: not more than there is drawing for, and few when memory is short (each takes about 500 MB).
export function drawers(frames: number, cores: number, gb: number): number {
  const most = Math.max(1, Math.min(4, Math.floor(cores / 2), Math.floor(gb / 5)))
  return Math.max(1, Math.min(most, Math.ceil(frames / 60)))
}

// Runs every job, `width` at a time in order. The first failure stops new ones from starting and is thrown.
export async function pool<T>(jobs: T[], width: number, work: (job: T, worker: number) => Promise<void>): Promise<void> {
  let next = 0
  let failed: { error: unknown } | null = null
  const worker = async (w: number) => {
    while (next < jobs.length && !failed) {
      try {
        await work(jobs[next++], w)
      } catch (error) {
        failed ??= { error }
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(width, jobs.length) }, (_, w) => worker(w)))
  if (failed) throw (failed as { error: unknown }).error
}

// ---- Encoding ---------------------------------------------------------------------------------
const COLOURS = ['-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']
// Both measured on vlog footage to be as close to it as the "medium, CRF 16" exports used before (SSIM 0.993): the Mac's own encoder,
// which leaves the processor free, and x264 for a machine without it. All pieces of a video use the same one: they are joined as they are.
const HARDWARE = ['-c:v', 'h264_videotoolbox', '-q:v', '80', '-profile:v', 'high', '-g', '60', ...COLOURS]
const SOFTWARE = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', ...COLOURS]

let hardware: Promise<boolean> | null = null
export async function encoder(): Promise<string[]> {
  if (process.env.EXPORT_ENCODER === 'x264' || process.arch !== 'arm64') return SOFTWARE
  hardware ??= new Promise((resolve) =>
    execFile('ffmpeg', ['-nostdin', '-v', 'error', '-f', 'lavfi', '-i', 'color=s=640x360:d=0.2', ...HARDWARE, '-f', 'null', '-'], { timeout: 15000 }, (e) => resolve(!e)),
  )
  return (await hardware) ? HARDWARE : SOFTWARE
}

// An ffmpeg that ends well or throws its last line of complaint. `live` lets the export stop it.
export function ff(args: string[], live: Set<ReturnType<typeof spawn>>): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] })
    live.add(p)
    let err = ''
    p.stderr.on('data', (d) => (err = (err + d).slice(-4000)))
    p.on('error', reject)
    p.on('close', (c) => {
      live.delete(p)
      if (c === 0) resolve()
      else reject(new Error(`ffmpeg failed: ${err.trim().split('\n').pop() || 'it was stopped'}`))
    })
  })
}

// An ffmpeg that takes JPEG pictures one by one. `send` waits while its pipe is full; `ended` throws if it failed.
export function pictureEncoder(args: string[], live: Set<ReturnType<typeof spawn>>) {
  const p = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', ...args], { stdio: ['pipe', 'ignore', 'pipe'] })
  live.add(p)
  let err = ''
  p.stderr.on('data', (d) => (err = (err + d).slice(-4000)))
  p.stdin.on('error', () => {})
  const closed = new Promise<number>((resolve) => p.on('close', (c) => resolve(c ?? 1)))
  const failure = () => new Error(`ffmpeg failed: ${err.trim().split('\n').pop() || 'it stopped early'}`)
  const ended = closed.then((c) => {
    live.delete(p)
    if (c !== 0) throw failure()
  })
  ended.catch(() => {}) // reported where it is awaited
  const send = async (jpg: Buffer) => {
    // Room in the pipe again, or ffmpeg gone (which would never drain).
    if (p.exitCode === null && !p.signalCode && !p.stdin.write(jpg)) await Promise.race([new Promise((r) => p.stdin.once('drain', r)), closed])
    if (p.exitCode !== null || p.signalCode) {
      await closed
      throw failure()
    }
  }
  return { stdin: p.stdin, send, ended, kill: () => p.kill('SIGKILL') }
}

export const partFile = (dir: string, k: number) => path.join(dir, `${String(k).padStart(3, '0')}.mp4`)

// The pieces end to end in one file, the encoded pictures copied as they are.
export async function joinParts(dir: string, parts: Piece[], out: string) {
  const list = path.join(dir, 'list.txt')
  fs.writeFileSync(list, parts.map((_, k) => `file '${path.basename(partFile(dir, k))}'\n`).join(''))
  try {
    await ff(['-nostdin', '-nostats', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v', '-c', 'copy', '-movflags', '+faststart', out], new Set())
    await mustHave(out, parts[parts.length - 1].to)
  } catch (e) {
    throw new Error(`Joining the pieces of the video failed. ${e instanceof Error ? e.message : e}`)
  }
}

// ---- Kept pieces ------------------------------------------------------------------------------
const MOST_BYTES = 4e9
const LEAVE_FREE = 12e9 // of the disk

export const keyOf = (...what: unknown[]) => crypto.createHash('sha256').update(JSON.stringify(what)).digest('hex').slice(0, 40)

// A recording's file, as it is now.
export const stamp = (file: string) => {
  const s = fs.statSync(file)
  return `${path.basename(path.dirname(file))}|${s.size}|${s.mtimeMs}`
}

// The code that draws and encodes: any change to it makes every piece again.
export function codeStamp(dirs: string[]): string {
  const h = crypto.createHash('sha256')
  for (const d of dirs)
    for (const f of (fs.statSync(d).isDirectory() ? fs.readdirSync(d, { recursive: true }).map((x) => path.join(d, String(x))).sort() : [d]))
      if (fs.statSync(f).isFile()) h.update(f).update(fs.readFileSync(f))
  return h.digest('hex')
}

// Takes a piece from the store, or null. A hard link where possible: no copy, and clearing the store can't take it away mid-export.
export function takeKept(store: string, key: string, dest: string): boolean {
  const f = path.join(store, `${key}.mp4`)
  try {
    fs.linkSync(f, dest)
    const now = new Date()
    fs.utimesSync(f, now, now) // used just now
    return true
  } catch {
    return false
  }
}

export function keep(store: string, key: string, file: string) {
  try {
    fs.mkdirSync(store, { recursive: true })
    fs.linkSync(file, path.join(store, `${key}.mp4`))
  } catch {
    /* already there, or a full disk: it's made again next time */
  }
}

// Drops the pieces used longest ago until the store is small enough and the disk has room.
export function tidyStore(store: string, most = MOST_BYTES, leave = LEAVE_FREE) {
  try {
    const list = fs.readdirSync(store).filter((f) => /^[0-9a-f]{40}\.mp4$/.test(f)).map((f) => ({ f: path.join(store, f), s: fs.statSync(path.join(store, f)) }))
    list.sort((a, b) => a.s.mtimeMs - b.s.mtimeMs)
    const disk = fs.statfsSync(store)
    let size = list.reduce((n, x) => n + x.s.size, 0)
    let free = disk.bavail * disk.bsize
    for (const x of list) {
      if (size <= most && free >= leave) break
      fs.rmSync(x.f, { force: true })
      size -= x.s.size
      free += x.s.size
    }
  } catch {
    /* no store yet */
  }
}
