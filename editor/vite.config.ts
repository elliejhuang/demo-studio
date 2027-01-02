import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'
import { extrasPlugin, makeGif } from './extras.server.ts'
import { headerPlugin } from './header.server.ts'
import { folderFollows, projectListPlugin, thumbInfo, type ThumbInfo, soundMediaOf } from './projectList.server.ts'
import { GIF_FPS, gifWidth } from './src/gif.ts'
import { HOME } from './server/home.ts'
import { cameraRecording, takeFile, voiceOf } from './server/takes.ts'
import { captionsPlugin, writeCaptionsSrt } from './server/captions.ts'
import { grabFrame, writeDescription, writeThumbnail } from './server/youtube.ts'
import { exportPages, keepData, mustHave, steady, type Kept } from './server/exportPages.ts'
import { codeStamp, drawers, encoder, ff, joinParts, keep, keyOf, partFile, pictureEncoder, planPieces, pool, stamp, takeKept, tidyStore, type Piece } from './server/exportPieces.ts'
import { footageArgs, usable, videoFile } from './server/plainFootage.ts'
import { ffmpegRun, mixSound, type AudioPlan, type MixSource } from './server/mixSound.ts'
import { stripsPlugin } from './server/strips.ts'
import { keepBefore, sizeOf } from './server/autoVersions.ts'
import { facesPlugin } from './server/faces.ts'
import type { PlainRun } from './src/plainRun.ts'

const HERE = import.meta.dirname
const RECORDINGS = path.join(HOME, 'recordings')
const PROJECTS = path.join(HOME, 'projects')
const OUTPUTS = path.join(HOME, 'outputs')
const AUDIO = path.join(HOME, 'audio')
const BUILTIN_SOUNDS = path.resolve(HERE, 'public/sounds')
const MAX_AUDIO_BYTES = 60 * 1024 * 1024
const AUDIO_EXT = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.oga', '.flac', '.aif', '.aiff', '.webm']
const AUDIO_TYPES: Record<string, string> = {
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg', '.flac': 'audio/flac', '.aif': 'audio/aiff', '.aiff': 'audio/aiff', '.webm': 'audio/webm',
}
const CHROME = process.env.DEMO_STUDIO_CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
// Loaded by the first export, not at the start: it's a third of the time the server took to come up.
const chrome = async () => (await import('playwright-core')).chromium
const MAX_PROJECT_BYTES = 25 * 1024 * 1024

const VIDEO_EXT = ['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi']
const IMAGE_EXT = ['.png', '.jpg', '.jpeg', '.heic', '.heif', '.webp', '.tif', '.tiff', '.bmp']
// An imported image becomes a still clip this long; trim it shorter, or slow it down for longer.
const STILL_SECONDS = 10

function run(cmd: string, args: string[]) {
  return new Promise<string>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    let err = ''
    p.stdout.on('data', (d) => (out += d))
    // Only the end of what it says is kept. A command stuck repeating an error (ffmpeg looping a
    // picture it can't decode) is stopped instead of filling memory until the server falls over.
    let said = 0
    p.stderr.on('data', (d) => {
      said += d.length
      err = (err + d).slice(-8192)
      if (said > 4_000_000) p.kill('SIGKILL')
    })
    p.on('error', reject)
    p.on('close', (c) => (c === 0 ? resolve(out) : reject(new Error(err.trim().split('\n').pop() || `${cmd} failed`))))
  })
}

interface Probe {
  streams: { codec_type: string; codec_name: string; width?: number; height?: number; pix_fmt?: string; avg_frame_rate?: string; side_data_list?: { rotation?: number }[]; tags?: { rotate?: string } }[]
  format: { duration?: string }
}

// events.json for a recording with no cursor or clicks: an imported video or image.
function writeEvents(dir: string, source: { kind: string; title: string; file: string; clip?: boolean }, width: number, height: number, fps: number, duration: number, hasAudio: boolean) {
  const events = {
    version: 1,
    createdAt: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
    recorder: 'import',
    source,
    video: { file: 'recording.mp4', width, height, fps, duration, codec: 'h264', cursorInVideo: true, hasAudio },
    stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 },
    events: [],
  }
  fs.writeFileSync(path.join(dir, 'events.json'), JSON.stringify(events, null, 2))
}

