// What the recorder saves next to a take (docs/recorder-events.md): the mic and the computer's
// sound as their own files, the camera, and the shortcuts pressed. Pure functions of time, so
// the preview and the export (which renders frames in any order) agree.
import type { EditState, VideoSound } from './edit'
import type { Box, EventsFile, Layer } from './types'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const smoothstep = (k: number) => {
  const c = clamp(k, 0, 1)
  return c * c * (3 - 2 * c)
}
const ms = (t: number) => Math.round(t * 1000)

// ---- Sound files ------------------------------------------------------------------------------
// mic.wav and system.wav. A file's own time 0 is recording time `start`, so recording time r
// plays file time r - start (nothing before `start` or past its end).

export type TrackSource = 'mic' | 'system'
export const TRACK_SOURCES: TrackSource[] = ['mic', 'system']
export const TRACK_LABEL: Record<TrackSource, string> = { mic: 'Mic', system: 'Computer sound' }

export interface RecTrack {
  source: TrackSource
  file: string // in the recording's folder
  start: number // recording time where the file begins
  duration: number
}

// The sound files a take has, as events.json lists them (one per source).
export function recTracks(ev: EventsFile | undefined): RecTrack[] {
  const out: RecTrack[] = []
  for (const a of Array.isArray(ev?.audio) ? ev.audio : []) {
    if (!a || !TRACK_SOURCES.includes(a.source) || typeof a.file !== 'string' || !/^[^/\\]+\.wav$/i.test(a.file)) continue
    if (out.some((x) => x.source === a.source)) continue
    out.push({ source: a.source, file: a.file, start: Math.max(0, Number(a.start) || 0), duration: Math.max(0, Number(a.duration) || 0) })
  }
  return out
}

// A clip's setting for one of its sound files: edit.micSound / edit.systemSound (left out: on, full).
export const trackKey = (s: TrackSource) => (s === 'mic' ? 'micSound' : 'systemSound') as 'micSound' | 'systemSound'
export const withTrackSound = <C extends { edit: EditState }>(c: C, s: TrackSource, v: VideoSound): C => ({ ...c, edit: { ...c.edit, [trackKey(s)]: v } })
export function trackSound(edit: Pick<EditState, 'micSound' | 'systemSound'>, s: TrackSource): VideoSound {
  const v = edit[trackKey(s)]
  return { on: v?.on !== false, volume: clamp(Number.isFinite(v?.volume) ? v!.volume : 1, 0, 1) }
}

// Plays a take's sound files in the preview with its video: each kept on the video element's
// moment (minus its start) and speed, nudged back into step when it drifts, put straight back
// after a jump (a cut, a seek). Silent before its start and past its end.
export interface SyncTrack {
  url: string
  start: number
  duration: number
  volume: number // 0 to 1, with the clip's fades already in
}
export class RecorderAudio {
  private els = new Map<string, HTMLAudioElement>()

  private el(url: string) {
    let a = this.els.get(url)
    if (!a) {
      a = new Audio(url)
      a.preload = 'auto'
      a.preservesPitch = true
      this.els.set(url, a)
    }
    return a
  }

  // `r` is the clip's recording time, `rate` the video element's playback rate.
  sync(list: SyncTrack[], r: number, rate: number, playing: boolean) {
    const keep = new Set(list.map((x) => x.url))
    for (const [u, a] of this.els) if (!keep.has(u) && !a.paused) a.pause()
    for (const x of list) {
      const a = this.el(x.url)
      const want = r - x.start
      const inside = want >= 0 && want < x.duration - 0.02
      a.volume = clamp(x.volume, 0, 1)
      if (!playing || !inside || x.volume <= 0) {
        if (!a.paused) a.pause()
        if (inside && Math.abs(a.currentTime - want) > 0.05 && !a.seeking) a.currentTime = want
        continue
      }
      const err = a.currentTime - want
      if (a.paused || Math.abs(err) > 0.2 * Math.max(1, rate)) {
        if (Math.abs(err) > 0.02) a.currentTime = want
        a.playbackRate = rate
        if (a.paused) a.play().catch(() => {})
      } else {
        const k = Math.abs(err) > 0.04 ? 0.1 : 0.03
        const pr = rate * (1 - clamp(err * 2, -k, k))
        if (Math.abs(a.playbackRate - pr) > 0.003) a.playbackRate = pr
      }
    }
  }

  stop() {
    for (const a of this.els.values()) a.pause()
  }
}

// ---- Shortcuts --------------------------------------------------------------------------------
// Each ⌘/⌃/⌥ shortcut shows as a key-cap pill at the bottom centre of the frame for KEY_SECONDS,
// fading and growing in, fading out; a new one replaces the one on screen.

export interface KeyPress {
  t: number // recording time
  label: string // "⌘C", "⌥⇧↑"
}
export const KEY_SECONDS = 1.2
export const KEY_IN = 0.15
export const KEY_OUT = 0.25
export const KEY_SIZE_MIN = 0.5
export const KEY_SIZE_MAX = 2

// `look.keys` in the spec. Left out: shown, normal size.
export interface KeySettings {
  show: boolean
  size: number // times the normal pill
}
export function keySettingsOf(k: Partial<KeySettings> | null | undefined): KeySettings {
  const v = k && typeof k === 'object' ? k : {}
  return { show: v.show !== false, size: Number.isFinite(v.size) ? clamp(v.size!, KEY_SIZE_MIN, KEY_SIZE_MAX) : 1 }
}

