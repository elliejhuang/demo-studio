// Editing the sequence of clips on the one timeline, iMovie-style. Every clip keeps its own
// edit in its own recording time (see edit.ts); these work out what a split, a trim from a
// tile's edge, a move or a delete does to the list of clips.
//
// A tile is one kept piece of a clip: the clip's trim with its cuts taken out. A clip with no
// cuts is one tile; older projects whose clips have cuts show each kept piece as a tile of its
// own, without changing the file (so they look and export exactly as before).
import type { Cover } from './Chrome'
import { normalizeTrim, subtractRange, trimEdge, type EditState } from './edit'
import { keptPieces, keptRuns, type Layout } from './sequence.js'
import type { Box, ClipFit } from './types'
import type { ClipColor, Transition } from './vlog'
import type { DeviceFrame } from './device'
import { newId, zoomSpan, type ZoomSettings } from './zoom'

// One clip as the editor holds it: every field filled in.
export interface ClipState {
  id: string
  media: string
  edit: EditState
  fit: ClipFit
  useTest: boolean
  cover: Cover
  box?: Box // where the main video sits while this clip plays (left out: the whole area)
  cleanVoice?: boolean // noise reduction on its sound in the export
  color?: ClipColor
  transition?: Transition // how it comes in after the clip before it
  device?: DeviceFrame // drawn inside an iPhone or iPad
  endScreen?: boolean // a card made by Add end screen
}

export interface Tile {
  key: string // clip id # piece number
  clip: ClipState
  index: number // the clip's place in the list
  piece: number // which kept piece of the clip
  pieces: number // how many it has
  a: number // recording time where it starts
  b: number // and ends
  start: number // project time
  end: number
}

export const tileKey = (clipId: string, piece: number) => `${clipId}#${piece}`

export function tilesOf(clips: ClipState[], lay: Layout): Tile[] {
  const out: Tile[] = []
  clips.forEach((clip, index) => {
    const slot = lay.slots[index]
    if (!slot) return
    const pcs = keptPieces(clip.edit)
    let at = slot.start
    pcs.forEach((p, piece) => {
      let len = 0
      for (const r of keptRuns(clip.edit)) {
        const a = Math.max(r.a, p.a)
        const b = Math.min(r.b, p.b)
        if (b > a) len += (b - a) / r.rate
      }
      out.push({ key: tileKey(clip.id, piece), clip, index, piece, pieces: pcs.length, a: p.a, b: p.b, start: at, end: at + len })
      at += len
    })
  })
  return out
}

// The one speed a stretch of a clip plays at, or null when it changes speed part way.
export function uniformRate(edit: EditState, a: number, b: number): number | null {
  const rates = new Set<number>()
  for (const r of keptRuns(edit)) if (Math.min(r.b, b) - Math.max(r.a, a) > 1e-6) rates.add(r.rate)
  if (rates.size > 1) return null
  return rates.size ? [...rates][0] : 1
}

const intersects = (s: number, e: number, a: number, b: number) => e > a + 1e-6 && s < b - 1e-6

// A clip cut down to recording time a..b, with `gaps` cut out of the middle. The clip that keeps
// its id keeps all its zooms and speed sections (pulling its trim back out finds them again);
// a new clip made from part of it only takes the ones that reach into its stretch.
function restrict(c: ClipState, a: number, b: number, gaps: { start: number; end: number }[], id: string, keepAll: boolean, d: ZoomSettings): ClipState {
  const inGap = (s: { start: number; end: number }) => gaps.some((g) => s.start >= g.start - 1e-6 && s.end <= g.end + 1e-6)
  const e = c.edit
  const cuts = [...e.cuts.filter((x) => !inGap(x) && (keepAll || intersects(x.start, x.end, a, b))), ...gaps.map((g) => ({ id: newId(), start: g.start, end: g.end }))]
  const edit: EditState = {
    ...e,
    trim: { start: a, end: b },
    splits: e.splits.filter((t) => t > a && t < b),
    cuts,
    speeds: keepAll ? e.speeds : e.speeds.filter((s) => intersects(s.start, s.end, a, b)),
    zooms: keepAll
      ? e.zooms
      : e.zooms.filter((z) => {
          const s = zoomSpan(z, d)
          return intersects(s.start, s.end, a, b)
        }),
  }
  const out: ClipState = { ...c, id, edit: normalizeTrim(edit) }
  // A new clip made from part of this one starts with a plain cut (a split changes nothing).
  if (id !== c.id) delete out.transition
  return out
}

