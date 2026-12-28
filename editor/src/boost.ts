// Volumes over 100% in the preview. A video or audio element stops at its recorded loudness, so one set
// louder plays through a Web Audio gain, from the first time it needs to. The export has no such limit.
export const LOUDEST = 8 // times as recorded
let ctx: AudioContext | null = null
const gains = new WeakMap<HTMLMediaElement, GainNode>()

export function setLevel(el: HTMLMediaElement, volume: number) {
  const v = Math.min(LOUDEST, Math.max(0, volume))
  let g = gains.get(el)
  // Web Audio is silent until the page has been clicked or a key pressed, so it waits for that.
  if (!g && v > 1 && navigator.userActivation?.hasBeenActive) {
    ctx ??= new AudioContext()
    g = ctx.createGain()
    ctx.createMediaElementSource(el).connect(g)
    g.connect(ctx.destination)
    gains.set(el, g)
  }
  if (g) {
    if (ctx?.state === 'suspended') void ctx.resume()
    const over = Math.max(1, v)
    if (Math.abs(g.gain.value - over) > 1e-4) g.gain.value = over
  }
  const own = Math.min(1, v)
  if (el.volume !== own) el.volume = own
}
