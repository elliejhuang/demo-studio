import { useEffect, useRef, useState } from 'react'
import { soundTitle, type LibraryItem, type MusicTrack, type SoundCue } from './audio'
import { fmt } from './edit'
import type { TextOverlay } from './overlay'
import { LAYER_POP_W, LayerPopover, MusicPopover, SoundPopover, TEXT_POP_W, TextPopover, type LayerInfo } from './Popovers'
import { layoutBoxes } from './sequence.js'
import type { Sel } from './Timeline'
import type { Layer, LayerLayout, ProjectEdit } from './types'

// The project timeline: the clips in order, then text and sounds, all in project time
// (seconds into the finished video). One second is the same width everywhere, so a clip's
// tile is as long as it plays.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 100) / 100
const MIN_LEN = 0.3

// Kept in step with the CSS (.ptl) so pop-ups can sit under their lane.
const RULER_H = 22
const CLIPS_H = 44
const LANE_GAP = 6
const LANE_H = 34
const LAYER_ROW = 30 // one more row of the Layers lane, for layers that overlap in time
const POP_W = 340

// A layer's recording, as the Layers lane and its pop-up show it.
export interface LayerMedia extends LayerInfo {
  src: string
  aspect: number // width / height
}

export interface ClipTile {
  id: string
  name: string
  src: string
  thumbAt: number // recording time of the frame on the tile
  start: number // project time
  end: number
  // Pull the start or end of the clip's trim by `dt` seconds of footage (drag the tile's edge bars).
  canTrim: boolean
}

interface Props {
  total: number
  time: number
  playing: boolean
  clips: ClipTile[]
  focusId: string | null
  project: ProjectEdit
  setProject: (f: (p: ProjectEdit) => ProjectEdit) => void
  clickMarks: number[] // project times of click sounds
  commentMarks: number[] // open comments
  markers: { id: string; t: number }[] // dropped with M
  onMarker: (id: string) => void
  onDeleteMarker: (id: string) => void
  selected: Sel | null
  setSelected: (s: Sel | null) => void
  onSeek: (T: number) => void
  onFocusClip: (id: string, at?: number) => void
  onMoveClip: (id: string, to: number) => void
  onDeleteClip: (id: string) => void
  onTrimClip: (id: string, which: 'start' | 'end', phase: 'start' | 'move' | 'end', dt: number) => void
  onAddFiles: (files: File[]) => void
  hoverSave: () => void
  hoverRestore: () => void
  hoverCommit: () => void
  library: LibraryItem[]
  onListen: (sound: string, volume: number) => void
  // Recordings shown on top of the video (project time), and what they show.
  layers: Layer[]
  setLayers: (f: (ls: Layer[]) => Layer[]) => void
  layerMedia: (media: string) => LayerMedia | null
  areaAspect: number // the recording area's width / height, for the layouts
}

