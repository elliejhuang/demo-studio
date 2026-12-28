import { setLevel } from './boost'
import type { EditState } from './edit'
import { inSection, keptRuns, MUSIC_DEFAULTS, normalizeMusic, outputTime, type Layout, type Run } from './sequence.js'
import type { Layer, ProjectEdit } from './types'
import { masterGainAt, type Fades, type Transition, type TransitionWindow } from './vlog'
import { trackSound, type RecTrack, type TrackSource } from './recorder'
import { JOIN_FADE } from './joinFade'
export { JOIN_FADE, joinFadeFilters } from './joinFade'

export { normalizeMusic }

// Sounds are named by where they come from:
//   builtin/<name>  one of the sounds that ship with the editor (editor/public/sounds)
//   library/<file>  a file in your sound library (the audio/ folder), imported or found online
export type SoundId = string

// A sound effect at one moment of the finished video (project time).
export interface SoundCue {
  id: string
  t: number
  sound: SoundId
  volume: number // 0 to 2, 1 is as recorded
}

// One music track placed in the finished video (project time). It plays from `start` to
// `end` (left out: the end of the video), loops if the file is shorter, and fades in and out
// at its own ends. Several can follow each other; where two overlap they crossfade.
export interface MusicItem {
  id: string
  sound: SoundId
  start: number
  end?: number
  volume: number
  fadeIn: number // seconds
  fadeOut: number // seconds
  offset: number // seconds into the track to start from
}
export type MusicTrack = MusicItem

// A new track at the playhead takes over from the one playing with this crossfade.
export const MUSIC_XFADE = 2

// Where a track stops in a video `total` seconds long.
export const musicEnd = (m: MusicItem, total: number) => Math.min(total, m.end ?? total)

// The track you hear at T: the latest one to have started that is still playing.
export function musicAt(list: MusicItem[], T: number, total: number): MusicItem | undefined {
  let best: MusicItem | undefined
  for (const m of list) if (T >= m.start - 1e-3 && T < musicEnd(m, total) && (!best || m.start >= best.start)) best = m
  return best
}

// Starts `sound` at T. The track playing there ends MUSIC_XFADE seconds later, fading out
// while the new one fades in; the new one carries on to where that one would have ended (or,
// in a gap, to the next track). Returns the new list and the new track's id.
export function addMusicAt(list: MusicItem[], T: number, sound: SoundId, total: number, id = `m${Date.now().toString(36)}`): { list: MusicItem[]; id: string } {
  const at = Math.round(Math.max(0, Math.min(T, Math.max(0, total - 0.5))) * 1000) / 1000
  const cur = musicAt(list, at, total)
  const next = list.filter((m) => m.start > at + 1e-6).sort((a, b) => a.start - b.start)[0]
  const item: MusicItem = { ...MUSIC_DEFAULTS, ...(cur ? { volume: cur.volume, fadeOut: cur.fadeOut } : {}), id, sound, start: at, fadeIn: cur && at > cur.start + 1e-6 ? MUSIC_XFADE : MUSIC_DEFAULTS.fadeIn }
  // In the middle of a track: that one hands over with a crossfade.
  if (cur && at > cur.start + 1e-6) {
    if (cur.end !== undefined) item.end = cur.end
    const out = list.map((m) => (m.id === cur.id ? { ...m, end: Math.round(Math.min(musicEnd(m, total), at + MUSIC_XFADE) * 1000) / 1000, fadeOut: Math.min(MUSIC_XFADE, Math.max(0, musicEnd(m, total) - at)) } : m))
    return { list: [...out, item].sort((a, b) => a.start - b.start), id }
  }
  // Exactly on a track's start: it's replaced. In a gap: it runs up to the next track.
  if (cur) return { list: list.map((m) => (m.id === cur.id ? { ...m, sound, offset: 0 } : m)), id: cur.id }
  if (next) item.end = next.start
  return { list: [...list, item].sort((a, b) => a.start - b.start), id }
}

// A sound on every click of a clip's recording.
export interface ClickSound {
  on: boolean
  sound: SoundId
  volume: number
}

