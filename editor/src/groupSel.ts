// Several things picked together on the timeline, whatever their kind: titles, blurs, sounds, music,
// detached audio, layers, markers, zooms, speed sections and clips. Clips on their own, or layers on
// their own, keep their selection (`ids`), which has its own drags; any other mix is a `many`.
import { shiftMask } from './masks'
import { freeTrack } from './sequence.js'
import type { Sel } from './Timeline'
import type { Layer, Marker, ProjectEdit } from './types'

const r3 = (v: number) => Math.round(v * 1000) / 1000

// Everything a selection holds, one by one.
export function itemsOf(sel: Sel | null): Sel[] {
  if (!sel) return []
  if (sel.kind === 'many') return sel.items ?? []
  const one = (kind: Sel['kind']) => (id: string): Sel => ({ kind, id, ...(sel.clip ? { clip: sel.clip } : {}) })
  return [...(sel.ids?.length ? sel.ids : [sel.id]).map(one(sel.kind)), ...(sel.mix ? sel.mix.ids.map(one(sel.mix.kind)) : [])]
}

// One thing's name in a set, and in its block's `data-pick` on the page.
export const pickKey = (x: Pick<Sel, 'kind' | 'id' | 'clip'>) => [x.kind, x.clip ?? '', x.id].join('|')
export function unpickKey(key: string): Sel {
  const [kind, clip, ...id] = key.split('|')
  return { kind: kind as Sel['kind'], id: id.join('|'), ...(clip ? { clip } : {}) }
}
const same = (a: Sel, b: Sel) => pickKey(a) === pickKey(b)
export const isPicked = (sel: Sel | null, kind: Sel['kind'], id: string, clip?: string) => itemsOf(sel).some((x) => same(x, { kind, id, clip }))

// Joins, clicks, shortcuts and pans are picked one at a time.
export const canGroup = (x: Sel) => !['join', 'click', 'key', 'pan', 'many'].includes(x.kind)
// Whether the selection moves and goes as one: a mix of kinds, or several titles picked on the video.
export const isGroup = (sel: Sel | null) => !!sel && (sel.kind === 'many' || !!sel.mix || (sel.kind === 'text' && (sel.ids?.length ?? 0) > 1))

// The selection that holds these. `quiet` keeps a single title or sound as a `many`, so drawing a
// box over it doesn't open its pop-up.
export function selOf(items: Sel[], quiet = false): Sel | null {
  if (!items.length) return null
  const { kind, id } = items[0]
  if ((kind === 'clip' || kind === 'layer') && items.every((x) => x.kind === kind)) return items.length > 1 ? { kind, id, ids: items.map((x) => x.id) } : { kind, id }
  return items.length > 1 || quiet ? { kind: 'many', id: 'many', items } : items[0]
}

// Shift- or ⌘-click: adds it to what's picked, or takes it out.
export function toggleItem(sel: Sel | null, item: Sel): Sel | null {
  const now = itemsOf(sel).filter(canGroup)
  return selOf(now.some((x) => same(x, item)) ? now.filter((x) => !same(x, item)) : [item, ...now])
}

export interface GroupDoc {
  edit: ProjectEdit
  layers: Layer[]
  markers: Marker[]
}

