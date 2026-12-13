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
