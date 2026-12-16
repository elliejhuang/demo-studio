// Vlog finishing touches that sit on top of the clips: transitions at the joins between
// clips, fades from and to black at the ends, and colour (per clip and a look for the whole
// video). The preview's paint loop draws all of it, so the MP4 export (which captures the
// editor page frame by frame) shows exactly the same. See docs/edit-spec.md.
import type { Layout } from './sequence.js'

// ---- Transitions ------------------------------------------------------------------------
// `clips[k].transition` is how clip k comes in after clip k - 1. Nothing on the first clip.
export type TransitionKind = 'dissolve' | 'dip'
export interface Transition {
  kind: TransitionKind
  duration: number // seconds of finished video, centred on the join
}
export const TRANSITION_KINDS: TransitionKind[] = ['dissolve', 'dip']
export const DEFAULT_TRANSITION_SECONDS = 0.5

export function isTransition(t: unknown): t is Transition {
  return !!t && typeof t === 'object' && TRANSITION_KINDS.includes((t as Transition).kind) && typeof (t as Transition).duration === 'number' && (t as Transition).duration > 0
}

// One transition as it plays: the join at project time J, running from J - h to J + h.
// `k` is the incoming clip. h is half the duration, held to half of the shorter clip so two
// transitions never overlap.
export interface TransitionWindow {
  k: number
  J: number
  h: number
  kind: TransitionKind
}

export function transitionWindows(clips: { transition?: Transition }[], lay: Layout): TransitionWindow[] {
  const out: TransitionWindow[] = []
  for (let k = 1; k < clips.length; k++) {
    const t = clips[k].transition
    const a = lay.slots[k - 1]
    const b = lay.slots[k]
    if (!isTransition(t) || !a || !b) continue
    const h = Math.min(t.duration / 2, (a.end - a.start) / 2, (b.end - b.start) / 2)
    if (h > 0.01) out.push({ k, J: b.start, h, kind: t.kind })
  }
  return out
}

// Fades from and to black at the very start and end of the video (seconds, 0 or left out: off).
export interface Fades {
  in?: number
  out?: number
}
export const DEFAULT_FADE_SECONDS = 1

// How black the whole frame is at project time T (0 to 1): fades at the ends and dips at joins.
export function blackAt(T: number, windows: TransitionWindow[], fades: Fades | undefined, total: number): number {
  let b = 0
  const fin = fades?.in ?? 0
  const fout = fades?.out ?? 0
  if (fin > 0 && T < fin) b = Math.max(b, 1 - Math.max(0, T) / fin)
  if (fout > 0 && T > total - fout) b = Math.max(b, 1 - Math.max(0, total - T) / fout)
  for (const w of windows) {
    if (w.kind !== 'dip' || T < w.J - w.h || T > w.J + w.h) continue
    b = Math.max(b, 1 - Math.abs(T - w.J) / w.h)
  }
  return Math.min(1, Math.max(0, b))
}

// During a dissolve, the other clip shows on top of the one playing, as a still: before the
// join, the incoming clip's first frame fading in; after it, the outgoing clip's last frame
// fading out. At the join both are at half.
export interface Ghost {
  clip: number // index of the clip shown as a still
  end: 'first' | 'last' // which of its frames
  opacity: number
}
export function ghostAt(T: number, windows: TransitionWindow[]): Ghost | null {
  for (const w of windows) {
    if (w.kind !== 'dissolve' || T < w.J - w.h || T >= w.J + w.h) continue
    const f = (T - (w.J - w.h)) / (2 * w.h)
    return T < w.J ? { clip: w.k, end: 'first', opacity: f } : { clip: w.k - 1, end: 'last', opacity: 1 - f }
  }
  return null
}

// The window that is on, or comes up within `ahead` seconds (so the still can be loaded early).
export function ghostSoon(T: number, windows: TransitionWindow[], ahead = 1.5): Ghost | null {
  const now = ghostAt(T, windows)
  if (now) return now
  for (const w of windows) if (w.kind === 'dissolve' && T < w.J - w.h && T > w.J - w.h - ahead) return { clip: w.k, end: 'first', opacity: 0 }
  return null
}

