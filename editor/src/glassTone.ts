// Whether the glass is light (dark words) or dark (light words). Automatic: light when there's a light background around the
// recording, as in a product demo, and dark when the footage fills the frame. The sun / moon button switches it.
// It's per project, not per frame, so the words don't flip while a video plays.
import type { LookSettings } from './look'

export type Tone = 'light' | 'dark'
const KEY = 'demo-studio:glass-tone'

// Relative luminance, 0 to 1.
export const luminance = (r: number, g: number, b: number) => {
  const f = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
}
const ofHex = (hex: string) => {
  const n = Number.parseInt(hex.replace('#', '').slice(0, 6), 16)
  return Number.isFinite(n) ? luminance((n >> 16) & 255, (n >> 8) & 255, n & 255) : 0
}

// `imageLum`: how light the background picture is, once it has been read. `videoLum`: how light the footage is overall (GlassTint
// reads it from the timeline's pictures), for when it fills the frame: bright, flat colour all through reads better on light glass.
export function autoTone(look: LookSettings, framed: boolean, imageLum: number | null, videoLum: number | null = null): Tone {
  if (!framed && look.padding < 2) return (videoLum ?? 0) > 0.45 ? 'light' : 'dark'
  const lum = look.kind === 'image' ? (imageLum ?? 0) : look.kind === 'solid' ? ofHex(look.solid) : (ofHex(look.colorA) + ofHex(look.colorB)) / 2
  return lum > 0.36 ? 'light' : 'dark'
}

export function readTone(): Tone | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}
export function saveTone(t: Tone | null) {
  try {
    if (t) localStorage.setItem(KEY, t)
    else localStorage.removeItem(KEY)
  } catch {
    // Private mode: it just isn't remembered.
  }
}

// Brings one pixel into the range words can be read on: no lighter than this on dark glass, no darker on light glass.
const DARK_MOST = 0.045
const LIGHT_LEAST = 0.52
export function readable(r: number, g: number, b: number, tone: Tone): [number, number, number] {
  const lum = luminance(r, g, b)
  if (tone === 'dark') {
    // Toward a warm near-black, keeping some of the colour.
    let k = 0.34
    let out: [number, number, number] = [r * k + 9, g * k + 6, b * k + 5]
    while (luminance(...out) > DARK_MOST && k > 0.04) {
      k *= 0.85
      out = [r * k + 9, g * k + 6, b * k + 5]
    }
    return out
  }
  let k = lum > LIGHT_LEAST ? 0.12 : 0.2
  let out: [number, number, number] = [r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k]
  while (luminance(...out) < LIGHT_LEAST && k < 0.98) {
    k += 0.05
    out = [r + (255 - r) * k, g + (255 - g) * k, b + (255 - b) * k]
  }
  return out
}