// Moves them all by `d` seconds, keeping their timing to each other, none before the start or past
// `total`. Clips, zooms and speed sections stay: they belong to the footage. `d` in the result is
// how far they went.
export function moveGroup(doc: GroupDoc, sel: Sel | null, d: number, total: number): GroupDoc & { d: number } {
  const items = itemsOf(sel)
  const idsOf = (kind: Sel['kind']) => new Set(items.filter((x) => x.kind === kind).map((x) => x.id))
  const [text, mask, sound, music, audio, layer, marker] = (['text', 'mask', 'sound', 'music', 'audio', 'layer', 'marker'] as const).map(idsOf)
  const { edit, layers, markers } = doc
  const spans = [
    ...edit.overlays.filter((x) => text.has(x.id)),
    ...(edit.boxes ?? []).filter((x) => mask.has(x.id)),
    // Music with no end plays to the end of the video, wherever it starts.
    ...edit.music.filter((x) => music.has(x.id)).map((x) => ({ start: x.start, end: x.end ?? x.start + 0.5 })),
    ...(edit.audio ?? []).filter((x) => audio.has(x.id)),
    ...layers.filter((x) => layer.has(x.id)),
    ...edit.sounds.filter((x) => sound.has(x.id)).map((x) => ({ start: x.t, end: x.t + 0.05 })),
    ...markers.filter((x) => marker.has(x.id)).map((x) => ({ start: x.t, end: x.t })),
  ]
  if (!spans.length) return { ...doc, d: 0 }
  const lo = Math.min(...spans.map((x) => x.start))
  const hi = Math.max(...spans.map((x) => x.end))
  const by = r3(Math.max(-lo, Math.min(d, Math.max(0, total - hi))))
  const span = <T extends { id: string; start: number; end: number }>(ids: Set<string>) => (x: T): T => (ids.has(x.id) ? { ...x, start: r3(x.start + by), end: r3(x.end + by) } : x)
  return {
    d: by,
    edit: {
      ...edit,
      overlays: edit.overlays.map(span(text)),
      sounds: edit.sounds.map((x) => (sound.has(x.id) ? { ...x, t: r3(x.t + by) } : x)),
      music: edit.music.map((x) => (music.has(x.id) ? { ...x, start: r3(x.start + by), ...(x.end !== undefined ? { end: r3(x.end + by) } : {}) } : x)),
      ...(edit.boxes ? { boxes: edit.boxes.map((x) => (mask.has(x.id) ? { ...shiftMask(x, by), start: r3(x.start + by), end: r3(x.end + by) } : x)) } : {}),
      ...(edit.audio ? { audio: edit.audio.map(span(audio)) } : {}),
    },
    layers: layers.map(span(layer)),
    markers: marker.size ? markers.map((x) => (marker.has(x.id) ? { ...x, t: r3(x.t + by) } : x)).sort((a, b) => a.t - b.t) : markers,
  }
}

// The project's own things without the picked ones (clips, zooms and speed sections are taken out
// by the caller: they live in the clips).
export function dropFromEdit(edit: ProjectEdit, sel: Sel | null): ProjectEdit {
  const keep = (kind: Sel['kind']) => (x: { id: string }) => !isPicked(sel, kind, x.id)
  return {
    ...edit,
    overlays: edit.overlays.filter(keep('text')),
    sounds: edit.sounds.filter(keep('sound')),
    music: edit.music.filter(keep('music')),
    ...(edit.boxes ? { boxes: edit.boxes.filter(keep('mask')) } : {}),
    ...(edit.audio ? { audio: edit.audio.filter(keep('audio')) } : {}),
  }
}

// After a move, a layer that landed on another one of its track gets a track of its own.
export function ownTracks(layers: Layer[], moved: Set<string>): Layer[] {
  let out = layers
  for (const id of moved) {
    const l = out.find((x) => x.id === id)
    if (!l) continue
    const track = freeTrack(out, l.start, l.end, l.track ?? 0, l.id)
    if (track !== (l.track ?? 0)) out = out.map((x) => (x.id === id ? { ...x, track } : x))
  }
  return out
}

// What Copy takes: several titles, or several sounds. A mix of kinds can't be copied yet.
export function copyGroup(edit: ProjectEdit, sel: Sel | null) {
  const items = itemsOf(sel)
  const all = (kind: Sel['kind']) => items.length > 0 && items.every((x) => x.kind === kind)
  if (all('text')) return { kind: 'text' as const, items: edit.overlays.filter((x) => isPicked(sel, 'text', x.id)) }
  if (all('sound')) return { kind: 'sound' as const, items: edit.sounds.filter((x) => isPicked(sel, 'sound', x.id)) }
  return null
}
