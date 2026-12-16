import type { EditState } from './edit'
import { inSection, keptRuns, outputTime, type Layout, type Run } from './sequence.js'
import type { Layer, ProjectEdit } from './types'
import { masterGainAt, type Fades, type TransitionWindow } from './vlog'
import { trackSound, type RecTrack, type TrackSource } from './recorder'

// Sounds are named by where they come from:
//   builtin/<name>  one of the four sounds that ship with the editor (editor/public/sounds)
//   library/<file>  a file in your sound library (the audio/ folder), imported or found online
export type SoundId = string

// A sound effect at one moment of the finished video (project time).
export interface SoundCue {
  id: string
  t: number
  sound: SoundId
  volume: number // 0 to 2, 1 is as recorded
}

// One music track under the whole video. It starts with the video, loops if it is
// shorter, and fades in and out at the ends of the finished video.
export interface MusicTrack {
  sound: SoundId
  volume: number
  fadeIn: number // seconds
  fadeOut: number // seconds
  offset: number // seconds into the track to start from
}

// A sound on every click of a clip's recording.
export interface ClickSound {
  on: boolean
  sound: SoundId
  volume: number
}

export const BUILTIN_SOUNDS: { id: SoundId; title: string }[] = [
  { id: 'builtin/click', title: 'Click' },
  { id: 'builtin/pop', title: 'Pop' },
  { id: 'builtin/whoosh', title: 'Whoosh' },
  { id: 'builtin/ding', title: 'Ding' },
]

export { DEFAULT_CLICK_SOUND } from './sequence.js'
export const DEFAULT_MUSIC = { volume: 0.35, fadeIn: 1, fadeOut: 2, offset: 0 }

// An entry in the sound library (audio/library.json).
export interface LibraryItem {
  file: string
  title: string
  kind: 'music' | 'sound'
  duration: number // seconds
  license?: string // e.g. "cc0", "by"
  creator?: string
  credit?: string // the line to put in your video's credits, when the license asks for one
  sourceUrl?: string
}

export const soundUrl = (id: SoundId) =>
  id.startsWith('builtin/') ? `/sounds/${id.slice(8)}.wav` : `/api/audio/file/${encodeURIComponent(id.slice(8))}`

