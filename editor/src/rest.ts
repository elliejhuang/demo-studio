// The preview draws on every screen refresh. While it plays that's the point; paused, with nothing
// changed, it was the same picture again and again, which kept the Mac busy for nothing. Rest says
// when a frame is worth drawing: something changed, something is still loading, or a second passed
// (a safety net for changes nobody reports, like a font arriving).
const SETTLE_MS = 800
const BEAT_MS = 1000

export class Rest {
  private key: unknown[] = []
  private until = 0
  private last = -Infinity

  // `key` is everything the picture depends on, compared by identity.
  due(now: number, busy: boolean, ...key: unknown[]): boolean {
    if (busy || key.length !== this.key.length || key.some((k, n) => !Object.is(k, this.key[n]))) {
      this.key = key
      this.until = now + SETTLE_MS
    }
    if (now >= this.until && now - this.last < BEAT_MS) return false
    this.last = now
    return true
  }
}

type VideoState = Pick<HTMLVideoElement, 'seeking' | 'currentSrc' | 'readyState' | 'error'>
// Whether any of these videos still has a picture on the way.
export const loading = (els: Iterable<VideoState | null | undefined>) => {
  for (const v of els) if (v && !v.error && (v.seeking || (!!v.currentSrc && v.readyState < 2))) return true
  return false
}
