import type { CSSProperties } from 'react'

// A line (or a few lines) of text on the video, from `start` to `end` in project time
// (seconds into the finished video, across every clip).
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
  weight: TextWeight | number // a number is a CSS weight, 100 (thinnest) to 900
  // Letter spacing in em, TRACKING_MIN to TRACKING_MAX (left out: 0, the usual slightly tight setting).
  tracking?: number
  // Line height, 0.9 to 1.6 times the text size (left out: 1.2).
  leading?: number
  // The font's family name, as installed on this Mac or bundled (left out: the system font).
  font?: string
  preset: TextPreset
  align: TextAlign
  fadeIn: number // seconds of finished video
  fadeOut: number
  // The ready-made title it was made from (left out: plain text). 'lower-third' shows the lines
  // after the first one smaller, as the place or role under a name.
  template?: TextTemplate
  // The text's colour, as #rrggbb (left out: the preset's own, white or near-black).
  color?: string
  // false takes away the soft shadow (under plain text, or around a label). Left out: it has one.
  shadow?: false
  // An auto caption (see captions.ts): made from the clip's speech by Captions, replaced when
  // Captions runs again on that clip, and written to the .srt next to the export.
  caption?: true
  // Shows the text in lowercase (the words themselves are kept as typed). Captions use it.
  lowercase?: true
}

// The text colours offered as swatches; any other #rrggbb can be picked too.
export const TEXT_COLORS: { id: string; title: string }[] = [
  { id: '#ffffff', title: 'White' },
  { id: '#1a1a1f', title: 'Black' },
  { id: '#5b5bf0', title: 'Purple' },
  { id: '#ff8a3d', title: 'Orange' },
  { id: '#38b6ff', title: 'Blue' },
]
// A family name only: letters, numbers, spaces, dots and dashes, so it can't carry other CSS.
export const isTextFont = (v: unknown): v is string => typeof v === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} .-]{0,59}$/u.test(v)

// The fonts offered in the text pop-up, all part of macOS. A spec can name any other font (see isTextFont).
export const TEXT_FONTS = ['Avenir Next', 'Didot', 'Futura', 'Georgia', 'Helvetica', 'Helvetica Neue', 'Optima']

export const isTextColor = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)

export type TextTemplate = 'title' | 'lower-third' | 'note'
export const TEXT_TEMPLATE_IDS: TextTemplate[] = ['title', 'lower-third', 'note']

// The Text button's menu: plain text, then the ready-made titles. Each is an ordinary text
// overlay with its style filled in, so everything about it can still be changed.
export const TEXT_TEMPLATES: { id: TextTemplate | 'plain' | 'caption'; title: string; note: string; seconds: number; make: Omit<TextOverlay, 'id' | 'start' | 'end'> }[] = [
  {
    id: 'plain',
    title: 'Text',
    note: 'A label in the middle',
    seconds: 2,
    make: { text: 'Your text', x: 0.5, y: 0.5, size: 3, weight: 'bold', preset: 'dark', align: 'center', fadeIn: 0.3, fadeOut: 0.3 },
  },
  {
    id: 'caption',
    title: 'Vlog caption',
    note: 'Small white Helvetica Neue in the middle, no label behind it',
    seconds: 2,
    make: { text: 'your caption', x: 0.5, y: 0.4723, size: 3, weight: 'regular', preset: 'plain', align: 'center', fadeIn: 0, fadeOut: 0, tracking: -0.02, leading: 1.04, font: 'Helvetica Neue', color: '#ffffff', shadow: false },
  },
  {
    id: 'title',
    title: 'Big title',
    note: 'Large and centred, for the opening',
    seconds: 3,
    make: { text: 'Your title', x: 0.5, y: 0.5, size: 7, weight: 'bold', preset: 'plain', align: 'center', fadeIn: 0.5, fadeOut: 0.5, template: 'title' },
  },
  {
    id: 'lower-third',
    title: 'Name and place',
    note: 'A label low on the left, with a smaller second line',
    seconds: 4,
    make: { text: 'Your name\nWhere or who', x: 0.05, y: 0.84, size: 3.2, weight: 'bold', preset: 'dark', align: 'left', fadeIn: 0.4, fadeOut: 0.4, template: 'lower-third' },
  },
  {
    id: 'note',
    title: 'Small note',
    note: 'A quiet aside in the top corner',
    seconds: 3,
    make: { text: 'A small note', x: 0.95, y: 0.1, size: 2.2, weight: 'regular', preset: 'light', align: 'right', fadeIn: 0.3, fadeOut: 0.3, template: 'note' },
  },
]

export type TextPreset = 'plain' | 'dark' | 'light'
export type TextWeight = 'light' | 'regular' | 'bold'
export const TRACKING_MIN = -0.05
export const TRACKING_MAX = 0.5
const WEIGHT_CSS: Record<TextWeight, number> = { light: 300, regular: 450, bold: 650 }
export const weightCss = (w: TextWeight | number) => (typeof w === 'number' ? w : WEIGHT_CSS[w])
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
    weight: typeof o.weight === 'number' && Number.isFinite(o.weight) ? Math.max(100, Math.min(900, Math.round(o.weight))) : pick(o.weight, ['light', 'regular', 'bold'] as const, 'bold'),
    preset: pick(o.preset, ['plain', 'dark', 'light'] as const, TEXT_DEFAULTS.preset),
    align: pick(o.align, ['left', 'center', 'right'] as const, TEXT_DEFAULTS.align),
    fadeIn: Math.max(0, num(o.fadeIn, TEXT_DEFAULTS.fadeIn)),
    fadeOut: Math.max(0, num(o.fadeOut, TEXT_DEFAULTS.fadeOut)),
    ...(num(o.tracking, 0) !== 0 ? { tracking: Math.max(TRACKING_MIN, Math.min(TRACKING_MAX, o.tracking!)) } : {}),
    ...(num(o.leading, 0) > 0 ? { leading: Math.max(0.9, Math.min(1.6, o.leading!)) } : {}),
    ...(isTextFont(o.font) ? { font: o.font } : {}),
    ...(TEXT_TEMPLATE_IDS.includes(o.template as TextTemplate) ? { template: o.template } : {}),
    ...(isTextColor(o.color) ? { color: o.color.toLowerCase() } : {}),
    ...(o.shadow === false ? { shadow: false as const } : {}),
    ...(o.caption === true ? { caption: true as const } : {}),
    ...(o.lowercase === true ? { lowercase: true as const } : {}),
  }
}

