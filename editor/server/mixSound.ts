// The sound of an exported video: every clip's own sound and the music, cut, mixed, brought to YouTube's loudness and put
// under the finished picture.
import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { joinFadeFilters } from '../src/joinFade.ts'
import { pool } from './exportPieces.ts'

// What the editor says plays in the finished video (see editor/src/audio.ts).
export interface AudioPlan {
  total: number
  tracks: { sound: string; at: number; volume: number; offset?: number; loop?: boolean; fadeIn?: number; fadeOut?: number; until?: number }[]
  // Each clip's own sound: the kept stretches of its recording, starting `at` seconds in,
  // with fades at transitions and, for "Clean up voice", noise reduction.
  sources?: (MixSource & { media: string })[]
  fades?: { in?: number; out?: number } // fades of the whole mix (from and to black)
  loudness?: boolean // normalise to -14 LUFS
  joinFade?: number // fade (s) at both ends of every kept piece of a source's sound
}
export type MixSource = { at: number; volume: number; runs: { a: number; b: number; rate: number }[]; fadeIn?: number; fadeOut?: number; clean?: boolean; ducks?: Duck[]; file?: string; start?: number }
// A stretch (project time) where a clip's sound is turned down: J- and L-cuts, time-lapses.
type Duck = { from: number; to: number; level: number; fade: number }

// The ducks as one ffmpeg volume expression in the source's own time (0 = `at`), the same
// shape as duckGain in editor/src/audio.ts: down to `level` inside, ramping just outside.
function duckExpr(ducks: Duck[], at: number) {
  const n = (v: number) => v.toFixed(4)
  const one = (d: Duck) => {
    const F = d.from - at
    const T = d.to - at
    const f = Math.max(0.001, d.fade)
    const L = d.level
    return `if(lt(t,${n(F - f)}),1,if(lt(t,${n(F)}),1-${n(1 - L)}*(t-${n(F - f)})/${n(f)},if(lte(t,${n(T)}),${n(L)},if(lt(t,${n(T + f)}),${n(L)}+${n(1 - L)}*(t-${n(T)})/${n(f)},1))))`
  }
  return ducks.map(one).reduce((a, b) => `min(${a},${b})`)
}

// ffmpeg's atempo takes 0.5 to 100 per step, so slower speeds are chained.
function tempo(rate: number) {
  const f: string[] = []
  let r = rate
  while (r < 0.5) {
    f.push('atempo=0.5')
    r /= 0.5
  }
  if (Math.abs(r - 1) > 1e-6) f.push(`atempo=${r.toFixed(6)}`)
  return f
}


const RATE = 48000
const FRAME = 8 // bytes: two 32-bit samples
const RUNS_AT_ONCE = 20
const AT_ONCE = Math.max(2, Math.min(6, os.cpus().length >> 1)) // ffmpegs
const RAW = ['-f', 'f32le', '-ar', String(RATE), '-ac', '2']
type Feed = (write: (b: Buffer) => Promise<void>) => Promise<void> // writes what a command reads from pipe:0

// One thing to hear: where it starts (project time) and the ffmpeg input and filters that make it.
export interface SoundPiece {
  at: number
  args: string[]
  graph: string
}

// Splits a long, much-cut clip into shorter ones, so each reads only its own part of the recording. Voice clean-up listens to
// what came before, so a cleaned clip stays whole; so does a take's own mic file.
export function splitSource<T extends MixSource>(src: T): T[] {
  const runs = src.runs.filter((r) => r.b > r.a)
  if (runs.length <= RUNS_AT_ONCE || src.clean || src.start !== undefined) return [{ ...src, runs }]
  const len = (rs: typeof runs) => rs.reduce((n, r) => n + (r.b - r.a) / r.rate, 0)
  const parts: T[] = []
  let at = src.at
  for (let i = 0; i < runs.length; i += RUNS_AT_ONCE) {
    const part = runs.slice(i, i + RUNS_AT_ONCE)
    parts.push({ ...src, at, runs: part, fadeIn: i ? undefined : src.fadeIn, fadeOut: i + RUNS_AT_ONCE < runs.length ? undefined : src.fadeOut })
    at += len(part)
  }
  // A fade longer than the part it falls in needs the whole clip.
  if ((src.fadeIn ?? 0) > len(parts[0].runs) || (src.fadeOut ?? 0) > len(parts[parts.length - 1].runs)) return [{ ...src, runs }]
  return parts
}

