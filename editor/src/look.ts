import type { CSSProperties } from 'react'
import { frameGeometry } from './sequence.js'
import type { ColorLook } from './vlog'
import type { ClipFit } from './types'
import { DEFAULT_CURSOR, cursorSettingsOf, type CursorSettings } from './cursor'
import type { KeySettings } from './recorder'

// The recording area inside the output frame: `x`, `w` are fractions of the frame's width,
// `y`, `h` of its height; `aspect` is the frame's width / height.
export type FrameArea = { aspect: number; x: number; y: number; w: number; h: number }

export type BackgroundKind = 'gradient' | 'solid' | 'image'

// 'auto' wraps the frame around the recording; the others fix the output shape
// and fit the recording inside it (so a tall frame gets bars of background).
export type FrameRatio = 'auto' | '16:9' | '1:1' | '4:5' | '9:16'

export const RATIOS: { id: FrameRatio; label: string; note: string; value: number | null }[] = [
  { id: 'auto', label: 'Auto', note: 'Fits the recording', value: null },
  { id: '16:9', label: '16:9', note: 'YouTube, slides', value: 16 / 9 },
  { id: '1:1', label: '1:1', note: 'Square feed', value: 1 },
  { id: '4:5', label: '4:5', note: 'Portrait feed', value: 4 / 5 },
  { id: '9:16', label: '9:16', note: 'Stories, Reels', value: 9 / 16 },
]

export interface LookSettings {
  kind: BackgroundKind
  colorA: string
  colorB: string
  angle: number
  solid: string
  image: string | null
  blur: number
  // Light and dark specks over the backdrop, 0 to 100 % (left out: none). See texture.ts.
  texture?: number
  ratio: FrameRatio
  padding: number
  radius: number
  shadow: number
  // A colour look over the whole video (left out: none)…
  grade?: ColorLook
  // …at this strength, 0 to 100 % (left out: 100).
  gradeStrength?: number
  // Subtle moving film grain over the picture (left out: off).
  grain?: boolean
  // How clips of another shape than the frame fit it, unless a clip sets its own `fit`
  // (left out: blur).
  fill?: ClipFit
  // The colour of a new end screen card (left out: soft pink, see endscreen.ts).
  endColor?: string
  // The drawn cursor (left out: as it always was, see cursorSettingsOf).
  cursor?: CursorSettings
  // Shortcut pills (left out: shown, normal size; see recorder.ts).
  keys?: KeySettings
}

export const DEFAULT_LOOK: LookSettings = {
  kind: 'gradient',
  colorA: '#7f7fd5',
  colorB: '#86a8e7',
  angle: 135,
  solid: '#1f1f28',
  image: null,
  blur: 0,
  ratio: 'auto',
  padding: 6,
  radius: 1.2,
  shadow: 0.5,
  cursor: DEFAULT_CURSOR,
}

// A saved look with every field filled in. A project with no `look` yet (new) gets the new
// cursor; a saved look without `cursor` keeps the plain one it was made with.
export function lookSettingsOf(saved: Partial<LookSettings> | null | undefined): LookSettings {
  if (!saved) return { ...DEFAULT_LOOK }
  return { ...DEFAULT_LOOK, ...saved, cursor: cursorSettingsOf(saved.cursor) }
}

export const GRADIENT_PRESETS: { name: string; a: string; b: string; angle: number }[] = [
  { name: 'Periwinkle', a: '#7f7fd5', b: '#86a8e7', angle: 135 },
  { name: 'Sunset', a: '#ff9a8b', b: '#ff6a88', angle: 135 },
  { name: 'Mint', a: '#a8edea', b: '#6fd6b8', angle: 160 },
  { name: 'Dusk', a: '#2b2d5b', b: '#8a4fff', angle: 140 },
  { name: 'Peach', a: '#ffecd2', b: '#fcb69f', angle: 120 },
  { name: 'Slate', a: '#2c3e50', b: '#4b6584', angle: 150 },
]

// The blurred background image. Blur is in % of the frame width so it looks the same in
// the preview and the export. The layer is oversized so blurred edges never show.
export function imageLayer(l: LookSettings): CSSProperties | null {
  if (l.kind !== 'image' || !l.image || !(l.blur > 0)) return null
  return {
    position: 'absolute',
    inset: `${-l.blur * 3}cqw`,
    background: `center / cover no-repeat url(${l.image})`,
    filter: `blur(${l.blur}cqw)`,
    pointerEvents: 'none',
  }
}

export function backgroundCss(l: LookSettings): CSSProperties {
  if (l.kind === 'solid') return { background: l.solid }
  // A blurred image is drawn by its own layer (see imageLayer), so the screen stays sharp.
  if (l.kind === 'image' && l.image) {
    if (l.blur > 0) return { background: '#1f1f28' }
    return { background: `center / cover no-repeat url(${l.image})` }
  }
  return { background: `linear-gradient(${l.angle}deg, ${l.colorA}, ${l.colorB})` }
}

// Padding is a % of the frame width. In Auto the frame grows around the recording so
// the recording is never stretched; with a fixed ratio the recording is fitted inside
// the padded area and centred.
// `screenW` is the recording area's width as a fraction of the frame's.
export function frameLayout(l: LookSettings, videoW: number, videoH: number): { aspect: number; screen: CSSProperties; screenW: number; area: FrameArea } {
  const fixed = RATIOS.find((r) => r.id === l.ratio)?.value ?? null
  const { aspect, frameH, w, h, left, top } = frameGeometry(fixed, l.padding, videoW / videoH)
  return {
    aspect,
    screenW: w,
    area: { aspect, x: left, y: top / frameH, w, h: h / frameH },
    screen: {
      left: `${left * 100}cqw`,
      top: `${top * 100}cqw`,
      // Whole pixels: the video inside is drawn on its own layer, which rounds its size by itself. A box a
      // fraction wider rounded up instead, and its black showed as a 1 px line beside the picture.
      width: `round(${w * 100}cqw, 1px)`,
      height: `round(${h * 100}cqw, 1px)`,
      borderRadius: `${l.radius}cqw`,
      boxShadow:
        l.shadow > 0
          ? `0 ${l.shadow * 1.6}cqw ${l.shadow * 4}cqw rgba(0,0,0,${0.15 + l.shadow * 0.35})`
          : 'none',
    },
  }
}