// How visible an overlay is at project time T: 0 outside it (or past the end of the
// video), fading in and out at its ends.
export function overlayOpacity(o: TextOverlay, T: number, total: number): number {
  const end = Math.min(o.end, total)
  if (T < o.start || T >= end) return 0
  if (o.fadeIn <= 0 && o.fadeOut <= 0) return 1
  const a = o.fadeIn > 0 ? (T - Math.max(o.start, 0)) / o.fadeIn : 1
  const b = o.fadeOut > 0 ? (end - T) / o.fadeOut : 1
  return Math.max(0, Math.min(1, a, b))
}

// Letter spacing also follows the last letter of each line. On plain text that space counts as
// part of the box, so a right-aligned box's anchor sits this far (a fraction of the recording
// area's width) inside its right edge. Labels take it out of their right padding instead.
const trailing = (o: TextOverlay) => (o.preset === 'plain' ? ((o.tracking ?? 0) * o.size) / 100 : 0)

// From the left edge of the text's box, `w` wide, to the point x names (fractions of the recording area).
export function anchorShift(o: TextOverlay, w: number): number {
  return o.align === 'left' ? 0 : o.align === 'right' ? w - trailing(o) : w / 2
}

// x for the same text lined up another way, so the words stay put; `w` is its box's width now
// (fractions of the recording area). Plain spaced text has one space after its words, and one
// before them too when centred: neither counts as words.
export function realignedX(o: TextOverlay, align: TextAlign, w: number): number {
  const t = trailing(o)
  const centred = o.align === 'center'
  const left = o.x - anchorShift(o, w) + (centred ? t : 0)
  const words = w - (centred ? 2 * t : t)
  return left + (align === 'left' ? 0 : align === 'right' ? words : words / 2)
}

// The overlay's look. Sizes are in container units of the recording area, so the text
// scales with the video in the preview and in every export size.
export function overlayCss(o: TextOverlay): CSSProperties {
  const t = o.tracking ?? 0
  const plain = o.preset === 'plain'
  const shift = o.align === 'left' ? '0' : o.align === 'right' ? (t && plain ? `calc(-100% + ${t}em)` : '-100%') : '-50%'
  const base: CSSProperties & { '--ov-sub-weight'?: number } = {
    left: `${o.x * 100}%`,
    top: `${o.y * 100}%`,
    transform: `translate(${shift}, -50%)`,
    fontSize: `${o.size}cqw`,
    ...(o.font ? { fontFamily: `"${o.font}", system-ui, sans-serif` } : {}),
    fontWeight: weightCss(o.weight),
    // A name's second line is never bolder than usual, and as light as the name.
    ...(weightCss(o.weight) < WEIGHT_CSS.regular ? { '--ov-sub-weight': weightCss(o.weight) } : {}),
    ...(t ? { letterSpacing: `${t}em` } : {}),
    // As much room before a centred line as the spacing leaves after it.
    ...(t > 0 && plain && o.align === 'center' ? { paddingLeft: `${t}em` } : {}),
    ...(o.leading ? { lineHeight: o.leading } : {}),
    textAlign: o.align,
    ...(o.lowercase ? { textTransform: 'lowercase' as const } : {}),
  }
  // The label's right side gives up the trailing space, so the words sit in the middle of it.
  const labelPadding = t ? `0.32em ${Math.round((0.62 - t) * 1000) / 1000}em 0.32em 0.62em` : '0.32em 0.62em'
  // A colour of its own replaces the preset's; shadow: false takes the shadow away.
  const shade = o.shadow !== false
  if (o.preset === 'plain')
    return { ...base, color: o.color ?? '#fff', textShadow: shade ? '0 0.04em 0.12em rgba(0,0,0,0.45), 0 0.08em 0.5em rgba(0,0,0,0.35)' : 'none' }
  if (o.preset === 'light')
    return {
      ...base,
      color: o.color ?? '#1a1a1f',
      background: 'rgba(255,255,255,0.95)',
      padding: labelPadding,
      borderRadius: '0.45em',
      boxShadow: shade ? '0 0.08em 0.5em rgba(0,0,0,0.16)' : 'none',
    }
  return {
    ...base,
    color: o.color ?? '#fff',
    background: 'rgba(22,22,26,0.86)',
    padding: labelPadding,
    borderRadius: '0.45em',
    boxShadow: shade ? '0 0.08em 0.5em rgba(0,0,0,0.2)' : 'none',
  }
}

// A text's size as the editor shows it: a font size in pixels on a 1920-wide video. It is saved
// as a percent of the width (TextOverlay.size), so it still scales with every export size.
const PX_PER_SIZE = 1920 / 100
export const FONT_PX_MIN = 12
export const FONT_PX_MAX = 288
export const fontPx = (size: number) => Math.round(size * PX_PER_SIZE)
export const sizeOfPx = (px: number) => Math.round((px / PX_PER_SIZE) * 1e4) / 1e4
