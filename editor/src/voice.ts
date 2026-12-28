// Sound in one press, for talking clips: an audio transition into a clip (its voice starts under
// the clip before), music that fades out as the talking starts, and every clip's voice at one
// loudness. Pure functions: the waveforms they listen to come from the server (useVoiceTools.ts).
import { musicEnd, type MusicItem } from './audio'
import type { ClipState } from './clipOps'
import type { ClipAudio } from './detach'
import { keptPieces, projectTime, type Layout } from './sequence.js'
import type { Quiet } from './pauses'
import { SOUND_SHIFT_MAX } from './vlog'

const r3 = (v: number) => Math.round(v * 1000) / 1000
const LEAST_TALK = 0.12 // seconds: a shorter sound is a click or a knock, not a word
export const LEAD = 0.05 // kept before a word, so its first sound isn't cut

// The quiet stretches of a clip's sound, judged against its own loudest and quietest moments, so a
// softly spoken clip and a noisy car both work. `wave` is the recording's waveform.
const QUIET_LEAST = 0.22 // seconds: a shorter dip is part of talking
export function quietIn(wave: { rate: number; peaks: number[] }, a: number, b: number, stillShare = 0.1): Quiet[] {
  const i0 = Math.max(0, Math.floor(a * wave.rate))
  const i1 = Math.min(wave.peaks.length, Math.ceil(b * wave.rate))
  const p = wave.peaks.slice(i0, i1)
  if (!p.length) return [{ start: a, end: b }]
  const sorted = [...p].sort((x, y) => x - y)
  const loud = sorted[Math.floor(sorted.length * 0.95)]
  const room = sorted[Math.floor(sorted.length * 0.1)]
  // Hardly any sound at all, or a hum that never changes: nobody is talking.
  if (loud < 0.004 || loud < sorted[Math.floor(sorted.length * stillShare)] * 2.5) return [{ start: a, end: b }]
  const line = Math.min(loud * 0.4, Math.max(loud * 0.12, room * 2))
  const out: Quiet[] = []
  let from = -1
  for (let i = 0; i <= p.length; i++) {
    const quiet = i < p.length && p[i] < line
    if (quiet && from < 0) from = i
    if (!quiet && from >= 0) {
      const end = i === p.length ? b : (i0 + i) / wave.rate
      const start = from === 0 ? a : (i0 + from) / wave.rate
      if (end - start >= QUIET_LEAST || from === 0 || i === p.length) out.push({ start, end })
      from = -1
    }
  }
  return out
}

// The stretches of talking between a and b (recording time): what is left between the quiet ones.
export function talkIn(quiet: Quiet[], a: number, b: number): Quiet[] {
  const out: Quiet[] = []
  let s = a
  for (const q of [...quiet].sort((x, y) => x.start - y.start)) {
    if (q.end <= s) continue
    if (q.start >= b) break
    if (q.start - s >= LEAST_TALK) out.push({ start: s, end: q.start })
    s = Math.max(s, q.end)
  }
  if (b - s >= LEAST_TALK) out.push({ start: s, end: b })
  return out
}

// ---- Audio transition --------------------------------------------------------------------------
// The clip's first words play over the end of the clip before, then the picture cuts to it. The
// quiet before the first word goes, so there's no dead air. The picture comes in where a breath
// falls, `ideal` seconds in if there is none. Null when nothing is said, or the clip is too short.
export const TRANSITION_IDEAL = 1.2
const TRANSITION_LEAST = 0.6
const PICTURE_LEFT = 0.8 // seconds of the clip that still have to show
export function audioTransition(clip: ClipState, quiet: Quiet[], before: number, ideal = TRANSITION_IDEAL): { clip: ClipState; early: number } | null {
  const piece = keptPieces(clip.edit)[0]
  if (!piece || clip.edit.speeds.some((s) => s.start < piece.b && s.end > piece.a && s.rate !== 1)) return null
  // Pressed again on the same clip, it starts from where its sound does now.
  const from = Math.max(0, piece.a - (clip.transition?.soundEarly ?? 0))
  const word = talkIn(quiet, from, piece.b)[0]
  if (!word) return null
  const start = Math.max(from, word.start - LEAD)
  const most = Math.min(SOUND_SHIFT_MAX, before - 0.1, piece.b - start - PICTURE_LEFT)
  if (most < TRANSITION_LEAST) return null
  const gaps = quiet.map((q) => (q.start + q.end) / 2 - start).filter((g) => g >= TRANSITION_LEAST && g <= most)
  const early = r3(gaps.length ? gaps.reduce((x, y) => (Math.abs(y - ideal) < Math.abs(x - ideal) ? y : x)) : Math.min(ideal, most))
  const t = clip.transition
  return { clip: { ...clip, edit: { ...clip.edit, trim: { ...clip.edit.trim, start: r3(start + early) } }, transition: { kind: 'cut', duration: 0, ...t, soundEarly: early } }, early }
}

// ---- Music under talking -----------------------------------------------------------------------
// Every track plays in full until the first word after it starts, then fades out under it. A track
// that starts while someone's already talking is background, and stays. `quietOf`: null for a clip with no sound.
// A block of detached sound, as the clip it would be. (A take's mic or computer sound is another file: left out.)
export const blockClip = (a: ClipAudio) =>
  ({ id: a.id, media: a.media, edit: { trim: { start: a.offset, end: a.offset + (a.end - a.start) * a.rate }, splits: [], cuts: [], speeds: [], zooms: [], videoSound: { on: !a.muted && !a.track, volume: a.volume } } }) as unknown as ClipState