export function soundTitle(id: SoundId, library: LibraryItem[]) {
  const b = BUILTIN_SOUNDS.find((s) => s.id === id)
  if (b) return b.title
  const item = library.find((l) => `library/${l.file}` === id)
  return item?.title ?? id.replace(/^library\//, '')
}

// What plays, and when, in the finished video. Times are output time: seconds into the
// exported MP4, after cuts and speed changes. The preview and the export both use this.
export interface AudioTrack {
  sound: SoundId
  at: number
  volume: number
  offset?: number
  loop?: boolean
  fadeIn?: number
  fadeOut?: number
  music?: boolean
}

export interface AudioPlan {
  total: number
  tracks: AudioTrack[]
  // Each clip's own sound, as the stretches of it that play, in order and at what speed,
  // starting `at` seconds into the finished video. Only the export uses this; the preview
  // hears it straight from the video element (at the same volume and fades, see sourceGainAt).
  sources?: AudioSource[]
  // Fades of the whole mix at the start and end (fades from and to black).
  fades?: Fades
  // Normalise the export's loudness to -14 LUFS (YouTube's level).
  loudness?: boolean
}

export interface AudioSource {
  media: string
  at: number
  volume: number
  runs: Run[]
  clip?: number // the clip it is the sound of (layers have none)
  fadeIn?: number // seconds from `at`
  fadeOut?: number // seconds before it ends
  clean?: boolean // noise reduction and a high-pass in the export ("Clean up voice")
  // A take's mic.wav or system.wav rather than its video file: `file` in its folder, whose
  // time 0 is recording time `start` (runs stay in recording time).
  file?: string
  start?: number
  track?: TrackSource
}

// How long a source plays, in seconds of finished video.
export const sourceLength = (s: AudioSource) => s.runs.reduce((n, r) => n + (r.b - r.a) / r.rate, 0)

// The gain of a source's fades at project time T (1 outside them).
export function sourceGainAt(s: AudioSource, T: number) {
  const end = s.at + sourceLength(s)
  let g = 1
  if (s.fadeIn) g = Math.min(g, (T - s.at) / s.fadeIn)
  if (s.fadeOut) g = Math.min(g, (end - T) / s.fadeOut)
  return Math.min(1, Math.max(0, g))
}

// One clip, as the audio plan needs it.
export interface PlanClip {
  media: string
  edit: EditState
  clicks: number[] // recording time
  hasSound: boolean
  duration?: number // its recording's length (for a dissolve's crossfade past its trim)
  cleanVoice?: boolean
  tracks?: RecTrack[] // a recorder take's mic.wav and system.wav
}

// Whole-video settings the plan carries: transitions at the joins, fades, loudness.
export interface PlanExtras {
  windows?: TransitionWindow[]
  fades?: Fades
  loudness?: boolean
}

// A layer, as the audio plan needs it: its recording's length and whether it has sound.
export interface PlanLayer {
  layer: Layer
  duration: number
  hasSound: boolean
}

export function audioPlan(clips: PlanClip[], project: ProjectEdit, lay: Layout, layers: PlanLayer[] = [], extras: PlanExtras = {}): AudioPlan {
  const total = lay.total
  const tracks: AudioTrack[] = []
  const m = project.music
  if (m && m.volume > 0) {
    tracks.push({ sound: m.sound, at: 0, volume: m.volume, offset: m.offset, loop: true, fadeIn: m.fadeIn, fadeOut: m.fadeOut, music: true })
  }
  for (const c of project.sounds ?? []) {
    if (!(c.t >= 0 && c.t < total) || c.volume <= 0) continue
    tracks.push({ sound: c.sound, at: c.t, volume: c.volume })
  }
  const sources: NonNullable<AudioPlan['sources']> = []
  clips.forEach((clip, i) => {
    const edit = clip.edit
    const at = lay.slots[i]?.start ?? 0
    const kept = (t: number) => t >= edit.trim.start && t < edit.trim.end && !inSection(edit.cuts, t)
    const cs = edit.clickSound
    if (cs?.on && cs.volume > 0) for (const t of clip.clicks) if (kept(t)) tracks.push({ sound: cs.sound, at: at + outputTime(edit, t), volume: cs.volume })
    const vs = edit.videoSound
    if (clip.hasSound && vs?.on && vs.volume > 0) {
      const src: AudioSource = { media: clip.media, at, volume: vs.volume, runs: keptRuns(edit), clip: i }
      if (clip.cleanVoice) src.clean = true
      withTransitions(src, i, clip, extras.windows ?? [])
      sources.push(src)
    }
    // A take's mic and computer sound play the same kept stretches as its picture. Clean up
    // voice goes on the mic.
    for (const tr of clip.tracks ?? []) {
      const ts = trackSound(edit, tr.source)
      if (!ts.on || !(ts.volume > 0)) continue
      const src: AudioSource = { media: clip.media, at, volume: ts.volume, runs: keptRuns(edit), clip: i, file: tr.file, start: tr.start, track: tr.source }
      if (clip.cleanVoice && tr.source === 'mic') src.clean = true
      withTransitions(src, i, clip, extras.windows ?? [])
      sources.push(src)
    }
  })
  // A layer's own sound plays the stretch of its recording it shows, at its speed, from its start.
  for (const { layer: l, duration, hasSound } of layers) {
    if (!hasSound || !l.sound.on || !(l.sound.volume > 0) || !(l.start < total)) continue
    const b = Math.min(duration, l.offset + (Math.min(l.end, total) - l.start) * l.rate)
    if (b - l.offset > 1e-3) sources.push({ media: l.media, at: l.start, volume: l.sound.volume, runs: [{ a: l.offset, b, rate: l.rate }] })
  }
  const plan: AudioPlan = { total, tracks, sources }
  if (extras.fades && ((extras.fades.in ?? 0) > 0 || (extras.fades.out ?? 0) > 0)) plan.fades = extras.fades
  if (extras.loudness) plan.loudness = true
  return plan
}

// A clip's sound across the transitions at its ends. A dip to black fades it out to the join
// and in from it. A dissolve crossfades: the sound runs on past the join (and starts before
// it) into footage just outside the trim, fading over the whole transition, when the
// recording has that footage; when it doesn't, it fades out to (or in from) the join.
function withTransitions(src: AudioSource, i: number, clip: PlanClip, windows: TransitionWindow[]) {
  const head = windows.find((w) => w.k === i)
  const tail = windows.find((w) => w.k === i + 1)
  const runs = src.runs
  if (!runs.length) return
  if (head) {
    const r0 = runs[0]
    const need = head.h * r0.rate
    if (head.kind === 'dissolve' && r0.a - need >= -1e-6) {
      src.runs = [{ a: Math.max(0, r0.a - need), b: r0.a, rate: r0.rate }, ...src.runs]
      src.at -= head.h
      src.fadeIn = 2 * head.h
    } else src.fadeIn = head.h
  }
  if (tail) {
    const rn = src.runs[src.runs.length - 1]
    const need = tail.h * rn.rate
    if (tail.kind === 'dissolve' && clip.duration !== undefined && rn.b + need <= clip.duration + 1e-6) {
      src.runs = [...src.runs, { a: rn.b, b: Math.min(clip.duration, rn.b + need), rate: rn.rate }]
      src.fadeOut = 2 * tail.h
    } else src.fadeOut = tail.h
  }
}

// The preview's gain for a clip's own sound at project time T: its volume, its fades at the
// joins and the fades of the whole video, the same numbers the export mixes with.
export function clipGainAt(plan: AudioPlan, clip: number, T: number, track?: TrackSource) {
  const s = plan.sources?.find((x) => x.clip === clip && x.track === track)
  if (!s) return 1
  return sourceGainAt(s, T) * masterGainAt(T, plan.fades, plan.total)
}

// Plays an AudioPlan in the browser in step with the preview.
export class AudioEngine {
  private ctx: AudioContext | null = null
  private buffers = new Map<SoundId, Promise<AudioBuffer | null>>()
  private live: AudioScheduledSourceNode[] = []
  private anchor: { ctx: number; out: number } | null = null
  private audition: HTMLAudioElement | null = null

  private context() {
    if (!this.ctx) this.ctx = new AudioContext()
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  load(id: SoundId) {
    let p = this.buffers.get(id)
    if (!p) {
      const ctx = this.context()
      p = fetch(soundUrl(id))
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((b) => ctx.decodeAudioData(b))
        .catch(() => {
          this.buffers.delete(id)
          return null
        })
      this.buffers.set(id, p)
    }
    return p
  }

  // Where the plan should be now, in output time, if it is playing.
  position() {
    if (!this.anchor || !this.ctx) return null
    return this.anchor.out + (this.ctx.currentTime - this.anchor.ctx)
  }

  async start(plan: AudioPlan, from: number) {
    this.stop()
    if (!plan.tracks.length) return
    const ctx = this.context()
    const token = {}
    this.token = token
    const bufs = await Promise.all(plan.tracks.map((t) => this.load(t.sound)))
    if (this.token !== token) return // stopped or restarted while loading
    const now = ctx.currentTime + 0.02
    this.anchor = { ctx: now, out: from }
    // Fades from and to black take the music and sounds with them.
    const master = ctx.createGain()
    master.connect(ctx.destination)
    const fin = plan.fades?.in ?? 0
    const fout = plan.fades?.out ?? 0
    master.gain.setValueAtTime(masterGainAt(from, plan.fades, plan.total), now)
    if (fin > 0 && from < fin) master.gain.linearRampToValueAtTime(masterGainAt(fin, plan.fades, plan.total), now + (fin - from))
    if (fout > 0) {
      const fs = plan.total - fout
      if (from < fs) master.gain.setValueAtTime(masterGainAt(fs, plan.fades, plan.total), now + (fs - from))
      master.gain.linearRampToValueAtTime(0, now + Math.max(0, plan.total - from))
    }
    this.master = master
    plan.tracks.forEach((t, i) => {
      const buf = bufs[i]
      if (!buf) return
      if (t.loop) {
        if (from >= plan.total) return
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.loop = true
        const gain = ctx.createGain()
        const level = (x: number) => {
          let g = t.volume
          if (t.fadeIn && x < t.fadeIn) g *= Math.max(0, x / t.fadeIn)
          if (t.fadeOut && x > plan.total - t.fadeOut) g *= Math.max(0, (plan.total - x) / t.fadeOut)
          return g
        }
        gain.gain.setValueAtTime(level(from), now)
        if (t.fadeIn && from < t.fadeIn) gain.gain.linearRampToValueAtTime(t.volume, now + (t.fadeIn - from))
        const fadeStart = plan.total - (t.fadeOut ?? 0)
        if (from < fadeStart) gain.gain.setValueAtTime(t.volume, now + (fadeStart - from))
        gain.gain.linearRampToValueAtTime(0, now + (plan.total - from))
        src.connect(gain).connect(master)
        src.start(now, ((t.offset ?? 0) + from) % buf.duration)
        src.stop(now + (plan.total - from) + 0.05)
        this.live.push(src)
        return
      }
      const lateBy = from - t.at
      if (lateBy > 0.05 || t.at > plan.total) return // already past it
      const src = ctx.createBufferSource()
      src.buffer = buf
      const gain = ctx.createGain()
      gain.gain.value = t.volume
      src.connect(gain).connect(master)
      src.start(now + Math.max(0, -lateBy))
      this.live.push(src)
    })
  }

  private token: object | null = null
  private master: GainNode | null = null

  stop() {
    this.token = null
    this.anchor = null
    this.master?.disconnect()
    this.master = null
    for (const s of this.live) {
      try {
        s.stop()
      } catch {
        // already stopped
      }
    }
    this.live = []
  }

  // Plays one sound on its own, from a sound id or any URL. Calling it again stops the last one.
  preview(idOrUrl: string, volume = 1) {
    this.stopPreview()
    const a = new Audio(idOrUrl.startsWith('builtin/') || idOrUrl.startsWith('library/') ? soundUrl(idOrUrl) : idOrUrl)
    a.volume = Math.min(1, Math.max(0, volume))
    this.audition = a
    void a.play().catch(() => {})
    return a
  }

  stopPreview() {
    this.audition?.pause()
    this.audition = null
  }
}