// The gain fades in and out of the whole video's sound (fades from and to black take the sound with them).
export function masterGainAt(T: number, fades: Fades | undefined, total: number) {
  const fin = fades?.in ?? 0
  const fout = fades?.out ?? 0
  let g = 1
  if (fin > 0) g = Math.min(g, Math.max(0, T) / fin)
  if (fout > 0) g = Math.min(g, Math.max(0, total - T) / fout)
  return Math.min(1, Math.max(0, g))
}

// ---- Colour ---------------------------------------------------------------------------------
// Per clip: each from -100 to 100, 0 leaves the picture as it is.
export interface ClipColor {
  brightness?: number
  contrast?: number
  saturation?: number
  warmth?: number
}
export const COLOR_KEYS = ['brightness', 'contrast', 'saturation', 'warmth'] as const

// A look for the whole video, on top of each clip's own colour (layers get it too).
export type ColorLook = 'none' | 'warm' | 'film' | 'clean' | 'cool' | 'bw'
export const LOOKS: { id: ColorLook; title: string; note: string }[] = [
  { id: 'none', title: 'None', note: 'The footage as it is' },
  { id: 'warm', title: 'Warm', note: 'Golden, a little richer' },
  { id: 'film', title: 'Soft film', note: 'Softer contrast, gentle warmth, muted colour' },
  { id: 'clean', title: 'Clean', note: 'Crisp and a touch brighter' },
  { id: 'cool', title: 'Cool', note: 'A cool, blue cast' },
  { id: 'bw', title: 'B&W', note: 'Black and white' },
]
const LOOK_COLOR: Record<ColorLook, ClipColor & { gray?: boolean }> = {
  none: {},
  warm: { warmth: 40, saturation: 10, contrast: 4 },
  film: { contrast: -18, brightness: 5, saturation: -18, warmth: 15 },
  clean: { contrast: 10, brightness: 4, saturation: 6 },
  cool: { warmth: -40, saturation: -5 },
  bw: { gray: true, contrast: 12 },
}

export const hasColor = (c: ClipColor | undefined) => !!c && COLOR_KEYS.some((k) => (c[k] ?? 0) !== 0)
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-100, Math.min(100, v)) : 0)

// The SVG filter id for a warmth value (one filter element per value in use).
export const warmthId = (w: number) => `warmth-${w < 0 ? 'm' : 'p'}${Math.round(Math.abs(w))}`

// Warmth as a channel gain: red up and blue down (or the other way), via an SVG colour matrix.
export function warmthMatrix(w: number) {
  const k = num(w) / 100
  const r = 1 + 0.16 * k
  const g = 1 + 0.03 * k
  const b = 1 - 0.18 * k
  return `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`
}

// The CSS filter for one colour setting, or '' when it changes nothing.
function colorCss(c: ClipColor & { gray?: boolean }): string {
  const parts: string[] = []
  const w = num(c.warmth)
  if (w) parts.push(`url(#${warmthId(w)})`)
  const b = num(c.brightness)
  const ct = num(c.contrast)
  const s = num(c.saturation)
  if (b) parts.push(`brightness(${(1 + b / 200).toFixed(3)})`)
  if (ct) parts.push(`contrast(${(1 + ct / 200).toFixed(3)})`)
  if (c.gray) parts.push('grayscale(1)')
  else if (s) parts.push(`saturate(${(1 + s / 100).toFixed(3)})`)
  return parts.join(' ')
}

// A clip's picture filter: its own colour, then the project's look.
export function pictureFilter(color: ClipColor | undefined, look: ColorLook | undefined): string {
  return [color ? colorCss(color) : '', look && look !== 'none' ? colorCss(LOOK_COLOR[look] ?? {}) : ''].filter(Boolean).join(' ')
}

