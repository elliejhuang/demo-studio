import { inSection, keptRuns, outputTime, type EditState } from './edit'

// Sounds are named by where they come from:
//   builtin/<name>  one of the four sounds that ship with the editor (editor/public/sounds)
//   library/<file>  a file in your sound library (the audio/ folder), imported or found online
export type SoundId = string

// A sound effect at one moment of the recording (recording time, like everything in the edit).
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

// A sound on every click of the recording.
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

export const DEFAULT_CLICK_SOUND: ClickSound = { on: false, sound: 'builtin/click', volume: 0.6 }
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
  // The recording's own sound, as the stretches of it that play, in order and at what speed.
  // Only the export uses this; the preview hears it straight from the video element.
  source?: { volume: number; runs: { a: number; b: number; rate: number }[] }
}

export function audioPlan(edit: EditState, clicks: number[], hasSound = false): AudioPlan {
  const total = outputTime(edit)
  const tracks: AudioTrack[] = []
  const m = edit.music
  if (m && m.volume > 0) {
    tracks.push({ sound: m.sound, at: 0, volume: m.volume, offset: m.offset, loop: true, fadeIn: m.fadeIn, fadeOut: m.fadeOut, music: true })
  }
  const kept = (t: number) => t >= edit.trim.start && t < edit.trim.end && !inSection(edit.cuts, t)
  const cues: { t: number; sound: SoundId; volume: number }[] = [...(edit.sounds ?? [])]
  const cs = edit.clickSound
  if (cs?.on) for (const t of clicks) cues.push({ t, sound: cs.sound, volume: cs.volume })
  for (const c of cues) {
    if (!kept(c.t) || c.volume <= 0) continue
    tracks.push({ sound: c.sound, at: outputTime(edit, c.t), volume: c.volume })
  }
  const vs = edit.videoSound
  const source = hasSound && vs?.on && vs.volume > 0 ? { volume: vs.volume, runs: keptRuns(edit) } : undefined
  return { total, tracks, source }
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
        src.connect(gain).connect(ctx.destination)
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
      src.connect(gain).connect(ctx.destination)
      src.start(now + Math.max(0, -lateBy))
      this.live.push(src)
    })
  }

  private token: object | null = null

  stop() {
    this.token = null
    this.anchor = null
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
