// Auto captions on the dev server: transcribing a recording's speech with whisper.cpp, and the
// .srt written next to an export. The editor turns the words into captions (src/captions.ts).
//
//   POST /api/recordings/<name>/transcribe  → { words: [{ t, end, text }], source } in recording time
//   GET  /api/recordings/<name>/transcribe  → { state: 'running', progress } while one runs, else { state: 'idle' }
//
// The sound is the recording's mic.wav when it has one (moved by its `start`, see
// docs/recorder-events.md), otherwise the video's own sound, otherwise system.wav. It goes to a
// 16 kHz mono WAV in the temp folder, through `whisper-cli -ojf` with DTW token timing, and the
// word times are tidied with the sound's pauses (`refineWords`). The words are kept in the same cache as the waveform (`demo-studio-analysis/` in
// the system's temp folder, keyed by file, size and time), so nothing is written to recordings/.
// Roughly 25x faster than real time on Apple silicon with the base.en model (a 23-minute video
// takes about a minute).
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Plugin } from 'vite'
import { parseWhisperJson, refineWords, toSrt, type Word } from '../src/captions.ts'

const ANALYSIS_DIR = path.join(os.tmpdir(), 'demo-studio-analysis')
const CACHE_VERSION = 'words-v2'

// whisper-cli: $DEMO_STUDIO_WHISPER, else Homebrew's, else whatever is on the PATH.
function whisperBin() {
  const c = [process.env.DEMO_STUDIO_WHISPER, '/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].filter(Boolean) as string[]
  return c.find((f) => fs.existsSync(f)) ?? 'whisper-cli'
}

function hasWhisper(): boolean {
  const bin = whisperBin()
  return bin.includes(path.sep) ? fs.existsSync(bin) : (process.env.PATH ?? '').split(path.delimiter).some((d) => fs.existsSync(path.join(d, bin)))
}

// The model: $DEMO_STUDIO_WHISPER_MODEL, else models/ggml-base.en.bin at the repo root. A git
// worktree under .claude/worktrees/ also looks in the main checkout's models/ (it's git-ignored,
// so worktrees don't have their own).
export function whisperModel(root: string): string | null {
  const roots = [root]
  const i = root.indexOf(`${path.sep}.claude${path.sep}worktrees${path.sep}`)
  if (i > 0) roots.push(root.slice(0, i))
  const c = [process.env.DEMO_STUDIO_WHISPER_MODEL, ...roots.map((r) => path.join(r, 'models', 'ggml-base.en.bin'))].filter(Boolean) as string[]
  return c.find((f) => fs.existsSync(f)) ?? null
}

interface Events {
  video: { file: string; hasAudio?: boolean }
  audio?: { file: string; source: string; start?: number }[]
}

// The sound file to transcribe, and where its time 0 sits in the recording.
export function speechSource(dir: string): { file: string; offset: number; kind: string } | null {
  let ev: Events
  try {
    ev = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as Events
  } catch {
    return null
  }
  const inDir = (f: string) => {
    const p = path.join(dir, f)
    return p.startsWith(dir + path.sep) && fs.existsSync(p) ? p : null
  }
  const audio = Array.isArray(ev.audio) ? ev.audio : []
  const mic = audio.find((a) => a?.source === 'mic' && typeof a.file === 'string' && inDir(a.file))
  if (mic) return { file: inDir(mic.file)!, offset: Math.max(0, Number(mic.start) || 0), kind: 'mic' }
  const video = ev.video?.hasAudio && typeof ev.video.file === 'string' ? inDir(ev.video.file) : null
  if (video) return { file: video, offset: 0, kind: 'video' }
  const sys = audio.find((a) => a?.source === 'system' && typeof a.file === 'string' && inDir(a.file))
  if (sys) return { file: inDir(sys.file)!, offset: Math.max(0, Number(sys.start) || 0), kind: 'system' }
  return null
}

function run(cmd: string, args: string[], onErr?: (chunk: string) => void) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'] })
    let err = ''
    p.stderr.on('data', (d) => {
      err = (err + d).slice(-4000)
      onErr?.(String(d))
    })
    p.on('error', reject)
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`${path.basename(cmd)}: ${err.trim().split('\n').pop() || 'failed'}`))))
  })
}

