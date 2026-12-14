import type { CSSProperties } from 'react'
import { inSection, outputTime, type EditState } from './edit'

// A line (or a few lines) of text on the video, from `start` to `end` in recording time.
// x, y say where it sits, as fractions of the recording area (0 to 1 from the top left),
// so it stays put when the shape or padding changes. Overlays are pinned to the frame:
// a zoom moves the recording under them but not the text itself.
export interface TextOverlay {
  id: string
  start: number
  end: number
  text: string
  x: number // where the anchor is: the left edge, centre or right edge, by `align`
  y: number // the vertical centre of the text
  size: number // text height, as a percent of the recording area's width
  weight: TextWeight
  preset: TextPreset
  align: TextAlign
  fadeIn: number // seconds of finished video
  fadeOut: number
}

export type TextPreset = 'plain' | 'dark' | 'light'
export type TextWeight = 'regular' | 'bold'
export type TextAlign = 'left' | 'center' | 'right'

export const TEXT_PRESETS: { id: TextPreset; title: string }[] = [
  { id: 'plain', title: 'Plain' },
  { id: 'dark', title: 'Dark label' },
  { id: 'light', title: 'Light label' },
]

export const TEXT_DEFAULTS: Omit<TextOverlay, 'id' | 'start' | 'end' | 'text' | 'x' | 'y'> = {
  size: 3,
  weight: 'bold',
  preset: 'dark',
  align: 'center',
  fadeIn: 0.3,
  fadeOut: 0.3,
}

// Fills in anything an older or hand-written overlay leaves out.
export function normalizeOverlay(o: Partial<TextOverlay> & { id: string; start: number; end: number }): TextOverlay {
  const pick = <T extends string>(v: unknown, ok: readonly T[], d: T) => (ok.includes(v as T) ? (v as T) : d)
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d)
  return {
    id: o.id,
    start: o.start,
    end: o.end,
    text: typeof o.text === 'string' ? o.text : '',
    x: num(o.x, 0.5),
    y: num(o.y, 0.5),
    size: num(o.size, TEXT_DEFAULTS.size),
    weight: pick(o.weight, ['regular', 'bold'] as const, TEXT_DEFAULTS.weight),
    preset: pick(o.preset, ['plain', 'dark', 'light'] as const, TEXT_DEFAULTS.preset),
    align: pick(o.align, ['left', 'center', 'right'] as const, TEXT_DEFAULTS.align),
    fadeIn: Math.max(0, num(o.fadeIn, TEXT_DEFAULTS.fadeIn)),
    fadeOut: Math.max(0, num(o.fadeOut, TEXT_DEFAULTS.fadeOut)),
  }
}

// How visible an overlay is at recording time t: 0 outside it (or in cut footage), and
// fading in and out over finished-video seconds, so a fade inside a speed-up isn't rushed.
export function overlayOpacity(edit: EditState, o: TextOverlay, t: number): number {
  if (t < o.start || t >= o.end || t < edit.trim.start || t >= edit.trim.end || inSection(edit.cuts, t)) return 0
  if (o.fadeIn <= 0 && o.fadeOut <= 0) return 1
  const now = outputTime(edit, t)
  const a = o.fadeIn > 0 ? (now - outputTime(edit, Math.max(o.start, edit.trim.start))) / o.fadeIn : 1
  const b = o.fadeOut > 0 ? (outputTime(edit, Math.min(o.end, edit.trim.end)) - now) / o.fadeOut : 1
  return Math.max(0, Math.min(1, a, b))
}

// The overlay's look. Sizes are in container units of the recording area, so the text
// scales with the video in the preview and in every export size.
export function overlayCss(o: TextOverlay): CSSProperties {
  const shift = o.align === 'left' ? '0' : o.align === 'right' ? '-100%' : '-50%'
  const base: CSSProperties = {
    left: `${o.x * 100}%`,
    top: `${o.y * 100}%`,
    transform: `translate(${shift}, -50%)`,
    fontSize: `${o.size}cqw`,
    fontWeight: o.weight === 'bold' ? 650 : 450,
    textAlign: o.align,
  }
  if (o.preset === 'plain')
    return { ...base, color: '#fff', textShadow: '0 0.04em 0.12em rgba(0,0,0,0.45), 0 0.08em 0.5em rgba(0,0,0,0.35)' }
  if (o.preset === 'light')
    return {
      ...base,
      color: '#1a1a1f',
      background: 'rgba(255,255,255,0.95)',
      padding: '0.32em 0.62em',
      borderRadius: '0.45em',
      boxShadow: '0 0.08em 0.5em rgba(0,0,0,0.16)',
    }
  return {
    ...base,
    color: '#fff',
    background: 'rgba(22,22,26,0.86)',
    padding: '0.32em 0.62em',
    borderRadius: '0.45em',
    boxShadow: '0 0.08em 0.5em rgba(0,0,0,0.2)',
  }
}
