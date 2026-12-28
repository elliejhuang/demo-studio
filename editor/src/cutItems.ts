// Cutting and speeding up what isn't a clip of the main row: overlays, detached audio, music, titles
// and blurs. None of it changes how long the video is, or when anything else happens.
import { musicEnd, type MusicItem } from './audio'
import type { ClipAudio } from './detach'
import { itemsOf, isPicked, ownTracks, type GroupDoc } from './groupSel'
import { addKey, type MaskBox } from './masks'
import type { Sel } from './Timeline'
import type { Layer } from './types'
import { newId } from './zoom'

const r3 = (v: number) => Math.round(v * 1000) / 1000
const r6 = (v: number) => Math.round(v * 1e6) / 1e6
export const MIN_PIECE = 0.1 // seconds: a cut leaves at least this much on each side

type Span = { id: string; start: number; end: number }
type Fades = { fadeIn?: number; fadeOut?: number }
// A fade belongs to the end it was on, no longer than the piece it's left with.
const headFade = <T extends Span & Fades>(x: T, none: 0 | undefined): T => ({ ...x, fadeOut: none, ...(x.fadeIn ? { fadeIn: Math.min(x.fadeIn, r3(x.end - x.start)) } : {}) })
const tailFade = <T extends Span & Fades>(x: T, none: 0 | undefined): T => ({ ...x, fadeIn: none, ...(x.fadeOut ? { fadeOut: Math.min(x.fadeOut, r3(x.end - x.start)) } : {}) })

// A moving blur is held by a key on each side of the cut, so it goes on exactly where it was.
function cutMask(m: MaskBox, T: number, id: string): MaskBox[] {
  if (!m.keys?.length) return [{ ...m, end: T }, { ...m, id, start: T }]
  const held = addKey(m, T)
  const piece = (x: MaskBox, keys: NonNullable<MaskBox['keys']>): MaskBox => ({ ...x, keys, x: keys[0].x, y: keys[0].y, w: keys[0].w, h: keys[0].h })
  const near = held.keys!.reduce((a, k) => (Math.abs(k.t - T) < Math.abs(a.t - T) ? k : a))
  const on = { ...near, t: T }
  const others = held.keys!.filter((k) => k !== near)
  return [piece({ ...held, end: T }, [...others.filter((k) => k.t < T), on]), piece({ ...held, id, start: T }, [on, ...others.filter((k) => k.t > T)])]
}

export interface CutResult {
  doc: GroupDoc
  cut: number // how many were cut in two
  edge: boolean // one is under T, but too close to its end to cut
}

// Cuts the picked things in two at project time T; the first half keeps its id. Things that aren't
// under T are left alone. `still` says which recordings are pictures (every moment is the same).
export function cutItems(doc: GroupDoc, sel: Sel | null, T: number, total: number, still: (media: string) => boolean = () => false): CutResult {
  const at = r3(T)
  let cut = 0
  let edge = false
  const each = <T extends { id: string; start: number }>(kind: Sel['kind'], list: T[], end: (x: T) => number, halves: (x: T, id: string) => T[]): T[] =>
    list.flatMap((x) => {
      if (!isPicked(sel, kind, x.id) || at < x.start || at > end(x)) return [x]
      if (at - x.start < MIN_PIECE - 1e-6 || end(x) - at < MIN_PIECE - 1e-6) {
        edge = true
        return [x]
      }
      cut++
      return halves(x, newId())
    })
  const to = (x: Span) => x.end
  const { edit } = doc
  const next: GroupDoc = {
    markers: doc.markers,
    layers: each<Layer>('layer', doc.layers, to, (l, id) => [{ ...l, end: at }, { ...l, id, start: at, offset: still(l.media) ? l.offset : r6(l.offset + (at - l.start) * l.rate) }]),
    edit: {
      ...edit,
      overlays: each('text', edit.overlays, to, (o, id) => [headFade({ ...o, end: at }, 0), tailFade({ ...o, id, start: at }, 0)] as typeof edit.overlays),
      music: each<MusicItem>('music', edit.music, (m) => musicEnd(m, total), (m, id) => {
        const end = musicEnd(m, total)
        const { end: _, ...b } = tailFade({ ...m, end, id, start: at, offset: r3(m.offset + at - m.start) }, 0)
        return [headFade({ ...m, end: at }, 0), { ...b, ...(m.end !== undefined ? { end: m.end } : {}) }] as MusicItem[]
      }),
      ...(edit.boxes ? { boxes: each<MaskBox>('mask', edit.boxes, to, (m, id) => cutMask(m, at, id)) } : {}),
      ...(edit.audio
        ? { audio: each<ClipAudio>('audio', edit.audio, to, (a, id) => [headFade({ ...a, end: at }, undefined), tailFade({ ...a, id, start: at, offset: r6(a.offset + (at - a.start) * a.rate) }, undefined)]) }
        : {}),
    },
  }
  return { doc: cut ? next : doc, cut, edge }
}

// What a right-click can set the speed of: overlays and detached audio, not pictures, and not a
// camera bubble (it plays in step with its recording).
export function speedable(doc: GroupDoc, sel: Sel | null, still: (media: string) => boolean = () => false): (Layer | ClipAudio)[] {
  if (itemsOf(sel).some((x) => x.kind === 'clip')) return []
  return [...doc.layers.filter((l) => isPicked(sel, 'layer', l.id) && !still(l.media) && !l.follow), ...(doc.edit.audio ?? []).filter((a) => isPicked(sel, 'audio', a.id))]
}

// Plays those at `rate`: the same stretch of footage from the same start, so twice as fast is half
// as long. It stops at the end of the video, and an overlay that grows into the next one on its
// track moves to a track of its own.
export function speedItems(doc: GroupDoc, ids: Set<string>, rate: number, total: number): GroupDoc {
  const at = <T extends Span & { rate: number }>(x: T): T =>
    ids.has(x.id) && Math.abs(x.rate - rate) > 1e-6 ? { ...x, rate, end: r3(Math.min(Math.max(total, x.end), x.start + ((x.end - x.start) * x.rate) / rate)) } : x
  const fit = (a: ClipAudio): ClipAudio => {
    const b = at(a)
    const len = r3(b.end - b.start)
    return b === a ? a : { ...b, ...(b.fadeIn ? { fadeIn: Math.min(b.fadeIn, len) } : {}), ...(b.fadeOut ? { fadeOut: Math.min(b.fadeOut, len) } : {}) }
  }
  const layers = doc.layers.map(at)
  const grown = new Set(layers.filter((l, i) => l.end > doc.layers[i].end).map((l) => l.id))
  return { ...doc, layers: grown.size ? ownTracks(layers, grown) : layers, edit: { ...doc.edit, ...(doc.edit.audio ? { audio: doc.edit.audio.map(fit) } : {}) } }
}
