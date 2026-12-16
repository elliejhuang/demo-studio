// One-click style presets: each only sets controls the editor already has (the look and its
// strength, grain, how other-shaped clips fill the frame, transitions, music levels, Remove
// pauses' mode, the end screen colour, caption case), so everything stays editable after, and
// applying one is a single undo step. A preset shows as applied while all it set still holds.
import { MUSIC_XFADE, type MusicItem } from './audio'
import type { LookSettings } from './look'
import type { PauseMode } from './pauses'
import type { ClipFit } from './types'
import { END_SCREEN_COLOR, type Transition } from './vlog'

type Cap = { caption?: boolean; lowercase?: boolean }

export type PresetId = 'none' | 'week' | 'cozy'
export const PRESETS: { id: PresetId; title: string; note: string }[] = [
  { id: 'none', title: 'None', note: 'No look, no grain, blurred fill' },
  { id: 'week', title: 'Week in my life', note: 'Warm 40%, black bars, tight pauses, quiet music' },
  { id: 'cozy', title: 'Cozy', note: 'Soft film 60%, grain, dissolves' },
]

export const QUIET_MUSIC = 0.3 // the Audio panel's Quiet level

// What a preset reads and sets. Clips carry their resolved fit (a clip whose fit is the
// project's fill follows it) and the transition into them; overlays may be captions.
export interface PresetState {
  look: LookSettings
  clips: { fit: ClipFit; transition?: Transition }[]
  overlays: object[] // text overlays; captions (`caption: true`) can be set to `lowercase`
  music: MusicItem[]
  pauseMode: PauseMode
}

// The project's fill, and clips following it moved to a new one (a clip with a fit of its own keeps it).
export function withFill<S extends Pick<PresetState, 'look' | 'clips'>>(s: S, fill: ClipFit): S {
  const was = s.look.fill ?? 'blur'
  const look = { ...s.look }
  if (fill === 'blur') delete look.fill
  else look.fill = fill
  return { ...s, look, clips: s.clips.map((c) => (c.fit === was && fill !== was ? { ...c, fit: fill } : c)) }
}

function withLook(look: LookSettings, set: Partial<LookSettings>, drop: (keyof LookSettings)[]): LookSettings {
  const n = { ...look, ...set }
  for (const k of drop) delete n[k]
  return n
}

export function applyPreset(id: PresetId, s: PresetState): PresetState {
  if (id === 'none') return withFill({ ...s, look: withLook(s.look, {}, ['grade', 'gradeStrength', 'grain']) }, 'blur')
  if (id === 'week') {
    const look = withLook(s.look, { grade: 'warm', gradeStrength: 40, endColor: END_SCREEN_COLOR }, ['grain'])
    const music = s.music.map((m) => ({ ...m, volume: QUIET_MUSIC, fadeIn: MUSIC_XFADE, fadeOut: MUSIC_XFADE }))
    return withFill({ ...s, look, music, pauseMode: 'tight' }, 'bars')
  }
  const look = withLook(s.look, { grade: 'film', gradeStrength: 60, grain: true }, [])
  const clips = s.clips.map((c, k) => (k === 0 ? c : { ...c, transition: { ...c.transition, kind: 'dissolve' as const, duration: 0.5 } }))
  const overlays = s.overlays.map((o) => ((o as Cap).caption ? { ...o, lowercase: true } : o))
  return withFill({ ...s, look, clips, overlays }, 'blur')
}

// Whether everything the preset sets is still as it set it.
export function presetMatches(id: PresetId, s: PresetState): boolean {
  const l = s.look
  const fill = l.fill ?? 'blur'
  if (id === 'none') return (l.grade ?? 'none') === 'none' && !l.grain && fill === 'blur'
  if (id === 'week')
    return (
      l.grade === 'warm' &&
      (l.gradeStrength ?? 100) === 40 &&
      !l.grain &&
      fill === 'bars' &&
      (l.endColor ?? END_SCREEN_COLOR) === END_SCREEN_COLOR &&
      s.pauseMode === 'tight' &&
      s.music.every((m) => m.volume === QUIET_MUSIC && m.fadeIn === MUSIC_XFADE && m.fadeOut === MUSIC_XFADE)
    )
  return (
    l.grade === 'film' &&
    (l.gradeStrength ?? 100) === 60 &&
    !!l.grain &&
    fill === 'blur' &&
    s.clips.every((c, k) => k === 0 || (c.transition?.kind === 'dissolve' && c.transition.duration === 0.5)) &&
    s.overlays.every((o) => !(o as Cap).caption || (o as Cap).lowercase)
  )
}

// The preset that's applied now, if any (the most specific first).
export const appliedPreset = (s: PresetState): PresetId | null => (['week', 'cozy', 'none'] as PresetId[]).find((id) => presetMatches(id, s)) ?? null
