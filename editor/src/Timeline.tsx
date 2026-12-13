import { useEffect, useRef, useState } from 'react'
import type { EditState, Section } from './edit'
import { fmt } from './edit'
import { NumField, Slider } from './ui'
import { resolveZoom, zoomSpan, type Zoom, type ZoomSettings } from './zoom'

export type Sel = { kind: 'zoom' | 'speed' | 'cut'; id: string }
type SetEdit = (f: (e: EditState) => EditState) => void

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const MIN_LEN = 0.3
const THUMBS = 14

function useThumbs(src: string, duration: number) {
  const [thumbs, setThumbs] = useState<string[]>([])
  useEffect(() => {
    let dead = false
    const v = document.createElement('video')
    v.muted = true
    v.preload = 'auto'
    const urls: string[] = []
    const run = async () => {
      await new Promise<void>((resolve) => {
        v.onloadeddata = () => resolve()
        v.onerror = () => resolve()
        v.src = src
      })
      if (!v.videoWidth) return
      const w = 160
      const h = Math.round((w * v.videoHeight) / v.videoWidth)
      const c = document.createElement('canvas')
      c.width = w
      c.height = h
      const ctx = c.getContext('2d')!
      for (let i = 0; i < THUMBS && !dead; i++) {
        await new Promise<void>((resolve) => {
          v.onseeked = () => resolve()
          v.currentTime = ((i + 0.5) / THUMBS) * duration
        })
        ctx.drawImage(v, 0, 0, w, h)
        urls.push(c.toDataURL('image/jpeg', 0.6))
        setThumbs([...urls])
      }
    }
    void run()
    return () => {
      dead = true
      v.removeAttribute('src')
      v.load()
    }
  }, [src, duration])
  return thumbs
}

interface TimelineProps {
  src: string
  duration: number
  time: number
  edit: EditState
  setEdit: SetEdit
  defaults: ZoomSettings
  clicks: number[]
  selected: Sel | null
  setSelected: (s: Sel | null) => void
  onSeek: (t: number) => void
  onAddZoom: () => void
  onAddSection: (kind: 'speed' | 'cut') => void
}

