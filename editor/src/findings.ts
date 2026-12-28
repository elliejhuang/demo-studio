// What looks like a mistake in the finished video but can't be seen while editing: a shot that flashes by, a zoom, border
// or blur that misses its cut by a few frames, a song that breaks off. Shown in the Export panel (ExportChecks.tsx);
// it never stops an export.
import type { MusicItem } from './audio'
import type { EditState } from './edit'
import { reachCuts, type MaskBox } from './masks'
import type { TextOverlay } from './overlay'
import { keptPieces, layout, projectTime } from './sequence.js'
import type { Layer } from './types'
import type { ZoomSettings } from './zoom'

export interface Finding {
  t: number // project time to go to, seconds
  what: string
}
interface Doc {
  clips: { id: string; media: string; edit: EditState }[]
  edit: { overlays: TextOverlay[]; music: MusicItem[]; boxes?: MaskBox[] }
  layers?: Layer[]
  zoom?: ZoomSettings
}
const FLASH = 0.3 // seconds: a shot shorter than this is a flicker
const NEAR = 0.12 // this close to a cut, it was meant to be on it
const SAME = 0.02 // under a frame
const STOP = 0.5 // a song that fades for less than this breaks off
const readTime = (text: string) => Math.max(0.6, text.trim().length * 0.045)

export function exportChecks({ clips, edit, layers = [], zoom }: Doc): Finding[] {
  const lay = layout(clips)
  const out: Finding[] = []
  // The shots, as they are seen: a clip split without taking anything out is still one shot.
  const shots: { a: number; b: number }[] = []
  let last: { media: string; end: number } | null = null
  // The next clip carries on from here: only split, not a cut.
  const goesOn = (i: number, end: number) => {
    const n = clips[i + 1]
    return !!n && n.media === clips[i].media && end > clips[i].edit.trim.end - SAME && Math.abs(n.edit.trim.start - end) < SAME
  }
  clips.forEach((c, i) => {
    for (const p of keptPieces(c.edit)) {
      const a = projectTime(lay, clips, i, p.a)
      const b = projectTime(lay, clips, i, p.b)
      const on = last && last.media === c.media && Math.abs(p.a - last.end) < SAME
      if (on && shots.length) shots[shots.length - 1].b = b
      else shots.push({ a, b })
      last = { media: c.media, end: p.b }
      for (const z of c.edit.zooms) {
        if (zoom?.enabled === false) continue
        const inside = (t: number) => t > p.a && t < p.b
        if ((z.easeIn ?? 1) === 0 && inside(z.t)) {
          const t = projectTime(lay, clips, i, z.t)
          if (!on && t - a > SAME && t - a < NEAR) out.push({ t: a, what: 'Zoom or border starts just after the cut' })
          if (!goesOn(i, p.b) && b - t > SAME && b - t < NEAR) out.push({ t, what: 'Zoom or border starts just before the cut' })
        }
        const stop = z.t + (z.hold ?? zoom?.hold ?? Infinity)
        if ((z.easeOut ?? 1) === 0 && inside(stop)) {
          const t = projectTime(lay, clips, i, stop)
          if (!goesOn(i, p.b) && b - t > SAME && b - t < NEAR) out.push({ t, what: 'Zoom or border ends just before the cut' })
        }
      }
    }
  })
  const full = (l: Layer) => l.opacity === 1 && !l.radius && l.box.x <= 0 && l.box.y <= 0 && l.box.x + l.box.w >= 1 && l.box.y + l.box.h >= 1
  const hidden = (s: { a: number; b: number }) => layers.some((l) => full(l) && !l.follow && l.start <= s.a + SAME && l.end >= s.b - SAME)
  for (const s of shots) if (s.b - s.a < FLASH && !hidden(s)) out.push({ t: s.a, what: `Shot is only ${(s.b - s.a).toFixed(1)} s long` })
  // A layer that was split carries on in the next one.
  const joins = (x: Layer, y: Layer) => x !== y && x.media === y.media && Math.abs(x.end - y.start) < SAME && Math.abs(x.offset + (x.end - x.start) * x.rate - y.offset) < SAME
  for (const l of layers) {
    const long = Math.min(l.end, lay.total) - l.start
    if (long > 0 && long < FLASH && !layers.some((o) => joins(l, o) || joins(o, l))) out.push({ t: l.start, what: `Shot on top is only ${long.toFixed(1)} s long` })
  }
  const cuts = [...shots.map((s) => s.a), lay.total]
  const off = (t: number) => cuts.reduce((d, c) => (Math.abs(t - c) < Math.abs(d) ? t - c : d), Infinity)
  // As drawn: the export already stretches a blur over the last frame or so before a cut.
  for (const b of reachCuts(edit.boxes ?? [], lay.slots)) {
    const what = b.kind === 'blur' ? 'Blur' : 'Spotlight'
    const s = off(b.start)
    const e = off(b.end)
    if (s > SAME && s < NEAR) out.push({ t: b.start - s, what: `${what} starts just after the cut` })
    if (e < -SAME && e > -NEAR) out.push({ t: b.end, what: `${what} ends just before the cut` })
  }
  // A text that was split is read as one. Auto captions follow the voice, so they are as long as they can be.
  const texts: TextOverlay[] = []
  for (const o of [...edit.overlays].sort((x, y) => x.start - y.start)) {
    if (o.caption || o.start >= lay.total) continue
    const i = texts.findIndex((q) => q.text === o.text && q.x === o.x && q.y === o.y && Math.abs(q.end - o.start) < SAME)
    if (i < 0) texts.push(o)
    else texts[i] = { ...texts[i], end: o.end }
  }
  for (const o of texts)
    if (o.end - o.start < readTime(o.text)) out.push({ t: o.start, what: `Text goes by fast: “${o.text.trim().replace(/\s+/g, ' ')}”` })
  const songs = edit.music.filter((m) => m.volume !== 0 && m.start < lay.total)
  for (const m of songs) {
    const end = m.end ?? lay.total
    const plays = songs.some((o) => o !== m && o.start < end + SAME && (o.end ?? lay.total) > end + SAME)
    if (end < lay.total - 0.1 && m.fadeOut < STOP && !plays) out.push({ t: Math.max(m.start, end - 1), what: 'Music stops suddenly' })
  }
  // Several blurs often miss the same cut: said once.
  return out.sort((x, y) => x.t - y.t).filter((f, i, all) => !all.slice(0, i).some((g) => g.what === f.what && f.t - g.t < NEAR))
}
