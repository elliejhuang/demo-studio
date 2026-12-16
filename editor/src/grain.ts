// Film grain: a fine noise texture over the picture that changes 24 times a second. Each grain
// frame is worked out from its frame number alone (a seeded random sequence), so the preview
// and the MP4 export, which renders the same project times, show exactly the same grain.

export const GRAIN_FPS = 24
export const GRAIN_W = 480
export const GRAIN_H = 270
export const GRAIN_OPACITY = 0.14 // the texture's strength over the picture (overlay blend)

// The grain frame shown at project time T.
export const grainSeed = (T: number) => Math.max(0, Math.floor(T * GRAIN_FPS + 1e-6))

// mulberry32: a small, fast, well-spread random sequence from a 32-bit seed.
function random(seed: number) {
  let a = (seed * 0x9e3779b1 + 0x6d2b79f5) >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// One grain frame as grey levels around mid-grey (RGBA, w × h). Same seed, same pixels.
export function grainPixels(seed: number, w = GRAIN_W, h = GRAIN_H): Uint8ClampedArray {
  const rnd = random(seed)
  const px = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < px.length; i += 4) {
    // The sum of two draws leans toward the middle, like real grain.
    const v = 128 + ((rnd() + rnd() - 1) * 110) | 0
    px[i] = px[i + 1] = px[i + 2] = v
    px[i + 3] = 255
  }
  return px
}

// Draws the grain for project time T into a canvas (once per grain frame).
export function paintGrain(canvas: HTMLCanvasElement | null, T: number, on: boolean) {
  if (!canvas) return
  canvas.style.display = on ? 'block' : 'none'
  if (!on) return
  const seed = grainSeed(T)
  if (canvas.dataset.seed === String(seed)) return
  canvas.dataset.seed = String(seed)
  if (canvas.width !== GRAIN_W) canvas.width = GRAIN_W
  if (canvas.height !== GRAIN_H) canvas.height = GRAIN_H
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.putImageData(new ImageData(grainPixels(seed) as Uint8ClampedArray<ArrayBuffer>, GRAIN_W, GRAIN_H), 0, 0)
}

// The grain canvas's style: over the whole picture, blended so mid-grey changes nothing.
export const GRAIN_STYLE = {
  position: 'absolute',
  inset: 0,
  width: '100%',
  height: '100%',
  pointerEvents: 'none',
  mixBlendMode: 'overlay',
  opacity: GRAIN_OPACITY,
  display: 'none',
} as const