// Every warmth value the project's filters refer to, so the stage can define them.
export function warmthsInUse(colors: (ClipColor | undefined)[], look: ColorLook | undefined): number[] {
  const set = new Set<number>()
  for (const c of colors) if (c && num(c.warmth)) set.add(Math.round(num(c.warmth)))
  const lw = look && look !== 'none' ? num(LOOK_COLOR[look]?.warmth) : 0
  if (lw) set.add(Math.round(lw))
  return [...set]
}

export function normalizeColor(c: unknown): ClipColor | undefined {
  if (!c || typeof c !== 'object') return undefined
  const out: ClipColor = {}
  for (const k of COLOR_KEYS) {
    const v = num((c as ClipColor)[k])
    if (v) out[k] = Math.round(v)
  }
  return hasColor(out) ? out : undefined
}

// ---- Auto colour --------------------------------------------------------------------------------
// A few frames of a clip, measured by ffmpeg's signalstats (8-bit, video range 16 to 235): mean
// luma, its 10th and 90th percentiles, mean saturation and mean chroma (U blue, V red; 128 is
// neutral). See GET /api/recordings/<name>/colorstats.
export interface FrameStats {
  yavg: number
  ylow: number
  yhigh: number
  satavg: number
  uavg: number
  vavg: number
}

// Gentle settings that even out a clip's exposure and white balance: dark footage is lifted,
// flat footage gets a little contrast, washed-out colour a little saturation, and a colour cast
// is pulled toward neutral (grey world). Each goes only half way to its target, and only when it
// is clearly off, so good footage is left alone. Undefined when nothing needs changing.
export function autoColor(samples: FrameStats[]): ClipColor | undefined {
  const ok = samples.filter((s) => [s.yavg, s.ylow, s.yhigh, s.satavg, s.uavg, s.vavg].every((v) => Number.isFinite(v)))
  if (!ok.length) return undefined
  const avg = (k: keyof FrameStats) => ok.reduce((n, s) => n + s[k], 0) / ok.length
  const luma = (y: number) => Math.min(1, Math.max(0, (y - 16) / 219))
  const m = luma(avg('yavg'))
  const spread = luma(avg('yhigh')) - luma(avg('ylow'))
  const sat = avg('satavg')
  const cast = avg('vavg') - avg('uavg') // red minus blue
  const half = (f: number) => 1 + (f - 1) * 0.5
  const step5 = (v: number) => Math.round(v / 5) * 5
  const out: ClipColor = {}
  // Exposure: a mean luma outside 0.35 to 0.65 is pulled half way toward 0.45.
  if (m > 0.02 && (m < 0.35 || m > 0.65)) out.brightness = step5(Math.max(-24, Math.min(30, (Math.min(1.3, Math.max(0.88, half(0.45 / m))) - 1) * 200)))
  // Contrast: the middle 80% of the levels spanning less than half (or more than 3/4) of the
  // range. A nearly flat picture (a plain wall, a white page) is left alone.
  if (spread >= 0.2 && (spread < 0.5 || spread > 0.75)) out.contrast = step5(Math.max(-24, Math.min(30, (Math.min(1.15, Math.max(0.88, half(0.6 / spread))) - 1) * 200)))
  // Saturation: only clearly washed-out (or garish) colour, toward 18 on signalstats' scale
  // (phone footage on a grey day is about 10, and is left alone). Black and white stays so.
  if (sat >= 2 && (sat < 8 || sat > 40)) out.saturation = step5(Math.max(-15, Math.min(20, (Math.min(1.2, Math.max(0.85, half(18 / sat))) - 1) * 100)))
  // White balance: warmth 100 moves V - U by about 27 on mid grey, so a cast c needs -c / 27.
  if (Math.abs(cast) >= 4) out.warmth = step5(Math.max(-30, Math.min(30, (-cast / 27) * 100 * 0.6)))
  return normalizeColor(out)
}
