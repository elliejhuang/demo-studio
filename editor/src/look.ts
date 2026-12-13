import type { CSSProperties } from 'react'

export type BackgroundKind = 'gradient' | 'solid' | 'image'

export interface LookSettings {
  kind: BackgroundKind
  colorA: string
  colorB: string
  angle: number
  solid: string
  image: string | null
  padding: number
  radius: number
  shadow: number
}

export const DEFAULT_LOOK: LookSettings = {
  kind: 'gradient',
  colorA: '#7f7fd5',
  colorB: '#86a8e7',
  angle: 135,
  solid: '#1f1f28',
  image: null,
  padding: 6,
  radius: 1.2,
  shadow: 0.5,
}

export const GRADIENT_PRESETS: { name: string; a: string; b: string; angle: number }[] = [
  { name: 'Periwinkle', a: '#7f7fd5', b: '#86a8e7', angle: 135 },
  { name: 'Sunset', a: '#ff9a8b', b: '#ff6a88', angle: 135 },
  { name: 'Mint', a: '#a8edea', b: '#6fd6b8', angle: 160 },
  { name: 'Dusk', a: '#2b2d5b', b: '#8a4fff', angle: 140 },
  { name: 'Peach', a: '#ffecd2', b: '#fcb69f', angle: 120 },
  { name: 'Slate', a: '#2c3e50', b: '#4b6584', angle: 150 },
]

export function backgroundCss(l: LookSettings): CSSProperties {
  if (l.kind === 'solid') return { background: l.solid }
  if (l.kind === 'image' && l.image) {
    return { background: `center / cover no-repeat url(${l.image})` }
  }
  return { background: `linear-gradient(${l.angle}deg, ${l.colorA}, ${l.colorB})` }
}

// Padding is a % of the frame width. The frame grows around the recording so
// the recording is never stretched.
export function frameAspect(videoW: number, videoH: number, paddingPct: number): number {
  const p = paddingPct / 100
  const innerH = (1 - 2 * p) * (videoH / videoW)
  return 1 / (innerH + 2 * p)
}

export function screenStyle(l: LookSettings): CSSProperties {
  const p = l.padding
  return {
    left: `${p}%`,
    right: `${p}%`,
    top: `${(p / 100) * 100}cqw`,
    bottom: `${(p / 100) * 100}cqw`,
    borderRadius: `${l.radius}cqw`,
    boxShadow:
      l.shadow > 0
        ? `0 ${l.shadow * 1.6}cqw ${l.shadow * 4}cqw rgba(0,0,0,${0.15 + l.shadow * 0.35})`
        : 'none',
  }
}