const keyCache = new WeakMap<object, KeyPress[]>()
export function keysOf(ev: EventsFile | undefined): KeyPress[] {
  if (!ev) return []
  let list = keyCache.get(ev)
  if (!list) {
    list = (Array.isArray(ev.keys) ? ev.keys.filter((k) => k && Number.isFinite(k.t) && typeof k.label === 'string' && k.label) : []).sort((a, b) => a.t - b.t)
    keyCache.set(ev, list)
  }
  return list
}

// A label as its key caps: each modifier on its own, then the key ("⇧⌘4" is ⇧, ⌘, 4).
export function keyCaps(label: string): string[] {
  const caps: string[] = []
  let i = 0
  const chars = [...label]
  while (i < chars.length && '⌃⌥⇧⌘'.includes(chars[i])) caps.push(chars[i++])
  if (i < chars.length) caps.push(chars.slice(i).join(''))
  return caps
}

// Shortcuts taken out (edit.hiddenKeys): recording times, matched to the millisecond, like hidden clicks.
export const isHiddenKey = (edit: Pick<EditState, 'hiddenKeys'> | undefined, t: number) => !!edit?.hiddenKeys?.some((x) => ms(x) === ms(t))
export function hideKey(edit: EditState, t: number, hide: boolean): EditState {
  const list = (edit.hiddenKeys ?? []).filter((x) => ms(x) !== ms(t))
  if (hide) list.push(ms(t) / 1000)
  const { hiddenKeys: _, ...rest } = edit
  return list.length ? { ...rest, hiddenKeys: list.sort((a, b) => a - b) } : rest
}

// A shortcut's id on the timeline: its clip and time to the millisecond.
export const keyId = (clipId: string, t: number) => `${clipId}|${ms(t)}`
export const parseKeyId = (id: string) => {
  const [clipId, m] = id.split('|')
  return { clipId, t: Number(m) / 1000 }
}

// The pill at recording time t: which shortcut, how visible (0 to 1) and how big (to 1). Null: none.
export function keyPillAt(keys: KeyPress[], t: number, hidden?: number[]): { label: string; t: number; alpha: number; scale: number } | null {
  const off = hidden?.length ? new Set(hidden.map(ms)) : null
  let cur: KeyPress | null = null
  let prev: KeyPress | null = null
  for (const k of keys) {
    if (k.t > t) break
    if (off?.has(ms(k.t))) continue
    prev = cur
    cur = k
  }
  if (!cur) return null
  const age = t - cur.t
  if (age >= KEY_SECONDS) return null
  // Taking over from one still on screen, it swaps in at once with a small pop instead of a fade.
  const replacing = !!prev && cur.t - prev.t < KEY_SECONDS
  const k = smoothstep(age / KEY_IN)
  const from = replacing ? 0.95 : 0.9
  const alpha = (replacing ? 1 : k) * smoothstep((KEY_SECONDS - age) / KEY_OUT)
  return { label: cur.label, t: cur.t, alpha, scale: from + (1 - from) * k }
}

// ---- Camera bubble ----------------------------------------------------------------------------
// camera.mp4 becomes an ordinary layer (moved, resized and deleted like any) showing a sibling
// recording "<take> camera", with `follow` keeping it on the take's moment through trims, cuts
// and speed changes: at recording time r it shows camera time r - follow.start.

export const BUBBLE_HEIGHT = 0.18 // of the recording area
export const BUBBLE_MARGIN = 0.04
export const BUBBLE_ZOOMED = 0.7 // its size while the main clip is zoomed in

export function bubbleBox(areaAspect: number): Box {
  const h = BUBBLE_HEIGHT
  const w = h / areaAspect
  return { x: BUBBLE_MARGIN / areaAspect, y: 1 - BUBBLE_MARGIN - h, w, h }
}

export function bubbleLayer(id: string, cameraMedia: string, ofMedia: string, cameraStart: number, start: number, end: number, areaAspect: number): Layer {
  const box = bubbleBox(areaAspect)
  return {
    id,
    media: cameraMedia,
    start,
    end,
    offset: 0,
    rate: 1,
    box,
    fit: 'crop',
    radius: Math.ceil(box.w * 50 * 100) / 100, // half its width: a circle
    shadow: 0.5,
    opacity: 1,
    sound: { on: false, volume: 1 },
    layout: 'pip-bottom-left',
    follow: { media: ofMedia, start: cameraStart },
  }
}

// The layer's own time while clip media `media` is at recording time r: undefined for a layer
// that doesn't follow a take, null while another recording plays (it's hidden then).
export function followTime(l: Pick<Layer, 'follow'>, media: string | undefined, r: number): number | null | undefined {
  if (!l.follow) return undefined
  return l.follow.media === media ? Math.max(0, r - l.follow.start) : null
}

// How big the bubble is (to 1) with the main clip's camera at `camScale`: it goes down to
// BUBBLE_ZOOMED as a zoom comes in (reached at the project's zoom `level`) and back as it goes
// out, moving with the zoom's own easing.
export function bubbleScale(camScale: number, level = 1.8): number {
  return 1 - (1 - BUBBLE_ZOOMED) * clamp((camScale - 1) / Math.max(0.1, level - 1), 0, 1)
}

// The corner it shrinks toward: the one nearest the frame's edge.
export const bubbleOrigin = (b: Box) => `${b.x + b.w / 2 < 0.5 ? 'left' : 'right'} ${b.y + b.h / 2 < 0.5 ? 'top' : 'bottom'}`
