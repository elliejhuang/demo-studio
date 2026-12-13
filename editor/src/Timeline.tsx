import { useEffect, useRef } from 'react'
import type { EditState, Section } from './edit'
import { fmt } from './edit'
import { NumField, Slider } from './ui'
import { resolveZoom, zoomSpan, type Zoom, type ZoomSettings } from './zoom'

export type Sel = { kind: 'zoom' | 'speed' | 'cut'; id: string }
type SetEdit = (f: (e: EditState) => EditState) => void

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const MIN_LEN = 0.3

interface TimelineProps {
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
  const pct = (t: number) => `${(clamp(t, 0, duration) / duration) * 100}%`

  const startDrag = (e: React.PointerEvent, onMove: (dt: number) => void) => {
    e.preventDefault()
    e.stopPropagation()
    const rect = trackRef.current!.getBoundingClientRect()
    const x0 = e.clientX
    const move = (ev: PointerEvent) => onMove(((ev.clientX - x0) / rect.width) * duration)
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const timeAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration)
  }

  const scrub = (e: React.PointerEvent) => {
    e.preventDefault()
    p.onSeek(timeAt(e.clientX))
    const move = (ev: PointerEvent) => p.onSeek(timeAt(ev.clientX))
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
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

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <button onClick={p.onAddZoom}>+ Zoom at playhead</button>
        <button onClick={() => p.onAddSection('speed')}>+ Speed up</button>
        <button onClick={() => p.onAddSection('cut')}>+ Cut</button>
        <span className="muted small">Drag the purple edges to trim. Click a block to edit it.</span>
      </div>
      <div className="tl" ref={trackRef}>
        <div className="tl-ruler" onPointerDown={scrub}>
          {labels.map((t) => (
            <span key={t} className="tl-label" style={{ left: pct(t) }}>
              {fmt(t)}
            </span>
          ))}
          {p.clicks.map((t, i) => (
            <span key={i} className="tl-click" style={{ left: pct(t) }} />
          ))}
        </div>

        <div className="tl-row" onPointerDown={() => setSelected(null)}>
          <span className="tl-rowname">Zoom</span>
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

        <div className="tl-row" onPointerDown={() => setSelected(null)}>
          <span className="tl-rowname">Speed / cut</span>
          {[
            ...edit.cuts.map((s) => ({ kind: 'cut' as const, s, text: 'Cut' })),
            ...edit.speeds.map((s) => ({ kind: 'speed' as const, s, text: `${s.rate}×` })),
          ].map(({ kind, s, text }) => {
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

        <div className="tl-dim" style={{ left: 0, width: pct(edit.trim.start) }} />
        <div className="tl-dim" style={{ left: pct(edit.trim.end), right: 0 }} />
        <div
          className="tl-trim"
          style={{ left: pct(edit.trim.start) }}
          title="Trim start"
          onPointerDown={(e) => {
            const t0 = edit.trim.start
            startDrag(e, (dt) =>
              setEdit((s) => ({ ...s, trim: { ...s.trim, start: clamp(t0 + dt, 0, s.trim.end - 0.5) } })),
            )
          }}
        />
        <div
          className="tl-trim end"
          style={{ left: pct(edit.trim.end) }}
          title="Trim end"
          onPointerDown={(e) => {
            const t0 = edit.trim.end
            startDrag(e, (dt) =>
              setEdit((s) => ({ ...s, trim: { ...s.trim, end: clamp(t0 + dt, s.trim.start + 0.5, duration) } })),
            )
          }}
        />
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
