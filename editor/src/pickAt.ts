// E picks what is at the playhead, and E again the next thing there (⇧E the one before), so everything on the
// timeline can be changed, moved or deleted without a mouse. The order is the timeline's own, top to bottom.
import { useEffect, useRef, type RefObject } from 'react'
import { tilesOf, type ClipState } from './clipOps'
import { shortcutLetter, typingIn } from './keys'
import type { Layout } from './sequence'
import type { Sel } from './Timeline'
import type { Layer, Marker, ProjectEdit } from './types'
import { zoomSpan, type ZoomSettings } from './zoom'

export interface Thing {
  sel: Sel
  name: string // what a person calls it, for the message
}

const POINT = 0.25 // a sound or marker is a moment, not a stretch: this near the playhead counts

const short = (s: string) => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > 24 ? `${one.slice(0, 23).trimEnd()}…` : one
}

// `T` is the playhead in project time; `i` and `r` the clip it is in and the moment of that clip's recording.
export function thingsAt(o: { clips: ClipState[]; edit: ProjectEdit; layers: Layer[]; markers: Marker[]; lay: Layout; zoom: ZoomSettings; i: number; r: number; T: number }): Thing[] {
  const { T, r } = o
  const over = (x: { start: number; end: number }) => T >= x.start - 1e-3 && T <= x.end + 1e-3
  const near = (t: number) => Math.abs(t - T) <= POINT
  const c = o.clips[o.i]
  const out: Thing[] = []
  const tiles = tilesOf(o.clips, o.lay).filter((t) => t.index === o.i)
  // At a cut the playhead belongs to the piece it is about to play.
  const tile = tiles.filter((t) => t.start <= T + 1e-3).at(-1) ?? tiles[0]
  if (tile) out.push({ sel: { kind: 'clip', id: tile.key }, name: 'Clip' })
  for (const l of o.layers) if (over(l)) out.push({ sel: { kind: 'layer', id: l.id }, name: 'Picture on top' })
  for (const a of o.edit.audio ?? []) if (over(a)) out.push({ sel: { kind: 'audio', id: a.id }, name: 'Clip audio' })
  if (c) {
    for (const z of c.edit.zooms) {
      const s = zoomSpan(z, o.zoom)
      if (r >= s.start && r <= s.end) out.push({ sel: { kind: 'zoom', id: z.id, clip: c.id }, name: 'Zoom' })
    }
    for (const s of c.edit.speeds) if (r >= s.start - 1e-3 && r <= s.end + 1e-3) out.push({ sel: { kind: 'speed', id: s.id, clip: c.id }, name: `Speed, ${s.rate}×` })
  }
  for (const x of o.edit.overlays) if (over(x)) out.push({ sel: { kind: 'text', id: x.id }, name: `${x.caption ? 'Caption' : 'Text'}, “${short(x.text)}”` })
  for (const b of o.edit.boxes ?? []) if (over(b)) out.push({ sel: { kind: 'mask', id: b.id }, name: b.kind === 'blur' ? 'Blur' : 'Spotlight' })
  for (const s of o.edit.sounds) if (near(s.t)) out.push({ sel: { kind: 'sound', id: s.id }, name: 'Sound' })
  for (const m of o.edit.music) if (over({ start: m.start, end: m.end ?? o.lay.total })) out.push({ sel: { kind: 'music', id: m.id }, name: 'Music' })
  for (const m of o.markers) if (near(m.t)) out.push({ sel: { kind: 'marker', id: m.id }, name: m.label ? `Marker, “${short(m.label)}”` : 'Marker' })
  return out
}

// The one after (or before) what is picked now, going round; the first one when nothing here is picked.
export function nextThing(list: Thing[], now: Sel | null, back = false): number {
  const at = list.findIndex((x) => x.sel.kind === now?.kind && x.sel.id === now.id)
  if (at < 0) return back ? list.length - 1 : 0
  return (at + (back ? -1 : 1) + list.length) % list.length
}

interface Now {
  doc: { clips: ClipState[]; edit: ProjectEdit; layers: Layer[]; markers: Marker[] }
  lay: Layout
  zoom: ZoomSettings
  selected: Sel | null
}

// The key itself. It works wherever the other one-key shortcuts do: anywhere but in words you're typing.
export function usePickKey(o: { live: RefObject<Now>; pos: RefObject<{ i: number; r: number }>; nowT: () => number; pause: () => void; pick: (s: Sel) => void; say: (msg: string) => void; off: boolean }) {
  const ref = useRef(o)
  ref.current = o
  useEffect(() => {
    if (ref.current.off) return
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || typingIn(e.target) || shortcutLetter(e) !== 'e') return
      e.preventDefault()
      const { live, pos, nowT, pause, pick, say } = ref.current
      const { doc, lay, zoom, selected } = live.current
      const list = thingsAt({ clips: doc.clips, edit: doc.edit, layers: doc.layers, markers: doc.markers, lay, zoom, i: pos.current.i, r: pos.current.r, T: nowT() })
      const n = nextThing(list, selected, e.shiftKey)
      if (!list[n]) return
      pause()
      pick(list[n].sel)
      say(list.length > 1 ? `${list[n].name} (${n + 1} of ${list.length} here)` : list[n].name)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
