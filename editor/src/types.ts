export type StudioEvent =
  | { t: number; type: 'move'; x: number; y: number }
  | { t: number; type: 'down' | 'up'; x: number; y: number; button: string; clicks: number }
  | { t: number; type: 'scroll'; x: number; y: number; dx: number; dy: number }
  | { t: number; type: 'window'; frame: { x: number; y: number; width: number; height: number } }

export interface EventsFile {
  version: number
  video: { file: string; width: number; height: number; fps: number; duration: number }
  source: { kind: string; app?: string; title?: string }
  stats: { clicks: number; cursorSamples: number; clickSource: string; droppedFrames: number }
  events: StudioEvent[]
}

import type { EditState } from './edit'
import type { Cover } from './Chrome'
import type { LookSettings } from './look'
import type { ZoomSettings } from './zoom'

// Everything about a video's edit that is saved to projects/<recording>.json.
export interface ProjectFile {
  version: 1
  edit: EditState
  zoom: ZoomSettings
  look: LookSettings
  cover: Cover
  useTest: boolean
}