// A clip's own sound: its kept stretches, each at its speed, joined end to end.
export function sourcePiece(src: MixSource & { file: string }, joinFade?: number): SoundPiece | null {
  const runs = src.runs.filter((r) => r.b > r.a)
  if (!runs.length) return null
  // Reads only the part of the recording this clip uses. From the start each time, a 28-minute video cut from one
  // 90-minute recording decoded it 43 times over. Whole seconds, two early, so every sample is the same as before.
  const whole = src.start !== undefined
  const last = Math.max(...runs.map((r) => r.b))
  const from = whole ? 0 : Math.max(0, Math.floor(Math.min(...runs.map((r) => r.a))) - 2)
  // With soft joins on, each piece fades in and out over a few ms so cuts that land on a sound don't click.
  const parts = runs.map((r, i) => `[s${i}]${['atrim=start=' + (r.a - from).toFixed(3) + ':end=' + (r.b - from).toFixed(3), 'asetpts=PTS-STARTPTS', ...tempo(r.rate), ...joinFadeFilters((r.b - r.a) / r.rate, joinFade)].join(',')}[r${i}]`)
  // A take's mic.wav or system.wav starts `start` seconds into the recording: delayed by that
  // and padded with silence, its time is the recording's, so the runs cut it like the picture.
  const pre = whole ? `adelay=${Math.round(src.start! * 1000)}:all=1,apad=whole_dur=${last.toFixed(3)},` : ''
  const split = `[0:a]${pre}asplit=${runs.length}${runs.map((_, i) => `[s${i}]`).join('')}`
  const tail: string[] = []
  // Clean up voice: rumble below 80 Hz off, then FFT noise reduction (tracking the noise floor).
  if (src.clean) tail.push('highpass=f=80', 'afftdn=nr=18:nf=-50')
  tail.push(`volume=${src.volume.toFixed(3)}`)
  if (src.ducks?.length) tail.push(`volume='${duckExpr(src.ducks, src.at)}':eval=frame`)
  const len = runs.reduce((n, r) => n + (r.b - r.a) / r.rate, 0)
  if (src.fadeIn) tail.push(`afade=t=in:st=0:d=${src.fadeIn.toFixed(3)}`)
  if (src.fadeOut) tail.push(`afade=t=out:st=${Math.max(0, len - src.fadeOut).toFixed(3)}:d=${src.fadeOut.toFixed(3)}`)
  return {
    at: src.at,
    args: [...(whole ? [] : ['-ss', String(from), '-t', String(Math.ceil(last) + 2 - from)]), '-i', src.file],
    graph: [split, ...parts, `${runs.map((_, i) => `[r${i}]`).join('')}concat=n=${runs.length}:v=0:a=1,aresample=${RATE},aformat=channel_layouts=stereo,${tail.join(',')}[out]`].join(';'),
  }
}

function trackPiece(t: AudioPlan['tracks'][number], file: string, total: number): SoundPiece {
  const f = [`aresample=${RATE}`, `aformat=channel_layouts=stereo`]
  if (t.offset) f.push(`atrim=start=${t.offset.toFixed(3)}`, 'asetpts=PTS-STARTPTS')
  // A music track plays to its own end (left out: the end of the video).
  const end = t.loop ? Math.min(total, t.until ?? total) : total
  if (t.loop) f.push(`atrim=end=${(end - t.at).toFixed(3)}`)
  f.push(`volume=${t.volume.toFixed(3)}`)
  if (t.fadeIn) f.push(`afade=t=in:st=0:d=${t.fadeIn.toFixed(3)}`)
  if (t.fadeOut) f.push(`afade=t=out:st=${Math.max(0, end - t.at - t.fadeOut).toFixed(3)}:d=${t.fadeOut.toFixed(3)}`)
  return { at: t.at, args: [...(t.loop ? ['-stream_loop', '-1'] : []), '-i', file], graph: `[0:a]${f.join(',')}[out]` }
}

// Adds sounds together sample by sample, a few seconds at a time, and hands each stretch to `write`.
export async function addTogether(pieces: { file: string; at: number }[], total: number, write: (b: Buffer) => Promise<void>, step = RATE * 5) {
  const end = Math.round(total * RATE)
  const open = pieces.map((p) => {
    const fd = fs.openSync(p.file, 'r')
    const from = Math.round(p.at * RATE)
    return { fd, from, to: from + Math.floor(fs.fstatSync(fd).size / FRAME) }
  })
  try {
    for (let at = 0; at < end; at += step) {
      const n = Math.min(step, end - at)
      const mix = new Float32Array(n * 2)
      for (const p of open) {
        const a = Math.max(at, p.from)
        const b = Math.min(at + n, p.to)
        if (b <= a) continue
        const part = new Float32Array((b - a) * 2)
        fs.readSync(p.fd, new Uint8Array(part.buffer), 0, part.byteLength, (a - p.from) * FRAME)
        const o = (a - at) * 2
        for (let i = 0; i < part.length; i++) mix[o + i] += part[i]
      }
      await write(Buffer.from(mix.buffer))
    }
  } finally {
    for (const p of open) fs.closeSync(p.fd)
  }
}

