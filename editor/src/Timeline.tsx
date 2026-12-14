import { useEffect, useRef, useState } from 'react'
import { addSplit, deletePiece, fmt, piecesOf, restorePiece, type EditState, type SpeedSection } from './edit'
import { Slider } from './ui'
import { resolveZoom, zoomSpan, type Zoom, type ZoomSettings } from './zoom'

export type Sel = { kind: 'zoom' | 'speed' | 'piece'; id: string }
type SetEdit = (f: (e: EditState) => EditState) => void

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 100) / 100
const MIN_LEN = 0.3
const THUMBS = 14

// Vertical layout, kept in step with the CSS so the pop-up can sit under a lane.
const STRIP_TOP = 24
const STRIP_H = 64
const LANE_GAP = 10
const LANE_H = 42
const FOCUS_H = 66
const GHOST_ROW = 26 // the row of dotted "add back" buttons under the zoom lane
const POP_W = 340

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

// The time window the zoom lane shows while one zoom is open: that zoom plus a
// little breathing room either side.
function viewFor(z: Zoom, d: ZoomSettings) {
  const span = zoomSpan(z, d)
  const pad = Math.max(0.35, (span.end - span.start) * 0.18)
  return { vs: span.start - pad, ve: span.end + pad }
}

interface TimelineProps {
  src: string
  duration: number
  time: number
  getTime: () => number
  edit: EditState
  setEdit: SetEdit
  defaults: ZoomSettings
  clicks: number[]
  selected: Sel | null
  setSelected: (s: Sel | null) => void
  onSeek: (t: number) => void
  candidates: Zoom[]
  onRestoreZoom: (z: Zoom) => void
  onAddZoom: () => void
  onAddSpeed: () => void
}

