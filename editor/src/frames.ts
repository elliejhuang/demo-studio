import { savedFrame, saveFrame } from './frameCache'

// Frames for the timeline's filmstrips. Each is made once, at the height it's drawn in device
// pixels, from one reusable hidden <video> per recording, and kept (frameCache.ts). Requests are
// served newest first (what just scrolled into view), and ones nobody waits for any more are
// skipped, so a fast scroll or zoom never leaves a long queue behind it.

// ---- Where the frames go (pure) ---------------------------------------------------------------

export type FilmSlot = { k: number; x: number; t: number }

// The frames across a tile `widthPx` wide showing recording time a..b, each `frameW` wide (the
// frame's own shape at the tile's height). Only the ones in view (with half a view to spare
// either side) are listed; `leftPx` is the tile's left edge from the view's. Each shows the moment
// at its middle, rounded to a step that halves as you zoom in, so frames made at one zoom are
// used again at the next instead of being made afresh.
export function filmSlots(o: { a: number; b: number; widthPx: number; leftPx: number; viewPx: number; frameW: number }): FilmSlot[] {
  const { a, b, widthPx, leftPx, viewPx, frameW } = o
  if (!(frameW > 0) || !(widthPx > 0) || !(b > a)) return []
  const n = Math.ceil(widthPx / frameW - 1e-9)
  const margin = Math.max(0, viewPx) * 0.5
  const first = Math.max(0, Math.floor((-leftPx - margin) / frameW))
  const last = Math.min(n - 1, Math.floor((viewPx - leftPx + margin) / frameW))
  const q = frameStep(((b - a) / widthPx) * frameW)
  const out: FilmSlot[] = []
  for (let k = first; k <= last; k++) {
    const x = k * frameW
    const mid = (x + Math.min(widthPx, x + frameW)) / 2
    const t = a + (mid / widthPx) * (b - a)
    out.push({ k, x, t: Math.min(Math.max(Math.round(t / q) * q, a), b) })
  }
  return out
}

// The rounding step for frame times: a power of two no more than half a frame's stretch of
// time, and no finer than a 32nd of a second.
export function frameStep(perFrame: number): number {
  const half = Math.max(perFrame / 2, 1 / 32)
  return Math.pow(2, Math.floor(Math.log2(half)))
}

// The height to make a frame for a box `cssH` tall on this screen: device pixels, rounded up to
// a multiple of 8 so boxes of about the same height share frames.
export function frameHeight(cssH: number, dpr = typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1): number {
  return Math.max(8, Math.ceil((cssH * dpr) / 8) * 8)
}

// ---- Making them ------------------------------------------------------------------------------

type Job = { src: string; t: number; px: number; key: string; wait: Set<(url: string | null) => void> }

const made = new Map<string, string | null>()
const bySrc = new Map<string, { t: number; px: number; url: string }[]>()
const jobs = new Map<string, Job>()
let working = false

const keyOf = (src: string, t: number, px: number) => `${src}|${px}|${t.toFixed(4)}`

export function frameNow(src: string, t: number, px: number): string | null {
  return made.get(keyOf(src, t, px)) ?? null
}

// The closest frame already made for this recording (its height first, then any), to show while
// the right one is made.
export function nearestFrame(src: string, t: number, px: number): string | null {
  const list = bySrc.get(src)
  if (!list?.length) return null
  let best: { t: number; px: number; url: string } | null = null
  let score = Infinity
  for (const f of list) {
    const s = Math.abs(f.t - t) + (f.px === px ? 0 : 1000)
    if (s < score) {
      score = s
      best = f
    }
  }
  return best?.url ?? null
}

// Asks for a frame; `got` is called once it's made. Returns a function that stops waiting.
export function requestFrame(src: string, t: number, px: number, got: (url: string | null) => void): () => void {
  const key = keyOf(src, t, px)
  if (made.has(key)) {
    got(made.get(key) ?? null)
    return () => {}
  }
  let job = jobs.get(key)
  if (!job) {
    job = { src, t, px, key, wait: new Set() }
  } else jobs.delete(key) // asked again: to the front
  jobs.set(key, job)
  job.wait.add(got)
  void work()
  const j = job
  return () => {
    j.wait.delete(got)
  }
}

