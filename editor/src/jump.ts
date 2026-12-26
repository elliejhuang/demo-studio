// Where playback jumps next: over the next cut, or from the end of a clip to the start of the one
// after. The preview has another video waiting there, so a cut is a swap, not a wait for a seek.
import type { EditState } from './edit'
import { keptRuns } from './sequence.js'
import type { Ghost } from './vlog'

export interface Jump {
  i: number // the clip it lands in
  r: number // and the recording time there
}
type Clip = { media: string; edit: Pick<EditState, 'trim' | 'cuts'> }

// Closer than this, the video playing just carries on (a split, not a cut): about a frame and a half.
export const CARRY = 0.05

// The first kept moment of a clip.
export function startOf(e: Clip['edit']) {
  let t = e.trim.start
  for (let i = 0; i < 20; i++) {
    const c = e.cuts.find((x) => x.start <= t + 1e-3 && x.end > t + 1e-3)
    if (!c) break
    t = c.end
  }
  return Math.min(t, e.trim.end)
}

// The last kept moment of a clip (a frame before its end).
function lastOf(e: EditState) {
  const runs = keptRuns(e)
  const rn = runs[runs.length - 1]
  return rn ? Math.max(rn.a, rn.b - 0.02) : e.trim.end
}
export const stillTime = (e: EditState, end: Ghost['end']) => (end === 'first' ? startOf(e) : lastOf(e))

export function nextJump(clips: Clip[], i: number, r: number): Jump | null {
  const c = clips[i]
  if (!c) return null
  let cut: { start: number; end: number } | null = null
  for (const k of c.edit.cuts) if (k.end > r + 1e-3 && (!cut || k.start < cut.start)) cut = k
  if (cut && cut.start < c.edit.trim.end && cut.end < c.edit.trim.end) return { i, r: cut.end }
  const n = clips[i + 1]
  if (!n) return null
  const at = startOf(n.edit)
  const end = cut ? Math.min(cut.start, c.edit.trim.end) : c.edit.trim.end
  if (n.media === c.media && Math.abs(at - end) < CARRY) return null
  return { i: i + 1, r: at }
}