// The quiet stretches in the speech band (as "Remove pauses" hears them), for tidying word times.
async function pausesOf(wav: string) {
  let log = ''
  await run('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'highpass=f=200,lowpass=f=3400,silencedetect=noise=-35dB:d=0.2', '-f', 'null', '-'], (c) => (log += c)).catch(() => {})
  const out: { start: number; end: number }[] = []
  for (const m of log.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (m[1] === 'start') out.push({ start: Number(m[2]), end: Infinity })
    else if (out.length) out[out.length - 1].end = Number(m[2])
  }
  return out
}

// One transcription at a time (whisper uses the whole GPU); the rest wait their turn.
let queue: Promise<unknown> = Promise.resolve()
const progress = new Map<string, number>()
const pending = new Map<string, Promise<Word[]>>()

// The words of a sound file, in its own time (0 = the file's start), cached.
function transcribe(file: string, model: string, onProgress: (p: number) => void): Promise<Word[]> {
  const st = fs.statSync(file)
  const key = `${file}|${st.size}|${st.mtimeMs}|${CACHE_VERSION}|${path.basename(model)}`
  const disk = path.join(ANALYSIS_DIR, `${createHash('sha1').update(key).digest('hex')}.json`)
  try {
    return Promise.resolve(JSON.parse(fs.readFileSync(disk, 'utf8')) as Word[])
  } catch {
    /* not cached yet */
  }
  let p = pending.get(key)
  if (p) return p
  p = (queue = queue.catch(() => {}).then(async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-words-'))
    try {
      const wav = path.join(tmp, 'speech.wav')
      onProgress(0)
      await run('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', wav])
      // DTW token times (they need flash attention off) for the models that have them.
      const preset = path.basename(model).match(/^ggml-((?:tiny|base|small|medium)(?:\.en)?|large-v[123]|large-v3-turbo)\.bin$/)?.[1]
      const dtw = preset ? ['-dtw', preset, '-nfa'] : []
      await run(whisperBin(), ['-m', model, '-f', wav, ...dtw, '-ojf', '-of', path.join(tmp, 'words'), '-np', '-pp'], (chunk) => {
        const m = [...chunk.matchAll(/progress\s*=\s*(\d+)%/g)].pop()
        if (m) onProgress(Number(m[1]) / 100)
      })
      const words = refineWords(parseWhisperJson(JSON.parse(fs.readFileSync(path.join(tmp, 'words.json'), 'utf8'))), await pausesOf(wav))
      try {
        fs.mkdirSync(ANALYSIS_DIR, { recursive: true })
        fs.writeFileSync(disk, JSON.stringify(words))
      } catch {
        /* the cache is only a speed-up */
      }
      return words
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true })
    }
  })) as Promise<Word[]>
  pending.set(key, p)
  p.finally(() => pending.delete(key)).catch(() => {})
  return p
}

export function captionsPlugin(opts: { recordings: string }): Plugin {
  const root = path.resolve(opts.recordings, '..')
  return {
    name: 'demo-studio-captions',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const m = url.pathname.match(/^\/api\/recordings\/([^/]+)\/transcribe$/)
        if (!m) return next()
        const reply = (code: number, body: unknown) => {
          res.statusCode = code
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }
        const name = decodeURIComponent(m[1])
        const dir = path.join(opts.recordings, name)
        if (!name || name.startsWith('.') || name.includes('/') || !dir.startsWith(opts.recordings + path.sep) || !fs.existsSync(dir))
          return reply(404, { error: 'No such recording' })
        if (req.method === 'GET') {
          const p = progress.get(name)
          return reply(200, p === undefined ? { state: 'idle' } : { state: 'running', progress: p })
        }
        if (req.method !== 'POST') return next()
        const src = speechSource(dir)
        if (!src) return reply(200, { words: [], source: null })
        const model = whisperModel(root)
        if (!model) return reply(500, { error: 'The speech model is missing (models/ggml-base.en.bin). The README’s “Captions” part has the command to get it.' })
        if (!hasWhisper()) return reply(500, { error: 'Hearing speech needs whisper.cpp, which isn’t on this Mac. In Terminal: brew install whisper-cpp' })
        const started = Date.now()
        transcribe(src.file, model, (p) => progress.set(name, p)).then(
          (words) => {
            progress.delete(name)
            const off = src.offset
            const late = (t: number) => Math.round((t + off) * 1000) / 1000
            reply(200, {
              words: off ? words.map((w) => ({ ...w, t: late(w.t), end: late(w.end), ...(w.at === undefined ? {} : { at: late(w.at) }) })) : words,
              source: src.kind,
              seconds: Math.round((Date.now() - started) / 100) / 10,
            })
          },
          (e: Error) => {
            progress.delete(name)
            reply(500, { error: e.message })
          },
        )
      })
    },
  }
}

// Writes `<mp4 name>.srt` next to an export from the project's captions, in project time, cut
// off at the video's length. Returns its file name, or null when the project has no captions.
export function writeCaptionsSrt(projectFile: string, mp4: string, total: number): string | null {
  try {
    const spec = JSON.parse(fs.readFileSync(projectFile, 'utf8')) as { edit?: { overlays?: Parameters<typeof toSrt>[0] } }
    const srt = toSrt(spec.edit?.overlays ?? [], total)
    if (!srt) return null
    const file = mp4.replace(/\.mp4$/, '.srt')
    fs.writeFileSync(file, srt)
    return path.basename(file)
  } catch {
    return null
  }
}