export function Timeline(p: TimelineProps) {
  const { duration, edit, setEdit, selected, setSelected, defaults } = p
  const trackRef = useRef<HTMLDivElement>(null)
  const thumbs = useThumbs(p.src, duration)
  const [snap, setSnap] = useState<{ t: number; hit: boolean } | null>(null)
  const [focus, setFocus] = useState<{ id: string; vs: number; ve: number } | null>(null)
  // A zoom is selected with one click; double-clicking opens it (focus lane + controls).
  const [openId, setOpenId] = useState<string | null>(null)
  const lastTap = useRef<{ id: string; at: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  const [trackW, setTrackW] = useState(0)

  const editRef = useRef(edit)
  editRef.current = edit
  const defaultsRef = useRef(defaults)
  defaultsRef.current = defaults
  const getTimeRef = useRef(p.getTime)
  getTimeRef.current = p.getTime

  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const measure = () => setTrackW(el.getBoundingClientRect().width)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const pieces = piecesOf(edit, duration)
  const selZoom = selected?.kind === 'zoom' ? edit.zooms.find((z) => z.id === selected.id) : undefined
  const selPiece = selected?.kind === 'piece' ? pieces.find((x) => x.id === selected.id) : undefined

  // Opening a zoom fits the lane to it. Selecting something else closes it.
  useEffect(() => {
    if (openId && !(selected?.kind === 'zoom' && selected.id === openId)) setOpenId(null)
  }, [selected, openId])
  useEffect(() => {
    if (!openId) return setFocus(null)
    const z = editRef.current.zooms.find((x) => x.id === openId)
    setFocus(z ? { id: z.id, ...viewFor(z, defaultsRef.current) } : null)
  }, [openId])

  const inFocus = !!(openId && focus && selZoom && focus.id === selZoom.id && openId === selZoom.id)
  const view = inFocus ? { vs: focus!.vs, ve: focus!.ve } : { vs: 0, ve: duration }
  const viewLen = view.ve - view.vs
  const lp = (t: number) => `${((t - view.vs) / viewLen) * 100}%`
  const lw = (a: number, b: number) => `${((b - a) / viewLen) * 100}%`
  const pct = (t: number) => `${(clamp(t, 0, duration) / duration) * 100}%`

  // Window-level listeners so a drag keeps working when the pointer leaves the
  // element, and always ends on pointer-up, cancel, or a released button.
  const track = (e: React.PointerEvent, onMove: (clientX: number) => void, onEnd?: () => void) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(true)
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDragging(false)
      onEnd?.()
    }
    const move = (ev: PointerEvent) => {
      if (ev.buttons === 0) return end()
      onMove(ev.clientX)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }

  // dt is in seconds of the whole recording.
  const startDrag = (e: React.PointerEvent, onMove: (dt: number) => void, onEnd?: () => void) => {
    const rect = trackRef.current!.getBoundingClientRect()
    const x0 = e.clientX
    track(e, (x) => onMove(((x - x0) / rect.width) * duration), onEnd)
  }

  // dt is in seconds of whatever the zoom lane is currently showing.
  const startLaneDrag = (e: React.PointerEvent, onMove: (dt: number) => void, onEnd?: () => void) => {
    const rect = trackRef.current!.getBoundingClientRect()
    const x0 = e.clientX
    track(e, (x) => onMove(((x - x0) / rect.width) * viewLen), onEnd)
  }

  const timeAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp(((clientX - rect.left) / rect.width) * duration, 0, duration)
  }

  const laneTimeAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp(view.vs + ((clientX - rect.left) / rect.width) * viewLen, 0, duration)
  }

  const scrub = (e: React.PointerEvent) => {
    setSelected(null)
    p.onSeek(timeAt(e.clientX))
    track(e, (x) => p.onSeek(timeAt(x)))
  }

  // Pressing the filmstrip jumps there and selects the piece under the pointer.
  const pressStrip = (e: React.PointerEvent) => {
    const t = timeAt(e.clientX)
    const piece = pieces.find((x) => t >= x.start && t < x.end)
    setSelected(piece ? { kind: 'piece', id: piece.id } : null)
    p.onSeek(t)
    track(e, (x) => p.onSeek(timeAt(x)))
  }

  const scrubLane = (e: React.PointerEvent) => {
    p.onSeek(laneTimeAt(e.clientX))
    track(e, (x) => p.onSeek(laneTimeAt(x)))
  }

  const cutHere = () => setEdit((s) => addSplit(s, getTimeRef.current(), duration))

  const deleteSelected = () => {
    if (!selected) return
    if (selected.kind === 'piece') {
      const piece = piecesOf(editRef.current, duration).find((x) => x.id === selected.id)
      if (!piece) return
      setEdit((s) => deletePiece(s, piece))
      const now = getTimeRef.current()
      if (now >= piece.start && now < piece.end) p.onSeek(Math.min(piece.end, duration))
    } else {
      removeSelected(setEdit, selected)
    }
    setSelected(null)
  }
  const deleteRef = useRef(deleteSelected)
  deleteRef.current = deleteSelected
  const cutRef = useRef(cutHere)
  cutRef.current = cutHere

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA'
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        cutRef.current()
        return
      }
      if (e.key === 'Escape' && selected) {
        setSelected(null)
        return
      }
      if (!selected || typing || (e.key !== 'Delete' && e.key !== 'Backspace')) return
      e.preventDefault()
      deleteRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selected, setSelected])

  // Clicking anywhere outside the timeline closes whatever is open.
  useEffect(() => {
    if (!selected) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.timeline')) setSelected(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [selected, setSelected])

  // Pulls a time onto the playhead (as it was when the drag began) when it is
  // within about 10px of it.
  const snapper = () => {
    const at = p.time
    const threshold = (10 / trackRef.current!.getBoundingClientRect().width) * duration
    return (t: number) => {
      const hit = Math.abs(t - at) < threshold
      setSnap({ t: at, hit })
      return hit ? at : t
    }
  }

  const labelStep = [1, 2, 5, 10, 15, 30, 60].find((s) => duration / s <= 10) ?? 60
  const labels: number[] = []
  for (let t = 0; t <= duration; t += labelStep) labels.push(t)

  const dragSpeed = (s: SpeedSection, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    setSelected({ kind: 'speed', id: s.id })
    const orig = { start: s.start, end: s.end }
    const len = orig.end - orig.start
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    startDrag(
      e,
      (dt) => {
        let start = orig.start
        let end = orig.end
        if (mode === 'move') {
          start = clamp(orig.start + dt, 0, duration - len)
          end = start + len
        } else if (mode === 'l') {
          start = clamp(snapTo(orig.start + dt), 0, orig.end - MIN_LEN)
        } else {
          end = clamp(snapTo(orig.end + dt), orig.start + MIN_LEN, duration)
        }
        patchSpeed(setEdit, s.id, { start, end })
      },
      () => setSnap(null),
    )
  }

  const dragTrim = (which: 'start' | 'end') => (e: React.PointerEvent) => {
    const { start, end } = edit.trim
    const t0 = which === 'start' ? start : end
    const snapTo = snapper()
    startDrag(
      e,
      (dt) => {
        const t = snapTo(t0 + dt)
        const next = which === 'start' ? clamp(t, 0, end - 0.5) : clamp(t, start + 0.5, duration)
        setEdit((s) => ({ ...s, trim: { ...s.trim, [which]: next } }))
        p.onSeek(next)
      },
      () => setSnap(null),
    )
  }

  // A zoom block: press and release to open it, press and drag to move it.
  const pressZoom = (z: Zoom) => (e: React.PointerEvent) => {
    const rect = trackRef.current!.getBoundingClientRect()
    const x0 = e.clientX
    const t0 = z.t
    let moved = false
    track(
      e,
      (x) => {
        if (Math.abs(x - x0) > 3) moved = true
        if (moved) {
          setSelected({ kind: 'zoom', id: z.id })
          patchZoom(setEdit, z.id, { t: clamp(t0 + ((x - x0) / rect.width) * duration, 0, duration) })
        }
      },
      () => {
        if (moved) return
        const now = Date.now()
        const prev = lastTap.current
        if (prev && prev.id === z.id && now - prev.at < 400) {
          lastTap.current = null
          setSelected({ kind: 'zoom', id: z.id })
          setOpenId(z.id)
        } else {
          lastTap.current = { id: z.id, at: now }
          p.onSeek(z.t)
          setSelected({ kind: 'zoom', id: z.id })
        }
      },
    )
  }

  // The four dividers of an open zoom: outer edges change how long the zoom
  // in / out takes, inner dividers trade time between neighbouring sections.
  const dragDivider = (which: 0 | 1 | 2 | 3, z: Zoom) => (e: React.PointerEvent) => {
    const r = resolveZoom(z, defaults)
    const t0 = z.t
    const start0 = t0 - r.easeIn
    const holdEnd0 = t0 + r.hold
    const end0 = holdEnd0 + r.easeOut
    startLaneDrag(
      e,
      (dt) => {
        let t = t0
        let easeIn = r.easeIn
        let hold = r.hold
        let easeOut = r.easeOut
        if (which === 0) {
          easeIn = t0 - clamp(start0 + dt, view.vs, t0 - 0.1)
        } else if (which === 1) {
          t = clamp(t0 + dt, start0 + 0.1, holdEnd0)
          easeIn = t - start0
          hold = holdEnd0 - t
        } else if (which === 2) {
          const b = clamp(holdEnd0 + dt, t0, end0 - 0.1)
          hold = b - t0
          easeOut = end0 - b
        } else {
          easeOut = clamp(end0 + dt, holdEnd0 + 0.1, view.ve) - holdEnd0
        }
        patchZoom(setEdit, z.id, { t: round(t), easeIn: round(easeIn), hold: round(hold), easeOut: round(easeOut) })
      },
      () =>
        setFocus((f) => {
          const latest = f && editRef.current.zooms.find((x) => x.id === f.id)
          return latest ? { id: latest.id, ...viewFor(latest, defaultsRef.current) } : f
        }),
    )
  }

  const selSpeed = selected?.kind === 'speed' ? edit.speeds.find((s) => s.id === selected.id) : undefined

  const ghosts = p.candidates.filter((c) => !edit.zooms.some((z) => z.id === c.id))
  const ghostRow = ghosts.length > 0 ? GHOST_ROW : 0
  const zoomLaneBottom = STRIP_TOP + STRIP_H + LANE_GAP + (inFocus ? FOCUS_H : LANE_H)
  const speedLaneBottom = STRIP_TOP + STRIP_H + LANE_GAP + LANE_H + ghostRow + LANE_GAP + LANE_H
  const popW = Math.min(POP_W, trackW || POP_W)
  const popPlace = (centerFrac: number, laneBottom: number) => {
    const center = centerFrac * trackW
    const left = clamp(center - popW / 2, 0, Math.max(0, trackW - popW))
    return { left, top: laneBottom + 8, width: popW, ['--caret' as string]: `${clamp(center - left, 16, popW - 16)}px` }
  }

  const zoomSpanSel = selZoom ? zoomSpan(selZoom, defaults) : null
  const inView = (t: number) => t >= view.vs && t <= view.ve

  return (
    <div className="timeline">
      <div className="tl-toolbar">
        <button onClick={p.onAddZoom}>+ Zoom</button>
        <button onClick={p.onAddSpeed}>+ Speed</button>
        <button onClick={cutHere} title="Cut the video at the playhead (⌘B)">
          Cut <kbd>⌘B</kbd>
        </button>
        <span className="muted small">
          Click a zoom or piece and press Delete to remove it, double-click a zoom to edit it. Drag the purple handles to trim.
        </span>
      </div>

      <div className={`tl ${dragging ? 'dragging' : ''}`} ref={trackRef}>
        <div className="tl-ruler" onPointerDown={scrub}>
          {labels.map((t) => (
            <span key={t} className="tl-label" style={{ left: pct(t) }}>
              {fmt(t)}
            </span>
          ))}
        </div>

        <div className="tl-strip" onPointerDown={pressStrip}>
          {thumbs.map((u, i) => (
            <img key={i} src={u} alt="" draggable={false} />
          ))}
          {p.clicks.map((t, i) => (
            <span key={i} className="tl-click" style={{ left: pct(t) }} />
          ))}
        </div>

        {pieces
          .filter((x) => x.deleted)
          .map((x) => (
            <div
              key={x.id}
              className="tl-deleted"
              style={{ left: pct(x.start), width: `${((x.end - x.start) / duration) * 100}%` }}
            />
          ))}
        {edit.splits.map((t) => (
          <div key={t} className="tl-split" style={{ left: pct(t) }} />
        ))}
        {selPiece && (
          <>
            <div
              className="tl-piecesel"
              style={{ left: pct(selPiece.start), width: `${((selPiece.end - selPiece.start) / duration) * 100}%` }}
            />
            {selPiece.deleted && (
              <button
                className="tl-restore"
                style={{ left: pct((selPiece.start + selPiece.end) / 2) }}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => {
                  setEdit((s) => restorePiece(s, selPiece))
                  setSelected(null)
                }}
              >
                Restore
              </button>
            )}
          </>
        )}

        {inFocus && zoomSpanSel && (
          <div
            className="tl-focusband"
            style={{ left: pct(zoomSpanSel.start), width: `${((Math.min(zoomSpanSel.end, duration) - Math.max(zoomSpanSel.start, 0)) / duration) * 100}%` }}
          />
        )}

        <div
          className={`tl-lane ${inFocus ? 'focus' : ''}`}
          onPointerDown={(e) => (inFocus ? scrubLane(e) : setSelected(null))}
        >
          {inFocus ? (
            <button className="tl-back" onPointerDown={(e) => e.stopPropagation()} onClick={() => setSelected(null)}>
              ‹ All zooms
            </button>
          ) : (
            <span className="tl-lanename">Zoom</span>
          )}

          {edit.zooms.map((z) => {
            const span = zoomSpan(z, defaults)
            const r = resolveZoom(z, defaults)
            const on = selected?.kind === 'zoom' && selected.id === z.id
            const open = inFocus && on
            const left = open ? span.start : Math.max(span.start, 0)
            const right = open ? span.end : Math.min(span.end, duration)
            return (
              <div
                key={z.id}
                className={`tl-block zoom ${on ? 'on' : ''} ${open ? 'focused' : ''} ${inFocus && !on ? 'hidden' : ''}`}
                style={{ left: lp(left), width: lw(left, right) }}
                onPointerDown={open ? scrubLane : pressZoom(z)}
              >
                <span className="tl-text">{r.level.toFixed(1)}×</span>
                <span className="segs">
                  <span className="part in" style={{ flexGrow: r.easeIn }}>
                    Zoom in {r.easeIn.toFixed(1)}s
                  </span>
                  <span className="part hold" style={{ flexGrow: Math.max(r.hold, 0.001) }}>
                    {r.hold >= 0.4 ? `Hold ${r.hold.toFixed(1)}s` : ''}
                  </span>
                  <span className="part out" style={{ flexGrow: r.easeOut }}>
                    Zoom out {r.easeOut.toFixed(1)}s
                  </span>
                </span>
                {on && (
                  <button
                    className="tl-x"
                    title="Delete zoom"
                    aria-label="Delete zoom"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => deleteRef.current()}
                  >
                    ×
                  </button>
                )}
              </div>
            )
          })}

          {inFocus && selZoom && zoomSpanSel && (
            <>
              {(() => {
                const r = resolveZoom(selZoom, defaults)
                const marks = [zoomSpanSel.start, selZoom.t, selZoom.t + r.hold, zoomSpanSel.end]
                return marks.map((t, i) => (
                  <span
                    key={i}
                    className={`tl-h ${i === 0 || i === 3 ? 'outer' : ''}`}
                    style={{ left: lp(t) }}
                    onPointerDown={dragDivider(i as 0 | 1 | 2 | 3, selZoom)}
                  />
                ))
              })()}
              {inView(p.time) && <span className="tl-lp" style={{ left: lp(p.time) }} />}
            </>
          )}
        </div>

        {ghosts.length > 0 && (
          <div className="tl-ghostrow" onPointerDown={() => setSelected(null)}>
            {ghosts.map((c) => (
              <button
                key={c.id}
                className={`tl-ghost ${inFocus ? 'hidden' : ''}`}
                style={{ left: pct(c.t) }}
                title="Add this zoom back"
                aria-label={`Add zoom at ${fmt(c.t)} back`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={() => p.onRestoreZoom(c)}
              >
                +
              </button>
            ))}
          </div>
        )}

        <div className="tl-lane" onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Speed</span>
          {edit.speeds.map((s) => {
            const on = selected?.kind === 'speed' && selected.id === s.id
            return (
              <div
                key={s.id}
                className={`tl-block speed ${s.rate < 1 ? 'slow' : ''} ${on ? 'on' : ''}`}
                style={{ left: pct(s.start), width: `${((s.end - s.start) / duration) * 100}%` }}
                onPointerDown={dragSpeed(s, 'move')}
              >
                <span className="edge l" onPointerDown={dragSpeed(s, 'l')} />
                <span className="tl-text">{s.rate}×</span>
                <span className="edge r" onPointerDown={dragSpeed(s, 'r')} />
                {on && (
                  <button
                    className="tl-x"
                    title="Delete speed change"
                    aria-label="Delete speed change"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => deleteRef.current()}
                  >
                    ×
                  </button>
                )}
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
        {snap && <div className={`tl-snap ${snap.hit ? 'hit' : ''}`} style={{ left: pct(snap.t) }} />}
        <div className={`tl-playhead ${inFocus ? 'short' : ''}`} style={{ left: pct(p.time) }} />

        {selZoom && inFocus && zoomSpanSel && trackW > 0 && (
          <ZoomPopover
            key={selZoom.id}
            zoom={selZoom}
            defaults={defaults}
            style={popPlace((((zoomSpanSel.start + zoomSpanSel.end) / 2 - view.vs) / viewLen) || 0.5, zoomLaneBottom)}
            onChange={(patch) => patchZoom(setEdit, selZoom.id, patch)}
          />
        )}
        {selSpeed && trackW > 0 && (
          <SpeedPopover
            key={selSpeed.id}
            rate={selSpeed.rate}
            style={popPlace((selSpeed.start + selSpeed.end) / 2 / duration, speedLaneBottom)}
            onChange={(rate) => patchSpeed(setEdit, selSpeed.id, { rate })}
          />
        )}
      </div>
    </div>
  )
}

function ZoomPopover(props: {
  zoom: Zoom
  defaults: ZoomSettings
  style: React.CSSProperties
  onChange: (patch: Partial<Zoom>) => void
}) {
  const { zoom, defaults, onChange } = props
  const r = resolveZoom(zoom, defaults)
  const edited = zoom.level !== undefined || zoom.easeIn !== undefined || zoom.hold !== undefined || zoom.easeOut !== undefined
  return (
    <div className="tl-pop" style={props.style}>
      <div className="pop-head">
        <strong>Zoom at {fmt(zoom.t)}</strong>
        {edited && (
          <span className="pop-actions">
            <button onClick={() => onChange({ level: undefined, easeIn: undefined, hold: undefined, easeOut: undefined })}>
              Reset timing
            </button>
          </span>
        )}
      </div>
      <div className="pop-fields">
        <Slider label="Zoom level" value={r.level} min={1.2} max={3} step={0.1} unit="×" onChange={(v) => onChange({ level: v })} />
        <Slider label="Focus left to right" value={zoom.x} min={0} max={1} step={0.01} unit="" onChange={(v) => onChange({ x: v })} />
        <Slider label="Focus top to bottom" value={zoom.y} min={0} max={1} step={0.01} unit="" onChange={(v) => onChange({ y: v })} />
      </div>
      <p className="muted small pop-hint">Drag the dividers above to change how long each part lasts.</p>
    </div>
  )
}

const SPEED_CHIPS = [0.25, 0.5, 2, 4, 8]

function SpeedPopover(props: { rate: number; style: React.CSSProperties; onChange: (rate: number) => void }) {
  return (
    <div className="tl-pop" style={props.style}>
      <div className="pop-head">
        <strong>Speed</strong>
        <span className="muted small">{props.rate < 1 ? 'Slower' : props.rate > 1 ? 'Faster' : 'Normal'}</span>
      </div>
      <Slider label="Speed" value={props.rate} min={0.25} max={8} step={0.25} unit="×" onChange={props.onChange} />
      <div className="chips">
        {SPEED_CHIPS.map((x) => (
          <button key={x} className={props.rate === x ? 'on' : ''} onClick={() => props.onChange(x)}>
            {x}×
          </button>
        ))}
      </div>
      <p className="muted small pop-hint">Drag the block's edges to choose where it starts and ends.</p>
    </div>
  )
}

function patchZoom(setEdit: SetEdit, id: string, patch: Partial<Zoom>) {
  setEdit((e) => ({ ...e, zooms: e.zooms.map((z) => (z.id === id ? { ...z, ...patch } : z)) }))
}

function patchSpeed(setEdit: SetEdit, id: string, patch: Partial<SpeedSection>) {
  setEdit((e) => ({ ...e, speeds: e.speeds.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
}

function removeSelected(setEdit: SetEdit, sel: Sel) {
  setEdit((e) => ({
    ...e,
    zooms: sel.kind === 'zoom' ? e.zooms.filter((z) => z.id !== sel.id) : e.zooms,
    speeds: sel.kind === 'speed' ? e.speeds.filter((s) => s.id !== sel.id) : e.speeds,
  }))
}
