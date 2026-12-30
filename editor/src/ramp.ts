// The timeline's ramps: a zoom going in and out, or music fading, drawn as a curve that eases up, holds and eases down.
// `up` and `down` are how wide the two slopes are, in the same units as `w`.
export function rampPath(w: number, h: number, up: number, down: number): string {
  const r = (v: number) => Math.round(v * 100) / 100
  const a = Math.min(Math.max(up, 0), w)
  const b = Math.min(Math.max(down, 0), w - a)
  return `M0 ${h}C${r(a / 2)} ${h} ${r(a / 2)} 0 ${r(a)} 0H${r(w - b)}C${r(w - b / 2)} 0 ${r(w - b / 2)} ${h} ${r(w)} ${h}Z`
}