export function Timeline(p: TimelineProps) {
  const { duration, edit, setEdit, selected, setSelected } = p
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbs = useThumbs(p.src, duration)
  const pct = (t: number) => `${(clamp(t, 0, duration) / duration) * 100}%`

  // Window-level listeners so a drag keeps working when the pointer leaves the
  // element, and always ends on pointer-up, cancel, or a released button.
  const track = (e: React.PointerEvent, onMove: (clientX: number) => void) => {
    e.preventDefault()
    e.stopPropagation()
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
    }
    const move = (ev: PointerEvent) => {
      if (ev.buttons === 0) return end()
      onMove(ev.clientX)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  const startDrag = (e: React.PointerEvent, onMove: (dt: number) => void) => {
    const rect = trackRef.current!.getBoundingClientRect()
    const x0 = e.clientX
    track(e, (x) => onMove(((x - x0) / rect.width) * duration))
  }

  const timeAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration)
  }

  const scrub = (e: React.PointerEvent) => {
    p.onSeek(timeAt(e.clientX))
    track(e, (x) => p.onSeek(timeAt(x)))
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected || (e.key !== 'Delete' && e.key !== 'Backspace')) return
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
      e.preventDefault()
      removeSelected(setEdit, selected)
      setSelected(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, setEdit, setSelected])

  const labelStep = [1, 2, 5, 10, 15, 30, 60].find((s) => duration / s <= 10) ?? 60
  const labels: number[] = []
  for (let t = 0; t <= duration; t += labelStep) labels.push(t)

  const dragSection = (kind: 'speed' | 'cut', s: Section, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    setSelected({ kind, id: s.id })
    const orig = { start: s.start, end: s.end }
    const len = orig.end - orig.start
    startDrag(e, (dt) => {
      let start = orig.start
      let end = orig.end
      if (mode === 'move') {
        start = clamp(orig.start + dt, 0, duration - len)
        end = start + len
      } else if (mode === 'l') {
        start = clamp(orig.start + dt, 0, orig.end - MIN_LEN)
      } else {
        end = clamp(orig.end + dt, orig.start + MIN_LEN, duration)
      }
      patchSection(setEdit, kind, s.id, { start, end })
    })
  }

  const dragTrim = (which: 'start' | 'end') => (e: React.PointerEvent) => {
    const t0 = edit.trim[which]
    startDrag(e, (dt) =>
      setEdit((s) => ({
        ...s,
        trim:
          which === 'start'
            ? { ...s.trim, start: clamp(t0 + dt, 0, s.trim.end - 0.5) }
            : { ...s.trim, end: clamp(t0 + dt, s.trim.start + 0.5, duration) },
      })),
    )
  }

  const sections = [
    ...edit.cuts.map((s) => ({ kind: 'cut' as const, s, text: 'Cut' })),
    ...edit.speeds.map((s) => ({ kind: 'speed' as const, s, text: `${s.rate}×` })),
  ]

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <button onClick={p.onAddZoom}>+ Zoom at playhead</button>
        <button onClick={() => p.onAddSection('speed')}>+ Speed up</button>
        <button onClick={() => p.onAddSection('cut')}>+ Cut</button>
        <span className="muted small">
          Drag the purple handles to trim. Click anywhere on the strip to jump there.
        </span>
      </div>

      <div className="tl" ref={trackRef}>
        <div className="tl-ruler" onPointerDown={scrub}>
          {labels.map((t) => (
            <span key={t} className="tl-label" style={{ left: pct(t) }}>
              {fmt(t)}
            </span>
          ))}
        </div>

        <div className="tl-strip" onPointerDown={scrub}>
          {thumbs.map((u, i) => (
            <img key={i} src={u} alt="" draggable={false} />
          ))}
          {p.clicks.map((t, i) => (
            <span key={i} className="tl-click" style={{ left: pct(t) }} />
          ))}
        </div>

        <div className="tl-lane" onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Zoom</span>
          {edit.zooms.map((z) => {
            const span = zoomSpan(z, p.defaults)
            const left = Math.max(span.start, 0)
            const right = Math.min(span.end, duration)
            const on = selected?.kind === 'zoom' && selected.id === z.id
            return (
              <div
                key={z.id}
                className={`tl-block zoom ${on ? 'on' : ''}`}
                style={{ left: pct(left), width: `${((right - left) / duration) * 100}%` }}
                onPointerDown={(e) => {
                  if (!on) p.onSeek(z.t)
                  setSelected({ kind: 'zoom', id: z.id })
                  const t0 = z.t
                  startDrag(e, (dt) => patchZoom(setEdit, z.id, { t: clamp(t0 + dt, 0, duration) }))
                }}
              >
                <span className="peak" style={{ left: `${((z.t - left) / Math.max(right - left, 1e-6)) * 100}%` }} />
                <span className="tl-text">{resolveZoom(z, p.defaults).level.toFixed(1)}×</span>
              </div>
            )
          })}
        </div>

        <div className="tl-lane" onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Speed / cut</span>
          {sections.map(({ kind, s, text }) => {
            const on = selected?.kind === kind && selected.id === s.id
            return (
              <div
                key={s.id}
                className={`tl-block ${kind} ${on ? 'on' : ''}`}
                style={{ left: pct(s.start), width: `${((s.end - s.start) / duration) * 100}%` }}
                onPointerDown={dragSection(kind, s, 'move')}
              >
                <span className="edge l" onPointerDown={dragSection(kind, s, 'l')} />
                <span className="tl-text">{text}</span>
                <span className="edge r" onPointerDown={dragSection(kind, s, 'r')} />
              </div>
            )
          })}
        </div>

        <div className="tl-wash" style={{ left: 0, width: pct(edit.trim.start) }} />
        <div className="tl-wash" style={{ left: pct(edit.trim.end), right: 0 }} />
        <div
          className="tl-range"
          style={{ left: pct(edit.trim.start), width: `${((edit.trim.end - edit.trim.start) / duration) * 100}%` }}
        />
        <div className="tl-trim" style={{ left: pct(edit.trim.start) }} title="Trim start" onPointerDown={dragTrim('start')} />
        <div className="tl-trim end" style={{ left: pct(edit.trim.end) }} title="Trim end" onPointerDown={dragTrim('end')} />
        <div className="tl-playhead" style={{ left: pct(p.time) }} />
      </div>
    </div>
  )
}

function patchZoom(setEdit: SetEdit, id: string, patch: Partial<Zoom>) {
  setEdit((e) => ({ ...e, zooms: e.zooms.map((z) => (z.id === id ? { ...z, ...patch } : z)) }))
}

function patchSection(setEdit: SetEdit, kind: 'speed' | 'cut', id: string, patch: Partial<Section & { rate: number }>) {
  setEdit((e) =>
    kind === 'speed'
      ? { ...e, speeds: e.speeds.map((s) => (s.id === id ? { ...s, ...patch } : s)) }
      : { ...e, cuts: e.cuts.map((s) => (s.id === id ? { ...s, ...patch } : s)) },
  )
}