// Splits clip i at recording time r into two clips that play one after the other, exactly as
// it played before (⌘B). The first keeps the clip's id. Null when r is too close to an end.
export function splitClip(clips: ClipState[], i: number, r: number, d: ZoomSettings): ClipState[] | null {
  const c = clips[i]
  if (!c) return null
  const pcs = keptPieces(c.edit)
  const p = pcs.find((x) => r > x.a + 0.05 && r < x.b - 0.05)
  if (!p) return null
  const left = pcs.filter((x) => x.b <= r + 1e-6)
  const right = pcs.filter((x) => x.a >= r - 1e-6)
  const gapsOf = (list: { a: number; b: number }[]) => list.slice(1).map((x, n) => ({ start: list[n].b, end: x.a }))
  const A = restrict(c, c.edit.trim.start, r, gapsOf([...left, { a: p.a, b: r }]), c.id, false, d)
  const B = restrict(c, r, c.edit.trim.end, gapsOf([{ a: r, b: p.b }, ...right]), newId(), false, d)
  return [...clips.slice(0, i), A, B, ...clips.slice(i + 1)]
}

// The selection once clip i of `before` is split into next[i] and next[i + 1] (splitClip), like
// Final Cut: a selected clip's first half stays selected. The piece that was cut keeps its key
// (the first half keeps the clip's id and its place among the pieces); pieces after it, now in
// the second clip, take that clip's id. A zoom or speed section of the clip follows its
// footage. Anything else is left as it was.
export function selectionAfterSplit<S extends { kind: string; id: string; clip?: string; ids?: string[] }>(sel: S | null, before: ClipState[], next: ClipState[], i: number): S | null {
  const c = before[i]
  const A = next[i]
  const B = next[i + 1]
  if (!sel || !c || !A || !B || A.id !== c.id) return sel
  const { items } = sel as { items?: S[] }
  if (items) return { ...sel, items: items.map((x) => selectionAfterSplit(x, before, next, i)) }
  const p = keptPieces(A.edit).length - 1 // the cut piece's place among the clip's pieces
  if (sel.kind === 'clip') {
    const remap = (key: string) => {
      const [id, n] = key.split('#')
      const k = Number(n)
      return id === c.id && k > p ? tileKey(B.id, k - p) : key
    }
    const ids = sel.ids?.map(remap)
    return { ...sel, id: remap(sel.id), ...(ids ? { ids } : {}) }
  }
  if ((sel.kind === 'zoom' || sel.kind === 'speed' || sel.kind === 'pan') && sel.clip === c.id) {
    const inA = sel.kind === 'speed' ? A.edit.speeds.some((x) => x.id === sel.id) : A.edit.zooms.some((z) => z.id === sel.id || z.pans?.some((q) => q.id === sel.id))
    return inA ? sel : { ...sel, clip: B.id }
  }
  return sel
}

// One speed for a whole clip (right-click → Speed): every speed section inside it goes and one
// runs from its trim start to its trim end at `rate` (1: none at all). Sections outside the
// trim (pulling the trim back out finds them again) are kept.
export function wholeClipSpeed(edit: EditState, rate: number, id = newId()): EditState {
  const { start, end } = edit.trim
  const outside = edit.speeds.filter((s) => s.end <= start + 1e-6 || s.start >= end - 1e-6)
  const speeds = Math.abs(rate - 1) < 1e-6 ? outside : [...outside, { id, start, end, rate }].sort((a, b) => a.start - b.start)
  return { ...edit, speeds }
}

// The one speed a whole clip plays at (its kept footage), or null when it changes part way.
export const clipRate = (edit: EditState) => uniformRate(edit, edit.trim.start, edit.trim.end)