// Limited at 4x the sample rate, so peaks between samples are caught too (true peak), with
// room for the AAC encoder's own overshoot: -1.9 dBFS here measures about -1.7 dBTP in the MP4.
// A second, faster stage catches what the first lets through on sharp hits when the gain is big
// (a quiet vlog turned up 15 dB measured +1.3 dBTP with one stage), and a last one at 48 kHz, after
// the resampling, catches the resampler's own ringing (-0.1 dBTP with two stages; on the same
// passages from the source, -1.0 with two and -1.9 with three; 22 Dec).
const LIMIT = 'aresample=192000,alimiter=limit=0.8:level=false:attack=5:release=50,aresample=48000,aresample=192000,alimiter=limit=0.75:level=false:attack=1:release=50,aresample=48000,alimiter=limit=0.7:level=false:attack=1:release=50'

// The mix turned up and limited, a minute at a time on several cores. Each minute starts a second early, so the limiters
// (they let go within 50 ms) have settled by the time it counts.
async function limited(wav: string, dir: string, gain: number, total: number): Promise<Feed> {
  const parts = Array.from({ length: Math.ceil(total / 60) }, (_, i) => ({ at: i * 60, file: path.join(dir, `limited-${i}.f32`) }))
  await pool(parts, AT_ONCE, (p) => {
    const early = p.at ? 1 : 0
    return ffmpegRun(['-y', '-nostdin', '-loglevel', 'error', '-ss', String(p.at - early), '-t', String(60 + early * 2), '-i', wav,
      '-af', `volume=${gain.toFixed(2)}dB,${LIMIT},atrim=start_sample=${early * RATE}:end_sample=${(early + 60) * RATE}`, '-ar', String(RATE), '-ac', '2', '-f', 'f32le', p.file], 'Evening out the loudness failed')
  })
  return (write) => addTogether(parts, total, write)
}

