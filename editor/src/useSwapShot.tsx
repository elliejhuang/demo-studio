// Swap shot, for one selected clip: a board of other moments of its recording (SwapBoard.tsx, swap.ts).
import { useState, type RefObject } from 'react'
import type { ClipState } from './clipOps'
import { layout } from './sequence.js'
import { SwapBoard } from './SwapBoard'
import { trySwap, type Try } from './swap'
import type { ProjectEdit } from './types'

export function useSwapShot<D extends { clips: ClipState[]; edit: ProjectEdit }>(o: {
  live: RefObject<{ doc: D }>
  can: (c: ClipState) => boolean
  video: (media: string) => { src: string; duration: number }
  begin: () => void
  put: (doc: D, at: number) => void
  say: (msg: string) => void
}) {
  const [open, setOpen] = useState<Try<D> | null>(null)
  // A new shot loses the old one's blurs: said once, when the choice is made.
  const close = () => {
    const gone = open?.lost ?? 0
    setOpen(null)
    if (gone > 0) o.say(gone === 1 ? 'The old shot’s gone, and its blur with it. Check the new one for faces' : `The old shot’s gone, and its ${gone} blurs with it. Check the new one for faces`)
  }
  // For the one clip picked, or the one at the playhead when none is, like Detach audio.
  const items = (ids: string[]) => {
    const c = ids.length === 1 ? o.live.current.doc.clips.find((x) => x.id === ids[0]) : undefined
    return c && o.can(c) ? [{ label: 'Swap shot', onPick: () => (o.begin(), setOpen({ id: c.id, from: o.live.current.doc, last: o.live.current.doc, lost: 0 })) }] : []
  }
  const pick = (start: number) => {
    if (!open) return
    o.begin()
    const next = trySwap(open, o.live.current.doc, start)
    const n = next.last
    setOpen(next)
    o.put(n, (layout(n.clips).slots.find((x) => x.id === open.id)?.start ?? 0) + 0.02)
  }
  const { clips } = o.live.current.doc
  const clip = open && clips.find((c) => c.id === open.id)
  const board = clip && <SwapBoard clip={clip} clips={clips} {...o.video(clip.media)} anchor={() => document.querySelector<HTMLElement>(`.ptl-clip[data-key="${CSS.escape(clip.id)}"], .ptl-clip[data-key^="${CSS.escape(clip.id)}#"]`) ?? undefined} onPick={pick} onClose={close} />
  return { items, board, close }
}