function removeSelected(setEdit: SetEdit, sel: Sel) {
  setEdit((e) => ({
    ...e,
    zooms: sel.kind === 'zoom' ? e.zooms.filter((z) => z.id !== sel.id) : e.zooms,
    speeds: sel.kind === 'speed' ? e.speeds.filter((s) => s.id !== sel.id) : e.speeds,
    cuts: sel.kind === 'cut' ? e.cuts.filter((s) => s.id !== sel.id) : e.cuts,
  }))
}

interface InspectorProps {
  duration: number
  edit: EditState
  setEdit: SetEdit
  defaults: ZoomSettings
  selected: Sel | null
  setSelected: (s: Sel | null) => void
}

export function Inspector({ duration, edit, setEdit, defaults, selected, setSelected }: InspectorProps) {
  const del = () => {
    if (!selected) return
    removeSelected(setEdit, selected)
    setSelected(null)
  }

  const zoom = selected?.kind === 'zoom' ? edit.zooms.find((z) => z.id === selected.id) : undefined
  const speed = selected?.kind === 'speed' ? edit.speeds.find((s) => s.id === selected.id) : undefined
  const cut = selected?.kind === 'cut' ? edit.cuts.find((s) => s.id === selected.id) : undefined

  if (!zoom && !speed && !cut) {
    return (
      <section className="panel">
        <div className="panel-head">
          <h3>Selected</h3>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          Click a zoom, speed-up or cut on the timeline to edit it. Press Delete to remove it.
        </p>
      </section>
    )
  }

  if (zoom) {
    const r = resolveZoom(zoom, defaults)
    const set = (patch: Partial<Zoom>) => patchZoom(setEdit, zoom.id, patch)
    const edited = zoom.level !== undefined || zoom.easeIn !== undefined || zoom.hold !== undefined || zoom.easeOut !== undefined
    return (
      <section className="panel">
        <div className="panel-head">
          <h3>Zoom at {fmt(zoom.t)}</h3>
          <div className="row-actions">
            {edited && (
              <button
                onClick={() => set({ level: undefined, easeIn: undefined, hold: undefined, easeOut: undefined })}
              >
                Reset to defaults
              </button>
            )}
            <button className="danger" onClick={del}>
              Delete zoom
            </button>
          </div>
        </div>
        <div className="fields">
          <Slider label="Zoom level" value={r.level} min={1.2} max={3} step={0.1} unit="×" onChange={(v) => set({ level: v })} />
          <Slider label="Hold" value={r.hold} min={0} max={8} step={0.1} unit="s" onChange={(v) => set({ hold: v })} />
          <Slider label="Zoom in" value={r.easeIn} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set({ easeIn: v })} />
          <Slider label="Zoom out" value={r.easeOut} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set({ easeOut: v })} />
          <Slider label="Focus left to right" value={zoom.x} min={0} max={1} step={0.01} unit="" onChange={(v) => set({ x: v })} />
          <Slider label="Focus top to bottom" value={zoom.y} min={0} max={1} step={0.01} unit="" onChange={(v) => set({ y: v })} />
          <NumField label="Click time (s)" value={zoom.t} onChange={(v) => set({ t: clamp(v, 0, duration) })} />
        </div>
      </section>
    )
  }

  const sec = (speed ?? cut)!
  const kind = speed ? 'speed' : 'cut'
  const set = (patch: Partial<Section & { rate: number }>) => patchSection(setEdit, kind, sec.id, patch)
  return (
    <section className="panel">
      <div className="panel-head">
        <h3>{speed ? 'Speed-up' : 'Cut'}</h3>
        <div className="row-actions">
          <button className="danger" onClick={del}>
            Delete {speed ? 'speed-up' : 'cut'}
          </button>
        </div>
      </div>
      <div className="fields">
        <NumField label="Start (s)" value={sec.start} onChange={(v) => set({ start: clamp(v, 0, sec.end - MIN_LEN) })} />
        <NumField label="End (s)" value={sec.end} onChange={(v) => set({ end: clamp(v, sec.start + MIN_LEN, duration) })} />
        {speed && (
          <div className="field">
            <Slider label="Speed" value={speed.rate} min={0.25} max={8} step={0.25} unit="×" onChange={(v) => set({ rate: v })} />
            <div className="chips">
              {[0.5, 1.5, 2, 4, 8].map((r) => (
                <button key={r} className={speed.rate === r ? 'on' : ''} onClick={() => set({ rate: r })}>
                  {r}×
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      {cut && <p className="muted small">This section is skipped in the final video.</p>}
    </section>
  )
}