// An image as a still recording: recordings/<name>/recording.mp4, STILL_SECONDS long at 30 fps,
// at most 3840 px on its long side, with an events.json saying it's an image.
async function makeStill(image: string, name: string, source: { kind: string; title: string; file: string; clip?: boolean }, seconds = STILL_SECONDS) {
  const dir = path.join(RECORDINGS, name)
  fs.mkdirSync(dir)
  const out = path.join(dir, 'recording.mp4')
  try {
    // A file that isn't a picture fails here, quickly, instead of in the loop below.
    const probe = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', image])) as Probe
    if (!probe.streams.some((st) => st.codec_type === 'video' && st.width && st.height)) throw new Error('no picture')
    await run('ffmpeg', ['-y', '-v', 'error', '-xerror', '-loop', '1', '-framerate', '30', '-t', String(seconds), '-i', image,
      '-vf', 'scale=w=min(iw\\,3840):h=min(ih\\,3840):force_original_aspect_ratio=decrease:force_divisible_by=2,format=yuv420p',
      '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '16', '-movflags', '+faststart', out])
    const done = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', out])) as Probe
    const dv = done.streams.find((st) => st.codec_type === 'video')
    if (!dv?.width || !dv.height) throw new Error('no picture')
    writeEvents(dir, source, dv.width, dv.height, 30, seconds, false)
  } catch {
    // Nothing half-made is left behind (an empty recording would show in the list).
    fs.rmSync(dir, { recursive: true, force: true })
    throw new Error("That image couldn't be read.")
  }
}

// A free recording name starting with `base`.
function freeRecordingName(base: string) {
  let name = base
  for (let i = 2; fs.existsSync(path.join(RECORDINGS, name)); i++) name = `${base} ${i}`
  return name
}

// Freeze frame: the frame of recording `media` at time t as a still recording of its own (a clip,
// so it never shows in the sidebar). The editor puts 2 s of it in the project.
async function freezeFrame(media: string, t: number) {
  const vf = videoFileOf(media)
  if (!vf) throw new Error('No such recording')
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-freeze-'))
  try {
    const png = path.join(tmpDir, 'frame.png')
    await run('ffmpeg', ['-y', '-v', 'error', '-ss', Math.max(0, t).toFixed(3), '-i', vf, '-frames:v', '1', png])
    // Right at the end there may be no frame left to decode: take the last one instead.
    if (!fs.existsSync(png)) await run('ffmpeg', ['-y', '-v', 'error', '-sseof', '-0.2', '-i', vf, '-update', '1', png])
    if (!fs.existsSync(png)) throw new Error('No frame there')
    const name = freeRecordingName(`${media.slice(0, 60)} frame`)
    fs.mkdirSync(RECORDINGS, { recursive: true })
    await makeStill(png, name, { kind: 'image', title: 'Freeze frame', file: `${media} @ ${t.toFixed(2)}s`, clip: true })
    return name
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

// Colour statistics of a few frames between from and to (recording time) for Auto colour:
// ffmpeg's signalstats on a small copy of each frame. See autoColor in editor/src/vlog.ts.
async function colorStats(media: string, from: number, to: number) {
  const vf = videoFileOf(media)
  if (!vf) throw new Error('No such recording')
  const n = 5
  const at = Array.from({ length: n }, (_, k) => from + ((to - from) * (k + 0.5)) / n)
  const one = async (t: number) => {
    const out = await run('ffmpeg', ['-v', 'error', '-ss', t.toFixed(3), '-i', vf, '-frames:v', '1', '-vf', 'scale=320:-2,signalstats,metadata=print:file=-', '-f', 'null', '-']).catch(() => '')
    const v = (k: string) => Number(out.match(new RegExp(`lavfi\\.signalstats\\.${k}=([\\d.]+)`))?.[1])
    return { yavg: v('YAVG'), ylow: v('YLOW'), yhigh: v('YHIGH'), satavg: v('SATAVG'), uavg: v('UAVG'), vavg: v('VAVG') }
  }
  return (await Promise.all(at.map(one))).filter((s) => Object.values(s).every((x) => Number.isFinite(x)))
}

// Saves an uploaded video (or an image, as a still clip) as a new recording: recordings/<name>/recording.mp4 plus an
// events.json with no cursor or clicks. Anything the browser and the export can't rely on
// (not H.264, not 4:2:0, rotated phone video) is converted; the sound becomes AAC.
async function importVideo(req: import('node:http').IncomingMessage, original: string, asClip = false, stillSeconds = STILL_SECONDS) {
  const ext = path.extname(original).toLowerCase()
  const isImage = IMAGE_EXT.includes(ext)
  if (!VIDEO_EXT.includes(ext) && !isImage) throw new Error(`Use a video (${VIDEO_EXT.join(', ')}) or an image (${IMAGE_EXT.join(', ')}).`)
  const base = path.basename(original, path.extname(original)).replace(/[\/\\:*?"<>|]+/g, ' ').replace(/^\.+/, '').trim().slice(0, 80) || 'Imported video'
  const name = freeRecordingName(base)
  fs.mkdirSync(RECORDINGS, { recursive: true })
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-import-'))
  const src = path.join(tmpDir, `source${ext}`)
  try {
    await new Promise<void>((resolve, reject) => {
      const w = fs.createWriteStream(src)
      req.pipe(w)
      w.on('finish', resolve)
      w.on('error', reject)
      req.on('error', reject)
    })
    if (!fs.statSync(src).size) throw new Error('The file was empty.')
    if (isImage) {
      // HEIC from an iPhone: let macOS turn it into a PNG first (sips applies its rotation).
      let still = src
      if (ext === '.heic' || ext === '.heif') {
        still = path.join(tmpDir, 'still.png')
        await run('sips', ['-s', 'format', 'png', src, '--out', still]).catch(() => {
          throw new Error("That image couldn't be read.")
        })
      }
      await makeStill(still, name, { kind: 'image', title: base, file: path.basename(original), ...(asClip ? { clip: true } : {}) }, stillSeconds)
      return name
    }
    const probe = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', src]).catch(() => {
      throw new Error("That file couldn't be read as a video.")
    })) as Probe
    const v = probe.streams.find((st) => st.codec_type === 'video')
    if (!v || !v.width || !v.height) throw new Error('That file has no video in it.')
    const a = probe.streams.find((st) => st.codec_type === 'audio')
    const rotation = Math.abs(Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0)) % 360
    const copyVideo = v.codec_name === 'h264' && v.pix_fmt === 'yuv420p' && rotation === 0 && ['.mp4', '.mov', '.m4v'].includes(ext)
    const dir = path.join(RECORDINGS, name)
    fs.mkdirSync(dir)
    const out = path.join(dir, 'recording.mp4')
    const args = ['-y', '-v', 'error', '-i', src, '-map', '0:v:0']
    if (a) args.push('-map', '0:a:0')
    if (copyVideo) args.push('-c:v', 'copy')
    else args.push('-c:v', 'libx264', '-preset', 'veryfast', '-crf', '18', '-pix_fmt', 'yuv420p', '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2')
    if (a) args.push('-c:a', 'aac', '-b:a', '192k', '-ac', '2')
    args.push('-movflags', '+faststart', out)
    try {
      await run('ffmpeg', args)
    } catch (e) {
      fs.rmSync(dir, { recursive: true, force: true })
      throw new Error(`Converting the video failed: ${(e as Error).message}`)
    }
    // Read the result back: conversion applies any rotation, so this is what plays.
    const done = JSON.parse(await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', out])) as Probe
    const dv = done.streams.find((st) => st.codec_type === 'video')!
    const [fn, fd] = (dv.avg_frame_rate ?? '30/1').split('/').map(Number)
    let width = dv.width!
    let height = dv.height!
    const outRot = Math.abs(Number(dv.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? 0)) % 180
    if (outRot === 90) [width, height] = [height, width]
    writeEvents(dir, { kind: 'import', title: base, file: path.basename(original), ...(asClip ? { clip: true } : {}) }, width, height, fd ? Math.round((fn / fd) * 100) / 100 : 30, Number(done.format.duration ?? 0), done.streams.some((st) => st.codec_type === 'audio'))
    return name
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  }
}

// ---- Projects ----------------------------------------------------------------------
// A project is projects/<name>.json. Version 3 files list their clips (recordings by folder
// name); version 1 and 2 files, and a recording with no file yet, edit the one recording
// with the project's name. See docs/edit-spec.md.
type Spec = { version?: number; clips?: { media?: unknown }[]; layers?: unknown } & Record<string, unknown>

function readSpec(name: string): Spec | null {
  try {
    const v = JSON.parse(fs.readFileSync(path.join(PROJECTS, `${name}.json`), 'utf8'))
    return v && typeof v === 'object' ? v : null
  } catch {
    return null
  }
}
const isV3 = (s: Spec | null): s is Spec & { clips: { media: string }[] } => !!s && s.version === 3 && Array.isArray(s.clips)
const hasRecording = (m: string) => fs.existsSync(path.join(RECORDINGS, m, 'events.json'))
// A file imported as a clip of a project (source.clip in its events.json) isn't a project of
// its own, even once no project uses it any more.
function importedAsClip(m: string) {
  try {
    return JSON.parse(fs.readFileSync(path.join(RECORDINGS, m, 'events.json'), 'utf8'))?.source?.clip === true
  } catch {
    return false
  }
}
// The recordings a project's clips use.
function mediaOf(name: string, spec = readSpec(name)): string[] {
  return isV3(spec) ? [...new Set(spec.clips.map((c) => String(c.media)))] : [name]
}
// The recordings a project's layers use. A layer can show any recording, including one
// that is a project of its own, so only files imported for a project count as its own.
function layerMediaOf(spec: Spec | null): string[] {
  if (!isV3(spec) || !Array.isArray(spec.layers)) return []
  return [...new Set((spec.layers as { media?: unknown }[]).filter((l) => l && typeof l.media === 'string').map((l) => String(l.media)))]
}
// Everything a project needs: its clips' recordings, its layers' and its detached sound's.
const allMediaOf = (name: string, spec = readSpec(name)) => [...new Set([...mediaOf(name, spec), ...layerMediaOf(spec), ...soundMediaOf(spec)])]
function projectFiles(): string[] {
  return fs.existsSync(PROJECTS) ? fs.readdirSync(PROJECTS).filter((f) => f.endsWith('.json') && !f.startsWith('.')).map((f) => f.slice(0, -5)) : []
}
// When a project was made, for the sidebar's order: when its first recording was recorded or
// imported (a folder's creation time, which renames and saves leave alone, so the list doesn't
// reshuffle while you edit). The project file's own time is the fallback; it changes on every
// save, so it is only used when none of the recordings can be found.
// When a project was last saved. The list puts the latest first.
function editedAt(name: string, spec: unknown): number {
  const at = Date.parse(String((spec as { updatedAt?: unknown } | null)?.updatedAt ?? ''))
  if (Number.isFinite(at)) return at
  try {
    return fs.statSync(path.join(PROJECTS, `${name}.json`)).mtimeMs
  } catch {
    return 0
  }
}

function createdAt(name: string, media: string[]): number {
  let t = Infinity
  for (const m of media) {
    if (badName(m)) continue
    try {
      const st = fs.statSync(path.join(RECORDINGS, m))
      t = Math.min(t, st.birthtimeMs || st.mtimeMs)
    } catch {
      /* a missing recording doesn't count */
    }
  }
  if (Number.isFinite(t)) return t
  try {
    const st = fs.statSync(path.join(PROJECTS, `${name}.json`))
    return st.birthtimeMs || st.mtimeMs
  } catch {
    return 0
  }
}
// Projects other than `except` that use recording m.
function usersOf(m: string, except: string): string[] {
  return projectFiles().filter((n) => n !== except && allMediaOf(n).includes(m))
}
const badName = (to: string) => !to || to.startsWith('.') || /[\\/:]/.test(to) || to.length > 120
function moveToTrash(src: string, name: string) {
  const trash = path.join(os.homedir(), '.Trash')
  let dest = path.join(trash, name)
  if (fs.existsSync(dest)) dest += `-${Date.now()}`
  fs.renameSync(src, dest)
  return dest
}
// Keeps a version 1 or 2 file as a version before it is first saved as version 3, so the
// upgrade never loses anything.
function snapshotLegacy(name: string, prev: Spec) {
  const dir = path.join(PROJECTS, `${name}.versions`)
  const nums = fs.existsSync(dir) ? fs.readdirSync(dir).map((f) => Number(f.match(/^v(\d+)\.json$/)?.[1] ?? 0)) : []
  const n = Math.max(0, ...nums) + 1
  fs.mkdirSync(dir, { recursive: true })
  const snap = { n, label: 'Before the multi-clip upgrade (version 2 file)', createdAt: new Date().toISOString(), spec: prev }
  fs.writeFileSync(path.join(dir, `v${n}.json`), JSON.stringify(snap, null, 2))
}
const readJsonBody = (req: import('node:http').IncomingMessage) =>
  new Promise<Record<string, unknown>>((resolve) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => {
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
        resolve(v && typeof v === 'object' ? v : {})
      } catch {
        resolve({})
      }
    })
  })

// ---- Sound analysis ------------------------------------------------------------------
// A recording's sound as a waveform (peaks, 100 a second) and its pauses (ffmpeg's
// silencedetect), for the timeline and "Remove pauses". Worked out once per file and kept
// in the system's temp folder, keyed by the file's size and time, so nothing is written to recordings/.
const PEAKS_PER_SECOND = 100
const ANALYSIS_DIR = path.join(os.tmpdir(), 'demo-studio-analysis')
const analysis = new Map<string, Promise<unknown>>()

// The recording's video file, if it's a real recording with sound.
function soundFileOf(name: string): string | null {
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) return null
  const dir = path.join(RECORDINGS, name)
  try {
    const ev = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as { video: { file: string; hasAudio?: boolean } }
    const f = path.join(dir, ev.video.file)
    if (!ev.video.hasAudio || !dir.startsWith(RECORDINGS + path.sep) || !f.startsWith(dir + path.sep) || !fs.existsSync(f)) return null
    return f
  } catch {
    return null
  }
}

function cached<T>(file: string, what: string, make: () => Promise<T>): Promise<T> {
  const st = fs.statSync(file)
  const key = `${file}|${st.size}|${st.mtimeMs}|${what}`
  let p = analysis.get(key) as Promise<T> | undefined
  if (p) return p
  const disk = path.join(ANALYSIS_DIR, `${createHash('sha1').update(key).digest('hex')}.json`)
  p = (async () => {
    try {
      return JSON.parse(fs.readFileSync(disk, 'utf8')) as T
    } catch {
      const v = await make()
      try {
        fs.mkdirSync(ANALYSIS_DIR, { recursive: true })
        fs.writeFileSync(disk, JSON.stringify(v))
      } catch {
        /* the cache is only a speed-up */
      }
      return v
    }
  })()
  p.catch(() => analysis.delete(key))
  analysis.set(key, p)
  return p
}

