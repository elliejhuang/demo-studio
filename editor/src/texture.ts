// The backdrop's texture: small light specks and fewer dark ones, scattered loosely, over whatever the
// backdrop is. They sit loosely on a fine grid, like paint on canvas, and are blended (overlay), so each is a
// lighter or darker tint of the colour under it. It never moves, and it is worked out from a fixed seed in fractions of the
// frame's width, so the preview and the MP4 export show the same specks.

export const TEXTURE_W = 2560 // the drawing's width in pixels; the browser scales it to the frame
export const PITCH = 0.0036 // one speck per square of this size, of the frame's width
const SKIP = 0.08 // squares left empty
const DARK = 0.4 // share of the specks that are dark

export interface Speck { x: number; y: number; w: number; h: number; dark: boolean; a: number }

// mulberry32, as in grain.ts.
function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

// Every speck for a frame of this shape (width / height), in fractions of its width.
export function specks(aspect: number): Speck[] {
  const rnd = random(20261222)
  const out: Speck[] = []
  const cols = Math.ceil(1 / PITCH)
  const rows = Math.ceil(1 / aspect / PITCH)
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      // Always the same number of draws a square, so one square never shifts the next.
      const [skip, jx, jy, size, long, dark, a] = [rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd()]
      if (skip < SKIP) continue
      const s = PITCH * (0.34 + 0.26 * size)
      out.push({
        x: (c + 0.5 + (jx - 0.5) * 0.5) * PITCH,
        y: (r + 0.5 + (jy - 0.5) * 0.5) * PITCH,
        w: s,
        h: s * (0.8 + 0.7 * long),
        dark: dark < DARK,
        a: 0.2 + 0.8 * a * a, // most are faint, a few stand out
      })
    }
  return out
}

export function paintTexture(canvas: HTMLCanvasElement, aspect: number) {
  canvas.width = TEXTURE_W
  canvas.height = Math.max(1, Math.round(TEXTURE_W / aspect))
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  for (const s of specks(aspect)) {
    ctx.fillStyle = s.dark ? `rgba(24, 20, 34, ${s.a * 0.8})` : `rgba(255, 252, 244, ${s.a})`
    ctx.beginPath()
    ctx.ellipse(s.x * TEXTURE_W, s.y * TEXTURE_W, (s.w / 2) * TEXTURE_W, (s.h / 2) * TEXTURE_W, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}