// A run of tiles, in the order they should now play. A tile can also be a new clip (from a
// layer dragged into the row). Neighbouring pieces of one clip that still play in their order
// stay one clip (with the footage between them cut); anything else becomes a clip of its own.
// A clip whose pieces all still play, in order, comes back as the very same object.
export interface Seg {
  clip: ClipState
  piece: number
  a: number
  b: number
}
export function rearrange(segs: Seg[], d: ZoomSettings): ClipState[] {
  const out: ClipState[] = []
  const used = new Set<string>()
  let k = 0
  while (k < segs.length) {
    const c = segs[k].clip
    let j = k
    while (j + 1 < segs.length && segs[j + 1].clip === c && segs[j + 1].piece > segs[j].piece) j++
    const run = segs.slice(k, j + 1)
    const first = !used.has(c.id)
    used.add(c.id)
    const all = keptPieces(c.edit)
    if (first && run.length === all.length && run.every((s, n) => s.piece === n)) out.push(c)
    else {
      const gaps = run.slice(1).map((s, n) => ({ start: run[n].b, end: s.a })).filter((g) => g.end - g.start > 1e-6)
      out.push(restrict(c, run[0].a, run[run.length - 1].b, gaps, first ? c.id : newId(), first, d))
    }
    k = j + 1
  }
  return out
}

export const segsOf = (tiles: Tile[]): Seg[] => tiles.map((t) => ({ clip: t.clip, piece: t.piece, a: t.a, b: t.b }))

const MIN_TILE = 0.3

// Where one edge of a tile can go for a drag aimed at recording time `target`: no further out than
// the recording (or the next piece of the same clip), and leaving the tile at least MIN_TILE long.
export function tileEdgeAt(base: EditState, a: number, which: 'l' | 'r', target: number, duration: number): number {
  const pcs = keptPieces(base)
  const p = pcs.findIndex((x) => Math.abs(x.a - a) < 1e-6)
  if (p < 0) return which === 'l' ? a : target
  const { b } = pcs[p]
  if (which === 'l') return Math.min(Math.max(target, p === 0 ? 0 : pcs[p - 1].b), b - MIN_TILE)
  return Math.max(Math.min(target, p === pcs.length - 1 ? duration : pcs[p + 1].a), a + MIN_TILE)
}

// Moves one edge of a tile to recording time `target`, from the edit as it was when the drag
// began. The outer edges of a clip move its trim (pulling one back out brings back everything
// on the way); an edge next to a cut moves the cut, up to the next piece of the same clip.
export function moveTileEdge(base: EditState, a: number, which: 'l' | 'r', target: number, duration: number): EditState {
  const pcs = keptPieces(base)
  const p = pcs.findIndex((x) => Math.abs(x.a - a) < 1e-6)
  if (p < 0) return base
  const { b } = pcs[p]
  const at = tileEdgeAt(base, a, which, target, duration)
  if (which === 'l') {
    const first = p === 0
    if (first) return trimEdge(base, 'start', at)
    if (Math.abs(at - a) < 1e-6) return base
    const cuts = at > a ? [...base.cuts, { id: newId(), start: a, end: at }] : subtractRange(base.cuts, at, a)
    return normalizeTrim({ ...base, cuts })
  }
  const last = p === pcs.length - 1
  if (last) return trimEdge(base, 'end', at)
  if (Math.abs(at - b) < 1e-6) return base
  const cuts = at < b ? [...base.cuts, { id: newId(), start: at, end: b }] : subtractRange(base.cuts, b, at)
  return normalizeTrim({ ...base, cuts })
}

// A clip's copy with new ids for it and everything in it, so it never gets mixed up with the original.
export function cloneClip(c: ClipState): ClipState {
  const e = c.edit
  return {
    ...c,
    id: newId(),
    edit: {
      ...e,
      cuts: e.cuts.map((x) => ({ ...x, id: newId() })),
      speeds: e.speeds.map((x) => ({ ...x, id: newId() })),
      zooms: e.zooms.map((z) => ({ ...z, id: newId(), ...(z.pans ? { pans: z.pans.map((q) => ({ ...q, id: newId() })) } : {}) })),
    },
  }
}
