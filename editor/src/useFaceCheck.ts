// Says when footage that has just been brought in may show a face with no blur on it (faces.ts).
import { useEffect, useRef, type RefObject } from 'react'
import type { ClipState } from './clipOps'
import { fmt } from './edit'
import { bareFace, freshIn, looksPerSecond, shownIn, type Face, type Shown } from './faces'
import { layout } from './sequence.js'
import type { ProjectEdit } from './types'

const SETTLE = 1500 // ms after the last change, so a drag is looked at once

export function useFaceCheck(o: {
  clips: ClipState[]
  live: RefObject<{ doc: { clips: ClipState[]; edit: ProjectEdit } }>
  infoOf: (media: string) => { data: { source: { kind: string }; video: { width: number; height: number } } }
  say: (msg: string, actions: { label: string; onPick: () => void }[]) => void
  show: (T: number) => void
  off?: boolean
}) {
  const known = useRef<Shown | null>(null)
  const now = useRef(o)
  now.current = o
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => void (gone.current = true)
  }, [])
  useEffect(() => {
    if (now.current.off) return
    if (!known.current) {
      known.current = shownIn(o.clips)
      return
    }
    const id = window.setTimeout(async () => {
      const { live, infoOf } = now.current
      const fresh = freshIn(live.current.doc.clips, known.current!)
      known.current = shownIn(live.current.doc.clips, known.current!)
      const at: number[] = []
      for (const f of fresh) {
        const blurs = () => (live.current.doc.edit.boxes ?? []).filter((m) => m.kind === 'blur')
        const { source, video } = infoOf(f.media).data
        if (source.kind === 'image' || !blurs().length) continue
        const spans = [...f.added, ...f.rest].map((s) => `${s.a.toFixed(3)}-${s.b.toFixed(3)}`).join(',')
        const faces = (await fetch(`/api/recordings/${encodeURIComponent(f.media)}/faces?fps=${looksPerSecond(f).toFixed(2)}&spans=${spans}`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)) as Face[] | null
        if (gone.current) return
        // As things are by now: the clip may have moved, or a blur gone on.
        const { clips } = live.current.doc
        const i = clips.findIndex((c) => c.id === f.id)
        const T = faces && i >= 0 ? bareFace(f, faces, clips[i], layout(clips).slots[i].start, blurs(), video.width / video.height) : null
        if (T !== null) at.push(T)
      }
      if (!at.length) return
      at.sort((x, y) => x - y)
      now.current.say(at.length > 1 ? `Faces may show without a blur in ${at.length} places, first at ${fmt(at[0])}` : `Someone’s face may show without a blur at ${fmt(at[0])}`, [{ label: 'Show', onPick: () => now.current.show(at[0]) }])
    }, SETTLE)
    // Once it's looking it finishes, whatever changes meanwhile.
    return () => window.clearTimeout(id)
  }, [o.clips])
}
