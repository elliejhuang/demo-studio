// Everything frames `from` to `to` (not included) of the finished video are drawn from. The export keeps a finished piece under
// this, and uses it again while it stays the same (server/exportPieces.ts). When in doubt something is in here: a piece is
// then drawn again for nothing, never kept when it shouldn't be. So the whole project goes in, less what can't show in these
// frames: things at other times, clips that aren't near, and sound.
import type { Layout } from './sequence.js'

type Timed = { start: number; end: number }
export interface DrawnFrom {
  what: unknown
  media: string[] // the recordings used
}
interface Doc {
  clips: { media: string }[]
  layers: (Timed & { media: string })[]
  edit: { overlays: Timed[]; boxes?: Timed[]; sounds?: unknown; music?: unknown }
  fades?: { in?: number; out?: number }
  comments?: unknown
  markers?: unknown
}

export function drawnFrom(o: { frames: { c: number; t: number }[]; fps: number; from: number; to: number; doc: Doc; look: unknown; zoom: unknown; lay: Layout }): DrawnFrom {
  const { frames, fps, from, to, lay } = o
  const { sounds: _s, music: _m, ...edit } = o.doc.edit
  const { comments: _c, markers: _k, ...doc } = o.doc
  const a = (from - 2) / fps
  const b = (to + 2) / fps
  const on = <T extends Timed>(list: T[]) => list.filter((x) => x.end > a && x.start < b)
  // The clips showing, and the ones on either side: a transition or a zoom can reach over from them.
  const used = frames.slice(from, to).map((f) => f.c)
  const c0 = Math.max(0, Math.min(...used) - 1)
  const c1 = Math.min(doc.clips.length - 1, Math.max(...used) + 1)
  const clips = doc.clips.slice(c0, c1 + 1)
  const layers = on(doc.layers)
  const { in: fin = 0, out: fout = 0 } = doc.fades ?? {}
  return {
    what: {
      ...doc,
      clips,
      slots: lay.slots.slice(c0, c1 + 1).map((s) => [s.start, s.end]),
      layers,
      edit: { ...edit, overlays: on(edit.overlays), boxes: on(edit.boxes ?? []) },
      fades: [a < fin ? fin : 0, b > lay.total - fout ? [fout, lay.total] : 0],
      // The frame's shape comes from the first clip.
      first: doc.clips[0]?.media,
      look: o.look,
      zoom: o.zoom,
      fps,
      from,
      frames: frames.slice(from, to).map((f) => [f.c - c0, f.t]),
    },
    media: [...new Set([doc.clips[0]?.media, ...clips.map((c) => c.media), ...layers.map((l) => l.media)])],
  }
}
