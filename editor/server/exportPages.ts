// The Chromes an export draws with. One headless Chrome drawing a very long video has died part way (twice at the same frame, some 35,000
// in; why was not found, and the frame draws fine by itself), so each worker gets a fresh one after CHROME_PICTURES. One that dies
// or stops answering is replaced and the frame drawn again, once. A frame comes out the same whichever page draws it (see SAME_ON_ANY_PAGE in vite.config.ts), so the video doesn't change.
import { execFile } from 'node:child_process'

export const CHROME_PICTURES = 2000 // pictures, not frames: a frame with motion blur can take 8
export const STALL_SECONDS = 120

// Runs one piece of work and gives up when `beat` hasn't been called for a while: a hung Chrome never answers, and nothing
// would fail. Counts its own ticks, so time the Mac spent asleep doesn't count.
export async function withStallCheck<T>(work: (beat: () => void) => Promise<T>, cancelled: () => boolean, seconds = STALL_SECONDS): Promise<T> {
  let quiet = 0
  let over = false
  const beat = () => {
    if (over) throw new Error('This try was given up on.') // a Chrome that woke up late
    quiet = 0
  }
  let timer: ReturnType<typeof setInterval> | undefined
  const stalled = new Promise<never>((_, reject) => {
    timer = setInterval(() => {
      quiet++
      if (quiet > 3 && cancelled()) reject(new Error('cancelled')) // Cancel works on a hung Chrome too
      if (quiet >= seconds) reject(new Error(`Chrome stopped answering for ${seconds} seconds.`))
    }, 1000)
  })
  try {
    return await Promise.race([work(beat), stalled])
  } finally {
    over = true
    clearInterval(timer)
  }
}

type Closable = { close(): Promise<unknown> }

// A Chrome that hangs doesn't close either (Playwright kills it after 30 seconds); the export goes on without waiting for that.
const closeSoon = (browser: Closable) => {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([browser.close().catch(() => {}), new Promise<void>((r) => (timer = setTimeout(r, 10_000)))]).finally(() => clearTimeout(timer))
}

export interface PagesJob<B extends Closable, P> {
  launch: () => Promise<B>
  load: (browser: B) => Promise<P> // the project's page, ready to draw
  cancelled: () => boolean
  pictures?: number // how many a Chrome draws before it's replaced
  stall?: number // seconds
  warn?: (message: string) => void
}

// `use(w, work)` runs work on worker w's page, opening or replacing its Chrome as needed. `work` calls `drew` after each picture,
// and must keep its results to itself until it returns: it can run twice.
export function exportPages<B extends Closable, P>({ launch, load, cancelled, pictures = CHROME_PICTURES, stall = STALL_SECONDS, warn = () => {} }: PagesJob<B, P>) {
  const slots: { browser?: B; page?: P; drawn: number; retried: boolean }[] = []
  let over = false
  const drop = async (s: (typeof slots)[number]) => {
    const { browser } = s
    s.browser = s.page = undefined
    s.drawn = 0
    if (browser) await closeSoon(browser)
  }
  const use = async <T>(w: number, work: (page: P, drew: () => void) => Promise<T>): Promise<T> => {
    const s = (slots[w] ??= { drawn: 0, retried: false })
    if (s.drawn >= pictures) {
      await drop(s)
      s.retried = false
    }
    for (;;) {
      try {
        return await withStallCheck(async (beat) => {
          if (!s.page) {
            const browser = await launch()
            try {
              if (over) throw new Error('The export has ended.')
              beat()
            } catch (e) {
              void closeSoon(browser) // it came too late for anyone to use
              throw e
            }
            s.browser = browser
            const page = await load(browser)
            beat()
            s.page = page
          }
          return await work(s.page, () => {
            beat()
            s.drawn++
          })
        }, cancelled, stall)
      } catch (e) {
        if (over || cancelled()) throw e
        const why = (e instanceof Error ? e.message : String(e)).split('\n')[0]
        if (s.retried) throw new Error(`Chrome failed twice while drawing the video, so the export stopped. ${why}`)
        s.retried = true // until this worker's next planned change of Chrome
        warn(`a Chrome failed and is being replaced: ${why}`)
        await drop(s)
      }
    }
  }
  const close = async () => {
    over = true
    await Promise.all(slots.map((s) => s && drop(s)))
  }
  return { use, close }
}

// Every page loads the project itself, and it may be edited while the export runs. This script, run before the page's own, keeps the
// data the first page fetched in window.__kept; given that, a later page gets the same answers. (Done in the page because
// Playwright's own request interception turns off Chrome's cache and slows video loading.)
export type Kept = Record<string, { status: number; type: string; body: string }>
export const keepData = (kept: Kept | null) => `(() => {
  const kept = ${JSON.stringify(kept)}, seen = (window.__kept = {}), real = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input)
    if ((init?.method ?? (input instanceof Request ? input.method : 'GET')) !== 'GET') return real(input, init)
    const k = kept?.[url]
    if (k) return new Response(k.body, { status: k.status, headers: { 'Content-Type': k.type } })
    const r = await real(input, init), type = r.headers.get('content-type') ?? ''
    if (type.includes('json')) seen[url] = { status: r.status, type, body: await r.clone().text() }
    return r
  }
})()`

// The page's picture once two in a row are the same. On a busy Mac, Chrome can show a video it just loaded a moment later than it
// says, and the first capture had the video's opening picture instead of the one asked for.
export async function steady(shoot: () => Promise<Buffer>, most = 6): Promise<Buffer> {
  let last = await shoot()
  for (let k = 1; k < most; k++) {
    const next = await shoot()
    if (next.equals(last)) break
    last = next
  }
  return last
}

// Checks that a finished file has every frame it should.
export const mustHave = (file: string, frames: number) =>
  new Promise<void>((resolve, reject) =>
    execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=nb_frames', '-of', 'csv=p=0', file], (e, out) => {
      const got = parseInt(out, 10) || 0
      if (e || got !== frames) reject(new Error(`The video came out ${got} frames long instead of ${frames}.`))
      else resolve()
    }),
  )
