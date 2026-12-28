// Which frames of the finished video are the recording exactly as it is, filling the frame with nothing on it. The export takes those
// straight from the recording's file (server/plainFootage.ts) instead of drawing them. When in doubt a frame is not plain: it is then drawn.
import { cursorState, PLAIN_CURSOR } from './cursor'
import type { ClipState } from './clipOps'
import type { LookSettings } from './look'
import { reachCuts } from './masks'
import type { Layout } from './sequence.js'
import type { Layer, ProjectEdit } from './types'
import type { PlainRun } from './plainRun'
import { blackAt, ghostAt, pictureFilter, transitionWindows, type Fades } from './vlog'

export interface PlainInput {
  frames: { c: number; t: number }[]
  fps: number
  doc: { clips: ClipState[]; layers: Layer[]; edit: ProjectEdit; fades?: Fades }
  look: LookSettings
  lay: Layout
  screenW: number // the recording area's share of the frame's width
  rate: (clip: number, t: number) => number
  scale: (clip: number, t: number) => number // the camera's
  full: (clip: number) => boolean // the recording has the frame's shape and nothing round it
  marks: (clip: number) => { clicks: number[]; pointer: Parameters<typeof cursorState>[0]; keys: boolean; still: boolean }
}

const RIPPLE = 0.7 // a click's ring, with a little to spare

export function plainRuns(p: PlainInput): PlainRun[] {
  const { doc, look, lay, fps } = p
  if (p.screenW < 0.99999 || look.radius > 0 || look.grain) return []
  const wins = transitionWindows(doc.clips, lay)
  // Text, boxes and footage laid over the video, with a frame to spare on each side, so one that starts between two frames is never missed.
  const pad = 1.5 / fps
  const covered = [...doc.edit.overlays, ...reachCuts(doc.edit.boxes ?? [], lay.slots), ...doc.layers].map((o) => [o.start - pad, o.end + pad])
  const clips = doc.clips.map((c, i) => {
    const ok = p.full(i) && !c.box && !c.device && !c.cover.enabled && !pictureFilter(c.color, look.grade, look.gradeStrength)
    return ok ? p.marks(i) : null
  })
  const plain = (k: number) => {
    const { c, t } = p.frames[k]
    const T = k / fps
    const m = clips[c]
    if (!m || m.still || m.keys) return false
    if (covered.some(([a, b]) => T >= a && T <= b)) return false
    for (const at of [T - pad, T, T + pad]) if (blackAt(at, wins, doc.fades, lay.total) > 0 || ghostAt(at, wins)) return false
    if (m.clicks.some((q) => t >= q - 0.05 && t < q + RIPPLE)) return false
    if (p.scale(c, t) !== 1) return false
    return !(m.pointer.length && cursorState(m.pointer, m.clicks, t, look.cursor ?? PLAIN_CURSOR))
  }
  const out: PlainRun[] = []
  for (let k = 0; k < p.frames.length; k++) {
    if (!plain(k)) continue
    const { c, t } = p.frames[k]
    const rate = p.rate(c, t)
    const media = doc.clips[c].media
    const last = out[out.length - 1]
    // The same stretch goes on while the recording does: a cut, a new clip or a new speed starts another.
    if (last && last.to === k && last.media === media && last.rate === rate && Math.abs(last.t + ((k - last.from) / fps) * rate - t) < 1e-4) last.to = k + 1
    else out.push({ from: k, to: k + 1, media, t, rate })
  }
  return out
}