// Peaks of the sound, 0 to 1, PEAKS_PER_SECOND a second (mono, the loudest sample in each).
function peaksOf(file: string) {
  return cached(file, 'peaks', () =>
    new Promise<{ rate: number; peaks: number[] }>((resolve, reject) => {
      const RATE = 8000
      const per = RATE / PEAKS_PER_SECOND
      const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { stdio: ['ignore', 'pipe', 'pipe'] })
      const peaks: number[] = []
      let cur = 0
      let n = 0
      let carry: Buffer | null = null
      p.stdout.on('data', (d: Buffer) => {
        const b = carry ? Buffer.concat([carry, d]) : d
        const whole = b.length - (b.length % 2)
        for (let i = 0; i < whole; i += 2) {
          const v = Math.abs(b.readInt16LE(i))
          if (v > cur) cur = v
          if (++n >= per) {
            peaks.push(Math.round((cur / 32768) * 1000) / 1000)
            cur = 0
            n = 0
          }
        }
        carry = whole < b.length ? b.subarray(whole) : null
      })
      p.on('error', reject)
      p.on('close', (c) => {
        if (c !== 0) return reject(new Error('Reading the sound failed'))
        if (n > 0) peaks.push(Math.round((cur / 32768) * 1000) / 1000)
        resolve({ rate: PEAKS_PER_SECOND, peaks })
      })
    }),
  )
}

// The pauses in the sound: stretches quieter than `noise` dB for at least `min` seconds. With
// `voice`, only the voice band (300 to 3400 Hz) is listened to, so a low hum or the bass of music
// under the talking doesn't hide the gaps between words, and hiss above it doesn't either.
function silencesOf(file: string, noise: number, min: number, voice = false) {
  return cached(file, `silence ${noise} ${min}${voice ? ' voice' : ''}`, async () => {
    const af = `${voice ? 'highpass=f=300,lowpass=f=3400,' : ''}silencedetect=noise=${noise}dB:d=${min}`
    const out = await new Promise<string>((resolve, reject) => {
      const p = spawn('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-vn', '-af', af, '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] })
      let err = ''
      // Only the end of what it says is kept. A command stuck repeating an error (ffmpeg looping a
    // picture it can't decode) is stopped instead of filling memory until the server falls over.
    let said = 0
    p.stderr.on('data', (d) => {
      said += d.length
      err = (err + d).slice(-8192)
      if (said > 4_000_000) p.kill('SIGKILL')
    })
      p.on('error', reject)
      p.on('close', (c) => (c === 0 ? resolve(err) : reject(new Error('Finding the pauses failed'))))
    })
    const list: { start: number; end: number }[] = []
    let start: number | null = null
    for (const line of out.split('\n')) {
      const a = line.match(/silence_start: (-?[0-9.]+)/)
      if (a) start = Math.max(0, Number(a[1]))
      const b = line.match(/silence_end: (-?[0-9.]+)/)
      if (b && start !== null) {
        list.push({ start, end: Number(b[1]) })
        start = null
      }
    }
    // A pause running to the end of the file has no silence_end.
    if (start !== null) {
      const dur = Number((await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).catch(() => '')).trim())
      if (dur > start) list.push({ start, end: dur })
    }
    return list
  })
}

// The recording's video file, sound or not.
function videoFileOf(name: string): string | null {
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) return null
  const dir = path.join(RECORDINGS, name)
  try {
    const ev = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as { video: { file: string } }
    const f = path.join(dir, ev.video.file)
    if (!dir.startsWith(RECORDINGS + path.sep) || !f.startsWith(dir + path.sep) || !fs.existsSync(f)) return null
    return f
  } catch {
    return null
  }
}

// Where the picture changes all at once (a cut between shots, or the join between videos that
// were put together into one file): a score for every frame that scores at least SCENE_FLOOR,
// so the editor can pick its own threshold (More / Fewer) without reading the file again.
// The score is ffmpeg's scene score, worked out here on a tiny copy of each frame (96x54,
// averaged, so movement blurs away and a change of shot doesn't): how much the frame differs
// from the one before, minus how much frames were already changing, so a steady pan, a scroll or
// someone moving scores low and a cut scores high. Black bars are left out, so a cut between two
// phone videos letterboxed in a wide one scores like it would full frame. About 30 s for 20
// minutes of 1080p.
const SCENE_FLOOR = 0.1
const SW = 96
const SH = 54
function sceneBox(f: Buffer) {
  // The rows and columns that aren't black bars (the whole frame if it's all dark).
  const col = new Float32Array(SW)
  const row = new Float32Array(SH)
  for (let y = 0; y < SH; y++)
    for (let x = 0; x < SW; x++) {
      const i = (y * SW + x) * 3
      const v = (2 * f[i] + 5 * f[i + 1] + f[i + 2]) / 8
      col[x] += v / SH
      row[y] += v / SW
    }
  let x0 = 0
  let x1 = SW
  let y0 = 0
  let y1 = SH
  while (x0 < x1 && col[x0] < 14) x0++
  while (x1 > x0 && col[x1 - 1] < 14) x1--
  while (y0 < y1 && row[y0] < 14) y0++
  while (y1 > y0 && row[y1 - 1] < 14) y1--
  if (x1 - x0 < SW * 0.1 || y1 - y0 < SH * 0.1) return { x0: 0, x1: SW, y0: 0, y1: SH }
  return { x0, x1, y0, y1 }
}
function scenesOf(file: string) {
  return cached(file, `scenes2 ${SCENE_FLOOR}`, () =>
    new Promise<{ t: number; score: number }[]>((resolve, reject) => {
      const N = SW * SH * 3
      const p = spawn(
        'ffmpeg',
        ['-hide_banner', '-nostats', '-i', file, '-an', '-sn', '-dn', '-vf', `scale=${SW}:${SH}:flags=area,format=rgb24,showinfo`, '-f', 'rawvideo', '-'],
        { stdio: ['ignore', 'pipe', 'pipe'] },
      )
      // showinfo writes each frame's time to stderr, in the same order as the frames.
      const times: number[] = []
      let err = ''
      p.stderr.on('data', (d: Buffer) => {
        err += d.toString()
        const lines = err.split('\n')
        err = lines.pop() ?? ''
        for (const l of lines) {
          const m = l.match(/\] n:\s*\d+ pts:\s*-?\d+ pts_time:(-?[0-9.]+)/)
          if (m) times.push(Number(m[1]))
        }
      })
      const out: { k: number; score: number }[] = []
      let prev: Buffer | null = null
      let prevBox = { x0: 0, x1: SW, y0: 0, y1: SH }
      let prevMafd = 0
      let k = 0
      let carry = Buffer.alloc(0)
      p.stdout.on('data', (d: Buffer) => {
        const b = carry.length ? Buffer.concat([carry, d]) : d
        let o = 0
        while (b.length - o >= N) {
          const f = Buffer.from(b.subarray(o, o + N))
          o += N
          const box = sceneBox(f)
          let mafd = 0
          if (prev) {
            const x0 = Math.min(box.x0, prevBox.x0)
            const x1 = Math.max(box.x1, prevBox.x1)
            const y0 = Math.min(box.y0, prevBox.y0)
            const y1 = Math.max(box.y1, prevBox.y1)
            let sad = 0
            for (let y = y0; y < y1; y++)
              for (let x = x0; x < x1; x++) {
                const i = (y * SW + x) * 3
                sad += Math.abs(f[i] - prev[i]) + Math.abs(f[i + 1] - prev[i + 1]) + Math.abs(f[i + 2] - prev[i + 2])
              }
            mafd = (sad * 100) / ((x1 - x0) * (y1 - y0) * 3) / 256
            const score = Math.min(mafd, Math.abs(mafd - prevMafd)) / 100
            if (score >= SCENE_FLOOR) out.push({ k, score })
          }
          prev = f
          prevBox = box
          prevMafd = mafd
          k++
        }
        carry = Buffer.from(b.subarray(o))
      })
      p.on('error', reject)
      p.on('close', (c) => {
        if (c !== 0) return reject(new Error('Finding the scene changes failed'))
        resolve(out.filter((x) => times[x.k] !== undefined && times[x.k] >= 0).map((x) => ({ t: Math.round(times[x.k] * 1000) / 1000, score: Math.round(x.score * 1000) / 1000 })))
      })
    }),
  )
}