export const BUILTIN_SOUNDS: { id: SoundId; title: string }[] = [
  { id: 'builtin/click', title: 'Click' },
  { id: 'builtin/favorite-click', title: 'Favorite click' },
  { id: 'builtin/pop', title: 'Pop' },
  { id: 'builtin/whoosh', title: 'Whoosh' },
  { id: 'builtin/ding', title: 'Ding' },
]

export { DEFAULT_CLICK_SOUND } from './sequence.js'
export const DEFAULT_MUSIC = MUSIC_DEFAULTS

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
  until?: number // a looping track stops here (left out: the end of the video)
}

// A looping track's stretch in the finished video.
export const trackEnd = (t: AudioTrack, total: number) => Math.min(total, t.until ?? total)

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
  // Fade length (s) at each end of every kept piece of a source's sound: soft joins at cuts.
  joinFade?: number
  // The stretches of a clip's sound that play outside its own picture (a J-cut's sound before
  // the cut, an L-cut's after it). The export has them in `sources`; the preview plays them
  // from a second audio element (see OverhangPlayer), since the clip's video isn't showing.
  overhangs?: Overhang[]
}

export interface Overhang {
  clip: number
  media: string
  at: number // project time it starts
  a: number // recording time
  b: number
  rate: number
  // A take's mic.wav or system.wav rather than the video's sound (see AudioSource).
  file?: string
  start?: number
  track?: TrackSource
}

// A clip's sound turned down (to `level`, 0 to 1) from project time `from` to `to`, ramping
// over `fade` seconds just outside those ends. Under a J- or L-cut's overlap, and in a
// time-lapse.
export interface Duck {
  from: number
  to: number
  level: number
  fade: number
}

export const DUCK_LEVEL = 0.25 // a clip's sound under the other clip's, at a J- or L-cut
export const DUCK_FADE = 0.15
export const SHIFT_FADE = 0.1 // the far end of a J- or L-cut's extra sound fades over this
export const MUTE_FADE = 0.05 // a muted (time-lapse) section's sound goes and comes back over this

export function duckGain(ducks: Duck[] | undefined, T: number) {
  let g = 1
  for (const d of ducks ?? []) {
    let k = 1
    if (T >= d.from && T <= d.to) k = d.level
    else if (T < d.from && T > d.from - d.fade) k = 1 - (1 - d.level) * ((T - (d.from - d.fade)) / d.fade)
    else if (T > d.to && T < d.to + d.fade) k = d.level + (1 - d.level) * ((T - d.to) / d.fade)
    g = Math.min(g, k)
  }
  return g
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
  ducks?: Duck[] // project time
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
  return Math.min(1, Math.max(0, g)) * duckGain(s.ducks, T)
}

// One clip, as the audio plan needs it.
export interface PlanClip {
  media: string
  edit: EditState
  clicks: number[] // recording time
  hasSound: boolean
  duration?: number // its recording's length (for a dissolve's crossfade past its trim)
  cleanVoice?: boolean
  transition?: Transition // the join before it: its sound shifts (J- and L-cuts)
  tracks?: RecTrack[] // a recorder take's mic.wav and system.wav
}

