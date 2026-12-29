export type StudioEvent =
  | { t: number; type: 'move'; x: number; y: number }
  | { t: number; type: 'down' | 'up'; x: number; y: number; button: string; clicks: number }
  | { t: number; type: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { t: number; type: 'window'; frame: { x: number; y: number; width: number; height: number } }

export interface EventsFile {
  version: number
  // hasAudio: the video file carries its own sound (set for imported videos).
  video: { file: string; width: number; height: number; fps: number; duration: number; hasAudio?: boolean }
  // kind is 'window' or 'display' for the recorder, 'import' for a video file brought in.
  source: { kind: string; app?: string; title?: string }
  header?: number | null // not in the file: where the real browser's header ends (cover.ts, readEvents)
  stats: { clicks: number; cursorSamples: number; clickSource: string; droppedFrames: number }
  events: StudioEvent[]
  // What newer recorder takes add (docs/recorder-events.md); all optional.
  audio?: { file: string; source: 'mic' | 'system'; start: number; duration: number; sampleRate?: number; channels?: number; device?: string }[]
  camera?: { file: string; start: number; duration: number; width: number; height: number; device?: string }
  cursorTypes?: { t: number; type: string }[]
  keys?: { t: number; label: string }[]
}

import type { MusicItem, SoundCue } from './audio'
import type { EditState } from './edit'
import type { Cover } from './Chrome'
import type { LookSettings } from './look'
import type { TextOverlay } from './overlay'
import type { ZoomSettings } from './zoom'
import type { MaskBox } from './masks'
import type { ClipAudio } from './detach'
import type { DeviceFrame } from './device'
import type { ClipColor, Fades, Transition } from './vlog'
import { migrateProject as migrate } from './sequence.js'
import { tidyProject } from './tidy'

// Where a video is in review. The Phase 3 agent loop moves it between these.
export type ReviewStatus = 'draft' | 'in_review' | 'changes_requested' | 'approved'

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  draft: 'Draft',
  in_review: 'In review',
  changes_requested: 'Changes requested',
  approved: 'Approved',
}

// How a clip whose shape isn't the frame's is fitted into it: on a blurred, enlarged copy
// of itself, on black bars, or cropped to fill the frame.
export type ClipFit = 'blur' | 'bars' | 'crop'

// One clip of a project: a recording (a recorder take, an imported video or an image)
// with its own edit, in its own recording time.
export interface Clip {
  id: string
  media: string // the folder in recordings/
  edit?: EditState // left out: untrimmed, with an auto zoom on each click
  fit?: ClipFit // default blur
  useTest?: boolean // use made-up sample clicks when the take has none
  cover?: Cover // fake browser header over this clip
  // Where the main video sits while this clip plays (fractions of the recording area).
  // Left out: the whole area.
  box?: Box
  // Noise reduction and a gentle high-pass on this clip's own sound, in the export.
  cleanVoice?: boolean
  // Brightness, contrast, saturation and warmth, -100 to 100 (left out: as recorded).
  color?: ClipColor
  // How this clip comes in after the one before it (left out: a plain cut).
  transition?: Transition
  // Drawn inside an iPhone or iPad instead of filling the frame (left out: no device).
  device?: DeviceFrame
  // A still card made by "Add end screen": the editor shows YouTube's end-screen guides on it.
  endScreen?: boolean
}

// What spans the whole project, in project time (seconds into the finished video).
export interface ProjectEdit {
  overlays: TextOverlay[]
  sounds: SoundCue[]
  // Music tracks placed in project time (older files: one track or null, read as a list).
  music: MusicItem[]
  // Blur and spotlight boxes, pinned to the recording (see masks.ts). Left out: none.
  boxes?: MaskBox[]
  // Clips' sound detached into blocks of its own (see detach.ts). Left out: none.
  audio?: ClipAudio[]
}

// A rectangle as fractions of the frame's recording area (0 to 1 from the top left).
export interface Box {
  x: number
  y: number
  w: number
  h: number
}

