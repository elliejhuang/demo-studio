import { boxAt, type MaskBox, type MaskKey } from './masks'

// Blurs and spotlights live in project time, over whichever clip is playing there. So a clip that's
// copied, or a frame that's held, has to bring them along, or what they hide shows in the copy.

const r6 = (v: number) => Math.round(v * 1e6) / 1e6
const MIN = 0.05 // seconds: less than this over a clip is the end of its neighbour's blur

// The boxes over start..end, cut to it, in time from its start.
export function boxesOver(boxes: MaskBox[] | undefined, start: number, end: number): MaskBox[] {
  return (boxes ?? []).flatMap((m) => {
    const a = Math.max(m.start, start)
    const b = Math.min(m.end, end)
    if (b - a < Math.min(MIN, (m.end - m.start) / 2)) return []
    const out: MaskBox = { ...m, start: r6(a - start), end: r6(b - start) }
    if (!m.keys?.length) return [out]
    const key = (t: number): MaskKey => ({ t: r6(t - start), ...boxAt(m, t) })
    const keys = [
      ...(m.keys.some((k) => k.t < a) ? [key(a)] : []),
      ...m.keys.filter((k) => k.t >= a && k.t <= b && !(k.t === b && m.keys!.some((q) => q.t > b))).map((k) => ({ ...k, t: r6(k.t - start) })),
      ...(m.keys.some((k) => k.t > b) ? [key(b)] : []),
    ]
    const { x, y, w, h } = keys[0]
    return [{ ...out, x, y, w, h, keys }]
  })
}

// Boxes from boxesOver, put over a clip that starts at `at`.
export const boxesFrom = (boxes: MaskBox[], at: number, newId: () => string): MaskBox[] =>
  boxes.map((m) => ({ ...m, id: newId(), start: r6(m.start + at), end: r6(m.end + at), ...(m.keys ? { keys: m.keys.map((k) => ({ ...k, t: r6(k.t + at) })) } : {}) }))

// The frame at T held for `len` seconds, as a still put in at `at`: each box over that frame stays
// over the still, where it was, and carries on after it. `was` is the boxes before the still went in,
// `now` after (each followed its footage, so the ones over the still are in two parts). `clip` is where
// the held clip plays: at its first or last frame, a box that only covers the clip beside it isn't held.
export function boxesHeld(was: MaskBox[] | undefined, now: MaskBox[], T: number, at: number, len: number, clip = { start: -Infinity, end: Infinity }): MaskBox[] {
  const held = (was ?? []).filter((m) => T >= m.start - 1e-3 && T < m.end + 1e-3 && m.end > clip.start + 1e-3 && m.start < clip.end - 1e-3)
  if (!held.length) return now
  const ids = new Set((was ?? []).map((m) => m.id))
  const part = (id: string) => held.some((m) => m.id === id || (!ids.has(id) && id.startsWith(`${m.id}-`)))
  const grown = held.map((m): MaskBox => {
    const out: MaskBox = { ...m, start: Math.min(m.start, at), end: r6(Math.max(m.end, at) + len) }
    if (!m.keys?.length) return out
    const there = boxAt(m, T)
    const keys = [
      ...m.keys.filter((k) => k.t < at - 1e-3),
      { t: r6(at), ...there },
      { t: r6(at + len), ...there },
      ...m.keys.filter((k) => k.t > at + 1e-3).map((k) => ({ ...k, t: r6(k.t + len) })),
    ]
    const { x, y, w, h } = keys[0]
    return { ...out, x, y, w, h, keys }
  })
  return [...now.filter((m) => !part(m.id)), ...grown]
}
