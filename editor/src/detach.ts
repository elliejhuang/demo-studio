// Detach audio (right-click a clip, or ⌥⌘B), like iMovie and Final Cut: a clip's own sound
// becomes blocks of their own on the Clip audio row, which move, trim, mute and change volume on
// their own, and the clip goes quiet. Each block plays one stretch of a recording at one speed,
// from project time `start` to `end`, like a layer's sound with no picture.
import type { AudioSource, Overhang } from './audio'
import { LOUDEST } from './boost'
import type { EditState } from './edit'
import { keptRuns, outputTime } from './sequence.js'
import { trackKey, trackSound, type RecTrack, type TrackSource } from './recorder'
import { newId } from './zoom'

export interface ClipAudio {
  id: string
  media: string // the folder in recordings/
  start: number // project time it starts
  end: number // and ends
  offset: number // recording time it plays from
  rate: number // 1 is normal speed
  volume: number // 0 to 8, 1 is as recorded
  muted?: boolean // left out: it plays
  fadeIn?: number // seconds it takes to come up (left out: none)
  fadeOut?: number // and to go
  // A recorder take's mic.wav or system.wav (left out: the video file's own sound).
  track?: TrackSource
}

// What detaching needs to know about a clip's recording.
export interface SoundInfo {
  hasSound: boolean // the video file has sound
  tracks: RecTrack[] // a take's mic.wav and system.wav
  duration: number
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6

// The sound of a clip whose slot starts at project time `at`, as blocks: one per stretch it plays
// at one speed, for the video's own sound and for each of a take's sound files that is on. The
// clip's edit comes back with those sounds off and marked detached. Null when there is nothing
// to detach (no sound, all of it muted, or already detached).
export function detachAudio(edit: EditState, media: string, at: number, info: SoundInfo, id: () => string = newId): { edit: EditState; audio: ClipAudio[] } | null {
  if (edit.soundDetached) return null
  const sources: { track?: TrackSource; volume: number }[] = []
  if (info.hasSound && edit.videoSound.on && edit.videoSound.volume > 0) sources.push({ volume: edit.videoSound.volume })
  for (const tr of info.tracks) {
    const ts = trackSound(edit, tr.source)
    if (ts.on && ts.volume > 0) sources.push({ track: tr.source, volume: ts.volume })
  }
  if (!sources.length) return null
  // A time-lapse (a muted speed section) has no sound to take along.
  const lapse = (a: number, b: number) => edit.speeds.some((s) => s.mute && a >= s.start - 1e-6 && b <= s.end + 1e-6)
  const runs = keptRuns(edit).filter((r) => r.b - r.a > 1e-3 && !lapse(r.a, r.b))
  const audio: ClipAudio[] = []
  for (const src of sources)
    for (const r of runs) {
      const start = r6(at + outputTime(edit, r.a))
      audio.push({ id: id(), media, start, end: r6(start + (r.b - r.a) / r.rate), offset: r6(r.a), rate: r.rate, volume: src.volume, ...(src.track ? { track: src.track } : {}) })
    }
  if (!audio.length) return null
  let next: EditState = { ...edit, videoSound: { ...edit.videoSound, on: false }, soundDetached: true }
  for (const tr of info.tracks) next = { ...next, [trackKey(tr.source)]: { ...trackSound(edit, tr.source), on: false } }
  return { edit: next, audio }
}

// Where a block's sound comes from in its recording: recording time a to b, at its rate.
export const clipAudioRun = (c: ClipAudio) => ({ a: c.offset, b: r6(c.offset + (c.end - c.start) * c.rate), rate: c.rate })

// A block's fades, no longer than the `len` seconds it plays: the fade in first, the fade out in what's left.
export function audioFades(c: Pick<ClipAudio, 'fadeIn' | 'fadeOut'>, len: number) {
  const fadeIn = Math.min(Math.max(0, c.fadeIn ?? 0), len)
  return { fadeIn, fadeOut: Math.min(Math.max(0, c.fadeOut ?? 0), len - fadeIn) }
}

// The blocks as sources for the export's mix (and the preview, see clipAudioPlays): the ones
// that play, cut off at the end of the video and at the end of their recording.
export function clipAudioSources(list: ClipAudio[] | undefined, total: number, infoOf: (media: string) => SoundInfo | null): (AudioSource & { id: string })[] {
  const out: (AudioSource & { id: string })[] = []
  for (const c of list ?? []) {
    const info = infoOf(c.media)
    if (!info || c.muted || !(c.volume > 0) || !(c.start < total - 1e-3) || !(c.end > c.start)) continue
    const tr = c.track ? info.tracks.find((t) => t.source === c.track) : undefined
    if (c.track ? !tr : !info.hasSound) continue
    const run = clipAudioRun(c)
    const limit = tr ? tr.start + tr.duration : info.duration
    const b = Math.min(run.b, limit, c.offset + (total - c.start) * c.rate)
    if (b - run.a <= 1e-3) continue
    const { fadeIn, fadeOut } = audioFades(c, (b - run.a) / c.rate)
    out.push({ id: c.id, media: c.media, at: c.start, volume: c.volume, runs: [{ a: run.a, b: r6(b), rate: c.rate }], ...(fadeIn ? { fadeIn } : {}), ...(fadeOut ? { fadeOut } : {}), ...(tr ? { file: tr.file, start: tr.start, track: tr.source } : {}) })
  }
  return out
}

// The same sources as the preview's audio elements play them (see OverhangPlayer): one each.
export function clipAudioPlays(sources: (AudioSource & { id: string })[]): (Overhang & { key: string; volume: number })[] {
  return sources.map((s) => ({ key: s.id, clip: -1, media: s.media, at: s.at, a: s.runs[0].a, b: s.runs[0].b, rate: s.runs[0].rate, volume: s.volume, ...(s.file ? { file: s.file, start: s.start, track: s.track } : {}) }))
}

// A block's volume as a readout: percent and decibels ("50% · −6 dB").
export function volumeLabel(v: number) {
  const pct = `${Math.round(v * 100)}%`
  if (v <= 0.0005) return `${pct} · −∞ dB`
  const db = 20 * Math.log10(v)
  const d = Math.abs(db) < 0.05 ? '0' : `${db > 0 ? '+' : '−'}${Math.abs(db).toFixed(1)}`
  return `${pct} · ${d} dB`
}

// Checks a saved list (hand-written files, the review agent): the blocks that make sense.
export function normalizeClipAudio(raw: unknown): ClipAudio[] {
  if (!Array.isArray(raw)) return []
  const out: ClipAudio[] = []
  for (const x of raw) {
    if (!x || typeof x !== 'object') continue
    const c = x as Partial<ClipAudio>
    const n = (v: unknown) => typeof v === 'number' && Number.isFinite(v)
    if (typeof c.id !== 'string' || typeof c.media !== 'string' || !n(c.start) || !n(c.end) || !n(c.offset) || c.end! <= c.start! || c.start! < 0 || c.offset! < 0) continue
    out.push({
      id: c.id,
      media: c.media,
      start: c.start!,
      end: c.end!,
      offset: c.offset!,
      rate: n(c.rate) && c.rate! > 0 ? c.rate! : 1,
      volume: n(c.volume) ? Math.min(LOUDEST, Math.max(0, c.volume!)) : 1,
      ...(c.muted === true ? { muted: true } : {}),
      ...(n(c.fadeIn) && c.fadeIn! > 0 ? { fadeIn: c.fadeIn } : {}),
      ...(n(c.fadeOut) && c.fadeOut! > 0 ? { fadeOut: c.fadeOut } : {}),
      ...(c.track === 'mic' || c.track === 'system' ? { track: c.track } : {}),
    })
  }
  return out
}
