// Speed up quiet parts: the stretches of a clip where nothing much happens (waiting for a page,
// typing, reading) become 4× speed sections. A stretch is quiet when, for over 2 seconds, the
// cursor barely moves, nothing is clicked or scrolled, the picture changes little, there's no
// scene change, and nobody is talking. Talking always wins, so narration is never sped up.

export interface QuietPointer {
  t: number
  type: string // move | down | up | scroll
  x?: number
  y?: number
}
export interface Motion {
  step: number // seconds between samples
  diffs: number[] // diffs[k]: mean change (0 to 255) from sample k-1 to sample k, at time k·step
}
export interface Span {
  start: number
  end: number
}

export const QUIET = {
  min: 2, // a quiet stretch is longer than this (seconds)
  step: 0.1, // looked at every this often
  cursor: 0.012, // the cursor moving more than this (of the picture's width) in half a second is activity
  motion: 1.2, // a mean change bigger than this (0 to 255, on a 64×36 copy) is activity; typing is ~0.1
  scene: 0.2, // a scene change this big is activity
  near: { click: 0.4, scroll: 0.3, scene: 0.5, motion: 0.2, talk: 0.3 }, // activity spreads this far either side
  pad: 0.15, // kept at normal speed at each end of a quiet stretch
  rate: 4,
}

export interface QuietInput {
  from: number // the clip's kept stretch, recording time
  to: number
  pointer: QuietPointer[]
  motion?: Motion | null
  scenes?: { t: number; score: number }[] | null
  // The quiet stretches in the voice band (the silences route); null when the clip has no sound.
  silences: Span[] | null
  // Stretches already cut or sped (left alone).
  taken?: Span[]
}

// Where the cursor is at time t (between the moves either side).
function cursorAt(moves: QuietPointer[], t: number) {
  if (!moves.length) return null
  if (t <= moves[0].t) return moves[0]
  let lo = 0
  let hi = moves.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (moves[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  const a = moves[lo]
  const b = moves[Math.min(lo + 1, moves.length - 1)]
  if (a === b || b.t === a.t) return a
  const k = (t - a.t) / (b.t - a.t)
  return { t, x: a.x! + (b.x! - a.x!) * k, y: a.y! + (b.y! - a.y!) * k }
}

// The quiet stretches of one clip, already narrowed by QUIET.pad, in recording time.
export function quietParts(q: QuietInput, o = QUIET): Span[] {
  const { from, to } = q
  if (!(to - from > o.min)) return []
  const n = Math.floor((to - from) / o.step) + 1
  const busy = new Uint8Array(n)
  const mark = (a: number, b: number) => {
    const i0 = Math.max(0, Math.ceil((a - from) / o.step - 1e-9))
    const i1 = Math.min(n - 1, Math.floor((b - from) / o.step + 1e-9))
    for (let i = i0; i <= i1; i++) busy[i] = 1
  }
  for (const s of q.taken ?? []) mark(s.start, s.end)
  // Clicks and scrolls.
  for (const e of q.pointer) {
    if (e.type === 'down' || e.type === 'up') mark(e.t - o.near.click, e.t + o.near.click)
    else if (e.type === 'scroll') mark(e.t - o.near.scroll, e.t + o.near.scroll)
  }
  // The cursor moving: how far it goes in the half second around each moment.
  const moves = q.pointer.filter((e) => (e.type === 'move' || e.type === 'down' || e.type === 'up') && typeof e.x === 'number' && typeof e.y === 'number')
  if (moves.length) {
    for (let i = 0; i < n; i++) {
      const t = from + i * o.step
      const a = cursorAt(moves, t - 0.25)
      const b = cursorAt(moves, t + 0.25)
      if (a && b && Math.hypot(b.x! - a.x!, b.y! - a.y!) > o.cursor) busy[i] = 1
    }
  }
  // The picture changing.
  if (q.motion && q.motion.step > 0) {
    q.motion.diffs.forEach((d, k) => {
      if (d > o.motion) mark(k * q.motion!.step - q.motion!.step - o.near.motion, k * q.motion!.step + o.near.motion)
    })
  }
  for (const s of q.scenes ?? []) if (s.score >= o.scene) mark(s.t - o.near.scene, s.t + o.near.scene)
  // Talking: everything that isn't a quiet stretch in the voice band.
  if (q.silences) {
    let at = from - 1
    for (const s of [...q.silences].sort((x, y) => x.start - y.start)) {
      if (s.start > at) mark(at - o.near.talk, s.start + o.near.talk)
      at = Math.max(at, s.end)
    }
    if (at < to) mark(at - o.near.talk, to + 1)
  }
  // Runs of quiet longer than the minimum.
  const out: Span[] = []
  let i = 0
  while (i < n) {
    if (busy[i]) {
      i++
      continue
    }
    let j = i
    while (j + 1 < n && !busy[j + 1]) j++
    const a = from + i * o.step
    const b = Math.min(to, from + j * o.step)
    if (b - a > o.min) out.push({ start: Math.round((a + o.pad) * 1000) / 1000, end: Math.round((b - o.pad) * 1000) / 1000 })
    i = j + 1
  }
  return out
}

// Seconds a set of stretches saves at `rate`.
export const savedBy = (spans: Span[], rate = QUIET.rate) => spans.reduce((s, x) => s + (x.end - x.start) * (1 - 1 / rate), 0)