// The one-click layouts (see layoutBoxes in sequence.js).
export type LayerLayout = 'pip-top-left' | 'pip-top-right' | 'pip-bottom-left' | 'pip-bottom-right' | 'side-right' | 'side-left' | 'below' | 'above' | 'full'
// fit: the whole picture, as large as fits in the box. crop: fills the box, cutting off the overflow.
export type LayerFit = 'fit' | 'crop'

// A recording shown on top of the main sequence, from project time `start` to `end`, in
// `box`. It plays its recording from `offset` seconds in, at `rate`. With a `mainBox`, the
// main sequence moves into that box while it shows (side by side, top and bottom). Later
// layers are drawn over earlier ones. Layers never change how long the video is.
export interface Layer {
  id: string
  media: string // the folder in recordings/
  start: number // project time
  end: number
  offset: number // recording time it starts from
  rate: number // 1 is normal speed
  box: Box
  fit: LayerFit
  radius: number // corner radius, % of the recording area's width
  shadow: number // 0 to 1
  opacity: number // 0 to 1
  sound: { on: boolean; volume: number } // its own sound, volume 0 to 1
  layout?: LayerLayout // the layout it was last given (the box may have moved since)
  mainBox?: Box
  // Which overlay track it sits on: 0 is just above the main video; higher is drawn on top.
  track?: number
  // Like a clip's: brightness, contrast, saturation and warmth, -100 to 100 (left out: as recorded).
  color?: ClipColor
  // Plays in step with recording `media` (a camera bubble): while a clip of it plays at
  // recording time r, it shows its own time r - start. Hidden while other recordings play.
  follow?: { media: string; start: number }
}

// The edit spec: everything about a project, saved to projects/<name>.json.
// Format is documented in docs/edit-spec.md. `revision` and `updatedAt` are stamped by the
// server on every save that changes something; the editor never sets them.
export interface ProjectFile {
  version: 3
  status: ReviewStatus
  revision?: number
  updatedAt?: string
  clips: Clip[]
  edit: ProjectEdit
  zoom: ZoomSettings
  look: LookSettings
  // Notes pinned to a moment (project time) and a spot in the frame. The review agent reads
  // the open ones, changes the edit, then marks each one resolved and says what it did.
  comments?: ReviewComment[]
  // Markers dropped with M: places in the video (project time) to come back to.
  markers?: Marker[]
  layers?: Layer[]
  // Fades from black at the start and to black at the end, in seconds (left out: none).
  fades?: Fades
  // Loudness normalisation of the export's sound to YouTube's level (-14 LUFS). Left out: on.
  loudness?: boolean
  // Short fades (JOIN_FADE) where the export joins kept pieces of a clip's sound, so a cut that
  // lands on a sound doesn't click. Left out: off, so click sounds and hard audio cuts stay crisp.
  joinFades?: boolean
}

export interface Marker {
  id: string
  t: number // project time, seconds
  label?: string // its name, used for YouTube chapters
}

export interface ReviewComment {
  id: string
  t: number // project time, seconds
  x: number // 0 to 1 across the frame's recording area
  y: number // 0 to 1 down it
  text: string
  createdAt: string
  resolved: boolean
  reply?: string // what the agent did, or why it couldn't
  resolvedAt?: string
}

// Any saved file (version 1, 2 or 3) as version 3. Version 1 and 2 files edit the one
// recording named like the project. See sequence.js.
export function migrateProject(raw: unknown, name: string, duration?: number): ProjectFile | null {
  const p = migrate(raw, name, duration)
  return p && tidyProject(p)
}

// One saved snapshot in a recording's version history.
export interface VersionInfo {
  n: number
  label: string
  createdAt: string
  status?: ReviewStatus
  revision?: number
  auto?: boolean // kept by itself (server/autoVersions.ts)
  clips?: number
  seconds?: number
}
