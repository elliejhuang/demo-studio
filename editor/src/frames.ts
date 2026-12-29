import { savedFrame, saveFrame } from './frameCache'
import { recordingOf, stripFrame, type Span } from './stripFrames'

// Frames for the timeline's filmstrips. The server makes most of them in bulk (stripFrames.ts); one it has no good match
// for (zoomed far in, say) is made here. Each is made once, at the height it's drawn in device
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
export function filmSlots(o: { a: number; b: number; widthPx: number; leftPx: number; viewPx: number; frameW: number; from?: number }): FilmSlot[] {
  const { a, b, widthPx, leftPx, viewPx, frameW, from = a } = o
  if (!(frameW > 0) || !(widthPx > 0) || !(b > a)) return []
  const x0 = ((from - a) / (b - a)) * widthPx // where the first picture begins: at the tile's edge, unless it's counted from elsewhere
  const n = Math.ceil((widthPx - x0) / frameW - 1e-9)
  const margin = Math.max(0, viewPx) * 0.5
  const first = Math.max(Math.floor(-x0 / frameW + 1e-9), Math.floor((-leftPx - margin - x0) / frameW))
  const last = Math.min(n - 1, Math.floor((viewPx - leftPx + margin - x0) / frameW))
  const q = frameStep(((b - a) / widthPx) * frameW)
  const out: FilmSlot[] = []
  for (let k = first; k <= last; k++) {
    const x = x0 + k * frameW
    const mid = (x + Math.min(widthPx, x + frameW)) / 2
    const t = a + (mid / widthPx) * (b - a)
    out.push({ k, x, t: Math.min(Math.max(Math.round(t / q) * q, Math.min(a, from), 0), b) })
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

type Job = { src: string; t: number; px: number; key: string; wait: Set<(url: string | null) => void>; make: boolean }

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
// It can be called before that too, with one close by to show meanwhile (only with `span`).
export function requestFrame(src: string, t: number, px: number, got: (url: string | null) => void, span?: Span): () => void {
  const key = keyOf(src, t, px)
  if (made.has(key)) {
    got(made.get(key) ?? null)
    return () => {}
  }
  let job = jobs.get(key)
  if (!job) {
    job = { src, t, px, key, wait: new Set(), make: false }
    void find(job, span)
  } else jobs.delete(key) // asked again: to the front
  jobs.set(key, job)
  job.wait.add(got)
  const j = job
  return () => {
    j.wait.delete(got)
  }
}

// One kept from an earlier visit, or the server's; failing both, it joins the line to be made.
async function find(job: Job, span?: Span) {
  // Both asked at once, and the first with a good one wins.
  const strips = span ? stripFrame(job.src, job.t, job.px, span).then(async (s) => (s && (await warm(s.url)), s)).catch(() => null) : Promise.resolve(null)
  const saved = savedFrame(job.src, job.t, job.px)
  const good = await new Promise<string | null>((resolve) => {
    let left = 2
    const none = () => void (--left || resolve(null))
    void strips.then((s) => {
      if (!s?.final) return none()
      left = 0
      resolve(s.url)
    })
    void saved.then((b) => (b && left ? void warm(URL.createObjectURL(b)).then(resolve) : none()))
  })
  if (good) return finish(job, good)
  const strip = await strips
  if (strip) hand(job, strip.url)
  job.make = true
  void work()
}

function finish(job: Job, url: string | null) {
  jobs.delete(job.key)
  made.set(job.key, url)
  if (url) {
    const list = bySrc.get(job.src) ?? []
    list.push({ t: job.t, px: job.px, url })
    bySrc.set(job.src, list)
  }
  hand(job, url)
}

// Loaded and held on to before it's shown: swapped in cold, a tile went blank for a moment.
const held = new Map<string, HTMLImageElement>()
async function warm(url: string): Promise<string> {
  if (held.has(url)) return url
  const img = new Image()
  img.src = url
  held.set(url, img)
  await img.decode().catch(() => {})
  return url
}

// While the video plays it gets the Mac's video decoder: new pictures are made one at a time with a
// rest between (ones kept from before still come at once).
let easy = false
export const framesWhilePlaying = (on: boolean) => void (easy = on)
const EASY_MS = 400

async function work() {
  if (working) return
  working = true
  try {
    for (;;) {
      // Newest first; drop the ones nobody is waiting for.
      let job: Job | undefined
      for (const j of [...jobs.values()].reverse()) {
        if (!j.make) continue
        if (j.wait.size) {
          job = j
          break
        }
        jobs.delete(j.key)
      }
      if (!job) break
      jobs.delete(job.key)
      finish(job, await frameFor(job))
    }
  } finally {
    working = false
  }
}

async function frameFor({ src, t, px }: Job): Promise<string | null> {
  if (easy) await new Promise((r) => setTimeout(r, EASY_MS))
  const blob = await grab(src, t, px)
  if (blob) void saveFrame(src, t, px, blob)
  return blob ? warm(URL.createObjectURL(blob)) : null
}

// Finished frames go to the timeline a few at a time: each delivery redraws it, and one redraw
// for every single frame was most of the work of opening a long project. The first ones don't wait.
const HAND_MS = 150
let handed = -Infinity
let ready: [Job, string | null][] = []
function hand(job: Job, url: string | null) {
  if (ready.push([job, url]) > 1) return
  setTimeout(() => {
    handed = performance.now()
    const now = ready
    ready = []
    for (const [j, u] of now) for (const w of j.wait) w(u)
  }, Math.max(16, handed + HAND_MS - performance.now()))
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
    // The recording's own notes say its size; opening the video for it is the slow way.
    const name = recordingOf(src)
    const noted = name
      ? fetch(`/recordings/${name}/events.json`)
          .then((r) => (r.ok ? r.json() : null))
          .then((e) => (e?.video?.width > 0 && e.video.height > 0 ? e.video.width / e.video.height : null))
          .catch(() => null)
      : Promise.resolve(null)
    p = noted.then((a: number | null) => a ?? decoderFor(src).then((v) => (v && v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : null)))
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
