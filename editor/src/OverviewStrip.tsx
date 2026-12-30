// The whole video in one thin strip over the timeline, for a long one: the outline is the stretch the timeline shows now.
// Press or drag along it to go there. Named markers are written under it, as many as fit.
import { useRef } from 'react'
import type { Tile } from './clipOps'
import { ClipThumb } from './ProjectTimeline'
import type { Marker } from './types'
import { fmt } from './edit'

const CELL = 28 // px between pictures
const NAME = 6 // px a letter, about

export function OverviewStrip(p: { w: number; total: number; tiles: Tile[]; srcOf: (t: Tile) => string; markers: Marker[]; view: { vs: number; len: number }; time: number; onView: (vs: number) => void; onSeek: (T: number) => void }) {
  const { w, total, view } = p
  const el = useRef<HTMLDivElement>(null)
  const n = Math.max(1, Math.round(w / CELL))
  const cells = Array.from({ length: n }, (_, k) => {
    const T = ((k + 0.5) / n) * total
    const t = p.tiles.find((x) => T < x.end) ?? p.tiles[p.tiles.length - 1]
    return t && { key: k, src: p.srcOf(t), t: t.a + ((T - t.start) / Math.max(t.end - t.start, 1e-6)) * (t.b - t.a) }
  })
  let free = 0
  const names = p.markers.flatMap((m) => {
    const x = (m.t / total) * w
    if (!m.label || x < free || x + m.label.length * NAME > w) return []
    free = x + m.label.length * NAME + 12
    return [{ m, x }]
  })
  const go = (clientX: number) => {
    const r = el.current!.getBoundingClientRect()
    const T = Math.min(Math.max((clientX - r.left) / r.width, 0), 1) * total
    p.onView(Math.min(Math.max(T - view.len / 2, 0), Math.max(0, total - view.len)))
    p.onSeek(Math.min(T, total - 0.01))
  }
  return (
    <div className="g-over keeps-sel">
      <div
        ref={el}
        className="g-over-strip"
        title="The whole video. Press to go there"
        onPointerDown={(e) => {
          if (e.button !== 0) return
          e.preventDefault()
          e.currentTarget.setPointerCapture(e.pointerId)
          go(e.clientX)
        }}
        onPointerMove={(e) => e.buttons & 1 && e.currentTarget.hasPointerCapture(e.pointerId) && go(e.clientX)}
      >
        {cells.map((c) => c && <ClipThumb key={`${c.key}:${c.src}:${c.t.toFixed(1)}`} src={c.src} t={c.t} />)}
        <span className="g-over-view" style={{ left: `${(view.vs / total) * 100}%`, width: `max(12px, ${(view.len / total) * 100}%)` }} />
        <span className="g-over-head" style={{ left: `${(p.time / total) * 100}%` }} />
      </div>
      {names.length > 0 && (
        <div className="g-over-names">
          {names.map(({ m, x }) => (
            <button key={m.id} type="button" style={{ left: x }} title={`Go to ${m.label}, ${fmt(m.t)}`} onClick={() => p.onSeek(m.t)}>
              {m.label}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
