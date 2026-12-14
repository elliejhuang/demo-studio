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
  stats: { clicks: number; cursorSamples: number; clickSource: string; droppedFrames: number }
  events: StudioEvent[]
}

import type { EditState } from './edit'
import type { Cover } from './Chrome'
import type { LookSettings } from './look'
import type { ZoomSettings } from './zoom'

// Where a video is in review. The Phase 3 agent loop moves it between these.
export type ReviewStatus = 'draft' | 'in_review' | 'changes_requested' | 'approved'

export const STATUS_LABEL: Record<ReviewStatus, string> = {
  draft: 'Draft',
  in_review: 'In review',
  changes_requested: 'Changes requested',
  approved: 'Approved',
}

// The edit spec: everything about a video's edit, saved to projects/<recording>.json.
// Format is documented in docs/edit-spec.md. `revision` and `updatedAt` are stamped by the
// server on every save that changes something; the editor never sets them.
export interface ProjectFile {
  version: 2
  status: ReviewStatus
  revision?: number
  updatedAt?: string
  edit: EditState
  zoom: ZoomSettings
  look: LookSettings
  cover: Cover
  useTest: boolean
  // Notes pinned to a moment and a spot in the video. The review agent reads the open
  // ones, changes the edit, then marks each one resolved and says what it did.
  comments?: ReviewComment[]
}

export interface ReviewComment {
  id: string
  t: number // recording time, seconds
  x: number // 0 to 1 across the recording
  y: number // 0 to 1 down the recording
  text: string
  createdAt: string
  resolved: boolean
  reply?: string // what the agent did, or why it couldn't
  resolvedAt?: string
}

// Older files on disk (version 1 had no status) are upgraded on load.
export function migrateProject(raw: unknown): ProjectFile | null {
  if (!raw || typeof raw !== 'object') return null
  const f = raw as Partial<Omit<ProjectFile, 'version'>> & { version?: number }
  if (f.version !== 1 && f.version !== 2) return null
  const status: ReviewStatus = f.status && f.status in STATUS_LABEL ? f.status : 'draft'
  const comments = Array.isArray(f.comments) ? f.comments : []
  return { ...(f as Omit<ProjectFile, 'version'>), version: 2, status, comments }
}

// One saved snapshot in a recording's version history.
export interface VersionInfo {
  n: number
  label: string
  createdAt: string
  status?: ReviewStatus
  revision?: number
}