async function work() {
  if (working) return
  working = true
  try {
    for (;;) {
      // Newest first; drop the ones nobody is waiting for.
      let job: Job | undefined
      for (const j of [...jobs.values()].reverse()) {
        if (j.wait.size) {
          job = j
          break
        }
        jobs.delete(j.key)
      }
      if (!job) break
      jobs.delete(job.key)
      const url = await frameFor(job)
      made.set(job.key, url)
      if (url) {
        const list = bySrc.get(job.src) ?? []
        list.push({ t: job.t, px: job.px, url })
        bySrc.set(job.src, list)
      }
      hand(job, url)
    }
  } finally {
    working = false
  }
}

// The one kept from an earlier visit, or a new one.
async function frameFor({ src, t, px }: Job): Promise<string | null> {
  const kept = await savedFrame(src, t, px)
  const blob = kept ?? (await grab(src, t, px))
  if (blob && !kept) void saveFrame(src, t, px, blob)
  if (!blob) return null
  const url = URL.createObjectURL(blob)
  // Loaded and held on to before it's shown: swapped in cold, a tile went blank for a moment.
  const img = new Image()
  img.src = url
  await img.decode().catch(() => {})
  held.push(img)
  return url
}
const held: HTMLImageElement[] = []

// Finished frames go to the timeline a few at a time: each delivery redraws it, and one redraw
// for every single frame was most of the work of opening a long project.
const HAND_MS = 250
let ready: [Job, string | null][] = []
function hand(job: Job, url: string | null) {
  if (ready.push([job, url]) > 1) return
  setTimeout(() => {
    const now = ready
    ready = []
    for (const [j, u] of now) for (const w of j.wait) w(u)
  }, HAND_MS)
}

// One hidden video per recording (the last few), kept loaded so a frame is just a seek.
const decoders = new Map<string, Promise<HTMLVideoElement | null>>()
const MAX_DECODERS = 4

function decoderFor(src: string): Promise<HTMLVideoElement | null> {
  let d = decoders.get(src)
  if (d) {
    decoders.delete(src)
    decoders.set(src, d)
    return d
  }
  d = new Promise((resolve) => {
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    v.playsInline = true
    const timer = window.setTimeout(() => resolve(null), 10000)
    v.onloadeddata = () => {
      window.clearTimeout(timer)
      resolve(v)
    }
    v.onerror = () => {
      window.clearTimeout(timer)
      decoders.delete(src)
      resolve(null)
    }
    v.src = src
  })
  decoders.set(src, d)
  while (decoders.size > MAX_DECODERS) {
    const [old, p] = decoders.entries().next().value as [string, Promise<HTMLVideoElement | null>]
    decoders.delete(old)
    void p.then((v) => {
      if (!v) return
      v.removeAttribute('src')
      v.load()
    })
  }
  return d
}

const aspects = new Map<string, Promise<number | null>>()
export function aspectOf(src: string): Promise<number | null> {
  let p = aspects.get(src)
  if (!p) {
    p = decoderFor(src).then((v) => (v && v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : null))
    aspects.set(src, p)
  }
  return p
}

async function grab(src: string, t: number, px: number): Promise<Blob | null> {
  const v = await decoderFor(src)
  if (!v || !v.videoWidth) return null
  const at = Math.min(Math.max(t, 0), Math.max(0, v.duration - 0.05))
  const landed = await new Promise<boolean>((resolve) => {
    if (Math.abs(v.currentTime - at) < 1e-3 && !v.seeking && v.readyState >= 2) return resolve(true)
    const timer = window.setTimeout(() => {
      v.removeEventListener('seeked', ok)
      resolve(false)
    }, 6000)
    const ok = () => {
      window.clearTimeout(timer)
      resolve(true)
    }
    v.addEventListener('seeked', ok, { once: true })
    v.currentTime = at
  })
  if (!landed) return null
  const c = document.createElement('canvas')
  c.height = px
  c.width = Math.max(1, Math.round((px * v.videoWidth) / v.videoHeight))
  const g = c.getContext('2d')
  if (!g) return null
  g.imageSmoothingQuality = 'high'
  g.drawImage(v, 0, 0, c.width, c.height)
  return new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/jpeg', 0.85))
}
