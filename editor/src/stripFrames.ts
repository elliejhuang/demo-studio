// The small pictures the server makes in bulk, one for each keyframe (server/strips.ts), and which of them can stand for a moment.
export const STRIP_SECONDS = 120 // one request's stretch of the recording
export const STRIP_H = 216 // their height

export interface Span {
  a: number // the tile's stretch of recording: a picture from outside it could be another shot
  b: number
  step: number // how finely the timeline tells moments apart at this zoom
}

// The picture nearest to t inside the tile, and whether it's as good as the exact one (`final`) or
// only something to show until that is made.
export function pickStrip(times: number[], t: number, px: number, span: Span): { at: number; final: boolean } | null {
  let best: number | null = null
  for (const at of times) if (at >= span.a - 0.02 && at < span.b && (best === null || Math.abs(at - t) < Math.abs(best - t))) best = at
  if (best === null) return null
  return { at: best, final: span.step >= 0.5 && Math.abs(best - t) <= Math.max(span.step, 0.5) && px <= STRIP_H }
}

interface Stretch {
  v: string
  at: number[]
}
const chunks = new Map<string, Promise<Stretch | null>>()
// Two stretches asked for at a time, the newest first. Chrome keeps six connections to a server, and one waits here
// while its pictures are made: more of these would hold up the video itself.
const AT_ONCE = 2
const line: (() => Promise<void>)[] = []
let asking = 0
function ask(url: string): Promise<Stretch | null> {
  return new Promise((resolve) => {
    line.push(() => fetch(url).then((r) => (r.ok ? (r.json() as Promise<Stretch>) : null)).catch(() => null).then(resolve))
    pump()
  })
}
function pump() {
  while (asking < AT_ONCE && line.length) {
    asking++
    void line.pop()!().finally(() => {
      asking--
      pump()
    })
  }
}
export const recordingOf = (src: string) => src.match(/^\/recordings\/([^/]+)\//)?.[1] ?? null

export async function stripFrame(src: string, t: number, px: number, span: Span): Promise<{ url: string; final: boolean } | null> {
  const name = recordingOf(src)
  if (!name) return null
  const k = Math.max(0, Math.floor(t / STRIP_SECONDS))
  const base = `/api/recordings/${name}/strip/${k}`
  let p = chunks.get(base)
  if (!p) {
    p = ask(base)
    chunks.set(base, p)
  }
  const got = await p
  if (!got) return null
  const hit = pickStrip(got.at.map((ms) => k * STRIP_SECONDS + ms / 1000), t, px, span)
  return hit && { url: `${base}/${Math.round((hit.at - k * STRIP_SECONDS) * 1000)}.jpg?v=${got.v}`, final: hit.final }
}
