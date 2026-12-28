// Freeze frame (Option-F): 2 s of the frame at the playhead, as a still clip of its own, put in right
// after the playhead (the clip is split there). A normal clip: trim it, drag it out to hold it longer
// (up to 10 s). The blurs over that frame stay over the still.
import { useState, type RefObject } from 'react'
import { boxesHeld } from './carryBlurs'
import { reachCuts } from './masks'
import { rearrange, segsOf, splitClip, tilesOf, type ClipState } from './clipOps'
import { fillClipEdit, layout } from './sequence.js'
import type { Clip, ProjectEdit } from './types'
import { newId, type ZoomSettings } from './zoom'

const FREEZE_SECONDS = 2

export function useFreezeFrame(o: {
  live: RefObject<{ doc: { clips: ClipState[]; edit: ProjectEdit }; zoom: ZoomSettings }>
  pos: RefObject<{ i: number; r: number }>
  pause: () => void
  infoOf: (media: string) => { data: { video: { duration: number } } }
  loadClip: (c: Clip) => ClipState
  ensureMedia: (names: string[]) => Promise<boolean>
  projectTimeOf: (i: number, r: number) => number
  newStep: () => void
  setClips: (f: (cs: ClipState[]) => ClipState[], opts: { commit: boolean }) => void
  setProject: (f: (e: ProjectEdit) => ProjectEdit) => void
  land: (id: string) => void
  say: (msg: string) => void
}) {
  const { live } = o
  const [freezing, setFreezing] = useState(false)
  const freezeFrame = async () => {
    if (freezing) return
    o.pause()
    const { i, r } = o.pos.current
    const c = live.current.doc.clips[i]
    if (!c) return
    setFreezing(true)
    const res = (await fetch(`/api/recordings/${encodeURIComponent(c.media)}/freeze?t=${r.toFixed(3)}`, { method: 'POST' })
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null)) as { name?: string } | null
    const ok = !!res?.name && (await o.ensureMedia([res.name]))
    setFreezing(false)
    if (!ok) return o.say("Couldn't make a freeze frame here")
    const still = o.loadClip({
      id: newId(),
      media: res!.name!,
      edit: fillClipEdit({ trim: { start: 0, end: FREEZE_SECONDS }, zooms: [] }, o.infoOf(res!.name!).data.video.duration),
      fit: c.fit,
      cover: c.cover,
      ...(c.box ? { box: c.box } : {}),
      ...(c.color ? { color: c.color } : {}),
    })
    const { zoom, doc } = live.current
    let list = doc.clips
    const k = list.findIndex((x) => x.id === c.id)
    if (k < 0) return
    const T = o.projectTimeOf(k, r)
    list = splitClip(list, k, r, zoom) ?? list
    const tiles = tilesOf(list, layout(list))
    const segs = segsOf(tiles)
    segs.splice(tiles.filter((t) => (t.start + t.end) / 2 < T).length, 0, { clip: still, piece: 0, a: 0, b: FREEZE_SECONDS })
    const next = rearrange(segs, zoom)
    const at = layout(next).slots.find((s) => s.id === still.id)!.start
    const slots = layout(doc.clips).slots
    const was = doc.edit.boxes && reachCuts(doc.edit.boxes, slots) // as they are drawn: right from the cut
    o.newStep()
    o.setClips(() => next, { commit: true })
    if (was?.length) o.setProject((e) => ({ ...e, boxes: boxesHeld(was, e.boxes ?? [], T, at, FREEZE_SECONDS, slots[k]) }))
    o.land(still.id)
  }
  return { freezing, freezeFrame }
}