export const MUSIC_UNDER = 1.6 // seconds it carries on under the voice
export const MUSIC_FADE = 2
const MUSIC_ALONE = 1 // a track needs this much of the video to itself before the first word
export function talkTimes(clips: ClipState[], lay: Layout, quietOf: (c: ClipState) => Quiet[] | null, blocks: ClipAudio[] = []): Quiet[] {
  const out: Quiet[] = []
  for (const a of blocks) {
    const c = blockClip(a)
    const quiet = c.edit.videoSound.on && a.volume > 0 ? quietOf(c) : null
    const at = (r: number) => a.start + (r - a.offset) / a.rate
    if (quiet) for (const t of talkIn(quiet, c.edit.trim.start, c.edit.trim.end)) out.push({ start: at(t.start), end: at(t.end) })
  }
  clips.forEach((c, i) => {
    const quiet = c.edit.videoSound.on && c.edit.videoSound.volume > 0 ? quietOf(c) : null
    if (!quiet) return
    const early = i > 0 ? (c.transition?.soundEarly ?? 0) : 0
    keptPieces(c.edit).forEach((p, n) => {
      for (const t of talkIn(quiet, n === 0 ? Math.max(0, p.a - early) : p.a, p.b)) {
        const at = (r: number) => (r < p.a ? lay.slots[i].start - (p.a - r) : projectTime(lay, clips, i, r))
        out.push({ start: at(t.start), end: at(t.end) })
      }
    })
  })
  return out.sort((a, b) => a.start - b.start)
}
export function fadeMusic(music: MusicItem[], talk: Quiet[], total: number): { music: MusicItem[]; changed: number } {
  let changed = 0
  const next = music.map((m) => {
    const end = musicEnd(m, total)
    const word = talk.find((t) => t.end > m.start + LEAST_TALK)
    if (!word || word.start < m.start + MUSIC_ALONE || word.start >= end) return m
    const stop = r3(Math.min(end, word.start + MUSIC_UNDER))
    const fadeOut = r3(Math.min(MUSIC_FADE, stop - m.start))
    if (Math.abs(stop - end) < 0.02 && Math.abs(fadeOut - m.fadeOut) < 0.02) return m
    changed++
    return { ...m, end: stop, fadeOut }
  })
  return { music: changed ? next : music, changed }
}

// ---- Even voices --------------------------------------------------------------------------------
// How loud the talking in a clip is, as recorded (0 to 1): the average power of its peaks, leaving
// out the quiet. Null when hardly anything is said.
export function voiceLevel(clip: ClipState, quiet: Quiet[], wave: { rate: number; peaks: number[] }): number | null {
  let sum = 0
  let n = 0
  for (const p of keptPieces(clip.edit))
    for (const t of talkIn(quiet, p.a, p.b))
      for (let i = Math.floor(t.start * wave.rate); i < Math.min(wave.peaks.length, t.end * wave.rate); i++) {
        sum += wave.peaks[i] ** 2
        n++
      }
  return n >= 0.4 * wave.rate && sum > 0 ? Math.sqrt(sum / n) : null
}
// The volume for each clip that brings its voice to the middle one's loudness as it plays now, so
// the balance with the music stays. Differences under 1 dB can't be heard, and are left alone.
export const VOLUME_MOST = 4
// A short clip that far below the rest is a spoon or a door, not a voice: it stays as it is.
const RAISE_SURE = 8 // dB
const RAISE_TALK = 2 // seconds of clip
// A word or two on its own says little about loudness, and may be half of a sentence cut in two:
// it shares the level and the volume of the clip beside it when both come from the same moment.
const SHORT = 1.5 // seconds
const SAME_TAKE = 5 // seconds between them in the recording
type Voice = { id: string; level: number; volume: number; seconds?: number; take?: { media: string; from: number; to: number } }
export function evenVolumes(list: Voice[]): Map<string, number> {
  const out = new Map<string, number>()
  const now = list.map((c) => c.level * c.volume).sort((a, b) => a - b)
  if (now.length < 2) return out
  const target = Math.sqrt(now[(now.length - 1) >> 1] * now[now.length >> 1]) // between the middle two
  const groups: Voice[][] = []
  const long = (g: Voice[]) => g.reduce((n, c) => n + (c.seconds ?? RAISE_TALK), 0)
  for (const c of list) {
    const g = groups[groups.length - 1]
    const a = g?.[g.length - 1].take
    const beside = a && c.take && a.media === c.take.media && c.take.from >= a.to - 0.01 && c.take.from - a.to < SAME_TAKE
    if (beside && (long(g) < SHORT || long([c]) < SHORT)) g.push(c)
    else groups.push([c])
  }
  for (const g of groups) {
    const level = Math.sqrt(g.reduce((n, c) => n + c.level ** 2 * (c.seconds ?? RAISE_TALK), 0) / long(g))
    const v = Math.min(VOLUME_MOST, Math.max(0.02, target / level))
    for (const c of g) {
      const by = 20 * Math.log10(v / c.volume)
      if (by > RAISE_SURE && long(g) < RAISE_TALK) continue
      if (Math.abs(by) >= 1) out.set(c.id, r3(v))
    }
  }
  return out
}
