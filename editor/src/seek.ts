// Seeks a paused video without piling seeks up (skimming fast, or far zoomed out): while one is
// still landing only the newest time is kept, and it goes once that one lands. A time set
// directly in between (play, a click) wins and the kept one is dropped.
export const nextSeek = new WeakMap<HTMLVideoElement, { asked: number; next: number }>()
export function seekLatest(el: HTMLVideoElement, t: number) {
  const q = nextSeek.get(el)
  if (el.seeking && q) {
    q.next = t
    return
  }
  if (el.seeking) {
    const asked = el.currentTime
    nextSeek.set(el, { asked, next: t })
    el.addEventListener(
      'seeked',
      () => {
        const w = nextSeek.get(el)
        nextSeek.delete(el)
        if (w && Math.abs(el.currentTime - w.asked) < 1e-3 && Math.abs(el.currentTime - w.next) > 1e-3) seekLatest(el, w.next)
      },
      { once: true },
    )
    return
  }
  el.currentTime = t
}
