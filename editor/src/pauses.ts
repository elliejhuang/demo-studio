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
export const PAUSE_SHORTEST = 0.5 // a pause is at least this long…
export const PAUSE_LONGEST = 1.0 // …and at most this long; anything longer is left alone
export const TALK_WINDOW = 2 // seconds looked at on each side of a pause…
export const TALK_NEAR = 0.6 // …which must have at least this much sound in them
export const PAUSE_PAD = 0.1 // kept at each side of a pause so words aren't clipped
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
export function talkPauses(quiet: Quiet[], from: number, to: number): Quiet[] | null {
  const sound = soundIn(quiet, from, to)
  if (sound < TALK_LEAST || sound < (to - from) * TALK_SHARE) return null
  const out: Quiet[] = []
  for (const s of quiet) {
    const len = s.end - s.start
    if (len < PAUSE_SHORTEST - 1e-6 || len > PAUSE_LONGEST + 1e-6) continue
    // Talking on both sides, inside the clip: never the quiet at its start or end.
    if (s.start - from < TALK_NEAR || to - s.end < TALK_NEAR) continue
    if (soundIn(quiet, Math.max(from, s.start - TALK_WINDOW), s.start) < TALK_NEAR) continue
    if (soundIn(quiet, s.end, Math.min(to, s.end + TALK_WINDOW)) < TALK_NEAR) continue
    out.push({ start: s.start + PAUSE_PAD, end: s.end - PAUSE_PAD })
  }
  return out
}
