// Remove pauses: which silences in a clip's sound are pauses inside talking, the only ones it
// takes out. The server finds the quiet stretches in the voice band (300 to 3400 Hz, so music
// and hum under the talking count less); this picks the short ones with talking close on both
// sides. Long quiet stretches (a montage, a time-lapse, making something without talking) are
// never touched, nor the quiet at a clip's start or end, except between two talking clips (Tight).

import type { ClipState } from './clipOps'
import { keptPieces } from './sequence.js'

export interface Quiet {
  start: number
  end: number
}

export const PAUSE_DB = -35 // quieter than this (in the voice band) is quiet
export const QUIET_MIN = 0.25 // the shortest quiet the server reports (shorter is part of talking)
export const PAUSE_SHORTEST = 0.5 // Gentle: a pause is at least this long…
export const PAUSE_LONGEST = 1.0 // …and at most this long; anything longer is left alone
export const TALK_WINDOW = 2 // seconds looked at on each side of a pause…
export const TALK_NEAR = 0.6 // …which must have at least this much sound in them
export const PAUSE_PAD = 0.1 // kept at each side of a pause so words aren't clipped

// Gentle takes out only the short pauses (0.5 to 1 s), keeping 0.1 s each side. Tight also
// takes out longer gaps inside talking (up to 3 s) and leaves about 0.15 s in all, for a
// faster, talking-to-camera pace, and shortens the quiet between two talking clips. Custom takes the shortest and longest set by hand, keeping
// Gentle's 0.1 s each side. All need talking on both sides.
export type PauseMode = 'gentle' | 'tight' | 'custom'
export interface PauseLengths {
  shortest: number
  longest: number
  pad: number
}
export const PAUSE_MODES: Record<'gentle' | 'tight', PauseLengths> = {
  gentle: { shortest: PAUSE_SHORTEST, longest: PAUSE_LONGEST, pad: PAUSE_PAD },
  tight: { shortest: 0.4, longest: 3, pad: 0.075 },
}
// Custom's bounds and step (seconds). The shortest stays above twice the padding, so a cut is
// always left after padding, and below the longest.
export const CUSTOM_MIN = 0.3
export const CUSTOM_MAX = 5
export const CUSTOM_STEP = 0.1
export interface CustomPause {
  shortest: number
  longest: number
}
export const CUSTOM_DEFAULT: CustomPause = { shortest: PAUSE_SHORTEST, longest: 2 }
const r1 = (v: number) => Math.round(v * 10) / 10
// Custom lengths kept in range, on 0.1 s steps, shortest < longest.
export function normalizeCustom(c: Partial<CustomPause> | null | undefined): CustomPause {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  let shortest = r1(Math.min(CUSTOM_MAX - CUSTOM_STEP, Math.max(CUSTOM_MIN, num(c?.shortest, CUSTOM_DEFAULT.shortest))))
  let longest = r1(Math.min(CUSTOM_MAX, Math.max(CUSTOM_MIN + CUSTOM_STEP, num(c?.longest, CUSTOM_DEFAULT.longest))))
  if (longest <= shortest) longest = r1(Math.min(CUSTOM_MAX, shortest + CUSTOM_STEP))
  if (longest <= shortest) shortest = r1(longest - CUSTOM_STEP)
  return { shortest, longest }
}
// The lengths a mode stands for.
export function pauseLengths(mode: PauseMode, custom: CustomPause = CUSTOM_DEFAULT): PauseLengths {
  if (mode === 'custom') return { ...normalizeCustom(custom), pad: PAUSE_PAD }
  return PAUSE_MODES[mode] ?? PAUSE_MODES.gentle
}
// "0.5–1 s", for the chips.
export const lengthsLabel = (l: { shortest: number; longest: number }) => `${+l.shortest.toFixed(2)}–${+l.longest.toFixed(2)} s`

const MODE_KEY = 'demo-studio:pause-mode'
const CUSTOM_KEY = 'demo-studio:pause-custom'
// The last choices, kept on this Mac (not in the project).
export function readPauseMode(): PauseMode {
  try {
    const v = globalThis.localStorage?.getItem(MODE_KEY)
    return v === 'tight' || v === 'custom' ? v : 'gentle'
  } catch {
    return 'gentle'
  }
}
export function savePauseMode(m: PauseMode) {
  try {
    globalThis.localStorage?.setItem(MODE_KEY, m)
  } catch {
    // Private mode or no storage: the choice lasts this session only.
  }
}
export function readCustomPause(): CustomPause {
  try {
    const raw = globalThis.localStorage?.getItem(CUSTOM_KEY)
    return normalizeCustom(raw ? JSON.parse(raw) : null)
  } catch {
    return { ...CUSTOM_DEFAULT }
  }
}
export function saveCustomPause(c: CustomPause) {
  try {
    globalThis.localStorage?.setItem(CUSTOM_KEY, JSON.stringify(normalizeCustom(c)))
  } catch {
    // As above.
  }
}
// The server's quiet stretches come out a few ms short (a 0.3 s gap measures 0.299 s), so a
// pause this close to a length still counts as that length.
const MEASURE_SLACK = 0.01
const TALK_SHARE = 0.15 // less sound than this share of a clip: there's no talking in it
const TALK_LEAST = 1 // or less than this many seconds of it

