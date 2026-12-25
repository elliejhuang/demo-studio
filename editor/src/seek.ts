// Moving a <video> to a moment: the editor's seeks (the newest wins) and the export's (waited for, exactly on the frame).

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

// The export seeks this much past a frame's time: exactly on it, rounding often left the frame before on screen.
export const SEEK_SLACK = 5e-4

// Resolves once a video has a picture.
export const loaded = (el: HTMLVideoElement) =>
  new Promise<void>((resolve) => {
    if (el.readyState >= 2) return resolve()
    const done = () => el.readyState >= 2 && resolve()
    el.addEventListener('loadeddata', done)
    el.addEventListener('canplay', done)
  })

// Resolves once the picture of moment t is there. A seek still landing is waited for too.
export async function seekTo(el: HTMLVideoElement, t: number) {
  const there = () => Math.abs(el.currentTime - t) <= 1e-4
  if (!el.seeking && there()) return
  await new Promise<void>((resolve) => {
    el.addEventListener('seeked', () => resolve(), { once: true })
    if (!there()) el.currentTime = t
  })
}
