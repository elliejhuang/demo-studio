// Types for sequence.js (kept in plain JavaScript so scripts/review.mjs can use it too).
import type { EditState, Section } from './edit'
import type { Marker, ProjectFile, ReviewComment } from './types'
import type { ProjectEdit } from './types'
import type { ClickPoint, Zoom } from './zoom'
import type { ClickSound, VideoSound } from './edit'

export interface Run {
  a: number
  b: number
  rate: number
}
type Timing = Pick<EditState, 'trim' | 'cuts' | 'speeds'>

export function inSection<T extends Section>(list: T[], t: number): T | undefined
export function rateAt(edit: Pick<EditState, 'speeds'>, t: number): number
export function keptRuns(edit: Timing): Run[]
export function outputTime(edit: Timing, upTo?: number): number
export function recordingTimeAt(edit: Timing, u: number): number

export interface Slot {
  index: number
  id: string
  start: number
  end: number
}
export interface Layout {
  slots: Slot[]
  total: number
}
export function layout(clips: { id: string; edit: Timing }[]): Layout
export function locate(lay: Layout, clips: { edit: Timing }[], T: number): { index: number; r: number }
export function projectTime(lay: Layout, clips: { edit: Timing }[], index: number, r: number): number

export function zoomsFromClicks(clicks: ClickPoint[]): Zoom[]
export const DEFAULT_CLICK_SOUND: ClickSound
export const DEFAULT_VIDEO_SOUND: VideoSound
export function fillClipEdit(edit: Partial<EditState> | undefined, duration: number, clicks?: ClickPoint[]): EditState
export const CLIP_FITS: readonly ['blur', 'bars', 'crop']
export function clipRect(screenAspect: number, clipAspect: number, fit: string | undefined): { x: number; y: number; w: number; h: number; full: boolean }
type Events = { events: { type: string; t: number }[] }
export function clicksIn(events: Events): { real: ClickPoint[]; test: ClickPoint[] }
export function openClip(
  clip: { edit?: Partial<EditState>; useTest?: boolean },
  events: Events & { video: { duration: number } },
): { useTest: boolean; edit: EditState }

export function migrateProject(raw: unknown, name: string, duration?: number): ProjectFile | null

interface Doc {
  clips: { id: string; edit: Timing }[]
  edit: ProjectEdit
  comments: ReviewComment[]
  markers?: Marker[]
}
export function followFootage(
  from: Doc,
  to: Doc,
  opts?: { keep?: (kind: 'overlay' | 'sound', item: { id: string }) => boolean },
): { edit: ProjectEdit; comments: ReviewComment[]; markers?: Marker[] }
