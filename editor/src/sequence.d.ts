// Types for sequence.js (kept in plain JavaScript so scripts/review.mjs can use it too).
import type { EditState, Section } from './edit'
import type { Box, Layer, LayerFit, LayerLayout, Marker, ProjectFile, ReviewComment } from './types'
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

type ZoomTimes = { easeIn: number; hold: number; easeOut: number }
export function clickZooms(clicks: ClickPoint[]): Zoom[]
export const ZOOM_SPAN_DEFAULTS: ZoomTimes
export function spaceZooms(zooms: Zoom[], d?: ZoomTimes): Zoom[]
export function zoomsFromClicks(clicks: ClickPoint[], d?: ZoomTimes): Zoom[]
export const DEFAULT_CLICK_SOUND: ClickSound
export const DEFAULT_VIDEO_SOUND: VideoSound
export function fillClipEdit(edit: Partial<EditState> | undefined, duration: number, clicks?: ClickPoint[]): EditState
export const CLIP_FITS: readonly ['blur', 'bars', 'crop']
export function clipRect(screenAspect: number, clipAspect: number, fit: string | undefined): { x: number; y: number; w: number; h: number; full: boolean }
type Events = { events: { type: string; t: number }[] }
export function clicksIn(events: Events): { real: ClickPoint[]; test: ClickPoint[] }
export function isHiddenClick(edit: Pick<EditState, 'hiddenClicks'> | undefined, t: number): boolean
export function shownClicks<T extends { t: number }>(clicks: T[], edit: Pick<EditState, 'hiddenClicks'> | undefined): T[]
export function zoomEnd(clips: { media: string; edit: Pick<EditState, 'trim' | 'cuts' | 'speeds'> }[], lay: Layout, i: number): number
export function zoomsOn(clips: { media: string; edit: EditState }[], lay: Layout, i: number, d?: ZoomTimes): Zoom[]
export function zoomLimit(clips: { media: string; edit: Pick<EditState, 'trim'> }[], i: number): number
export function keptPieces(edit: Pick<EditState, 'trim' | 'cuts'>): { a: number; b: number }[]
export function openClip(
  clip: { edit?: Partial<EditState>; useTest?: boolean },
  events: Events & { video: { duration: number } },
  zoomDefaults?: ZoomTimes,
): { useTest: boolean; edit: EditState }

export const MUSIC_DEFAULTS: { volume: number; fadeIn: number; fadeOut: number; offset: number }
export function normalizeMusic(raw: unknown): import('./audio').MusicItem[]
export function migrateProject(raw: unknown, name: string, duration?: number): ProjectFile | null

export const RATIO_ASPECTS: Record<string, number>
export function frameGeometry(
  ratio: number | null,
  padding: number,
  areaAspect: number,
): { aspect: number; frameH: number; w: number; h: number; left: number; top: number }
export function frameBounds(look: { ratio?: string; padding?: number } | null | undefined, areaAspect: number): { x0: number; y0: number; x1: number; y1: number }
export const LAYOUTS: readonly LayerLayout[]
export const LAYER_FITS: readonly LayerFit[]
export const MAIN_GLIDE: number
export function layoutBoxes(
  name: LayerLayout,
  areaAspect: number,
  mediaAspect: number,
): { box: Box; mainBox: Box | null; fit: LayerFit; radius: number; shadow: number } | null
export function normalizeLayer(raw: unknown, clips?: { id: string; media: string }[]): Layer | null
export function layerSourceTime(l: Layer, T: number, duration: number): number
export function layerShows(l: Layer, T: number, total: number): boolean
export function mainBoxAt(layers: Layer[], T: number, total: number): { box: Box; f: number; layer: Layer } | null
export function assignTracks(layers: Layer[]): Layer[]
export function drawOrder(layers: Layer[]): Layer[]
export function freeTrack(layers: Layer[], start: number, end: number, from?: number, except?: string): number
export function fitInBox(box: Box, areaAspect: number, aspect: number, fit: LayerFit): Box

interface Doc {
  clips: { id: string; media?: string; edit: Timing }[]
  edit: ProjectEdit
  comments: ReviewComment[]
  markers?: Marker[]
  layers?: Layer[]
}
export function followFootage(
  from: Doc,
  to: Doc,
  opts?: { keep?: (kind: 'overlay' | 'sound' | 'layer' | 'music' | 'box' | 'audio', item: { id: string }) => boolean; copies?: string[] },
): { edit: ProjectEdit; comments: ReviewComment[]; markers?: Marker[]; layers?: Layer[] }
export function keyedBox(keys: { t: number; x: number; y: number; w: number; h: number }[], T: number): { x: number; y: number; w: number; h: number }