// Mixes the plan's music and sounds under the rendered video, without re-encoding the video.
// `sources` are the clips' own sounds, with the file each one comes from; `soundFile` finds a music track's.
//
// Each sound is cut by its own ffmpeg, a few at once, then they are added up here. One ffmpeg holding all of them (74 for a
// 28-minute vlog) spent its time passing silence between threads: that mix ran at 4x real time on a busy Mac.
export async function mixSound(video: string, out: string, plan: AudioPlan, total: number, sources: (MixSource & { file: string })[], soundFile: (id: string) => string | null) {
  const pieces: SoundPiece[] = []
  for (const s of sources) for (const part of splitSource(s)) pieces.push(...[sourcePiece(part, plan.joinFade)].filter((p) => p !== null))
  for (const t of plan.tracks) {
    const file = soundFile(t.sound)
    if (file && t.at < total && (!t.loop || (t.until ?? total) > t.at)) pieces.push(trackPiece(t, file, total))
  }
  if (!pieces.length) return fs.copyFileSync(video, out)
  const dir = `${out}.sound`
  const wav = path.join(dir, 'mix.wav')
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  try {
    const cut = pieces.map((p, i) => ({ file: path.join(dir, `${i}.f32`), at: p.at }))
    await pool(pieces.map((_, i) => i), AT_ONCE, (i) =>
      ffmpegRun(['-y', '-nostdin', '-loglevel', 'error', ...pieces[i].args, '-filter_complex', pieces[i].graph, '-map', '[out]', '-t', (total - pieces[i].at).toFixed(3), '-ar', String(RATE), '-ac', '2', '-f', 'f32le', cut[i].file], 'Adding the audio failed'),
    )
    // Fades from and to black take the whole mix with them.
    const master = ['alimiter=limit=0.95']
    const fin = plan.fades?.in ?? 0
    const fout = plan.fades?.out ?? 0
    if (fin > 0) master.push(`afade=t=in:st=0:d=${fin.toFixed(3)}`)
    if (fout > 0) master.push(`afade=t=out:st=${Math.max(0, total - fout).toFixed(3)}:d=${fout.toFixed(3)}`)
    await ffmpegRun(['-y', '-loglevel', 'error', ...RAW, '-i', 'pipe:0', '-af', master.join(','), '-c:a', 'pcm_s16le', wav], 'Adding the audio failed', (write) => addTogether(cut, total, write))
    for (const c of cut) fs.rmSync(c.file, { force: true })
    let sound: Feed | undefined
    if (plan.loudness) {
      // Loudness to YouTube's level (-14 LUFS). The mix is measured, turned up or down by the difference with a limiter
      // keeping true peaks under -1 dBTP, then measured again and nudged by what the limiter took off, as it goes into the
      // MP4. (loudnorm alone falls back to its dynamic mode, about 1.5 dB short, whenever the gain would push peaks past -1 dB.)
      const i1 = await loudnessOf(wav)
      // A (nearly) silent mix is left as it is: there's nothing to turn up.
      if (i1 !== null && i1 > -70) {
        const g1 = Math.min(30, -14 - i1)
        const i2 = await loudnessOf('pipe:0', await limited(wav, dir, g1, total))
        const g2 = i2 === null ? 0 : Math.max(-3, Math.min(3, -14 - i2))
        sound = await limited(wav, dir, g1 + g2, total)
      }
    }
    await ffmpegRun(['-y', '-loglevel', 'error', '-i', video, ...(sound ? [...RAW, '-i', 'pipe:0'] : ['-i', wav]), '-map', '0:v', '-map', '1:a',
      '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-t', total.toFixed(3), '-movflags', '+faststart', out], 'Adding the audio failed', sound)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

// Integrated loudness of a sound file in LUFS (EBU R128, ffmpeg's ebur128 meter, the one the
// export is checked with), or null if it can't be measured. loudnorm's own first-pass figure
// reads about a dB low on short clips, so it isn't used for this. `feed`: the sound itself, for 'pipe:0'.
function loudnessOf(file: string, feed?: Feed) {
  return new Promise<number | null>((resolve) => {
    const p = spawn('ffmpeg', ['-hide_banner', '-nostats', ...(feed ? RAW : []), '-i', file, '-af', 'ebur128=framelog=quiet', '-f', 'null', '-'], { stdio: [feed ? 'pipe' : 'ignore', 'ignore', 'pipe'] })
    let err = ''
    // Only the end of what it says is kept. A command stuck repeating an error (ffmpeg looping a
    // picture it can't decode) is stopped instead of filling memory until the server falls over.
    let said = 0
    p.stderr!.on('data', (d) => {
      said += d.length
      err = (err + d).slice(-8192)
      if (said > 4_000_000) p.kill('SIGKILL')
    })
    p.on('close', () => {
      const m = err.slice(err.lastIndexOf('Summary:')).match(/I:\s*(-?[\d.]+|-inf)\s*LUFS/)
      const v = m ? Number(m[1]) : NaN
      resolve(Number.isFinite(v) ? v : null)
    })
    p.on('error', () => resolve(null))
    if (feed) feedInto(p, feed).catch(() => p.kill('SIGKILL'))
  })
}

async function feedInto(p: ChildProcess, feed: Feed) {
  const pipe = p.stdin!
  const closed = new Promise<void>((r) => p.on('close', () => r()))
  pipe.on('error', () => {}) // it stopped early: 'close' says why
  await feed(async (b) => {
    if (p.exitCode === null && !pipe.write(b)) await Promise.race([new Promise<void>((r) => pipe.once('drain', () => r())), closed])
  })
  pipe.end()
}

export function ffmpegRun(args: string[], what: string, feed?: Feed) {
  return new Promise<void>((resolve, reject) => {
    const p = spawn('ffmpeg', args, { stdio: [feed ? 'pipe' : 'ignore', 'ignore', 'pipe'] })
    let err = ''
    // Only the end of what it says is kept. A command stuck repeating an error (ffmpeg looping a
    // picture it can't decode) is stopped instead of filling memory until the server falls over.
    let said = 0
    p.stderr!.on('data', (d) => {
      said += d.length
      err = (err + d).slice(-8192)
      if (said > 4_000_000) p.kill('SIGKILL')
    })
    p.on('error', reject)
    if (feed)
      feedInto(p, feed).catch((e) => {
        p.kill('SIGKILL')
        reject(e)
      })
    p.on('close', (c) => (c === 0 ? resolve() : reject(new Error(`${what}: ${err.trim().split('\n').pop()}`))))
  })
}
