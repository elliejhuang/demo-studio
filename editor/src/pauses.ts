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
// faster, talking-to-camera pace. Both need talking on both sides.
export type PauseMode = 'gentle' | 'tight'
export const PAUSE_MODES: Record<PauseMode, { shortest: number; longest: number; pad: number }> = {
  gentle: { shortest: PAUSE_SHORTEST, longest: PAUSE_LONGEST, pad: PAUSE_PAD },
  tight: { shortest: 0.4, longest: 3, pad: 0.075 },
}
const MODE_KEY = 'demo-studio:pause-mode'
// The last choice, kept on this Mac (not in the project).
export function readPauseMode(): PauseMode {
  try {
    return globalThis.localStorage?.getItem(MODE_KEY) === 'tight' ? 'tight' : 'gentle'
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
// narrowed by PAUSE_PAD at both sides; or null when there's no talking there to tidy.
export function talkPauses(quiet: Quiet[], from: number, to: number, mode: PauseMode = 'gentle'): Quiet[] | null {
  const sound = soundIn(quiet, from, to)
  if (sound < TALK_LEAST || sound < (to - from) * TALK_SHARE) return null
  const { shortest, longest, pad } = PAUSE_MODES[mode] ?? PAUSE_MODES.gentle
  const out: Quiet[] = []
  for (const s of quiet) {
    const len = s.end - s.start
    if (len < shortest - 1e-6 || len > longest + 1e-6) continue
    // Talking on both sides, inside the clip: never the quiet at its start or end.
    if (s.start - from < TALK_NEAR || to - s.end < TALK_NEAR) continue
    if (soundIn(quiet, Math.max(from, s.start - TALK_WINDOW), s.start) < TALK_NEAR) continue
    if (soundIn(quiet, s.end, Math.min(to, s.end + TALK_WINDOW)) < TALK_NEAR) continue
    out.push({ start: s.start + pad, end: s.end - pad })
  }
  return out
}
