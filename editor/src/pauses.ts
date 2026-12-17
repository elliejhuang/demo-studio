// Remove pauses: which silences in a clip's sound are pauses inside talking, the only ones it
// takes out. The server finds the quiet stretches in the voice band (300 to 3400 Hz, so music
// and hum under the talking count less); this picks the short ones with talking close on both
// sides. Long quiet stretches (a montage, a time-lapse, making something without talking) and
// the quiet at a clip's start or end are never touched.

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
// faster, talking-to-camera pace. Custom takes the shortest and longest set by hand, keeping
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