export function ProjectTimeline(p: Props) {
  const { total, project, setProject, selected, setSelected } = p
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [snap, setSnap] = useState<{ t: number; hit: boolean } | null>(null)
  const [hoverT, setHoverT] = useState<number | null>(null)
  const hovering = useRef(false)
  const snapAt = useRef<number | null>(null)
  // A clip being dragged to a new place: where the pointer has it, and where it would land.
  const [move, setMove] = useState<{ id: string; dx: number; to: number } | null>(null)
  const [dropping, setDropping] = useState(false)
  const live = useRef(p)
  live.current = p

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const measure = () => setW(el.getBoundingClientRect().width)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // While a clip's edge is dragged the scale holds still, so the edge stays under the pointer.
  const [frozen, setFrozen] = useState<number | null>(null)
  // The scale never shrinks while the project is open: trimming, cutting or removing clips
  // leaves empty room at the end instead of stretching what's left. It refits on the next open.
  const widest = useRef(total)
  widest.current = Math.max(widest.current, total)
  const len = Math.max(total, frozen ?? 0, widest.current, 0.01)
  const lp = (t: number) => `${(clamp(t, 0, len) / len) * 100}%`
  const lw = (a: number, b: number) => `${((clamp(b, 0, len) - clamp(a, 0, len)) / len) * 100}%`
  const timeAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    return clamp(((clientX - r.left) / r.width) * len, 0, len)
  }

  const track = (e: React.PointerEvent, onMove: (clientX: number) => void, onEnd?: () => void) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(true)
    const end = () => {
      window.removeEventListener('pointermove', mv)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDragging(false)
      onEnd?.()
    }
    const mv = (ev: PointerEvent) => {
      if (ev.buttons === 0) return end()
      onMove(ev.clientX)
    }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  const startDrag = (e: React.PointerEvent, onMove: (dt: number) => void, onEnd?: () => void) => {
    const rect = ref.current!.getBoundingClientRect()
    const x0 = e.clientX
    track(e, (x) => onMove(((x - x0) / rect.width) * len), onEnd)
  }

  // Scrubbing the ruler moves the playhead; where you let go, that clip opens below.
  const scrub = (e: React.PointerEvent) => {
    setSelected(null)
    let at = timeAt(e.clientX)
    p.onSeek(at)
    track(
      e,
      (x) => p.onSeek((at = timeAt(x))),
      () => focusAt(at),
    )
  }
  const focusAt = (t: number) => {
    const tiles = live.current.clips
    const c = tiles.find((x, i) => t < x.end || i === tiles.length - 1)
    if (c && c.id !== live.current.focusId) p.onFocusClip(c.id)
  }

  // Hovering previews that moment; leaving puts the playhead back.
  const onHover = (e: React.PointerEvent) => {
    if (dragging || p.playing || e.buttons !== 0) return
    if ((e.target as Element).closest('.tl-pop')) return endHover()
    const t = timeAt(e.clientX)
    if (!hovering.current) {
      hovering.current = true
      snapAt.current = null
      p.hoverSave()
    }
    setHoverT(t)
    p.onSeek(t)
  }
  const endHover = () => {
    if (hovering.current) p.hoverRestore()
    hovering.current = false
    setHoverT(null)
  }
  const commitHover = () => {
    if (hovering.current) {
      snapAt.current = live.current.time
      p.hoverCommit()
    }
    hovering.current = false
    setHoverT(null)
  }

  // Pulls a time onto the playhead when it is within about 10px of it.
  const snapper = () => {
    const at = snapAt.current ?? p.time
    const threshold = (10 / Math.max(w, 1)) * len
    return (t: number) => {
      const hit = Math.abs(t - at) < threshold
      setSnap({ t: at, hit })
      return hit ? at : t
    }
  }

  // ---- Clips --------------------------------------------------------------------
  // Press a clip to open it on the clip timeline below (and put the playhead where you
  // pressed). Press and drag to move it: the others make room, and the viewer shows it.
  const pressClip = (c: ClipTile, index: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const x0 = e.clientX
    const at = timeAt(e.clientX)
    setSelected({ kind: 'clip', id: c.id })
    p.onFocusClip(c.id, at)
    const rect = ref.current!.getBoundingClientRect()
    const tiles = live.current.clips
    let moved = false
    let landAt = index
    track(
      e,
      (x) => {
        if (!moved && Math.abs(x - x0) < 4) return
        if (!moved) p.onSeek(c.start) // show the clip you're moving
        moved = true
        const dx = x - x0
        // Where the dragged clip's middle is now, against the middles of the others.
        const mid = ((c.start + c.end) / 2 / len) * rect.width + dx
        let to = 0
        tiles.forEach((o, k) => {
          if (k === index) return
          const om = ((o.start + o.end) / 2 / len) * rect.width
          if (mid > om) to++
        })
        landAt = to
        setMove({ id: c.id, dx, to })
      },
      () => {
        setMove(null)
        if (moved && landAt !== index) p.onMoveClip(c.id, landAt)
      },
    )
  }

  // While a clip is being moved, the others close up and open a gap where it would land.
  const landing = new Map<string, number>()
  if (move) {
    const order = p.clips.filter((c) => c.id !== move.id)
    order.splice(move.to, 0, p.clips.find((c) => c.id === move.id)!)
    let acc = 0
    for (const c of order) {
      landing.set(c.id, acc)
      acc += c.end - c.start
    }
  }
  const tileBox = (c: ClipTile) => {
    if (!move) return { left: lp(c.start), width: lw(c.start, c.end) }
    if (c.id === move.id) return { left: `calc(${lp(c.start)} + ${move.dx}px)`, width: lw(c.start, c.end) }
    const at = landing.get(c.id) ?? c.start
    return { left: lp(at), width: lw(at, at + c.end - c.start) }
  }

  const trimClip = (c: ClipTile, which: 'start' | 'end') => (e: React.PointerEvent) => {
    p.onTrimClip(c.id, which, 'start', 0)
    setFrozen(len)
    startDrag(
      e,
      (dt) => p.onTrimClip(c.id, which, 'move', dt),
      () => {
        setFrozen(null)
        p.onTrimClip(c.id, which, 'end', 0)
      },
    )
  }

  // ---- Text and sounds ------------------------------------------------------------
  const patchText = (id: string, patch: Partial<TextOverlay>) =>
    setProject((x) => ({ ...x, overlays: x.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)) }))

  // Drag a text block along, or drag an edge to change when it shows or goes. The playhead
  // follows, just inside the block so the text stays in view.
  const dragText = (o: TextOverlay, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    setSelected({ kind: 'text', id: o.id })
    const orig = { start: o.start, end: o.end }
    const span = orig.end - orig.start
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    startDrag(
      e,
      (dt) => {
        let start = orig.start
        let end = orig.end
        if (mode === 'move') {
          start = clamp(orig.start + dt, 0, Math.max(0, len - span))
          end = start + span
        } else if (mode === 'l') start = clamp(snapTo(orig.start + dt), 0, orig.end - MIN_LEN)
        else end = clamp(snapTo(orig.end + dt), orig.start + MIN_LEN, Math.max(len, orig.end))
        patchText(o.id, { start: round(start), end: round(end) })
        p.onSeek(mode === 'r' ? Math.max(start, end - 0.02) : start)
      },
      () => setSnap(null),
    )
  }

  const dragSound = (c: SoundCue) => (e: React.PointerEvent) => {
    e.stopPropagation()
    setSelected({ kind: 'sound', id: c.id })
    const orig = c.t
    const snapTo = snapper()
    startDrag(
      e,
      (dt) => {
        const t = round(clamp(snapTo(orig + dt), 0, Math.max(0, len - 0.05)))
        setProject((x) => ({ ...x, sounds: x.sounds.map((s) => (s.id === c.id ? { ...s, t } : s)) }))
        p.onSeek(t)
      },
      () => setSnap(null),
    )
  }

  // ---- Layers -----------------------------------------------------------------------
  const patchLayer = (id: string, patch: Partial<Layer>) => p.setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  // The longest a layer can run from `offset` at `rate`: to the end of its recording (an
  // image can run as long as you like).
  const maxLen = (l: Layer, offset = l.offset, rate = l.rate) => {
    const info = p.layerMedia(l.media)
    return !info || info.image ? Infinity : Math.max(MIN_LEN, (info.duration - offset) / rate)
  }
  // Press a layer to select it (the playhead goes where you pressed, so it shows on the
  // video). Drag it along to move it in time, or drag an edge to change when it comes on or
  // goes: the left edge trims its start, so what it shows stays where it was. The playhead
  // follows what you drag.
  const dragLayer = (l: Layer, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    setSelected({ kind: 'layer', id: l.id })
    const orig = { start: l.start, end: l.end, offset: l.offset }
    const span = orig.end - orig.start
    if (mode === 'move') p.onSeek(clamp(timeAt(e.clientX), l.start, Math.max(l.start, l.end - 0.02)))
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    const end0 = Math.max(p.total, 0.01)
    startDrag(
      e,
      (dt) => {
        if (mode === 'move') {
          const start = round(clamp(orig.start + dt, 0, Math.max(0, end0 - span)))
          patchLayer(l.id, { start, end: round(start + span) })
          p.onSeek(start)
        } else if (mode === 'l') {
          // Not before the start of its recording.
          const earliest = Math.max(0, orig.start - orig.offset / l.rate)
          const start = round(clamp(snapTo(orig.start + dt), earliest, orig.end - MIN_LEN))
          const offset = Math.max(0, Math.round((orig.offset + (start - orig.start) * l.rate) * 1000) / 1000)
          patchLayer(l.id, { start, offset })
          p.onSeek(start)
        } else {
          const end = round(clamp(snapTo(orig.end + dt), orig.start + MIN_LEN, Math.min(end0, orig.start + maxLen(l))))
          patchLayer(l.id, { end })
          p.onSeek(Math.max(orig.start, end - 0.02))
        }
      },
      () => setSnap(null),
    )
  }
  const layout = (l: Layer, name: LayerLayout) => {
    const info = p.layerMedia(l.media)
    const b = info && layoutBoxes(name, p.areaAspect, info.aspect)
    if (!b) return
    patchLayer(l.id, { layout: name, box: b.box, mainBox: b.mainBox ?? undefined, fit: b.fit, radius: b.radius, shadow: b.shadow })
  }

  // ---- Keys -------------------------------------------------------------------------
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const tag = el.tagName
      const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || el.isContentEditable
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      const cur = live.current
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // A frame (or a second with Shift), across every clip.
        e.preventDefault()
        const step = (e.shiftKey ? 1 : 1 / 30) * (e.key === 'ArrowRight' ? 1 : -1)
        cur.onSeek(clamp(cur.time + step, 0, cur.total))
        return
      }
      const sel = cur.selected
      if (!sel || (e.key !== 'Delete' && e.key !== 'Backspace')) return
      if (sel.kind === 'clip') {
        e.preventDefault()
        cur.onDeleteClip(sel.id)
      } else if (sel.kind === 'marker') {
        e.preventDefault()
        cur.onDeleteMarker(sel.id)
      } else if (sel.kind === 'layer') {
        e.preventDefault()
        cur.setLayers((ls) => ls.filter((l) => l.id !== sel.id))
        cur.setSelected(null)
      } else if (sel.kind === 'text' || sel.kind === 'sound' || sel.kind === 'music') {
        e.preventDefault()
        cur.setProject((x) => ({
          ...x,
          overlays: sel.kind === 'text' ? x.overlays.filter((o) => o.id !== sel.id) : x.overlays,
          sounds: sel.kind === 'sound' ? x.sounds.filter((s) => s.id !== sel.id) : x.sounds,
          music: sel.kind === 'music' ? null : x.music,
        }))
        cur.setSelected(null)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Clicking anywhere outside the timelines closes whatever is open.
  useEffect(() => {
    if (!selected) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.timeline, .ov, .aim, .layer-card, .layer-handles')) setSelected(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [selected, setSelected])

  // ---- Layout -------------------------------------------------------------------------
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
  const labelStep = steps.find((s) => len / s <= 10) ?? 600
  const labels: number[] = []
  for (let t = 0; t <= len + 1e-6; t += labelStep) labels.push(round(t))

  const hasLayers = p.layers.length > 0
  // Layers that overlap in time stack in rows, so each block can still be grabbed.
  const layerRow = new Map<string, number>()
  const rowEnds: number[] = []
  for (const l of [...p.layers].sort((a, b) => a.start - b.start)) {
    let r = rowEnds.findIndex((end) => end <= l.start + 1e-6)
    if (r < 0) r = rowEnds.length
    rowEnds[r] = l.end
    layerRow.set(l.id, r)
  }
  const layerLaneH = LANE_H + Math.max(0, rowEnds.length - 1) * LAYER_ROW
  const layerLaneBottom = RULER_H + CLIPS_H + LANE_GAP + layerLaneH
  const textLaneBottom = RULER_H + CLIPS_H + LANE_GAP + LANE_H + (hasLayers ? LANE_GAP + layerLaneH : 0)
  const soundLaneBottom = textLaneBottom + LANE_GAP + LANE_H
  const popW = Math.min(POP_W, w || POP_W)
  const popPlace = (t: number, laneBottom: number, pw = popW) => {
    const center = (clamp(t, 0, len) / len) * w
    return { left: clamp(center - pw / 2, 0, Math.max(0, w - pw)), top: laneBottom + 8, width: pw }
  }
  const selText = selected?.kind === 'text' ? project.overlays.find((o) => o.id === selected.id) : undefined
  const selSound = selected?.kind === 'sound' ? project.sounds.find((s) => s.id === selected.id) : undefined
  const selMusic: MusicTrack | null = selected?.kind === 'music' ? project.music : null
  const selLayer = selected?.kind === 'layer' ? p.layers.find((l) => l.id === selected.id) : undefined
  const joins = p.clips.slice(1).map((c) => c.start)

  return (
    <div
      className={`timeline ptl ${dropping ? 'dropping' : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        setDropping(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDropping(false)
        if (e.dataTransfer.files.length) p.onAddFiles([...e.dataTransfer.files])
      }}
    >
      <div className={`tl ${dragging ? 'dragging' : ''}`} ref={ref} onPointerMove={onHover} onPointerLeave={endHover} onPointerDownCapture={commitHover}>
        <div className="tl-ruler" onPointerDown={scrub}>
          {p.commentMarks
            .filter((m) => m >= 0 && m <= len)
            .map((m, i) => (
              <span key={`m${i}`} className="tl-comment" style={{ left: lp(m) }} title="Comment" />
            ))}
          {p.markers
            .filter((m) => m.t >= 0 && m.t <= len)
            .map((m) => (
              <button
                key={m.id}
                className={`tl-marker ${selected?.kind === 'marker' && selected.id === m.id ? 'on' : ''}`}
                style={{ left: lp(m.t) }}
                title={`Marker at ${fmt(m.t)}. Click to go there, Delete to remove it.`}
                aria-label={`Marker at ${fmt(m.t)}`}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  p.onMarker(m.id)
                }}
              />
            ))}
          {labels
            .filter((t) => (t / len) * w < w - 28)
            .map((t) => (
              <span key={t} className="tl-label" style={{ left: lp(t) }}>
                {fmt(t)}
              </span>
            ))}
        </div>

        <div className="ptl-clips" onPointerDown={(e) => e.target === e.currentTarget && scrub(e)}>
          {p.clips.map((c, i) => {
            const on = p.focusId === c.id
            const box = tileBox(c)
            return (
              <div
                key={c.id}
                className={`ptl-clip ${on ? 'on' : ''} ${move?.id === c.id ? 'moving' : ''} ${move ? 'shuffling' : ''}`}
                style={{ left: `calc(${box.left} + 2px)`, width: `max(6px, calc(${box.width} - 4px))` }}
                onPointerDown={pressClip(c, i)}
                title={`${c.name} · ${(c.end - c.start).toFixed(1)}s. Click to edit it below, drag to move it, Delete to take it out.`}
              >
                <ClipThumb src={c.src} t={c.thumbAt} />
                <span className="ptl-name">{c.name}</span>
                {on && c.canTrim && !move && (
                  <>
                    <span className="edge l bar" title="Drag to trim the start of this clip" onPointerDown={trimClip(c, 'start')} />
                    <span className="edge r bar" title="Drag to trim the end of this clip" onPointerDown={trimClip(c, 'end')} />
                  </>
                )}
              </div>
            )
          })}
          {move && <span className="ptl-insert" style={{ left: lp(landing.get(move.id) ?? 0) }} />}
        </div>

        {hasLayers && (
          <div className="tl-lane layers" style={{ height: layerLaneH }} onPointerDown={() => setSelected(null)}>
            <span className="tl-lanename">Layers</span>
            {joins.map((t, i) => (
              <span key={`j${i}`} className="ptl-join" style={{ left: lp(t) }} />
            ))}
            {p.layers.map((l) => {
              const on = selected?.kind === 'layer' && selected.id === l.id
              if (l.start >= len) return null
              const info = p.layerMedia(l.media)
              return (
                <div
                  key={l.id}
                  className={`tl-block layer ${on ? 'on' : ''}`}
                  style={{ left: lp(l.start), width: lw(l.start, l.end), top: 8 + (layerRow.get(l.id) ?? 0) * LAYER_ROW, bottom: 'auto', height: 26 }}
                  onPointerDown={dragLayer(l, 'move')}
                  title={`${info?.name ?? l.media}. Drag to move it, drag its edges to choose when it shows. Click to change its layout.`}
                >
                  {info && <ClipThumb src={info.src} t={l.offset + 0.05} />}
                  <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change when it comes on" onPointerDown={dragLayer(l, 'l')} />
                  <span className="ptl-name">{info?.name ?? l.media}</span>
                  <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change when it goes" onPointerDown={dragLayer(l, 'r')} />
                </div>
              )
            })}
          </div>
        )}

        <div className="tl-lane text" onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Text</span>
          {joins.map((t, i) => (
            <span key={`j${i}`} className="ptl-join" style={{ left: lp(t) }} />
          ))}
          {project.overlays.map((o) => {
            const on = selected?.kind === 'text' && selected.id === o.id
            if (o.start >= len) return null
            return (
              <div key={o.id} className={`tl-block text ${on ? 'on' : ''}`} style={{ left: lp(o.start), width: lw(o.start, o.end) }} onPointerDown={dragText(o, 'move')} title="Drag to move it. Click to change the text and look.">
                <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change when the text appears" onPointerDown={dragText(o, 'l')} />
                <span className="tl-text">{o.text}</span>
                <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change when the text goes" onPointerDown={dragText(o, 'r')} />
              </div>
            )
          })}
        </div>

        <div className="tl-lane sound" onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Sound</span>
          {joins.map((t, i) => (
            <span key={`j${i}`} className="ptl-join" style={{ left: lp(t) }} />
          ))}
          {project.music && (
            <div
              className={`tl-block music ${selected?.kind === 'music' ? 'on' : ''}`}
              style={{ left: 0, width: '100%' }}
              title="Music. Click to change the volume and fades."
              onPointerDown={(e) => {
                e.stopPropagation()
                setSelected({ kind: 'music', id: 'music' })
              }}
            >
              <span className="tl-text">♪ {soundTitle(project.music.sound, p.library)}</span>
            </div>
          )}
          {p.clickMarks.map((t, i) => (
            <span key={i} className="tl-clicksound" style={{ left: lp(t) }} title="Click sound" />
          ))}
          {project.sounds.map((c) => {
            if (c.t < 0 || c.t >= len) return null
            const on = selected?.kind === 'sound' && selected.id === c.id
            return (
              <div key={c.id} className={`tl-block cue ${on ? 'on' : ''}`} style={{ left: lp(c.t) }} onPointerDown={dragSound(c)} title="Drag to move it">
                <span className="tl-text">{soundTitle(c.sound, p.library)}</span>
              </div>
            )
          })}
        </div>

        {hoverT !== null && !dragging && <div className="tl-hover" style={{ left: lp(hoverT) }} />}
        {snap && <div className={`tl-snap ${snap.hit ? 'hit' : ''}`} style={{ left: lp(snap.t) }} />}
        <div className="tl-playhead" style={{ left: lp(p.time) }} />
        <div
          className="tl-ph-grip"
          style={{ left: lp(p.time) }}
          title="Drag to move the playhead"
          onPointerDown={(e) => {
            let at = timeAt(e.clientX)
            p.onSeek(at)
            track(
              e,
              (x) => p.onSeek((at = timeAt(x))),
              () => focusAt(at),
            )
          }}
        />

        {selLayer && w > 0 && (
          <LayerPopover
            key={selLayer.id}
            layer={selLayer}
            info={p.layerMedia(selLayer.media)}
            style={popPlace((selLayer.start + selLayer.end) / 2, layerLaneBottom, Math.min(LAYER_POP_W, w || LAYER_POP_W))}
            onChange={(patch) => patchLayer(selLayer.id, patch)}
            onLayout={(name) => layout(selLayer, name)}
            onOffset={(offset) => patchLayer(selLayer.id, { offset, end: round(Math.min(selLayer.end, selLayer.start + maxLen(selLayer, offset))) })}
            onRate={(rate) => patchLayer(selLayer.id, { rate, end: round(Math.min(selLayer.end, selLayer.start + maxLen(selLayer, selLayer.offset, rate))) })}
            onRemove={() => {
              p.setLayers((ls) => ls.filter((l) => l.id !== selLayer.id))
              setSelected(null)
            }}
          />
        )}
        {selText && w > 0 && (
          <TextPopover
            key={selText.id}
            overlay={selText}
            style={popPlace((selText.start + selText.end) / 2, textLaneBottom, Math.min(TEXT_POP_W, w || TEXT_POP_W))}
            onChange={(patch) => patchText(selText.id, patch)}
          />
        )}
        {selSound && w > 0 && (
          <SoundPopover
            key={selSound.id}
            cue={selSound}
            library={p.library}
            style={popPlace(selSound.t, soundLaneBottom)}
            onChange={(patch) => setProject((x) => ({ ...x, sounds: x.sounds.map((s) => (s.id === selSound.id ? { ...s, ...patch } : s)) }))}
            onListen={p.onListen}
          />
        )}
        {selMusic && w > 0 && (
          <MusicPopover
            music={selMusic}
            library={p.library}
            style={popPlace(len / 2, soundLaneBottom)}
            onChange={(patch) => setProject((x) => ({ ...x, music: x.music ? { ...x.music, ...patch } : x.music }))}
            onListen={p.onListen}
          />
        )}
      </div>
    </div>
  )
}

// One frame of a clip as its tile's background, repeated like a filmstrip. Frames are made
// one at a time (a project can have 50 clips) and kept for the session.
const thumbCache = new Map<string, Promise<string | null>>()
let thumbQueue: Promise<unknown> = Promise.resolve()

function frameOf(src: string, t: number): Promise<string | null> {
  const key = `${src}#${t.toFixed(2)}`
  let p = thumbCache.get(key)
  if (!p) {
    p = thumbQueue.then(
      () =>
        new Promise<string | null>((resolve) => {
          const v = document.createElement('video')
          v.muted = true
          v.preload = 'auto'
          const done = (url: string | null) => {
            v.removeAttribute('src')
            v.load()
            resolve(url)
          }
          const timer = window.setTimeout(() => done(null), 8000)
          v.onerror = () => {
            window.clearTimeout(timer)
            done(null)
          }
          v.onloadeddata = () => {
            v.onseeked = () => {
              window.clearTimeout(timer)
              const h = 72
              const c = document.createElement('canvas')
              c.width = Math.max(1, Math.round((h * v.videoWidth) / Math.max(1, v.videoHeight)))
              c.height = h
              c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height)
              done(c.toDataURL('image/jpeg', 0.6))
            }
            v.currentTime = Math.min(Math.max(t, 0), Math.max(0, v.duration - 0.05))
          }
          v.src = src
        }),
    )
    thumbQueue = p
    thumbCache.set(key, p)
  }
  return p
}

export function ClipThumb({ src, t }: { src: string; t: number }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let dead = false
    void frameOf(src, t).then((u) => !dead && setUrl(u))
    return () => {
      dead = true
    }
  }, [src, t])
  return <span className="ptl-thumb" style={url ? { backgroundImage: `url(${url})` } : undefined} />
}