// Seconds of sound (anything not quiet) between a and b.
function soundIn(quiet: Quiet[], a: number, b: number) {
  if (b <= a) return 0
  let q = 0
  for (const s of quiet) q += Math.max(0, Math.min(b, s.end) - Math.max(a, s.start))
  return b - a - q
}

// The pauses to take out of recording time from..to (a clip's kept stretch), each already
// narrowed by the lengths' pad at both sides; or null when there's no talking there to tidy.
export function talkPauses(quiet: Quiet[], from: number, to: number, lengths: PauseLengths = PAUSE_MODES.gentle): Quiet[] | null {
  const sound = soundIn(quiet, from, to)
  if (sound < TALK_LEAST || sound < (to - from) * TALK_SHARE) return null
  const { shortest, longest, pad } = lengths
  const out: Quiet[] = []
  for (const s of quiet) {
    const len = s.end - s.start
    if (len < shortest - MEASURE_SLACK || len > longest + MEASURE_SLACK) continue
    // Talking on both sides, inside the clip: never the quiet at its start or end.
    if (s.start - from < TALK_NEAR || to - s.end < TALK_NEAR) continue
    if (soundIn(quiet, Math.max(from, s.start - TALK_WINDOW), s.start) < TALK_NEAR) continue
    if (soundIn(quiet, s.end, Math.min(to, s.end + TALK_WINDOW)) < TALK_NEAR) continue
    out.push({ start: s.start + pad, end: s.end - pad })
  }
  return out
}

// ---- Between clips ------------------------------------------------------------------------------
// Tight also shortens the quiet where one talking clip meets the next: the end of the first and the
// start of the second, down to JOIN_KEEP in all. The start and the end of the video are never touched,
// nor a clip nobody talks in, one with a transition, or one sped up there.
export const JOIN_KEEP = 0.3
export function tightenJoins(clips: ClipState[], ids: ReadonlySet<string>, quietOf: (c: ClipState) => Quiet[], lengths: PauseLengths = PAUSE_MODES.tight) {
  const out = [...clips]
  let count = 0
  let removed = 0
  // What shows of a clip, or null when its edge shouldn't be moved.
  const shown = (c: ClipState, at: 'start' | 'end') => {
    const e = c.edit
    const pieces = keptPieces(e)
    const p = at === 'end' ? pieces[pieces.length - 1] : pieces[0]
    if (!ids.has(c.id) || !p || !e.videoSound.on || !talkPauses(quietOf(c), e.trim.start, e.trim.end)) return null
    return e.speeds.some((s) => s.rate !== 1 && s.start < p.b && s.end > p.a) ? null : p
  }
  for (let i = 1; i < out.length; i++) {
    const a = shown(out[i - 1], 'end')
    const b = shown(out[i], 'start')
    const t = out[i].transition
    if (!a || !b || (t && (t.kind !== 'cut' || t.soundEarly || t.soundLate))) continue
    const last = quietOf(out[i - 1]).find((s) => s.start < a.b && s.end >= a.b - 0.02)
    const first = quietOf(out[i]).find((s) => s.end > b.a && s.start <= b.a + 0.02)
    // A piece that is quiet from end to end is a look, not a pause.
    if ((last && last.start <= a.a) || (first && first.end >= b.b)) continue
    const tail = last ? a.b - last.start : 0
    const head = first ? first.end - b.a : 0
    if (tail + head < Math.max(lengths.shortest, JOIN_KEEP + 0.05) - MEASURE_SLACK || tail + head > lengths.longest + MEASURE_SLACK) continue
    const half = JOIN_KEEP / 2
    const offTail = Math.max(0, tail - Math.max(half, JOIN_KEEP - head))
    const offHead = Math.max(0, head - Math.max(half, JOIN_KEEP - tail))
    const cut = (c: ClipState, trim: { start: number; end: number }) => ({ ...c, edit: { ...c.edit, trim, cuts: c.edit.cuts.filter((k) => k.end > trim.start && k.start < trim.end) } })
    const r3 = (v: number) => Math.round(v * 1000) / 1000
    if (offTail) out[i - 1] = cut(out[i - 1], { start: out[i - 1].edit.trim.start, end: r3(a.b - offTail) })
    if (offHead) out[i] = cut(out[i], { start: r3(b.a + offHead), end: out[i].edit.trim.end })
    count++
    removed += offTail + offHead
  }
  return { clips: out, count, removed }
}