// Whole-video settings the plan carries: transitions at the joins, fades, loudness.
export interface PlanExtras {
  // Clips' detached sound (see detach.ts), ready as sources.
  audio?: AudioSource[]
  windows?: TransitionWindow[]
  fades?: Fades
  loudness?: boolean
  joinFades?: boolean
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
  for (const m of normalizeMusic(project.music)) {
    const until = musicEnd(m, total)
    if (!(m.volume > 0) || m.start >= until - 1e-3) continue
    tracks.push({ sound: m.sound, at: m.start, volume: m.volume, offset: m.offset, loop: true, fadeIn: m.fadeIn, fadeOut: m.fadeOut, music: true, ...(until < total - 1e-6 ? { until } : {}) })
  }
  for (const c of project.sounds ?? []) {
    if (!(c.t >= 0 && c.t < total) || c.volume <= 0) continue
    tracks.push({ sound: c.sound, at: c.t, volume: c.volume })
  }
  const sources: NonNullable<AudioPlan['sources']> = []
  const overhangs: Overhang[] = []
  // Joins whose sound is shifted (J- and L-cuts) don't also get the transition's own blend.
  const shifted = new Set(clips.map((c, i) => (i > 0 && ((c.transition?.soundEarly ?? 0) > 0 || (c.transition?.soundLate ?? 0) > 0) ? i : -1)))
  const windows = (extras.windows ?? []).filter((w) => !shifted.has(w.k))
  const own: AudioSource[][] = clips.map(() => [])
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
      muteLapses(src, edit)
      withTransitions(src, i, clip, windows)
      sources.push(src)
      own[i].push(src)
    }
    // A take's mic and computer sound play the same kept stretches as its picture. Clean up
    // voice goes on the mic.
    for (const tr of clip.tracks ?? []) {
      const ts = trackSound(edit, tr.source)
      if (!ts.on || !(ts.volume > 0)) continue
      const src: AudioSource = { media: clip.media, at, volume: ts.volume, runs: keptRuns(edit), clip: i, file: tr.file, start: tr.start, track: tr.source }
      if (clip.cleanVoice && tr.source === 'mic') src.clean = true
      muteLapses(src, edit)
      withTransitions(src, i, clip, windows)
      sources.push(src)
      own[i].push(src)
    }
  })
  for (const k of shifted) if (k > 0) shiftSound(k, clips, lay, own, overhangs)
  // A layer's own sound plays the stretch of its recording it shows, at its speed, from its start.
  for (const { layer: l, duration, hasSound } of layers) {
    if (!hasSound || !l.sound.on || !(l.sound.volume > 0) || !(l.start < total)) continue
    const b = Math.min(duration, l.offset + (Math.min(l.end, total) - l.start) * l.rate)
    if (b - l.offset > 1e-3) sources.push({ media: l.media, at: l.start, volume: l.sound.volume, runs: [{ a: l.offset, b, rate: l.rate }] })
  }
  for (const a of extras.audio ?? []) sources.push(a)
  const plan: AudioPlan = { total, tracks, sources }
  if (overhangs.length) plan.overhangs = overhangs
  if (extras.fades && ((extras.fades.in ?? 0) > 0 || (extras.fades.out ?? 0) > 0)) plan.fades = extras.fades
  if (extras.loudness) plan.loudness = true
  if (extras.joinFades) plan.joinFade = JOIN_FADE
  return plan
}

// The J- and L-cut at the join before clip k (project time J). Sound starts early: clip k's
// sound begins up to `soundEarly` seconds before the picture cuts (from its footage before the
// trim, so as much as the recording has), with clip k - 1's sound turned down under it. Sound
// runs on: clip k - 1's sound carries on past the cut (from its footage after the trim) with
// clip k's turned down under it. Neither reaches past the other clip's own length.
// A time-lapse (a speed section marked mute) has no sound of its own: every sound of the clip
// (its video's, and a take's mic and computer sound) is silent there.
function muteLapses(src: AudioSource, edit: PlanClip['edit']) {
  for (const r of src.runs) {
    const sp = edit.speeds.find((x) => (x as { mute?: boolean }).mute && r.a >= x.start - 1e-6 && r.b <= x.end + 1e-6)
    if (sp) (src.ducks ??= []).push({ from: src.at + outputTime(edit, r.a), to: src.at + outputTime(edit, r.b), level: 0, fade: MUTE_FADE })
  }
}