function recordingsPlugin(): Plugin {
  return {
    name: 'demo-studio-recordings',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        // A video file brought in from outside the recorder. Body is the raw file.
        if (url.pathname === '/api/recordings/import' && req.method === 'POST') {
          // `seconds` (1 to 60): how long an image's still clip is (left out: 10).
          const secs = Number(url.searchParams.get('seconds'))
          importVideo(req, url.searchParams.get('name') ?? 'video.mp4', url.searchParams.get('clip') === '1', secs >= 1 && secs <= 60 ? secs : STILL_SECONDS).then(
            (name) => {
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ name }))
            },
            (e: Error) => {
              res.statusCode = 400
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: e.message }))
            },
          )
          return
        }
        // Freeze frame (POST ?t=) and Auto colour's measurements (GET ?from=&to=).
        const fz = url.pathname.match(/^\/api\/recordings\/([^/]+)\/(freeze|colorstats)$/)
        if (fz && req.method === (fz[2] === 'freeze' ? 'POST' : 'GET')) {
          const media = decodeURIComponent(fz[1])
          const num = (k: string) => Number(url.searchParams.get(k))
          const job = fz[2] === 'freeze' ? freezeFrame(media, num('t') || 0).then((name) => ({ name })) : colorStats(media, num('from') || 0, Math.max(num('from') || 0, num('to') || 0))
          job.then(
            (body) => {
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify(body))
            },
            (e: Error) => {
              res.statusCode = e.message === 'No such recording' ? 404 : 500
              res.setHeader('Content-Type', 'application/json')
              res.end(JSON.stringify({ error: e.message }))
            },
          )
          return
        }
        // A recorder take's camera.mp4 as a recording a layer can show (see server/takes.ts).
        const cm = url.pathname.match(/^\/api\/recordings\/([^/]+)\/camera$/)
        if (cm && req.method === 'POST') {
          res.setHeader('Content-Type', 'application/json')
          try {
            res.end(JSON.stringify({ name: cameraRecording(RECORDINGS, decodeURIComponent(cm[1])) }))
          } catch (e) {
            res.statusCode = 404
            res.end(JSON.stringify({ error: (e as Error).message }))
          }
          return
        }
        // A recording's waveform, pauses and scene changes (see "Sound analysis" above).
        const an = url.pathname.match(/^\/api\/recordings\/([^/]+)\/(peaks|silences|scenes)$/)
        if (an && req.method === 'GET') {
          const reply = (code: number, body: unknown) => {
            res.statusCode = code
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(body))
          }
          if (an[2] === 'scenes') {
            const vf = videoFileOf(decodeURIComponent(an[1]))
            if (!vf) return reply(404, { error: 'No such recording' })
            scenesOf(vf).then(
              (v) => reply(200, v),
              (e: Error) => reply(500, { error: e.message }),
            )
            return
          }
          // A recorder take's mic.wav when it has one (moved to recording time), else the video's sound.
          const voice = voiceOf(RECORDINGS, decodeURIComponent(an[1]))
          const file = voice?.file ?? soundFileOf(decodeURIComponent(an[1]))
          const lag = voice?.start ?? 0
          if (!file) return reply(200, an[2] === 'peaks' ? { rate: PEAKS_PER_SECOND, peaks: [] } : [])
          const noise = Math.min(-10, Math.max(-90, Number(url.searchParams.get('noise')) || -35))
          const min = Math.min(10, Math.max(0.1, Number(url.searchParams.get('min')) || 0.5))
          ;(an[2] === 'peaks'
            ? peaksOf(file).then((p) => (lag ? { ...p, peaks: [...new Array(Math.round(lag * PEAKS_PER_SECOND)).fill(0), ...p.peaks] } : p))
            : silencesOf(file, noise, min, url.searchParams.get('band') === 'voice').then((l) => (lag ? l.map((q) => ({ start: q.start + lag, end: q.end + lag })) : l))
          ).then(
            (v) => reply(200, v),
            (e: Error) => reply(500, { error: e.message }),
          )
          return
        }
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
        const sendJson = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        // The sidebar: every project file, plus each recording that has no file yet, isn't a
        // clip in some other project, and wasn't brought in as a clip. Newest first.
        if (url.pathname === '/api/projects' && req.method === 'GET') {
          const files = projectFiles()
          const used = new Set<string>()
          const list: { name: string; clips: number; created: number; edited: number; thumb: ThumbInfo | null }[] = []
          for (const n of files) {
            const spec = readSpec(n)
            if (isV3(spec)) {
              // Its clips, and footage it only shows over them or plays the sound of.
              for (const m of allMediaOf(n, spec)) used.add(m)
              list.push({ name: n, clips: spec.clips.length, created: createdAt(n, spec.clips.map((c) => String(c.media))), edited: editedAt(n, spec), thumb: thumbInfo(n, spec) })
            } else if (hasRecording(n)) list.push({ name: n, clips: 1, created: createdAt(n, [n]), edited: editedAt(n, spec), thumb: thumbInfo(n, spec) })
          }
          const recs = fs.existsSync(RECORDINGS) ? fs.readdirSync(RECORDINGS).filter(hasRecording) : []
          for (const r of recs) if (!files.includes(r) && !used.has(r) && !importedAsClip(r)) list.push({ name: r, clips: 1, created: createdAt(r, [r]), edited: createdAt(r, [r]), thumb: thumbInfo(r, null) })
          return sendJson(200, list.sort((a, b) => b.edited - a.edited || b.created - a.created || (a.name < b.name ? 1 : a.name > b.name ? -1 : 0)))
        }
        // A new project made of recordings that already exist (several files imported at once).
        if (url.pathname === '/api/projects' && req.method === 'POST') {
          void readJsonBody(req).then((body) => {
            const clips = Array.isArray(body.clips) ? body.clips.map(String) : []
            if (!clips.length || clips.length > 200) return sendJson(400, { error: 'A project needs between 1 and 200 clips.' })
            const missing = clips.find((m: string) => badName(m) || !hasRecording(m))
            if (missing) return sendJson(400, { error: `There's no recording called "${missing}".` })
            const base = String(body.name ?? '').replace(/[\\/:]+/g, ' ').replace(/^\.+/, '').trim().slice(0, 100) || 'Project'
            let name = base
            // Not the name of another project, or of a recording (which shows as a project of its own).
            for (let i = 2; fs.existsSync(path.join(PROJECTS, `${name}.json`)) || fs.existsSync(path.join(RECORDINGS, name)); i++) name = `${base} ${i}`
            const spec = {
              version: 3,
              status: 'draft',
              revision: 1,
              updatedAt: new Date().toISOString(),
              clips: clips.map((m: string, i: number) => ({ id: `c${i + 1}`, media: m })),
              edit: { overlays: [], sounds: [], music: null },
              comments: [],
            }
            fs.mkdirSync(PROJECTS, { recursive: true })
            fs.writeFileSync(path.join(PROJECTS, `${name}.json`), JSON.stringify(spec))
            sendJson(200, { name })
          })
          return
        }
        // Delete a project: its file and versions go to the Trash, with every recording it
        // uses that no other project needs. Nothing is deleted for good.
        const trashRoute = url.pathname.match(/^\/api\/projects\/([^/]+)\/trash$/)
        if (trashRoute && req.method === 'POST') {
          const name = decodeURIComponent(trashRoute[1])
          const file = path.join(PROJECTS, `${name}.json`)
          if (badName(name) || !file.startsWith(PROJECTS + path.sep)) return sendJson(400, { error: 'Bad name' })
          fs.mkdirSync(RECORDINGS, { recursive: true })
          if (job && job.state === 'running' && job.name === name) return sendJson(409, { error: 'This project is exporting right now.' })
          const spec = readSpec(name)
          const own = [...new Set([...mediaOf(name, spec), ...layerMediaOf(spec).filter(importedAsClip)])]
          const media = own.filter((m) => !badName(m) && fs.existsSync(path.join(RECORDINGS, m)) && !usersOf(m, name).length)
          const vers = path.join(PROJECTS, `${name}.versions`)
          if (!fs.existsSync(file) && !media.length) {
            const users = usersOf(name, name)
            if (users.length) return sendJson(409, { error: `"${name}" is used in "${users[0]}", so it can't be deleted.` })
            return sendJson(404, { error: 'Project not found' })
          }
          // A project's own recording (same name) becomes the folder in the Trash, as it always
          // has; otherwise a new folder holds the edit and any clips that go with it.
          let dest: string
          if (media.includes(name)) dest = moveToTrash(path.join(RECORDINGS, name), name)
          else {
            const tmp = fs.mkdtempSync(path.join(RECORDINGS, '.trash-'))
            dest = moveToTrash(tmp, name)
          }
          if (fs.existsSync(file)) fs.renameSync(file, path.join(dest, 'edit.json'))
          if (fs.existsSync(vers)) fs.renameSync(vers, path.join(dest, 'edit.versions'))
          for (const m of media) {
            if (m === name) continue
            fs.mkdirSync(path.join(dest, 'clips'), { recursive: true })
            fs.renameSync(path.join(RECORDINGS, m), path.join(dest, 'clips', m))
          }
          folderFollows(name, null)
          res.statusCode = 204
          res.end()
          return
        }
        // Rename a project. A version 3 project's file and versions move; its clips keep
        // their recordings. A version 1 or 2 project (or a recording with no file yet) is its
        // recording, so the recording folder moves with it, as it always has.
        const renameRoute = url.pathname.match(/^\/api\/projects\/([^/]+)$/)
        if (renameRoute && req.method === 'PATCH') {
          void readJsonBody(req).then((body) => {
            const from = decodeURIComponent(renameRoute[1])
            const to = String(body.to ?? '').trim()
            if (badName(from)) return sendJson(404, { error: 'Project not found' })
            if (badName(to)) return sendJson(400, { error: "Names can't be empty, start with a dot, or contain / \\ or :" })
            if (to === from) {
              res.statusCode = 204
              return res.end()
            }
            if (job && job.state === 'running' && job.name === from) return sendJson(409, { error: 'This project is exporting right now' })
            const spec = readSpec(from)
            const fromFile = path.join(PROJECTS, `${from}.json`)
            const toFile = path.join(PROJECTS, `${to}.json`)
            if (fs.existsSync(toFile) || fs.existsSync(path.join(RECORDINGS, to))) return sendJson(409, { error: `"${to}" already exists` })
            const moveVersions = () => {
              const v = path.join(PROJECTS, `${from}.versions`)
              if (fs.existsSync(v)) fs.renameSync(v, path.join(PROJECTS, `${to}.versions`))
            }
            if (isV3(spec)) {
              fs.renameSync(fromFile, toFile)
              moveVersions()
            } else {
              if (!fs.existsSync(path.join(RECORDINGS, from))) return sendJson(404, { error: 'Project not found' })
              const users = usersOf(from, from)
              if (users.length) return sendJson(409, { error: `"${from}" is also used in "${users[0]}", so it can't be renamed.` })
              fs.renameSync(path.join(RECORDINGS, from), path.join(RECORDINGS, to))
              if (fs.existsSync(fromFile)) fs.renameSync(fromFile, toFile)
              moveVersions()
            }
            folderFollows(from, to)
            if (job && job.name === from) job.name = to // the editor shows an export with its own project only
            res.statusCode = 204
            res.end()
          })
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
            // A snapshot that can't be read is left out rather than breaking the whole list.
            const list = nums().flatMap((n) => {
              try {
                const snap = JSON.parse(fs.readFileSync(path.join(dir, `v${n}.json`), 'utf8'))
                return [{ n, label: snap.label ?? '', createdAt: snap.createdAt, status: snap.spec?.status, revision: snap.spec?.revision, auto: snap.auto === true, ...sizeOf(snap.spec) }]
              } catch {
                return []
              }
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
          const projName = decodeURIComponent(proj[1])
          const file = path.join(PROJECTS, `${projName}.json`)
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
            // An open editor asks every few seconds; an unchanged file isn't sent again.
            const st = fs.statSync(file)
            const tag = `"${st.mtimeMs}-${st.size}"`
            if (req.headers['if-none-match'] === tag) {
              res.statusCode = 304
              res.end()
              return
            }
            res.setHeader('ETag', tag)
            res.end(fs.readFileSync(file))
            return
          }
          if (req.method === 'PUT') {
            // A project file only exists for a project that's there: one already saved, or a
            // recording being saved for the first time. Without this, a late save from an editor
            // tab (after a delete or a rename) would leave a stray file under the old name.
            if (!fs.existsSync(file) && !hasRecording(projName)) {
              res.statusCode = 404
              res.end(JSON.stringify({ error: 'Project not found' }))
              return
            }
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
              if (prev && prev.version !== 3 && spec.version === 3) snapshotLegacy(projName, prev)
              else if (prev) keepBefore(PROJECTS, projName, prev, Date.now(), typeof base !== 'string') // no base: it writes over whatever is there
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
        const m = url.pathname.match(/^\/recordings\/([^/]+)\/([^/]+)$/)
        if (!m) return next()
        const file = path.join(RECORDINGS, decodeURIComponent(m[1]), decodeURIComponent(m[2]))
        if (!file.startsWith(RECORDINGS + path.sep) || !fs.existsSync(file)) {
          res.statusCode = 404
          res.end('Not found')
          return
        }
        const { size, mtimeMs } = fs.statSync(file)
        const type = file.endsWith('.mp4') ? 'video/mp4' : file.endsWith('.wav') ? 'audio/wav' : 'application/json'
        const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/)
        res.setHeader('Content-Type', type)
        res.setHeader('Accept-Ranges', 'bytes')
        // Asking which version of the file this is (frameCache.ts) must not read gigabytes.
        if (req.method === 'HEAD') {
          res.setHeader('Content-Length', size)
          res.setHeader('X-File-Date', String(mtimeMs))
          res.end()
          return
        }
        if (range && (range[1] || range[2])) {
          // "bytes=500-" (from 500), "bytes=-500" (the last 500) or "bytes=0-99".
          const start = range[1] ? parseInt(range[1], 10) : Math.max(0, size - parseInt(range[2], 10))
          const end = range[1] && range[2] ? Math.min(parseInt(range[2], 10), size - 1) : size - 1
          if (start >= size || start > end) {
            res.statusCode = 416
            res.setHeader('Content-Range', `bytes */${size}`)
            res.end()
            return
          }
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

// ---- Sound library -------------------------------------------------------------
// Music and sound effects you import or find online live in audio/ (kept out of git),
// listed in audio/library.json with their title, length and license.
interface LibraryItem {
  file: string
  title: string
  kind: 'music' | 'sound'
  duration: number
  license?: string
  creator?: string
  credit?: string
  sourceUrl?: string
}
const LIBRARY = path.join(AUDIO, 'library.json')

function readLibrary(): LibraryItem[] {
  try {
    const list = JSON.parse(fs.readFileSync(LIBRARY, 'utf8'))
    return Array.isArray(list) ? list.filter((i: LibraryItem) => fs.existsSync(path.join(AUDIO, i.file))) : []
  } catch {
    return []
  }
}
function writeLibrary(list: LibraryItem[]) {
  fs.mkdirSync(AUDIO, { recursive: true })
  fs.writeFileSync(LIBRARY, JSON.stringify(list, null, 2))
}

// The file on disk for a sound id ("builtin/click" or "library/<file>"), or null.
function soundFile(id: string): string | null {
  const m = id.match(/^(builtin|library)\/(.+)$/)
  if (!m) return null
  const dir = m[1] === 'builtin' ? BUILTIN_SOUNDS : AUDIO
  const file = path.join(dir, m[1] === 'builtin' ? `${m[2]}.wav` : m[2])
  return file.startsWith(dir + path.sep) && fs.existsSync(file) ? file : null
}

function probeDuration(file: string): Promise<number | null> {
  return new Promise((resolve) => {
    const p = spawn('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.on('error', () => resolve(null))
    p.on('close', (code) => {
      const d = parseFloat(out)
      resolve(code === 0 && Number.isFinite(d) && d > 0 ? d : null)
    })
  })
}

function safeBase(name: string) {
  return (
    name
      .replace(/\.[^.]+$/, '')
      .replace(/[^\w\- ]+/g, '')
      .trim()
      .slice(0, 60) || 'sound'
  )
}

// Saves audio bytes into the library under a name that isn't taken, checks that it really is audio.
async function addToLibrary(bytes: Buffer, ext: string, meta: Omit<LibraryItem, 'file' | 'duration'>): Promise<LibraryItem> {
  fs.mkdirSync(AUDIO, { recursive: true })
  const base = safeBase(meta.title)
  let file = `${base}${ext}`
  for (let i = 2; fs.existsSync(path.join(AUDIO, file)); i++) file = `${base}-${i}${ext}`
  const full = path.join(AUDIO, file)
  fs.writeFileSync(full, bytes)
  const duration = await probeDuration(full)
  if (!duration) {
    fs.rmSync(full, { force: true })
    throw new Error("That file doesn't look like audio.")
  }
  const item: LibraryItem = { ...meta, file, duration: Math.round(duration * 100) / 100 }
  writeLibrary([...readLibrary(), item])
  return item
}

const LICENSE_NAMES: Record<string, string> = { cc0: 'CC0', by: 'CC BY', 'by-sa': 'CC BY-SA', pdm: 'Public domain' }

function audioPlugin(): Plugin {
  return {
    name: 'demo-studio-audio',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (!url.pathname.startsWith('/api/audio')) return next()
        const json = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        const readBody = (limit: number) =>
          new Promise<Buffer>((resolve, reject) => {
            const chunks: Buffer[] = []
            let size = 0
            req.on('data', (c: Buffer) => {
              size += c.length
              if (size > limit) {
                reject(new Error('That file is too big (the limit is 60 MB).'))
                req.destroy()
              } else chunks.push(c)
            })
            req.on('end', () => resolve(Buffer.concat(chunks)))
            req.on('error', reject)
          })
        const fail = (e: unknown) => json(400, { error: e instanceof Error ? e.message : String(e) })

        if (url.pathname === '/api/audio' && req.method === 'GET') return json(200, readLibrary())

        const fileRoute = url.pathname.match(/^\/api\/audio\/file\/(.+)$/)
        if (fileRoute) {
          const name = path.basename(decodeURIComponent(fileRoute[1]))
          const full = path.join(AUDIO, name)
          // Only sound files: never the library list itself.
          if (!AUDIO_EXT.includes(path.extname(name).toLowerCase()) || !fs.existsSync(full)) return json(404, { error: 'Not found' })
          if (req.method === 'DELETE') {
            fs.rmSync(full, { force: true })
            writeLibrary(readLibrary().filter((i) => i.file !== name))
            res.statusCode = 204
            return res.end()
          }
          res.setHeader('Content-Type', AUDIO_TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream')
          res.setHeader('Content-Length', String(fs.statSync(full).size))
          fs.createReadStream(full).pipe(res)
          return
        }

        // A file you picked or dropped: raw bytes in the body.
        if (url.pathname === '/api/audio/upload' && req.method === 'POST') {
          const name = url.searchParams.get('name') ?? 'sound'
          const ext = path.extname(name).toLowerCase()
          const kind = url.searchParams.get('kind') === 'sound' ? 'sound' : 'music'
          if (!AUDIO_EXT.includes(ext)) return json(400, { error: `Use an audio file (${AUDIO_EXT.join(', ')}).` })
          readBody(MAX_AUDIO_BYTES)
            .then((b) => addToLibrary(b, ext, { title: name.replace(/\.[^.]+$/, ''), kind }))
            .then((item) => json(200, item), fail)
          return
        }

        // A link to an audio file, usually a search result. Only https.
        if (url.pathname === '/api/audio/fetch' && req.method === 'POST') {
          readBody(64 * 1024)
            .then(async (b) => {
              const body = JSON.parse(b.toString() || '{}') as Partial<LibraryItem> & { url?: string }
              const src = new URL(String(body.url ?? ''))
              if (src.protocol !== 'https:') throw new Error('Use an https link.')
              const r = await fetch(src, { redirect: 'follow' })
              if (!r.ok) throw new Error(`The link answered ${r.status}.`)
              const type = (r.headers.get('content-type') ?? '').split(';')[0].trim()
              const len = Number(r.headers.get('content-length') ?? 0)
              if (len > MAX_AUDIO_BYTES) throw new Error('That file is too big (the limit is 60 MB).')
              const bytes = Buffer.from(await r.arrayBuffer())
              if (bytes.length > MAX_AUDIO_BYTES) throw new Error('That file is too big (the limit is 60 MB).')
              const byType = Object.entries(AUDIO_TYPES).find(([, t]) => t === type)?.[0]
              const byPath = path.extname(src.pathname).toLowerCase()
              const ext = byType ?? (AUDIO_EXT.includes(byPath) ? byPath : '.mp3')
              return addToLibrary(bytes, ext, {
                title: String(body.title || path.basename(src.pathname) || 'sound').slice(0, 80),
                kind: body.kind === 'sound' ? 'sound' : 'music',
                license: body.license,
                creator: body.creator,
                credit: body.credit,
                sourceUrl: body.sourceUrl,
              })
            })
            .then((item) => json(200, item), fail)
          return
        }

        // Free music and sound effects from Openverse (openverse.org): Creative Commons
        // audio from Freesound, Jamendo and others. Only licenses that allow use in a
        // video without asking: CC0 and CC BY (which needs a credit line).
        if (url.pathname === '/api/audio/search' && req.method === 'GET') {
          const q = (url.searchParams.get('q') ?? '').trim().slice(0, 100)
          const kind = url.searchParams.get('kind') === 'sound' ? 'sound' : 'music'
          if (!q) return json(200, [])
          const query = async (words: string, opts: Record<string, string>) => {
            const api = new URL('https://api.openverse.org/v1/audio/')
            api.searchParams.set('q', words)
            api.searchParams.set('license', 'cc0,by')
            api.searchParams.set('page_size', '20')
            for (const [k, v] of Object.entries(opts)) api.searchParams.set(k, v)
            const r = await fetch(api, { headers: { Accept: 'application/json' } })
            if (!r.ok) throw new Error(`The search service answered ${r.status}.`)
            return ((await r.json()) as { results?: Record<string, unknown>[] }).results ?? []
          }
          // Free music is scarce, so a thin music search also looks through Freesound's loops.
          const run = async () => {
            if (kind === 'sound') return { results: await query(q, { source: 'freesound' }) }
            const first = await query(q, { category: 'music' })
            if (first.length >= 8) return { results: first }
            const more = await query(`${q} music`, { source: 'freesound' })
            const seen = new Set(first.map((r) => r.url))
            return { results: [...first, ...more.filter((r) => !seen.has(r.url))].slice(0, 20) }
          }
          run()
            .then((d: { results?: Record<string, unknown>[] }) =>
              json(
                200,
                (d.results ?? [])
                  .filter((r) => typeof r.url === 'string' && String(r.url).startsWith('https://'))
                  .map((r) => {
                    const license = String(r.license ?? '')
                    const title = String(r.title ?? 'Untitled')
                    const creator = r.creator ? String(r.creator) : undefined
                    const landing = r.foreign_landing_url ? String(r.foreign_landing_url) : undefined
                    const lname = `${LICENSE_NAMES[license] ?? license.toUpperCase()}${r.license_version ? ` ${r.license_version}` : ''}`
                    return {
                      title,
                      creator,
                      license,
                      licenseName: lname,
                      duration: typeof r.duration === 'number' ? r.duration / 1000 : null,
                      url: String(r.url),
                      sourceUrl: landing,
                      source: r.source,
                      credit:
                        license === 'cc0'
                          ? undefined
                          : `"${title}"${creator ? ` by ${creator}` : ''}, ${lname}${r.license_url ? ` (${r.license_url})` : ''}${landing ? `, ${landing}` : ''}`,
                    }
                  }),
              ),
            )
            .catch((e) => json(502, { error: e instanceof Error ? e.message : String(e) }))
          return
        }
        next()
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
  phase?: 'audio' | 'gif'
  credits?: string[]
  blurred?: number // frames rendered with motion blur
  straight?: number // frames taken straight from the recording, not drawn
  reused?: number // frames an earlier export already made
  workers?: number // browsers drawing at once
  srt?: boolean // also write the captions as <name>.srt (server/captions.ts)
  srtFile?: string
  thumbAt?: number // also write thumbnail.png and description.txt (server/youtube.ts); the playhead's project time
}
let job: ExportJob | null = null

function uniqueOutput(name: string, ext = 'mp4') {
  fs.mkdirSync(OUTPUTS, { recursive: true })
  let file = path.join(OUTPUTS, `${name}.${ext}`)
  for (let i = 2; fs.existsSync(file); i++) file = path.join(OUTPUTS, `${name}-${i}.${ext}`)
  return file
}

// Other scripts use this by name.
const mixAudio = (video: string, out: string, plan: AudioPlan, total: number, sources: (MixSource & { file: string })[]) => mixSound(video, out, plan, total, sources, soundFile)

// Credit lines for library sounds whose license asks for one.
function creditsFor(plan: AudioPlan) {
  const lib = readLibrary()
  const lines = new Set<string>()
  for (const t of plan.tracks) {
    const item = t.sound.startsWith('library/') && lib.find((i) => i.file === t.sound.slice(8))
    if (item && item.credit) lines.add(item.credit)
  }
  return [...lines]
}

// Motion blur: ffmpeg averages every BLUR_SUBS pictures into one frame (tmix). A frame that
// moves is rendered at 2, 4 or 8 moments across a shutter of SHUTTER frames (centred on it),
// more the further it moves, so the copies stay about 2 pixels apart up to 16 px of motion; each is sent
// BLUR_SUBS / n times. A still frame is rendered once and sent BLUR_SUBS times, so it comes out
// exactly as without blur and costs no extra render.
const BLUR_SUBS = 8
const SHUTTER = 0.5
const blurSamples = (px: number) => (px < 2 ? 1 : px < 4 ? 2 : px < 8 ? 4 : 8)

// The page's screenshots are JPEGs: full-range, SD (BT.601) colour. Left alone, the video was saved and labelled that
// way, and players and YouTube expect HD video to be BT.709 with limited range, so colours and contrast shifted.
//
// Chrome also shows HD video a little lighter than it's stored, the way every Mac player does (it reads BT.709 as gamma 1.961
// and draws it as sRGB). The export did that once in the render and the viewer's player did it again, so middle tones came
// out up to 10 of 255 too light. HD_CURVE undoes the first one: footage keeps the recording's own values, and everything else plays back
// as it looks in the editor. Worked out in 10 bits so gradients stay smooth. A GIF has no
// such lightening on playback, so it goes without. Checked by npm run test:colour.
const HD_CURVE = Array.from({ length: 33 }, (_, i) => {
  const v = i / 32
  const light = v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  return `${v.toFixed(5)}/${(light ** (1 / 1.961)).toFixed(5)}`
}).join(' ')
// Other scripts read this line and the one below by name: keep it a plain string.
const HD_COLOUR = 'scale=in_range=pc:in_color_matrix=bt601:out_range=tv:out_color_matrix=bt709:flags=lanczos+accurate_rnd+full_chroma_int,format=yuv420p,setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709'
const hdColour = (curve: boolean) =>
  curve
    ? `scale=in_range=pc:in_color_matrix=bt601:out_range=pc:flags=lanczos+accurate_rnd+full_chroma_int,format=gbrp10le,curves=all='${HD_CURVE}':interp=pchip,${HD_COLOUR.replace('in_color_matrix=bt601:', '')}`
    : HD_COLOUR

// Waits until the page has its fonts and background pictures: a page captured over the DevTools
// protocol doesn't wait for them itself, and every worker's page is a fresh one.
const SETTLE = `(async () => {
  await document.fonts.ready
  const urls = new Set([...document.images].map((i) => i.src))
  for (const el of document.querySelectorAll('*'))
    for (const m of getComputedStyle(el).backgroundImage.matchAll(/url\\("(.*?)"\\)/g)) urls.add(m[1])
  await Promise.all([...urls].map((u) => new Promise((r) => { const i = new Image(); i.onload = i.onerror = r; i.src = u })))
})()`

// Without this, a blur box also changes how sharp the rest of its zoom is, by where the page started. With the box on a layer of its
// own (and shown unzoomed first, see renderOne in src/Preview.tsx) every page draws the same. Checked by npm run test:long.
const SAME_ON_ANY_PAGE = '.mask { will-change: transform }'

const heightOf = (width: number, aspect: number) => Math.round(width / aspect / 2) * 2

// Finished pieces of earlier exports (server/exportPieces.ts). Not in outputs/, where they'd look like exports.
const KEPT_PIECES = process.env.DEMO_STUDIO_PIECES || path.join(os.homedir(), 'Library/Caches/demo-studio/pieces')
const PLAIN_AT_ONCE = 3 // stretches of footage encoded at the same time

// The video is made in pieces, several at once (server/exportPieces.ts): untouched footage by ffmpeg, the rest drawn on several
// pages, each in its own headless Chrome (pages of one Chrome share its GPU process, which made captures queue).
// server/exportPages.ts replaces a Chrome that has drawn a lot, or died. For tests: EXPORT_PICTURES, EXPORT_PIECE (frames) and EXPORT_STALL (seconds).
async function runExport(j: ExportJob, origin: string, width: number, fps: number, blur = false, gif = false) {
  const running = new Set<ReturnType<typeof spawn>>() // every ffmpeg at work
  const out = uniqueOutput(j.name, gif ? 'gif' : 'mp4')
  const tmp = `${out}.part.mp4`
  const partsDir = `${out}.parts`
  // What the first page loaded and worked out. The later ones get the same project, even if it's edited meanwhile.
  let kept: Kept | null = null
  let plan = ''
  const pages = exportPages({
    // Frames are only drawn when asked for, so there's no reason to wait for a screen's refresh.
    launch: async () => (await chrome()).launch({ executablePath: CHROME, headless: true, args: ['--disable-frame-rate-limit', '--disable-gpu-vsync'] }),
    load: async (browser) => {
      const page = await browser.newPage({ viewport: { width, height: 400 }, deviceScaleFactor: 1 })
      await page.addInitScript(keepData(kept))
      await page.goto(`${origin}/?export=${encodeURIComponent(j.name)}`)
      await page.waitForFunction('window.__studio', null, { timeout: 30000 })
      const info = (await page.evaluate(
        `(async () => { const s = window.__studio; await s.ready; return { times: s.frameTimes(${fps}).length, aspect: s.aspect, audio: s.audioPlan(), plain: s.plain() } })()`,
      )) as { times: number; aspect: number; audio: AudioPlan; plain: PlainRun[] }
      kept ??= (await page.evaluate('window.__kept')) as Kept
      plan ||= JSON.stringify(info)
      if (JSON.stringify(info) !== plan) throw new Error('The project came up different from when the export started.')
      await page.setViewportSize({ width, height: heightOf(width, info.aspect) })
      await page.addStyleTag({ content: SAME_ON_ANY_PAGE })
      await page.evaluate(SETTLE)
      const cdp = await page.context().newCDPSession(page)
      // The same JPEG as page.screenshot, byte for byte, in about half the time.
      const shoot = async () => Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'jpeg', quality: 95, optimizeForSpeed: true })).data, 'base64')
      return { page, info, shoot }
    },
    cancelled: () => j.cancelled,
    pictures: Number(process.env.EXPORT_PICTURES) || undefined,
    stall: Number(process.env.EXPORT_STALL) || undefined,
    warn: (m) => console.warn(`[export] ${j.name}: ${m}`),
  })
  try {
    if (!fs.existsSync(CHROME)) throw new Error('Google Chrome was not found in /Applications.')
    const info = await pages.use(0, async (p) => p.info)
    const height = heightOf(width, info.aspect)
    j.total = info.times
    if (!j.total) throw new Error('Nothing to export: the trim and cuts leave no video.')

    // Untouched full-frame footage comes straight from its recording. Not for a GIF, which keeps the screen's own colours.
    const files = new Map<string, string>()
    if (!gif && !process.env.EXPORT_DRAW_ALL)
      for (const media of new Set(info.plain.map((r) => r.media))) {
        const f = videoFile(RECORDINGS, media)
        if (f && (await usable(f, width, height))) files.set(media, f)
      }
    const enc = await encoder()
    const pieces = planPieces(info.plain.filter((r) => files.has(r.media)), j.total, fps, Number(process.env.EXPORT_PIECE) || undefined)
    j.straight = pieces.reduce((n, p) => n + (p.run ? p.to - p.from : 0), 0)
    // Never on top of what an export that was cut off left behind: those files can be the very ones in the store.
    fs.rmSync(partsDir, { recursive: true, force: true })
    fs.mkdirSync(partsDir, { recursive: true })

    // Pieces an earlier export already made.
    const keys = new Map<Piece, string>()
    if (!process.env.EXPORT_NO_KEPT) {
      tidyStore(KEPT_PIECES)
      const code = codeStamp([path.join(HERE, 'src'), path.join(HERE, 'server'), path.join(HERE, 'vite.config.ts')])
      const media = (m: string) => [stamp(videoFile(RECORDINGS, m)!), fs.readFileSync(path.join(RECORDINGS, m, 'events.json'), 'utf8')]
      for (const p of pieces) {
        try {
          if (p.run) keys.set(p, keyOf('plain', enc, fps, stamp(files.get(p.run.media)!), p.run.t, p.run.rate, p.to - p.from, code))
          else {
            const d = await pages.use(0, ({ page }) => page.evaluate(`window.__studio.drawnFrom(${p.from}, ${p.to})`) as Promise<{ what: unknown; media: string[] }>)
            keys.set(p, keyOf('drawn', enc, width, height, blur, gif, d.what, d.media.map(media), code))
          }
        } catch {
          /* something about it can't be told: it's made, and not kept */
        }
      }
    }
    const file = (p: Piece) => partFile(partsDir, pieces.indexOf(p))
    const todo: Piece[] = []
    for (const p of pieces) {
      const key = keys.get(p)
      if (key && takeKept(KEPT_PIECES, key, file(p))) j.done += p.to - p.from
      else todo.push(p)
    }
    j.reused = j.done
    const finished = async (p: Piece) => {
      await mustHave(file(p), p.to - p.from)
      const key = keys.get(p)
      if (key) keep(KEPT_PIECES, key, file(p))
    }

    // One frame: its picture or, with motion blur, its moments, each sent `times` times.
    const render = (w: number, i: number) =>
      pages.use(w, async ({ page, shoot }, drew) => {
        const n = blur ? blurSamples((await page.evaluate(`window.__studio.moving(${i}, ${SHUTTER})`)) as number) : 1
        const shots: { jpg: Buffer; times: number }[] = []
        for (let k = 0; k < n; k++) {
          const settle = await page.evaluate(n > 1 ? `window.__studio.renderFrame(${i}, ${(k / (n - 1) - 0.5) * SHUTTER}, ${k > 0})` : `window.__studio.renderFrame(${i})`)
          shots.push({ jpg: settle ? await steady(shoot) : await shoot(), times: blur ? BLUR_SUBS / n : 1 })
          drew()
        }
        return shots
      })
    // Draws piece p on worker w's page into a file of its own.
    const draw = async (w: number, p: Piece, over: () => boolean) => {
      const { stdin, send, ended, kill } = pictureEncoder(
        ['-framerate', String(blur ? fps * BLUR_SUBS : fps), '-c:v', 'mjpeg', '-i', '-',
         '-vf', [...(blur ? [`tmix=frames=${BLUR_SUBS},select=eq(mod(n\\,${BLUR_SUBS})\\,${BLUR_SUBS - 1}),setpts=N/(${fps}*TB)`] : []), hdColour(!gif)].join(','),
         ...(blur ? ['-r', String(fps)] : []), ...enc, file(p)],
        running,
      )
      try {
        for (let i = p.from; i < p.to; i++) {
          if (over()) throw new Error('cancelled')
          const shots = await render(w, i)
          for (const s of shots) for (let k = 0; k < s.times; k++) await send(s.jpg)
          if (shots.length > 1) j.blurred = (j.blurred ?? 0) + 1
          j.done++
        }
        stdin.end()
        await ended
      } catch (e) {
        kill()
        throw e
      }
    }
    const drawn = todo.filter((p) => !p.run)
    j.workers = Number(process.env.EXPORT_WORKERS) || drawers(drawn.reduce((n, p) => n + p.to - p.from, 0), os.cpus().length, os.totalmem() / 2 ** 30)
    // Cancelled, or a piece failed: every ffmpeg stops, and both lines of work end before anything is cleared away.
    let failed = false
    const over = () => j.cancelled || failed
    const stop = setInterval(() => over() && running.forEach((p) => p.kill('SIGKILL')), 300)
    const make = (list: Piece[], width: number, one: (p: Piece, w: number) => Promise<void>) =>
      pool(list, width, async (p, w) => {
        if (over()) throw new Error('cancelled')
        await one(p, w)
        await finished(p)
      }).catch((e: unknown) => {
        failed = true
        throw e
      })
    const done = await Promise.allSettled([
      make(todo.filter((p) => p.run), PLAIN_AT_ONCE, async (p) => {
        await ff(footageArgs(files.get(p.run!.media)!, p.run!, fps, enc, file(p)), running)
        j.done += p.to - p.from
      }),
      make(drawn, j.workers, (p, w) => draw(w, p, over)),
    ])
    clearInterval(stop)
    const errors = done.flatMap((d) => (d.status === 'rejected' ? [d.reason as Error] : []))
    if (errors.length) throw errors.find((e) => e.message !== 'cancelled') ?? errors[0]
    if (j.cancelled) throw new Error('cancelled')
    await joinParts(partsDir, pieces, tmp)
    fs.rmSync(partsDir, { recursive: true, force: true })
    // The thumbnail: the frame at the playhead, drawn by the first worker's page.
    const thumbTmp = `${out}.thumb.png`
    const { thumbAt } = j
    if (!gif && thumbAt != null) await pages.use(0, ({ page }) => grabFrame(page, thumbAt, thumbTmp))
    await pages.close()
    // A GIF: the rendered frames, without sound, in two palette passes (see src/gif.ts).
    if (gif) {
      j.phase = 'gif'
      await makeGif(tmp, out, width)
      fs.rmSync(tmp, { force: true })
      j.file = path.basename(out)
      j.state = 'done'
      return
    }
    const sources = clipSources(info.audio)
    if (info.audio.tracks.length || sources.length) {
      j.phase = 'audio'
      await mixAudio(tmp, out, info.audio, info.times / fps, sources)
      fs.rmSync(tmp, { force: true })
      const credits = creditsFor(info.audio)
      if (credits.length) {
        const cf = out.replace(/\.mp4$/, '-credits.txt')
        fs.writeFileSync(cf, `Music and sounds in ${path.basename(out)}\n\n${credits.join('\n')}\n`)
        j.credits = credits
      }
    } else fs.renameSync(tmp, out)
    j.file = path.basename(out)
    if (j.srt) j.srtFile = writeCaptionsSrt(path.join(PROJECTS, `${j.name}.json`), out, info.times / fps) ?? undefined
    if (j.thumbAt != null) {
      writeThumbnail(thumbTmp, out)
      writeDescription(path.join(PROJECTS, `${j.name}.json`), j.name, out, info.times / fps)
    }
    j.state = 'done'
  } catch (e) {
    for (const p of running) p.kill('SIGKILL')
    fs.rmSync(partsDir, { recursive: true, force: true })
    fs.rmSync(tmp, { force: true })
    fs.rmSync(`${out}.thumb.png`, { force: true })
    if (j.cancelled) j.state = 'cancelled'
    else {
      j.state = 'error'
      j.error = e instanceof Error ? e.message : String(e)
    }
  } finally {
    await pages.close()
  }
}

// Each clip's own sound comes from its recording's video file.
function clipSources(plan: AudioPlan) {
  const sources: Parameters<typeof mixAudio>[4] = []
  for (const s of plan.sources ?? []) {
    // A take's mic.wav or system.wav, from its start.
    if (s.file) {
      const f = takeFile(RECORDINGS, s.media, s.file)
      if (f) sources.push({ file: f, at: s.at, volume: s.volume, runs: s.runs, fadeIn: s.fadeIn, fadeOut: s.fadeOut, clean: s.clean, ducks: s.ducks, start: s.start ?? 0 })
      continue
    }
    try {
      const dir = path.join(RECORDINGS, s.media)
      const ev = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as { video: { file: string } }
      const f = path.join(dir, ev.video.file)
      if (dir.startsWith(RECORDINGS + path.sep) && f.startsWith(dir + path.sep) && fs.existsSync(f))
        sources.push({ file: f, at: s.at, volume: s.volume, runs: s.runs, fadeIn: s.fadeIn, fadeOut: s.fadeOut, clean: s.clean, ducks: s.ducks })
    } catch {
      /* a clip whose recording can't be read plays silent */
    }
  }
  return sources
}

// Just the sound, as an M4A in outputs/: the video's own mix (same levels, fades and loudness), made
// over a tiny blank picture that is then left out, so the two can't come out different.
async function exportSound(name: string, origin: string) {
  if (!fs.existsSync(CHROME)) throw new Error('Google Chrome was not found in /Applications.')
  const browser = await (await chrome()).launch({ executablePath: CHROME, headless: true })
  let info: { frames: number; audio: AudioPlan }
  try {
    const page = await browser.newPage({ viewport: { width: 640, height: 400 }, deviceScaleFactor: 1 })
    await page.goto(`${origin}/?export=${encodeURIComponent(name)}`)
    await page.waitForFunction('window.__studio', null, { timeout: 30000 })
    info = (await page.evaluate('(async () => { const s = window.__studio; await s.ready; return { frames: s.frameTimes(30).length, audio: s.audioPlan() } })()')) as typeof info
  } finally {
    await browser.close().catch(() => {})
  }
  const sources = clipSources(info.audio)
  if (!info.audio.tracks.length && !sources.length) throw new Error('This project has no sound.')
  fs.mkdirSync(OUTPUTS, { recursive: true })
  let out = path.join(OUTPUTS, `${name}.m4a`)
  for (let i = 2; fs.existsSync(out); i++) out = path.join(OUTPUTS, `${name}-${i}.m4a`)
  const total = info.frames / 30
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-studio-sound-'))
  try {
    const blank = path.join(dir, 'blank.mp4')
    const mixed = path.join(dir, 'mixed.mp4')
    await ffmpegRun(['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=black:size=16x16:rate=1:duration=${Math.ceil(total) + 1}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', blank], 'Making the sound file failed')
    await mixAudio(blank, mixed, info.audio, total, sources)
    await ffmpegRun(['-y', '-loglevel', 'error', '-i', mixed, '-map', '0:a', '-c', 'copy', '-movflags', '+faststart', out], 'Making the sound file failed')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  const credits = creditsFor(info.audio)
  if (credits.length) fs.writeFileSync(out.replace(/\.m4a$/, '-credits.txt'), `Music and sounds in ${path.basename(out)}\n\n${credits.join('\n')}\n`)
  return { file: path.basename(out), credits }
}

// One frame of the finished video as a PNG in outputs/ (a thumbnail), drawn by the export's own
// renderer: the editor page in headless Chrome, at the export size.
async function exportFrame(name: string, origin: string, width: number, t: number, dest?: string) {
  if (!fs.existsSync(CHROME)) throw new Error('Google Chrome was not found in /Applications.')
  const browser = await (await chrome()).launch({ executablePath: CHROME, headless: true })
  try {
    const page = await browser.newPage({ viewport: { width, height: 400 }, deviceScaleFactor: 1 })
    await page.goto(`${origin}/?export=${encodeURIComponent(name)}`)
    await page.waitForFunction('window.__studio', null, { timeout: 30000 })
    const aspect = (await page.evaluate('(async () => { await window.__studio.ready; return window.__studio.aspect })()')) as number
    await page.setViewportSize({ width, height: Math.round(width / aspect / 2) * 2 })
    await page.evaluate(`window.__studio.renderAt(${t})`)
    if (dest) {
      await page.screenshot({ type: 'png', path: dest })
      return dest
    }
    fs.mkdirSync(OUTPUTS, { recursive: true })
    const stamp = `${Math.floor(t / 60)}-${(t % 60).toFixed(1).padStart(4, '0')}`
    let file = path.join(OUTPUTS, `${name} frame ${stamp}.png`)
    for (let i = 2; fs.existsSync(file); i++) file = path.join(OUTPUTS, `${name} frame ${stamp}-${i}.png`)
    await page.screenshot({ type: 'png', path: file })
    return path.basename(file)
  } finally {
    await browser.close().catch(() => {})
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
            const gif = url.searchParams.get('format') === 'gif'
            const asked = Math.min(3840, Math.max(gif ? 240 : 360, Math.round(Number(url.searchParams.get('width')) || 1920)))
            const width = gif ? gifWidth(asked) : asked
            const fps = gif ? GIF_FPS : [24, 25, 30, 50, 60].includes(Number(url.searchParams.get('fps'))) ? Number(url.searchParams.get('fps')) : 30
            const blur = !gif && url.searchParams.get('blur') === '1'
            if (!name || badName(name) || (!fs.existsSync(path.join(PROJECTS, `${name}.json`)) && !hasRecording(name))) {
              return json(404, { error: 'Project not found.' })
            }
            job = { name, state: 'running', done: 0, total: 0, cancelled: false, srt: url.searchParams.get('srt') === '1', ...(!gif && url.searchParams.has('thumb') ? { thumbAt: Math.max(0, Number(url.searchParams.get('thumb')) || 0) } : {}) }
            void runExport(job, `http://${req.headers.host}`, width, fps, blur, gif)
            return json(202, { ok: true })
          }
          if (req.method === 'DELETE') {
            if (job?.state === 'running') job.cancelled = true
            return json(202, { ok: true })
          }
        }
        // Save frame as PNG: one frame of the finished video at project time t.
        if (url.pathname === '/api/export/frame' && req.method === 'POST') {
          const name = url.searchParams.get('name') ?? ''
          const width = Math.min(3840, Math.max(320, Math.round(Number(url.searchParams.get('width')) || 1920)))
          const t = Math.max(0, Number(url.searchParams.get('t')) || 0)
          if (!name || badName(name) || (!fs.existsSync(path.join(PROJECTS, `${name}.json`)) && !hasRecording(name))) return json(404, { error: 'Project not found.' })
          // preview=1: the PNG itself, not saved (the Export panel's small Thumbnail).
          const tmp = url.searchParams.get('preview') === '1' ? path.join(os.tmpdir(), `demo-studio-thumb-${process.pid}-${Date.now()}.png`) : undefined
          exportFrame(name, `http://${req.headers.host}`, width, t, tmp).then(
            (file) => {
              if (!tmp) return json(200, { file })
              res.setHeader('Content-Type', 'image/png')
              res.end(fs.readFileSync(tmp))
              fs.rmSync(tmp, { force: true })
            },
            (e: Error) => json(500, { error: e.message }),
          )
          return
        }
        // Save sound as M4A: the finished video's sound on its own.
        if (url.pathname === '/api/export/sound' && req.method === 'POST') {
          const name = url.searchParams.get('name') ?? ''
          if (!name || badName(name) || (!fs.existsSync(path.join(PROJECTS, `${name}.json`)) && !hasRecording(name))) return json(404, { error: 'Project not found.' })
          exportSound(name, `http://${req.headers.host}`).then((r) => json(200, r), (e: Error) => json(500, { error: e.message }))
          return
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

// The editor runs with React's fast build. Its development build does several times the work for every element, which on a
// long project (thousands of blocks, cuts and blur keys) froze playback for a third of a second at a time. The cost: after a
// change to the code, the page reloads instead of swapping the part that changed. EDITOR_DEBUG=1 brings the development build
// back. Each keeps its prepared modules in its own folder: they aren't interchangeable.
const DEBUG = process.env.EDITOR_DEBUG === '1'
process.env.NODE_ENV = DEBUG ? 'development' : 'production' // Vite has already put 'development' here

export default defineConfig({
  cacheDir: `node_modules/.vite${process.env.NODE_ENV === 'production' ? '-fast' : ''}`,
  // The editor's files are got ready as the server starts, not one after another once the page asks for them.
  server: { warmup: { clientFiles: ['./src/main.tsx', './src/*.tsx', './src/*.ts', './src/sequence.js'] } },
  plugins: [react(), stripsPlugin({ recordings: RECORDINGS }), facesPlugin({ recordings: RECORDINGS }), recordingsPlugin(), audioPlugin(), exportPlugin(), captionsPlugin({ recordings: RECORDINGS }), extrasPlugin(), projectListPlugin(), headerPlugin()],
})
