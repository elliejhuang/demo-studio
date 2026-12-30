// The glass itself: one sheet behind the whole window, coloured by a blurred copy of what the video shows now. The picture is
// read tiny (48 across), blurred, brought into the range words can be read on, and stretched over the window, so it costs next to
// nothing. It follows a few times a second and eases from one colour to the next; nothing here goes through React while it plays.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { luminance, readable, type Tone } from './glassTone'
import type { LookSettings } from './look'

const W = 48
const H = 30
const EVERY = 300 // ms between looks while it plays

function small() {
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  return c
}

// A little noise over the glass, so a slow gradient has no steps in it.
let noise: string | null = null
function noiseUrl() {
  if (noise) return noise
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')!
  const px = g.createImageData(128, 128)
  for (let i = 0; i < px.data.length; i += 4) {
    px.data[i] = px.data[i + 1] = px.data[i + 2] = Math.random() * 255
    px.data[i + 3] = 3
  }
  g.putImageData(px, 0, 0)
  return (noise = `url(${c.toDataURL()})`)
}

export function GlassTint(p: { look: LookSettings; tone: Tone; playing: boolean; time: number; onImageLum: (lum: number) => void; name: string; onVideoLum: (lum: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const now = useRef(p)
  now.current = p
  const image = useRef<HTMLImageElement | null>(null)
  const poke = useRef<() => void>(() => {})

  // How light the footage is, from the pictures on the timeline once they're drawn. Kept, so next time it's right from the start.
  const { name } = p
  useEffect(() => {
    const key = `demo-studio:glass-lum:${name}`
    const kept = Number(localStorage.getItem(key) ?? NaN)
    if (Number.isFinite(kept)) return now.current.onVideoLum(kept)
    let tries = 0
    const id = window.setInterval(() => {
      const urls = [...document.querySelectorAll<HTMLElement>('.ptl-clips .ptl-thumb, .ptl-clips .ptl-strip *')].flatMap((el) => el.style.backgroundImage.match(/url\("?([^")]+)"?\)/)?.[1] ?? (el as HTMLImageElement).src ?? [])
      const seen = [...new Set(urls)].filter(Boolean)
      if (seen.length < 4 && ++tries < 20) return
      window.clearInterval(id)
      if (!seen.length) return
      const g = small().getContext('2d', { willReadFrequently: true })!
      const some = seen.filter((_, k) => k % Math.ceil(seen.length / 12) === 0)
      void Promise.all(
        some.map(async (src) => {
          const im = new Image()
          im.src = src
          await im.decode().catch(() => null)
          if (!im.naturalWidth) return null
          g.drawImage(im, 0, 0, W, H)
          const d = g.getImageData(0, 0, W, H).data
          let sum = 0
          for (let i = 0; i < d.length; i += 4) sum += luminance(d[i], d[i + 1], d[i + 2])
          return sum / (W * H)
        }),
      ).then((all) => {
        const list = all.filter((v): v is number => v !== null)
        if (!list.length) return
        const lum = Math.round((list.reduce((a, b) => a + b, 0) / list.length) * 1000) / 1000
        try {
          localStorage.setItem(key, String(lum))
        } catch {
          // Private mode: read again next time.
        }
        now.current.onVideoLum(lum)
      })
    }, 500)
    return () => window.clearInterval(id)
  }, [name])

  // The background picture, if there is one.
  useEffect(() => {
    image.current = null
    if (p.look.kind !== 'image' || !p.look.image) return
    const im = new Image()
    let gone = false
    im.onload = () => {
      if (gone) return
      image.current = im
      const c = small()
      const g = c.getContext('2d', { willReadFrequently: true })!
      g.drawImage(im, 0, 0, W, H)
      const d = g.getImageData(0, 0, W, H).data
      let sum = 0
      for (let i = 0; i < d.length; i += 4) sum += luminance(d[i], d[i + 1], d[i + 2])
      now.current.onImageLum(sum / (W * H))
      poke.current()
    }
    im.src = p.look.image
    return () => {
      gone = true
    }
  }, [p.look.kind, p.look.image])

  useEffect(() => {
    const out = canvas.current?.getContext('2d', { willReadFrequently: true })
    if (!out) return
    const src = small()
    const sg = src.getContext('2d', { willReadFrequently: true })!
    const soft = small()
    const fg = soft.getContext('2d', { willReadFrequently: true })!
    let shown: Float32Array | null = null
    let timer = 0
    let busy = false
    let left = 0 // steps still to take after the last change
    const paint = async () => {
      const stage = document.querySelector<HTMLElement>('.stage')
      const box = stage?.getBoundingClientRect()
      if (!stage || !box?.width) return
      const { look, tone } = now.current
      if (look.kind === 'image' && image.current) sg.drawImage(image.current, 0, 0, W, H)
      else if (look.kind === 'gradient') {
        const grad = sg.createLinearGradient(0, 0, W, H)
        grad.addColorStop(0, look.colorA)
        grad.addColorStop(1, look.colorB)
        sg.fillStyle = grad
        sg.fillRect(0, 0, W, H)
      } else {
        sg.fillStyle = look.solid || '#1c1613'
        sg.fillRect(0, 0, W, H)
      }
      const vid = [...stage.querySelectorAll<HTMLVideoElement>('.content > video')].find((v) => v.style.visibility !== 'hidden' && v.readyState >= 2 && v.videoWidth > 0)
      if (vid) {
        const r = vid.getBoundingClientRect()
        // Shrunk off the main thread, so a 4K frame doesn't hold up playback.
        const bmp = await createImageBitmap(vid, { resizeWidth: W, resizeHeight: H, resizeQuality: 'low' }).catch(() => null)
        if (bmp) {
          sg.drawImage(bmp, ((r.left - box.left) / box.width) * W, ((r.top - box.top) / box.height) * H, (r.width / box.width) * W, (r.height / box.height) * H)
          bmp.close()
        }
      }
      fg.filter = 'blur(7px)'
      fg.drawImage(src, -10, -10, W + 20, H + 20)
      const d = fg.getImageData(0, 0, W, H)
      const next = new Float32Array(W * H * 3)
      for (let i = 0, k = 0; i < d.data.length; i += 4, k += 3) {
        const c = readable(d.data[i], d.data[i + 1], d.data[i + 2], tone)
        next[k] = c[0]
        next[k + 1] = c[1]
        next[k + 2] = c[2]
      }
      // Eased toward, except the first time and when the tone switches.
      if (!shown || canvas.current?.dataset.tone !== tone) shown = next
      else for (let k = 0; k < next.length; k++) shown[k] += (next[k] - shown[k]) * 0.4
      for (let i = 0, k = 0; i < d.data.length; i += 4, k += 3) {
        d.data[i] = shown[k]
        d.data[i + 1] = shown[k + 1]
        d.data[i + 2] = shown[k + 2]
        d.data[i + 3] = 255
      }
      out.putImageData(d, 0, 0)
      if (canvas.current) canvas.current.dataset.tone = tone
    }
    const tick = () => {
      window.clearTimeout(timer)
      if (busy) return
      busy = true
      void paint().finally(() => {
        busy = false
        if (now.current.playing) left = 6
        if (left-- > 0 && !document.hidden) timer = window.setTimeout(tick, now.current.playing ? EVERY : 90)
      })
    }
    poke.current = () => {
      left = 8
      window.clearTimeout(timer)
      timer = window.setTimeout(tick, 60)
    }
    poke.current()
    const onReady = (e: Event) => (e.target as Element | null)?.closest?.('.stage') && !now.current.playing && poke.current()
    document.addEventListener('seeked', onReady, true)
    document.addEventListener('loadeddata', onReady, true)
    const seen = () => !document.hidden && poke.current()
    document.addEventListener('visibilitychange', seen)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('seeked', onReady, true)
      document.removeEventListener('loadeddata', onReady, true)
      document.removeEventListener('visibilitychange', seen)
    }
  }, [])
  useEffect(() => poke.current(), [p.look, p.tone, p.playing])

  return createPortal(
    <div className="glass-tint" aria-hidden>
      <canvas ref={canvas} width={W} height={H} />
      <span style={{ backgroundImage: noiseUrl() }} />
    </div>,
    document.body,
  )
}
