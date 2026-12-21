// The end screen: a 20-second still card at the end of the video (a soft colour, or the last
// frame blurred) where YouTube's end-screen elements go. It's an ordinary still-image clip with
// `endScreen: true`; the editor draws faint guides on it (never in the export) showing where
// YouTube puts the video and subscribe elements, so a title can stay clear of them.

import { END_SCREEN_COLOR } from './vlog'
export { END_SCREEN_COLOR, END_SCREEN_SECONDS } from './vlog'

// Where YouTube's elements usually sit on a 16:9 end screen, as fractions of the frame:
// two video tiles side by side and a subscribe circle under them. A title fits above.
const TILE_W = 0.37
const TILES = [0.08, 0.55]
const TILE_Y = 0.34
const SUB_D = 0.11 // the circle's diameter, as a fraction of the width
const SUB_Y = 0.84

export function EndScreenGuides({ aspect }: { aspect: number }) {
  const tileH = (TILE_W * aspect) / (16 / 9)
  const subH = SUB_D * aspect
  const box = { position: 'absolute', border: '1.5px dashed rgba(255,255,255,0.55)', background: 'rgba(0,0,0,0.08)', borderRadius: '0.6cqw' } as const
  return (
    <div className="end-guides" aria-hidden style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {TILES.map((x) => (
        <span key={x} style={{ ...box, left: `${x * 100}%`, top: `${TILE_Y * 100}%`, width: `${TILE_W * 100}%`, height: `${tileH * 100}%` }} />
      ))}
      <span style={{ ...box, borderRadius: '50%', left: `${(0.5 - SUB_D / 2) * 100}%`, top: `${(SUB_Y - subH / 2) * 100}%`, width: `${SUB_D * 100}%`, height: `${subH * 100}%` }} />
    </div>
  )
}

// The card as a PNG: a solid colour, or a frame of a video blurred and dimmed a little.
export async function endScreenImage(opts: { width: number; height: number; color?: string; frame?: { src: string; t: number } }): Promise<Blob> {
  const w = Math.round(opts.width)
  const h = Math.round(opts.height)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = opts.color ?? END_SCREEN_COLOR
  ctx.fillRect(0, 0, w, h)
  if (opts.frame) {
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.src = opts.frame.src
    await new Promise<void>((resolve, reject) => {
      v.addEventListener('loadeddata', () => resolve(), { once: true })
      v.addEventListener('error', () => reject(new Error("The last frame couldn't be read")), { once: true })
    })
    await new Promise<void>((resolve) => {
      v.addEventListener('seeked', () => resolve(), { once: true })
      v.currentTime = Math.max(0, Math.min(opts.frame!.t, v.duration - 0.05))
    })
    // Covers the card, oversized so the blur's soft edges fall outside it.
    const s = Math.max(w / v.videoWidth, h / v.videoHeight) * 1.15
    const dw = v.videoWidth * s
    const dh = v.videoHeight * s
    ctx.filter = `blur(${Math.round(w / 45)}px) brightness(0.8)`
    ctx.drawImage(v, (w - dw) / 2, (h - dh) / 2, dw, dh)
    ctx.filter = 'none'
    v.removeAttribute('src')
    v.load()
  }
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("The end screen couldn't be made"))), 'image/png'))
}
