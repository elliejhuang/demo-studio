// Timeline pictures kept in the browser between visits. Making one means jumping around in the
// recording (gigabytes, for a long vlog), so a project's pictures are made once and read back the
// next time it's opened. The recording's size and date are in the key: a replaced file gets new ones.
const STORE = 'demo-studio-frames-1'
const MOST = 6000
const TRIM_TO = 4500

const store = () => (typeof caches === 'undefined' ? Promise.resolve(null) : caches.open(STORE).catch(() => null))
const stamps = new Map<string, Promise<string | null>>()

// Which version of the file this is, or null when that can't be told (then nothing is kept).
function stampOf(src: string): Promise<string | null> {
  let p = stamps.get(src)
  if (!p) {
    p = fetch(src, { method: 'HEAD', cache: 'no-store' })
      .then((r) => stampFrom(r.ok, r.headers.get('Content-Length'), r.headers.get('X-File-Date')))
      .catch(() => null)
    stamps.set(src, p)
  }
  return p
}
export const stampFrom = (ok: boolean, size: string | null, date: string | null) => (ok && size && date ? `${size}-${date}` : null)
export const cacheKey = (src: string, stamp: string, t: number, px: number) => `/__frames/${encodeURIComponent(`${src}|${stamp}|${px}|${t.toFixed(4)}`)}`

export async function savedFrame(src: string, t: number, px: number): Promise<Blob | null> {
  try {
    const [s, stamp] = await Promise.all([store(), stampOf(src)])
    const hit = s && stamp ? await s.match(cacheKey(src, stamp, t, px)) : undefined
    return hit ? await hit.blob() : null
  } catch {
    return null
  }
}

let sinceTrim = 0
export async function saveFrame(src: string, t: number, px: number, blob: Blob): Promise<void> {
  try {
    const [s, stamp] = await Promise.all([store(), stampOf(src)])
    if (!s || !stamp) return
    await s.put(cacheKey(src, stamp, t, px), new Response(blob))
    if (sinceTrim++ % 500 === 0) {
      const keys = await s.keys() // oldest first
      if (keys.length > MOST) await Promise.all(keys.slice(0, keys.length - TRIM_TO).map((k) => s.delete(k)))
    }
  } catch {
    /* a full or blocked store only means it's made again next time */
  }
}
