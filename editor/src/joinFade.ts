// Soft joins: each kept piece of a clip's sound fades in and out over this, so a cut that lands
// on a sound doesn't click. Short enough not to be heard as a fade. Shared by the audio plan
// (src/audio.ts) and the exporter (vite.config.ts), so it imports nothing.
export const JOIN_FADE = 0.01

// The ffmpeg filters that soften one kept piece of sound `len` seconds long (after its speed):
// a fade in at its start and out at its end, each at most half the piece.
export function joinFadeFilters(len: number, fade: number | undefined): string[] {
  if (!(fade && fade > 0) || !(len > 0)) return []
  const d = Math.min(fade, len / 2)
  if (d < 0.001) return []
  return [`afade=t=in:st=0:d=${d.toFixed(4)}`, `afade=t=out:st=${Math.max(0, len - d).toFixed(4)}:d=${d.toFixed(4)}`]
}