// A J- or L-cut at join k moves every sound of the clip it shifts (its video's, and a take's mic
// and computer sound) and lowers every sound of the other one under it.
function shiftSound(k: number, clips: PlanClip[], lay: Layout, own: AudioSource[][], overhangs: Overhang[]) {
  const t = clips[k].transition
  const J = lay.slots[k]?.start ?? 0
  const prevLen = (lay.slots[k - 1]?.end ?? J) - (lay.slots[k - 1]?.start ?? J)
  const nextLen = (lay.slots[k]?.end ?? J) - J
  const ins = own[k] ?? []
  const outs = own[k - 1] ?? []
  const early = t?.soundEarly ?? 0
  const late = t?.soundLate ?? 0
  const lower = (list: AudioSource[], from: number, to: number) => {
    for (const s of list) (s.ducks ??= []).push({ from, to, level: DUCK_LEVEL, fade: DUCK_FADE })
  }
  const from = (s: AudioSource) => (s.file ? { file: s.file, start: s.start, track: s.track } : {})
  if (early > 0) {
    let most = 0
    for (const inc of ins) {
      if (!inc.runs.length) continue
      const r0 = inc.runs[0]
      const e = Math.min(early, r0.a / r0.rate, prevLen)
      if (!(e > 0.01)) continue
      const run = { a: r0.a - e * r0.rate, b: r0.a, rate: r0.rate }
      inc.runs = [run, ...inc.runs]
      inc.at -= e
      inc.fadeIn = SHIFT_FADE
      overhangs.push({ clip: k, media: inc.media, at: J - e, ...run, ...from(inc) })
      most = Math.max(most, e)
    }
    if (most > 0) lower(outs, J - most, J)
  }
  if (late > 0) {
    let most = 0
    for (const out of outs) {
      if (!out.runs.length) continue
      const rn = out.runs[out.runs.length - 1]
      const dur = clips[k - 1].duration ?? rn.b
      const l = Math.min(late, (dur - rn.b) / rn.rate, nextLen)
      if (!(l > 0.01)) continue
      const run = { a: rn.b, b: rn.b + l * rn.rate, rate: rn.rate }
      out.runs = [...out.runs, run]
      out.fadeOut = SHIFT_FADE
      overhangs.push({ clip: k - 1, media: out.media, at: J, ...run, ...from(out) })
      most = Math.max(most, l)
    }
    if (most > 0) lower(ins, J, J + most)
  }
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
  private urls = new Map<SoundId, string>() // each loaded file, in memory (see fastMusic)
  private live: { stop(): void }[] = []
  private anchor: { ctx: number; out: number; speed: number } | null = null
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
        .then((b) => {
          if (!this.urls.has(id)) this.urls.set(id, URL.createObjectURL(new Blob([b])))
          return ctx.decodeAudioData(b)
        })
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
    return this.anchor.out + (this.ctx.currentTime - this.anchor.ctx) * this.anchor.speed
  }

  // `speed` is how fast the preview plays (L again: 2×, 4×). Music keeps its pitch, like the clips'
  // own sound, and sound effects play as they are, at their moments.
  async start(plan: AudioPlan, from: number, speed = 1) {
    this.stop()
    if (!plan.tracks.length) return
    const ctx = this.context()
    const token = {}
    this.token = token
    const bufs = await Promise.all(plan.tracks.map((t) => this.load(t.sound)))
    if (this.token !== token) return // stopped or restarted while loading
    const now = ctx.currentTime + 0.02
    this.anchor = { ctx: now, out: from, speed }
    const when = (T: number) => now + (T - from) / speed
    // Fades from and to black take the music and sounds with them.
    const master = ctx.createGain()
    master.connect(ctx.destination)
    const fin = plan.fades?.in ?? 0
    const fout = plan.fades?.out ?? 0
    master.gain.setValueAtTime(masterGainAt(from, plan.fades, plan.total), now)
    if (fin > 0 && from < fin) master.gain.linearRampToValueAtTime(masterGainAt(fin, plan.fades, plan.total), when(fin))
    if (fout > 0) {
      const fs = plan.total - fout
      if (from < fs) master.gain.setValueAtTime(masterGainAt(fs, plan.fades, plan.total), when(fs))
      master.gain.linearRampToValueAtTime(0, when(Math.max(from, plan.total)))
    }
    this.master = master
    plan.tracks.forEach((t, i) => {
      const buf = bufs[i]
      if (!buf) return
      if (t.loop) {
        // A music track: from t.at to its end, fading in and out at its own ends.
        const end = trackEnd(t, plan.total)
        if (from >= end - 0.01) return
        const gain = ctx.createGain()
        const fi = Math.min(t.fadeIn ?? 0, end - t.at)
        const fo = Math.min(t.fadeOut ?? 0, end - t.at)
        const level = (T: number) => {
          let g = t.volume
          if (fi > 0) g *= Math.min(1, Math.max(0, (T - t.at) / fi))
          if (fo > 0) g *= Math.min(1, Math.max(0, (end - T) / fo))
          return g
        }
        const startAt = Math.max(from, t.at)
        gain.gain.setValueAtTime(level(startAt), when(startAt))
        for (const T of [t.at + fi, end - fo, end]) if (T > startAt) gain.gain.linearRampToValueAtTime(level(T), when(T))
        gain.connect(master)
        const into = ((t.offset ?? 0) + (startAt - t.at)) % buf.duration
        if (speed !== 1) {
          this.live.push(this.fastMusic(ctx, t.sound, gain, speed, into, when(startAt), when(end)))
          return
        }
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.loop = true
        src.connect(gain)
        src.start(when(startAt), into)
        src.stop(when(end) + 0.05)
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
      src.start(when(Math.max(from, t.at)))
      this.live.push(src)
    })
  }

  // A buffer played fast goes up in pitch; an audio element doesn't, so fast music plays from one.
  // It reads the file already loaded, so it starts at the right spot and takes no connection from the
  // videos, and it is only made just before it's due: a long video has dozens of tracks.
  private fastMusic(ctx: AudioContext, sound: SoundId, out: AudioNode, speed: number, into: number, at: number, end: number) {
    const ms = (t: number) => Math.max(0, (t - ctx.currentTime) * 1000)
    let el: HTMLAudioElement | null = null
    let node: AudioNode | null = null
    const timers: number[] = []
    const stop = () => {
      timers.forEach((t) => window.clearTimeout(t))
      node?.disconnect()
      el?.pause()
      el?.removeAttribute('src')
      el = node = null
    }
    const make = () => {
      const a = (el = new Audio(this.urls.get(sound) ?? soundUrl(sound)))
      a.loop = true
      a.preservesPitch = true
      a.playbackRate = speed
      a.currentTime = into
      node = ctx.createMediaElementSource(a)
      node.connect(out)
      timers.push(window.setTimeout(() => void a.play().catch(() => {}), ms(at)))
    }
    timers.push(window.setTimeout(make, ms(at - 1)), window.setTimeout(stop, ms(end + 0.05)))
    return { stop }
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

// Plays the stretches of clips' sound that run outside their own picture (J- and L-cuts, see
// Overhang) in the preview, from audio elements of their own kept on the project time: one per
// overhang playing at once (a take's video, mic and computer sound can all be shifted). `srcOf`
// gives an overhang's file URL and `gainAt` its level at T (volume, fades, the whole video's fades).
// `speed` is how fast the preview plays.
export class OverhangPlayer {
  private els = new Map<string, HTMLAudioElement>()

  update(plan: Pick<AudioPlan, 'overhangs'>, T: number, playing: boolean, srcOf: (o: Overhang) => string, gainAt: (o: Overhang, T: number) => number, speed = 1) {
    const len = (o: Overhang) => (o.b - o.a) / o.rate
    const keyOf = (o: Overhang & { key?: string }) => o.key ?? `${o.media}|${o.file ?? ''}|${o.a}`
    // Load the next ones a moment early, so they start on time.
    const near = playing ? (plan.overhangs ?? []).filter((o) => T > o.at - 1.5 * speed && T < o.at + len(o)) : []
    const keep = new Set(near.map(keyOf))
    for (const [key, el] of this.els) if (!keep.has(key)) {
      el.pause()
      this.els.delete(key)
    }
    for (const o of near) {
      const key = keyOf(o)
      // A take's wav starts `start` seconds into the recording.
      const want = o.a + Math.max(0, T - o.at) * o.rate - (o.file ? (o.start ?? 0) : 0)
      let el = this.els.get(key)
      if (!el) {
        el = new Audio()
        el.src = srcOf(o)
        el.preload = 'auto'
        el.currentTime = Math.max(0, want)
        this.els.set(key, el)
      }
      if (T < o.at) {
        if (!el.paused) el.pause()
        continue
      }
      if (want < 0) {
        setLevel(el, 0)
        continue
      }
      if (Math.abs(el.currentTime - want) > 0.15 * speed) el.currentTime = want
      if (el.playbackRate !== o.rate * speed) el.playbackRate = o.rate * speed
      setLevel(el, gainAt(o, T))
      if (el.paused) void el.play().catch(() => {})
    }
  }

  stop() {
    for (const el of this.els.values()) el.pause()
    this.els.clear()
  }
}
