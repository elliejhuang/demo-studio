import { useEffect, useRef, useState } from 'react'
import { addSplit, deletePiece, fmt, normalizeTrim, piecesOf, subtractRange, trimEdge, type EditState, type Piece, type SpeedSection } from './edit'
import { Slider } from './ui'
import { focusAt, MIN_GLIDE, newId, panTimes, resolveZoom, zoomSpan, type PanPoint, type Zoom, type ZoomSettings } from './zoom'

// What is selected: on the clip timeline a zoom, a pan inside one, a speed section or a
// piece of footage; on the project timeline a clip, a sound effect, the music, a text block
// or a marker.
export type Sel = { kind: 'zoom' | 'pan' | 'speed' | 'piece' | 'sound' | 'music' | 'text' | 'clip' | 'marker'; id: string }

// The zoom a selection belongs to: the zoom itself, or the one holding the selected pan.
export function zoomOfSel(zooms: Zoom[], sel: Sel | null): Zoom | undefined {
  if (sel?.kind === 'zoom') return zooms.find((z) => z.id === sel.id)
  if (sel?.kind === 'pan') return zooms.find((z) => z.pans?.some((q) => q.id === sel.id))
  return undefined
}
type SetEdit = (f: (e: EditState) => EditState) => void

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 100) / 100
const MIN_LEN = 0.3
const THUMBS = 14
const FOCUS_THUMBS = 12
const MIN_WIN = 1 // the closest you can zoom the timeline, in seconds
const MIN_TOTAL = 0.2 // a zoom can drop any of its three parts, but never be shorter than this

// Vertical layout, kept in step with the CSS so the pop-up can sit under a lane.
const STRIP_TOP = 24
const STRIP_H = 64
const LANE_GAP = 10
const LANE_H = 42
const FOCUS_H = 66
const GHOST_ROW = 26 // the row of dotted "add back" buttons under the zoom lane
const POP_W = 340
// Room a ruler label needs to the left of the timeline zoom buttons (label + buttons), with
// and without the extra Fit button.
const ZOOMCTL_W = 96
const ZOOMCTL_W_FIT = 132

// Frames sampled evenly across [from, to]. Each frame fills one slot of the range,
// so the strip can place them by time whatever window it is showing.
interface ThumbSet {
  from: number
  to: number
  count: number
  urls: string[]
}

function useThumbs(src: string, from: number, to: number, count: number, width: number, progressive: boolean, enabled = true) {
  const [set, setSet] = useState<ThumbSet | null>(null)
  useEffect(() => {
    if (!enabled) {
      setSet(null)
      return
    }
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
      const h = Math.round((width * v.videoHeight) / v.videoWidth)
      const c = document.createElement('canvas')
      c.width = width
      c.height = h
      const ctx = c.getContext('2d')!
      for (let i = 0; i < count && !dead; i++) {
        await new Promise<void>((resolve) => {
          v.onseeked = () => resolve()
          v.currentTime = from + ((i + 0.5) / count) * (to - from)
        })
        ctx.drawImage(v, 0, 0, width, h)
        urls.push(c.toDataURL('image/jpeg', 0.6))
        if (progressive && !dead) setSet({ from, to, count, urls: [...urls] })
      }
      if (!progressive && !dead) setSet({ from, to, count, urls })
    }
    void run()
    return () => {
      dead = true
      v.removeAttribute('src')
      v.load()
    }
  }, [src, from, to, count, width, progressive, enabled])
  return set
}

// The time window the timeline shows while one zoom is open: that zoom with room
// either side, so it reads as "a bit closer" rather than a tight crop.
function viewFor(z: Zoom, d: ZoomSettings, duration: number) {
  const span = zoomSpan(z, d)
  const pad = Math.max(1.2, (span.end - span.start) * 0.8)
  let vs = span.start - pad
  let ve = span.end + pad
  if (vs < 0) {
    ve -= vs
    vs = 0
  }
  if (ve > duration) {
    vs -= ve - duration
    ve = duration
  }
  return { vs: round(Math.max(0, vs)), ve: round(ve) }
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
  onSeek: (t: number, free?: boolean) => void
  candidates: Zoom[]
  onRestoreZoom: (z: Zoom) => void
  playing: boolean
  // Hovering previews a moment in the viewer; these keep and put back where the playhead
  // really was (which can be in another clip).
  hoverSave?: () => void
  hoverRestore?: () => void
  hoverCommit?: () => void
  // Markers (M) that fall in this clip, in its recording time.
  markers?: { id: string; t: number }[]
  onMarker?: (id: string) => void
}

export function Timeline(p: TimelineProps) {
  const { duration, edit, setEdit, selected, setSelected, defaults } = p
  const trackRef = useRef<HTMLDivElement>(null)
  const [snap, setSnap] = useState<{ t: number; hit: boolean } | null>(null)
  const [focus, setFocus] = useState<{ id: string; vs: number; ve: number } | null>(null)
  // A zoom is selected with one click; double-clicking opens it (zoomed timeline + controls).
  const [openId, setOpenId] = useState<string | null>(null)
  const lastTap = useRef<{ id: string; at: number } | null>(null)
  const [dragging, setDragging] = useState(false)
  // While something is being dragged the layout holds still, so nothing slides under
  // the pointer (footage a drag brings back gets its room when the drag ends).
  const [frozen, setFrozen] = useState<{ gaps: { start: number; end: number }[] } | null>(null)
  // Hovering the timeline previews that moment in the viewer; leaving puts the playhead back.
  const [hoverT, setHoverT] = useState<number | null>(null)
  const hoverBase = useRef<number | null>(null)
  const snapAt = useRef<number | null>(null)
  const [trackW, setTrackW] = useState(0)
  // Zoomed-in stretch of the timeline (display seconds), or null to show everything.
  const [zw, setZw] = useState<{ ds: number; len: number } | null>(null)
  const [thumbWin, setThumbWin] = useState<{ from: number; to: number } | null>(null)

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
  const selZoom = zoomOfSel(edit.zooms, selected)
  const selPan = selected?.kind === 'pan' ? selZoom?.pans?.find((q) => q.id === selected.id) : undefined
  const selPiece = selected?.kind === 'piece' ? pieces.find((x) => x.id === selected.id) : undefined

  // Opening a zoom fits the timeline to it. Selecting something else closes it.
  useEffect(() => {
    if (openId && zoomOfSel(editRef.current.zooms, selected)?.id !== openId) setOpenId(null)
  }, [selected, openId])
  useEffect(() => {
    if (!openId) return setFocus(null)
    const z = editRef.current.zooms.find((x) => x.id === openId)
    setFocus(z ? { id: z.id, ...viewFor(z, defaultsRef.current, duration) } : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId])

  const inFocus = !!(openId && focus && selZoom && focus.id === selZoom.id && openId === selZoom.id)

  // Deleted pieces are closed up: the timeline is drawn in "display time", which is
  // recording time with every cut squeezed out, so the pieces on either side of a
  // deleted one sit edge to edge.
  const gaps = mergeCuts(edit.cuts)
  // Trimmed-off footage is closed up like a deleted clip, so the timeline starts at
  // the first kept frame and ends at the last one.
  const liveLayoutGaps = mergeCuts([
    ...edit.cuts,
    ...(edit.trim.start > 1e-3 ? [{ start: 0, end: edit.trim.start }] : []),
    ...(edit.trim.end < duration - 1e-3 ? [{ start: edit.trim.end, end: duration }] : []),
  ])
  // The timeline keeps the scale it opened with: what was already cut or trimmed off then is
  // closed up and the rest fills the width. Footage cut, deleted or trimmed off since stays
  // where it was, as empty room, until the clip is opened again; footage brought back makes
  // room for itself.
  const [openGaps] = useState(() => liveLayoutGaps)
  const sessionGaps = overlapGaps(openGaps, liveLayoutGaps)
  const layoutGaps = frozen?.gaps ?? sessionGaps
  // The stretch of the recording the timeline spans: everything but the closed-up ends.
  const lead = layoutGaps.find((g) => g.start <= 1e-6)
  const tail = layoutGaps.find((g) => g.end >= duration - 1e-6 && g !== lead)
  const layoutSpan = { start: lead ? lead.end : 0, end: tail ? tail.start : duration }
  const toDisp = (t: number) => {
    let d = t
    for (const g of layoutGaps) d -= Math.min(Math.max(t - g.start, 0), g.end - g.start)
    return d
  }
  const fromDisp = (d: number) => {
    let t = d
    for (const g of layoutGaps) {
      if (t >= g.start - 1e-9) t += g.end - g.start
      else break
    }
    return t
  }
  const inGap = (t: number) => gaps.some((g) => t > g.start + 1e-6 && t < g.end - 1e-6)
  const inClosed = (t: number) => layoutGaps.some((g) => t > g.start + 1e-6 && t < g.end - 1e-6)
  // Everything on the timeline (ruler, filmstrip, lanes, handles) shares this window:
  // the whole recording, a stretch you zoomed into, or the zoom you opened.
  const view = inFocus
    ? { vs: focus!.vs, ve: focus!.ve }
    : zw
      ? { vs: fromDisp(zw.ds), ve: Math.min(layoutSpan.end, fromDisp(zw.ds + zw.len)) }
      : { vs: layoutSpan.start, ve: layoutSpan.end }
  const dvs = inFocus ? toDisp(view.vs) : zw ? zw.ds : 0
  // How much the timeline spans, in display seconds: the whole width when it isn't zoomed.
  const kept = Math.max(toDisp(layoutSpan.end), 0.01)
  const viewLen = inFocus ? Math.max(view.ve - view.vs, 0.01) : zw ? zw.len : kept
  const lp = (t: number) => `${((toDisp(t) - dvs) / viewLen) * 100}%`
  const lw = (a: number, b: number) => `${((toDisp(b) - toDisp(a)) / viewLen) * 100}%`
  const pct = (t: number) => lp(clamp(t, 0, duration))
  const inV = (t: number) => t >= view.vs - 1e-6 && t <= view.ve + 1e-6
  // A range clipped to the window, or null if it is entirely outside it (or deleted).
  const seg = (a: number, b: number) => {
    const l = Math.max(a, view.vs)
    const r = Math.min(b, view.ve)
    return r > l && toDisp(r) - toDisp(l) > 1e-6 ? { left: lp(l), width: lw(l, r) } : null
  }
  // Moves a recording time by dt seconds of what is on screen, hopping over cuts.
  const shift = (t: number, dt: number) => fromDisp(toDisp(t) + dt)
  // Pulls a clipped range in by px on each side, so neighbouring clips show a gap.
  const inset = (s: { left: string; width: string }, px: number) => ({
    left: `calc(${s.left} + ${px}px)`,
    width: `max(0px, calc(${s.width} - ${px * 2}px))`,
  })

  const baseThumbs = useThumbs(p.src, 0, duration, THUMBS, 160, true)
  // Sharper frames for the stretch on screen once the window has settled.
  useEffect(() => {
    if (!inFocus && !zw) {
      setThumbWin(null)
      return
    }
    const id = window.setTimeout(() => setThumbWin({ from: round(view.vs), to: round(view.ve) }), inFocus ? 0 : 250)
    return () => window.clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inFocus, zw?.ds, zw?.len, view.vs, view.ve])
  const focusThumbs = useThumbs(p.src, thumbWin?.from ?? 0, thumbWin?.to ?? 0, FOCUS_THUMBS, 240, false, !!thumbWin)
  const thumbImgs = (set: ThumbSet | null, layer: string) =>
    set?.urls.map((u, i) => {
      const step = (set.to - set.from) / set.count
      const a = set.from + i * step
      return (
        <img
          key={`${layer}${i}`}
          src={u}
          alt=""
          draggable={false}
          style={{ left: lp(a), width: `calc(${lw(a, a + step)} + 1px)` }}
        />
      )
    })

  // Window-level listeners so a drag keeps working when the pointer leaves the
  // element, and always ends on pointer-up, cancel, or a released button.
  const track = (e: React.PointerEvent, onMove: (clientX: number) => void, onEnd?: () => void) => {
    e.preventDefault()
    e.stopPropagation()
    setDragging(true)
    setFrozen({ gaps: sessionGaps })
    const end = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDragging(false)
      setFrozen(null)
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

  // dt is in seconds of whatever the timeline is currently showing.
  const startDrag = (e: React.PointerEvent, onMove: (dt: number) => void, onEnd?: () => void) => {
    const rect = trackRef.current!.getBoundingClientRect()
    const x0 = e.clientX
    track(e, (x) => onMove(((x - x0) / rect.width) * viewLen), onEnd)
  }

  const timeAt = (clientX: number) => {
    const rect = trackRef.current!.getBoundingClientRect()
    return clamp(fromDisp(dvs + ((clientX - rect.left) / rect.width) * viewLen), 0, duration)
  }

  // Seeks to where the pointer is and keeps following it. Inside an open zoom it
  // leaves the selection alone so the zoomed view stays put.
  const scrub = (e: React.PointerEvent) => {
    if (!inFocus) setSelected(null)
    p.onSeek(timeAt(e.clientX))
    track(e, (x) => p.onSeek(timeAt(x)))
  }

  // Pressing the filmstrip jumps there and selects the piece under the pointer.
  const pressStrip = (e: React.PointerEvent) => {
    const t = timeAt(e.clientX)
    if (!inFocus) {
      const piece = pieces.find((x) => t >= x.start && t < x.end)
      setSelected(piece ? { kind: 'piece', id: piece.id } : null)
    }
    p.onSeek(t)
    track(e, (x) => p.onSeek(timeAt(x)))
  }

  const onHover = (e: React.PointerEvent) => {
    if (dragging || p.playing || e.buttons !== 0) return
    const el = e.target as Element
    if (el.closest('.tl-pop, .tl-zoomctl')) return endHover()
    const t = clamp(timeAt(e.clientX), edit.trim.start, edit.trim.end)
    if (hoverBase.current === null) {
      hoverBase.current = getTimeRef.current()
      p.hoverSave?.()
    }
    setHoverT(t)
    p.onSeek(t)
  }
  const endHover = () => {
    if (hoverBase.current !== null) {
      if (p.hoverRestore) p.hoverRestore()
      else p.onSeek(hoverBase.current, true)
    }
    hoverBase.current = null
    setHoverT(null)
  }
  // Pressing anywhere commits the playhead where you are, so there's nothing to put back.
  const commitHover = () => {
    if (hoverBase.current !== null) p.hoverCommit?.()
    snapAt.current = hoverBase.current
    hoverBase.current = null
    setHoverT(null)
  }

  const dragPlayhead = (e: React.PointerEvent) => {
    p.onSeek(timeAt(e.clientX))
    track(e, (x) => p.onSeek(timeAt(x)))
  }

  // Zooming the timeline. `anchor` is where, across the timeline (0 to 1), to keep fixed.
  const zoomBy = (factor: number, anchor = 0.5) => {
    if (inFocus) return
    const cur = zw ?? { ds: 0, len: kept }
    const len = clamp(cur.len / factor, MIN_WIN, kept)
    if (len >= kept - 1e-6) return setZw(null)
    const at = cur.ds + anchor * cur.len
    setZw({ ds: clamp(at - anchor * len, 0, Math.max(0, kept - len)), len })
  }
  const panBy = (dSec: number) => {
    if (zw && !inFocus) setZw({ ds: clamp(zw.ds + dSec, 0, Math.max(0, kept - zw.len)), len: zw.len })
  }
  const playAnchor = () => {
    const f = (toDisp(getTimeRef.current()) - dvs) / viewLen
    return f >= 0 && f <= 1 ? f : 0.5
  }
  const api = useRef({ zoomBy, panBy, playAnchor, zoomed: false, inFocus: false, viewLen: 1 })
  api.current = { zoomBy, panBy, playAnchor, zoomed: !!zw, inFocus, viewLen }

  // ⌘/Ctrl + scroll (or a trackpad pinch) zooms around the pointer; sideways scroll pans.
  useEffect(() => {
    const el = trackRef.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const a = api.current
      if (a.inFocus) return
      const rect = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        const frac = clamp((e.clientX - rect.left) / rect.width, 0, 1)
        a.zoomBy(Math.exp(clamp(-e.deltaY * 0.02, -0.25, 0.25)), frac)
      } else if (a.zoomed && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)) {
        e.preventDefault()
        const d = e.shiftKey && Math.abs(e.deltaX) < Math.abs(e.deltaY) ? e.deltaY : e.deltaX
        a.panBy((d / rect.width) * a.viewLen)
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])

  // While playing, a zoomed timeline turns the page to follow the playhead.
  useEffect(() => {
    if (!zw || inFocus || dragging) return
    const d = toDisp(p.time)
    if (d < zw.ds - 1e-6 || d > zw.ds + zw.len) setZw({ ds: clamp(d - zw.len * 0.15, 0, Math.max(0, kept - zw.len)), len: zw.len })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.time])

  const cutHere = () => setEdit((s) => addSplit(s, getTimeRef.current(), duration))

  const deleteSelected = () => {
    // Text, sounds, music and clips belong to the project timeline, which deletes them.
    if (!selected || !['zoom', 'pan', 'speed', 'piece'].includes(selected.kind)) return
    if (selected.kind === 'piece') {
      const piece = piecesOf(editRef.current, duration).find((x) => x.id === selected.id)
      if (!piece) return
      const { trim } = editRef.current
      const trailing = piece.end >= trim.end - 0.001 && piece.start > trim.start + 0.001
      setEdit((s) => deletePiece(s, piece))
      // If the playhead was in it, move it to where the footage carries on (or ends).
      const now = getTimeRef.current()
      if (now >= piece.start && now < piece.end) {
        let to = trailing ? piece.start : Math.min(piece.end, duration)
        if (!trailing) for (let i = 0; i < 20; i++) {
          const c = editRef.current.cuts.find((x) => x.start <= to + 0.001 && x.end > to + 0.001)
          if (!c) break
          to = c.end
        }
        p.onSeek(to, true)
      }
    } else if (selected.kind === 'pan') {
      // Deleting a pan keeps its zoom open.
      const z = zoomOfSel(editRef.current.zooms, selected)
      if (z) {
        patchZoom(setEdit, z.id, { pans: dropEmpty((z.pans ?? []).filter((q) => q.id !== selected.id)) })
        setSelected({ kind: 'zoom', id: z.id })
      }
      return
    } else {
      removeSelected(setEdit, selected)
    }
    setSelected(null)
  }
  const deleteRef = useRef(deleteSelected)
  deleteRef.current = deleteSelected

  // ---- Pans -----------------------------------------------------------------------
  // A pan can go anywhere in the selected zoom's hold. It starts out looking where the
  // camera already looks at that moment; drag the video to move it.
  const holdOf = (z: Zoom) => ({ a: z.t, b: z.t + resolveZoom(z, defaults).hold })
  const canPan = (() => {
    if (!selZoom || !Number.isFinite(p.time)) return false
    const h = holdOf(selZoom)
    return p.time >= h.a - 1e-3 && p.time <= h.b + 1e-3
  })()
  const addPan = (): boolean => {
    const z = selZoom
    if (!z || !canPan) return false
    const r = resolveZoom(z, defaults)
    const h = holdOf(z)
    const t = clamp(p.time, h.a, h.b)
    const near = (z.pans ?? []).find((q) => Math.abs(q.t - t) < 0.1)
    if (near) {
      setSelected({ kind: 'pan', id: near.id })
      return true
    }
    const f = focusAt(z, r, t, defaults.easing)
    const pan: PanPoint = { id: newId(), t: Math.round(t * 1000) / 1000, x: round3(f.x), y: round3(f.y) }
    patchZoom(setEdit, z.id, { pans: [...(z.pans ?? []), pan].sort((a, b) => a.t - b.t) })
    setSelected({ kind: 'pan', id: pan.id })
    return true
  }
  const addPanRef = useRef(addPan)
  addPanRef.current = addPan
  const patchPan = (z: Zoom, id: string, patch: Partial<PanPoint>) =>
    setEdit((e) => ({
      ...e,
      zooms: e.zooms.map((x) => (x.id === z.id ? { ...x, pans: (x.pans ?? []).map((q) => (q.id === id ? { ...q, ...patch } : q)).sort((a, b) => a.t - b.t) } : x)),
    }))
  // Press a pan's mark to pick it (the playhead goes to it); drag it to change when it arrives.
  const dragPan = (z: Zoom, pan: PanPoint) => (e: React.PointerEvent) => {
    setSelected({ kind: 'pan', id: pan.id })
    const h = holdOf(z)
    const t0 = clamp(pan.t, h.a, h.b)
    p.onSeek(t0, true)
    startDrag(e, (dt) => {
      const t = round(clamp(shift(t0, dt), h.a, h.b))
      patchPan(z, pan.id, { t })
      p.onSeek(t, true)
    })
  }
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
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // ← / → are handled by the project timeline, which moves through every clip.
        if (e.key === '+' || e.key === '=') {
          api.current.zoomBy(1.6, api.current.playAnchor())
          return
        }
        if (e.key === '-' || e.key === '_') {
          api.current.zoomBy(1 / 1.6, api.current.playAnchor())
          return
        }
        if (e.key === '0') {
          setZw(null)
          return
        }
        if (e.key.toLowerCase() === 'p' && addPanRef.current()) {
          e.preventDefault()
          return
        }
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
      // Text overlays on the video belong to the timeline's selection too.
      if (!(e.target as Element).closest('.timeline, .ov, .aim')) setSelected(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [selected, setSelected])

  // Pulls a time onto the playhead (as it was when the drag began) when it is
  // within about 10px of it.
  const snapper = () => {
    const at = snapAt.current ?? p.time
    const threshold = (10 / trackRef.current!.getBoundingClientRect().width) * viewLen
    return (t: number) => {
      const hit = Math.abs(t - at) < threshold
      setSnap({ t: at, hit })
      return hit ? at : t
    }
  }

  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60]
  const labelStep = steps.find((s) => (view.ve - view.vs) / s <= 10) ?? 60
  const labels: number[] = []
  for (let t = Math.ceil(view.vs / labelStep - 1e-9) * labelStep; t <= view.ve + 1e-6; t += labelStep) if (!inClosed(t)) labels.push(round(t))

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
          start = clamp(shift(orig.start, dt), 0, duration - len)
          end = start + len
        } else if (mode === 'l') {
          start = clamp(snapTo(shift(orig.start, dt)), 0, orig.end - MIN_LEN)
        } else {
          end = clamp(snapTo(shift(orig.end, dt)), orig.start + MIN_LEN, duration)
        }
        patchSpeed(setEdit, s.id, { start, end })
        p.onSeek(mode === 'r' ? end : start, true)
      },
      () => setSnap(null),
    )
  }

  // The outer edges of the first and last clip trim the video. Pulling one back out
  // brings back everything on the way, including clips you deleted.
  const dragTrim = (which: 'start' | 'end') => (e: React.PointerEvent) => {
    const base = editRef.current
    const { start, end } = base.trim
    const t0 = which === 'start' ? start : end
    const snapTo = snapper()
    startDrag(
      e,
      (dt) => {
        const t = snapTo(t0 + dt)
        const next = which === 'start' ? clamp(t, 0, end - 0.5) : clamp(t, start + 0.5, duration)
        setEdit(() => trimEdge(base, which, next))
        p.onSeek(next, true)
      },
      () => {
        setSnap(null)
        setSelected(null)
      },
    )
  }

  // A zoom block: press and release to select it, press and drag to move it,
  // press twice quickly to open it.
  const pressZoom = (z: Zoom) => (e: React.PointerEvent) => {
    const rect = trackRef.current!.getBoundingClientRect()
    const x0 = e.clientX
    const t0 = z.t
    const pans0 = z.pans
    let moved = false
    track(
      e,
      (x) => {
        if (Math.abs(x - x0) > 3) moved = true
        if (moved) {
          setSelected({ kind: 'zoom', id: z.id })
          const nt = clamp(shift(t0, ((x - x0) / rect.width) * viewLen), 0, duration)
          // Its pans move with it.
          patchZoom(setEdit, z.id, { t: nt, ...(pans0 ? { pans: pans0.map((q) => ({ ...q, t: round(q.t + nt - t0) })) } : {}) })
          p.onSeek(nt, true)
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
          // The playhead goes where you clicked, inside the zoom.
          const span = zoomSpan(z, defaults)
          p.onSeek(clamp(timeAt(x0), Math.max(span.start, edit.trim.start), Math.min(span.end, edit.trim.end)))
          setSelected({ kind: 'zoom', id: z.id })
        }
      },
    )
  }

  // The edges of a selected clip. Only that clip changes: pulling an edge in cuts the
  // footage off (a gap opens, the clips after it slide along), and pulling it out
  // brings back footage you cut, up to the next clip. The neighbour never changes.
  const dragPieceEdge = (piece: Piece, which: 'l' | 'r') => (e: React.PointerEvent) => {
    const base = editRef.current
    const t0 = which === 'l' ? piece.start : piece.end
    startDrag(e, (dt) => {
      // Footage on either side of the edge is contiguous, so seconds on screen are seconds of footage.
      const { edit: next, at } = moveEdge(base, piece, which, t0 + dt, duration)
      setEdit(() => next)
      p.onSeek(clamp(t0 + dt, 0, duration), true)
      if (which === 'l') setSelected({ kind: 'piece', id: `piece-${Math.round(at * 1000)}` })
    })
  }

  // The edges of a selected zoom make the whole thing longer or shorter. The
  // zoom-in and zoom-out times stay as they are; the hold takes up the change.
  const dragZoomEdge = (which: 'l' | 'r', z: Zoom) => (e: React.PointerEvent) => {
    setSelected({ kind: 'zoom', id: z.id })
    const r = resolveZoom(z, defaults)
    const t0 = z.t
    const holdEnd0 = t0 + r.hold
    const MIN_HOLD = Math.max(0, MIN_TOTAL - r.easeIn - r.easeOut)
    startDrag(e, (dt) => {
      if (which === 'l') {
        const start = clamp(shift(t0 - r.easeIn, dt), 0, Math.max(0, holdEnd0 - MIN_HOLD - r.easeIn))
        const t = start + r.easeIn
        patchZoom(setEdit, z.id, { t: round(t), hold: round(holdEnd0 - t) })
        p.onSeek(start, true)
      } else {
        const end = clamp(shift(holdEnd0 + r.easeOut, dt), t0 + MIN_HOLD + r.easeOut, duration)
        patchZoom(setEdit, z.id, { hold: round(end - r.easeOut - t0) })
        p.onSeek(end, true)
      }
    })
  }

  // The four dividers of an open zoom: outer edges change how long the zoom
  // in / out takes, inner dividers trade time between neighbouring sections.
  const dragDivider = (which: 0 | 1 | 2 | 3, z: Zoom) => (e: React.PointerEvent) => {
    const r = resolveZoom(z, defaults)
    const t0 = z.t
    const start0 = t0 - r.easeIn
    const holdEnd0 = t0 + r.hold
    const end0 = holdEnd0 + r.easeOut
    startDrag(
      e,
      (dt) => {
        let t = t0
        let easeIn = r.easeIn
        let hold = r.hold
        let easeOut = r.easeOut
        // Any part can shrink to nothing: a zoom can be all hold, all zoom-in, and so on.
        if (which === 0) {
          easeIn = t0 - clamp(start0 + dt, view.vs, t0 - Math.max(0, MIN_TOTAL - r.hold - r.easeOut))
        } else if (which === 1) {
          t = clamp(t0 + dt, start0, holdEnd0)
          easeIn = t - start0
          hold = holdEnd0 - t
        } else if (which === 2) {
          const b = clamp(holdEnd0 + dt, t0, end0)
          hold = b - t0
          easeOut = end0 - b
        } else {
          easeOut = clamp(end0 + dt, holdEnd0 + Math.max(0, MIN_TOTAL - r.easeIn - r.hold), view.ve) - holdEnd0
        }
        patchZoom(setEdit, z.id, { t: round(t), easeIn: round(easeIn), hold: round(hold), easeOut: round(easeOut) })
        // The playhead sits on the divider being dragged.
        p.onSeek([t - easeIn, t, t + hold, t + hold + easeOut][which], true)
      },
      () =>
        setFocus((f) => {
          const latest = f && editRef.current.zooms.find((x) => x.id === f.id)
          return latest ? { id: latest.id, ...viewFor(latest, defaultsRef.current, duration) } : f
        }),
    )
  }

  const selSpeed = selected?.kind === 'speed' ? edit.speeds.find((s) => s.id === selected.id) : undefined

  const ghosts = p.candidates.filter((c) => !edit.zooms.some((z) => z.id === c.id) && c.t >= edit.trim.start && c.t <= edit.trim.end && !inGap(c.t))
  const ghostRow = ghosts.length > 0 ? GHOST_ROW : 0
  const zoomLaneBottom = STRIP_TOP + STRIP_H + LANE_GAP + (inFocus ? FOCUS_H : LANE_H)
  const speedLaneBottom = STRIP_TOP + STRIP_H + LANE_GAP + LANE_H + ghostRow + LANE_GAP + LANE_H
  const popW = Math.min(POP_W, trackW || POP_W)
  // Where a recording time sits across the timeline, 0 to 1, in the same display time as
  // everything else (so cuts before it don't push its pop-up off to one side).
  const frac = (t: number) => {
    const f = (toDisp(t) - dvs) / viewLen
    return Number.isFinite(f) ? f : 0.5
  }
  const popPlace = (centerFrac: number, laneBottom: number, w = popW) => {
    const center = centerFrac * trackW
    const left = clamp(center - w / 2, 0, Math.max(0, trackW - w))
    return { left, top: laneBottom + 8, width: w, ['--caret' as string]: `${clamp(center - left, 16, w - 16)}px` }
  }

  // The filmstrip is cut into one rounded shape per kept clip, with a little gap
  // between neighbours.
  const stripClip = (() => {
    if (trackW <= 0) return undefined
    const px = (t: number) => ((toDisp(t) - dvs) / viewLen) * trackW
    let d = ''
    for (const x of pieces) {
      if (x.deleted) continue
      const a = px(Math.max(x.start, view.vs, edit.trim.start))
      const b = px(Math.min(x.end, view.ve, edit.trim.end))
      if (b - a < 2) continue
      const x0 = b - a > 10 ? a + 3 : a
      const x1 = b - a > 10 ? b - 3 : b
      const r = Math.min(10, (x1 - x0) / 2)
      const h = STRIP_H
      d += `M${x0 + r} 0H${x1 - r}A${r} ${r} 0 0 1 ${x1} ${r}V${h - r}A${r} ${r} 0 0 1 ${x1 - r} ${h}H${x0 + r}A${r} ${r} 0 0 1 ${x0} ${h - r}V${r}A${r} ${r} 0 0 1 ${x0 + r} 0Z`
    }
    return `path('${d || 'M0 0Z'}')`
  })()

  const zoomSpanSel = selZoom ? zoomSpan(selZoom, defaults) : null
  const trimS = edit.trim.start
  const trimE = edit.trim.end
  const bandSeg = inFocus && zoomSpanSel ? seg(zoomSpanSel.start, zoomSpanSel.end) : null

  return (
    <div className="timeline">
      <div
        className={`tl ${dragging ? 'dragging' : ''}`}
        ref={trackRef}
        onPointerMove={onHover}
        onPointerLeave={endHover}
        onPointerDownCapture={commitHover}
      >
        {!inFocus && (
          <div className="tl-zoomctl" onPointerDown={(e) => e.stopPropagation()}>
            {zw && (
              <button onClick={() => setZw(null)} title="Show the whole timeline (0)">
                Fit
              </button>
            )}
            <button onClick={() => zoomBy(1 / 1.6, playAnchor())} disabled={!zw} title="Zoom the timeline out (-)" aria-label="Zoom timeline out">
              −
            </button>
            <button onClick={() => zoomBy(1.6, playAnchor())} title="Zoom the timeline in (+, or ⌘-scroll)" aria-label="Zoom timeline in">
              +
            </button>
          </div>
        )}
        <div className="tl-ruler" onPointerDown={scrub}>
          {labels
            .filter((t) => inFocus || trackW <= 0 || frac(t) * trackW < trackW - (zw ? ZOOMCTL_W_FIT : ZOOMCTL_W))
            .map((t) => (
            <span key={t} className="tl-label" style={{ left: lp(t) }}>
              {fmt(t)}
            </span>
          ))}
          {(p.markers ?? [])
            .filter((m) => inV(m.t) && !inClosed(m.t))
            .map((m) => (
              <button
                key={m.id}
                className={`tl-marker ${selected?.kind === 'marker' && selected.id === m.id ? 'on' : ''}`}
                style={{ left: lp(m.t) }}
                title={`Marker at ${fmt(m.t)}. Click to go there, Delete to remove it.`}
                aria-label={`Marker at ${fmt(m.t)}`}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  p.onMarker?.(m.id)
                }}
              />
            ))}
        </div>

        <div className="tl-strip" onPointerDown={pressStrip} style={{ clipPath: stripClip }}>
          {thumbImgs(baseThumbs, 'b')}
          {thumbImgs(focusThumbs, 'f')}
          {p.clicks
            .filter((t) => inV(t) && !inGap(t) && t >= edit.trim.start && t <= edit.trim.end)
            .map((t, i) => (
              <span key={i} className="tl-click" style={{ left: lp(t) }} />
            ))}
        </div>

        {selPiece &&
          !selPiece.deleted &&
          (() => {
            const a = Math.max(selPiece.start, trimS)
            const b = Math.min(selPiece.end, trimE)
            const s = seg(a, b)
            if (!s) return null
            const first = selPiece.start <= trimS + 1e-3
            const last = selPiece.end >= trimE - 1e-3
            return (
              <>
                <div className="tl-piecesel" style={inset(s, 3)} />
                {inV(a) && (
                  <div
                    className="tl-trim"
                    style={{ left: `calc(${lp(a)} + 3px)` }}
                    title={first ? 'Drag to trim the start' : 'Drag to change where this clip starts'}
                    onPointerDown={first ? dragTrim('start') : dragPieceEdge(selPiece, 'l')}
                  />
                )}
                {inV(b) && (
                  <div
                    className="tl-trim end"
                    style={{ left: `calc(${lp(b)} - 3px)` }}
                    title={last ? 'Drag to trim the end' : 'Drag to change where this clip ends'}
                    onPointerDown={last ? dragTrim('end') : dragPieceEdge(selPiece, 'r')}
                  />
                )}
              </>
            )
          })()}
        {bandSeg && <div className="tl-focusband" style={bandSeg} />}

        <div className={`tl-lane ${inFocus ? 'focus' : ''}`} onPointerDown={(e) => (inFocus ? scrub(e) : setSelected(null))}>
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
            const on = selZoom?.id === z.id
            const open = inFocus && on
            const total = Math.max(span.end - span.start, 1e-6)
            const left = open ? span.start : Math.max(span.start, 0)
            const right = open ? span.end : Math.min(span.end, duration)
            // Zooms that sit entirely in trimmed-off footage don't show.
            if (!open && !seg(left, right)) return null
            return (
              <div
                key={z.id}
                className={`tl-block zoom ${on ? 'on' : ''} ${open ? 'focused' : ''} ${inFocus && !on ? 'hidden' : ''}`}
                style={{ left: lp(left), width: lw(left, right) }}
                onPointerDown={open ? scrub : pressZoom(z)}
              >
                {!on && <span className="tl-text">{r.level.toFixed(1)}×</span>}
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
                  <>
                    <span className="tl-div" style={{ left: `${(r.easeIn / Math.max(r.easeIn + r.hold + r.easeOut, 1e-6)) * 100}%` }} title="Drag to change where the zoom in ends" onPointerDown={dragDivider(1, z)} />
                    <span className="tl-div" style={{ left: `${((r.easeIn + r.hold) / Math.max(r.easeIn + r.hold + r.easeOut, 1e-6)) * 100}%` }} title="Drag to change where the zoom out starts" onPointerDown={dragDivider(2, z)} />
                  </>
                )}
                {panTimes(z, r).map(({ p: q, at }) => (
                  <span
                    key={q.id}
                    className={`tl-pan ${selected?.kind === 'pan' && selected.id === q.id ? 'on' : ''}`}
                    style={{ left: `${((at - span.start) / total) * 100}%` }}
                    title={`Pan at ${fmt(at)}. Drag to change when it arrives, Delete to remove it.`}
                    onPointerDown={dragPan(z, q)}
                  />
                ))}
                <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change where the zoom starts" onPointerDown={dragZoomEdge('l', z)} />
                <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change where the zoom ends" onPointerDown={dragZoomEdge('r', z)} />
              </div>
            )
          })}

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

        <div className={`tl-lane ${inFocus ? 'dim' : ''}`} onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Speed</span>
          {edit.speeds.map((s) => {
            const on = selected?.kind === 'speed' && selected.id === s.id
            const box = seg(s.start, s.end)
            if (!box) return null
            return (
              <div
                key={s.id}
                className={`tl-block speed ${s.rate < 1 ? 'slow' : ''} ${on ? 'on' : ''}`}
                style={box}
                onPointerDown={dragSpeed(s, 'move')}
              >
                <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change where it starts" onPointerDown={dragSpeed(s, 'l')} />
                <span className="tl-text">{s.rate}×</span>
                <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change where it ends" onPointerDown={dragSpeed(s, 'r')} />
              </div>
            )
          })}
        </div>

        {hoverT !== null && !dragging && inV(hoverT) && <div className="tl-hover" style={{ left: lp(hoverT) }} />}
        {snap && inV(snap.t) && <div className={`tl-snap ${snap.hit ? 'hit' : ''}`} style={{ left: lp(snap.t) }} />}
        {inV(p.time) && (
          <>
            <div className="tl-playhead" style={{ left: lp(p.time) }} />
            <div className="tl-ph-grip" style={{ left: lp(p.time) }} title="Drag to move the playhead" onPointerDown={dragPlayhead} />
          </>
        )}

        {selZoom && zoomSpanSel && trackW > 0 && (
          <ZoomPopover
            key={selZoom.id}
            zoom={selZoom}
            pan={selPan}
            defaults={defaults}
            style={popPlace(frac((zoomSpanSel.start + zoomSpanSel.end) / 2), zoomLaneBottom)}
            onChange={(patch) => patchZoom(setEdit, selZoom.id, patch)}
            onParts={(patch) => {
              patchZoom(setEdit, selZoom.id, patch)
              setFocus({ id: selZoom.id, ...viewFor({ ...selZoom, ...patch }, defaults, duration) })
            }}
            canPan={canPan}
            onAddPan={() => void addPan()}
            onPickPan={(q) => {
              if (!q) {
                // The zoom's own point is what shows when it's fully in.
                setSelected({ kind: 'zoom', id: selZoom.id })
                p.onSeek(selZoom.t, true)
                return
              }
              setSelected({ kind: 'pan', id: q.id })
              p.onSeek(clamp(q.t, holdOf(selZoom).a, holdOf(selZoom).b), true)
            }}
            onPan={(id, patch) => patchPan(selZoom, id, patch)}
            onRemovePan={() => deleteSelected()}
          />
        )}
        {selSpeed && trackW > 0 && (
          <SpeedPopover
            key={selSpeed.id}
            rate={selSpeed.rate}
            style={popPlace(frac((selSpeed.start + selSpeed.end) / 2), speedLaneBottom)}
            onChange={(rate) => patchSpeed(setEdit, selSpeed.id, { rate })}
          />
        )}
      </div>
    </div>
  )
}

// Scrolls the pop-up fully into view once it has finished appearing.
export function useReveal() {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const id = window.setTimeout(() => ref.current?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' }), 340)
    return () => window.clearTimeout(id)
  }, [])
  return ref
}

const PART_DEFAULTS = { easeIn: 0.6, hold: 1, easeOut: 0.7 }

function ZoomPopover(props: {
  zoom: Zoom
  pan?: PanPoint
  defaults: ZoomSettings
  style: React.CSSProperties
  onChange: (patch: Partial<Zoom>) => void
  onParts: (patch: Partial<Zoom>) => void
  canPan: boolean
  onAddPan: () => void
  onPickPan: (p: PanPoint | null) => void
  onPan: (id: string, patch: Partial<PanPoint>) => void
  onRemovePan: () => void
}) {
  const { zoom, pan, defaults, onChange, onParts } = props
  const pans = [...(zoom.pans ?? [])].sort((a, b) => a.t - b.t)
  const r = resolveZoom(zoom, defaults)
  const edited = zoom.level !== undefined || zoom.easeIn !== undefined || zoom.hold !== undefined || zoom.easeOut !== undefined
  const ref = useReveal()
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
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
      <div className="pop-parts">
        <span className="muted small">Parts</span>
        {(
          [
            ['easeIn', 'Zoom in'],
            ['hold', 'Hold'],
            ['easeOut', 'Zoom out'],
          ] as const
        ).map(([k, label]) => {
          const on = r[k] > 0.001
          const total = r.easeIn + r.hold + r.easeOut
          const lastOne = on && total - r[k] < MIN_TOTAL
          return (
            <button
              key={k}
              className={on ? 'on' : ''}
              disabled={lastOne}
              title={lastOne ? 'A zoom needs at least one part' : on ? `Remove the ${label.toLowerCase()} part` : `Add a ${label.toLowerCase()} part`}
              onClick={() => onParts({ [k]: on ? 0 : (defaults[k] || PART_DEFAULTS[k]) })}
            >
              {label}
            </button>
          )
        })}
      </div>
      <div className="pop-parts pop-pans">
        <span className="muted small">Pans</span>
        {pans.length > 0 && (
          <button className={!pan ? 'on' : ''} title="The zoom's own focus, before any pan" onClick={() => props.onPickPan(null)}>
            Start
          </button>
        )}
        {pans.map((q, i) => (
          <button key={q.id} className={pan?.id === q.id ? 'on' : ''} title={`Pan ${i + 1}, at ${fmt(q.t)}`} onClick={() => props.onPickPan(q)}>
            {i + 1}
          </button>
        ))}
        <button
          className="add"
          disabled={!props.canPan}
          title={props.canPan ? 'Pan to another spot at the playhead, at the same zoom (P)' : 'Put the playhead in the zoom’s hold to add a pan there'}
          onClick={props.onAddPan}
        >
          Pan <kbd>P</kbd>
        </button>
      </div>
      {pan ? (
        <div className="pop-fields">
          <Slider label="Pan time" value={pan.glide ?? Math.max(MIN_GLIDE, r.easeIn)} min={0} max={5} step={0.1} unit="s" onChange={(v) => props.onPan(pan.id, { glide: v })} />
          <Slider label="Pan to, left to right" value={pan.x} min={0} max={1} step={0.05} unit="" onChange={(v) => props.onPan(pan.id, { x: v })} />
          <Slider label="Pan to, top to bottom" value={pan.y} min={0} max={1} step={0.05} unit="" onChange={(v) => props.onPan(pan.id, { y: v })} />
          <div className="pop-actions">
            <button onClick={props.onRemovePan}>Remove pan</button>
          </div>
        </div>
      ) : (
        <div className="pop-fields">
          <Slider label="Zoom level" value={r.level} min={1.2} max={3} step={0.1} unit="×" onChange={(v) => onChange({ level: v })} />
          <Slider label="Focus left to right" value={zoom.x} min={0} max={1} step={0.05} unit="" onChange={(v) => onChange({ x: v })} />
          <Slider label="Focus top to bottom" value={zoom.y} min={0} max={1} step={0.05} unit="" onChange={(v) => onChange({ y: v })} />
        </div>
      )}
      <p className="muted small pop-hint">
        {pan
          ? 'Drag the video to choose where this pan goes. Drag its mark on the zoom to change when it gets there.'
          : 'Drag the video to move where the zoom looks. Drag the zoom’s edges to make it longer or shorter, or the line between two colours to change where one part ends.'}
      </p>
    </div>
  )
}

const SPEED_CHIPS = [0.25, 0.5, 2, 4, 8]

function SpeedPopover(props: { rate: number; style: React.CSSProperties; onChange: (rate: number) => void }) {
  const ref = useReveal()
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Speed</strong>
        <span className="muted small">{props.rate < 1 ? 'Slower' : props.rate > 1 ? 'Faster' : 'Normal'}</span>
      </div>
      <Slider label="Speed" value={props.rate} min={0.25} max={8} step={0.1} unit="×" onChange={props.onChange} />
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

const EPS = 0.001
const MIN_CLIP = 0.3

// Moves one edge of one clip to `target`, from the edit as it was before the drag.
// Shortening a clip cuts the end off; lengthening it only reaches into footage that
// was cut, and stops at the next clip. Split points follow the edge so the clips and
// the cut stay lined up.
function moveEdge(base: EditState, p: Piece, which: 'l' | 'r', target: number, duration: number): { edit: EditState; at: number } {
  let cuts = base.cuts.map((c) => ({ ...c }))
  let splits = [...base.splits]
  const edge = which === 'r' ? p.end : p.start
  let at = edge
  const mark = (x: number) => {
    if (x > 0.05 && x < duration - 0.05) splits.push(x)
  }
  const shortening = which === 'r' ? target < edge : target > edge
  if (shortening) {
    at = which === 'r' ? Math.max(target, p.start + MIN_CLIP) : Math.min(target, p.end - MIN_CLIP)
    if (Math.abs(at - edge) > EPS) {
      cuts.push(which === 'r' ? { id: newId(), start: at, end: edge } : { id: newId(), start: edge, end: at })
      mark(at)
    } else at = edge
  } else if (target !== edge) {
    const gap = mergeCuts(cuts).find((g) => (which === 'r' ? Math.abs(g.start - edge) < EPS : Math.abs(g.end - edge) < EPS))
    const room = gap ? (which === 'r' ? gap.end : gap.start) : edge
    at = which === 'r' ? Math.min(target, room) : Math.max(target, room)
    if (Math.abs(at - edge) > EPS) {
      cuts = which === 'r' ? subtractRange(cuts, edge, at) : subtractRange(cuts, at, edge)
      // Split points inside the footage that was just given back are stale: that part
      // now belongs to this clip.
      const lo = Math.min(edge, at) - EPS
      const hi = Math.max(edge, at) + EPS
      splits = splits.filter((x) => x < lo || x > hi)
      mark(at)
    } else at = edge
  }
  return { edit: normalizeTrim({ ...base, cuts, splits: [...new Set(splits)].sort((a, b) => a - b) }), at }
}

// The parts of the recording closed up in both lists of gaps (each sorted and merged).
function overlapGaps(a: { start: number; end: number }[], b: { start: number; end: number }[]) {
  const out: { start: number; end: number }[] = []
  for (const x of a)
    for (const y of b) {
      const s = Math.max(x.start, y.start)
      const e = Math.min(x.end, y.end)
      if (e - s > 1e-6) out.push({ start: s, end: e })
    }
  return mergeCuts(out)
}

const round3 = (v: number) => Math.round(v * 1000) / 1000
// A zoom with no pans left drops the list, so it saves as it did before pans existed.
const dropEmpty = (pans: PanPoint[]) => (pans.length ? pans : undefined)

// The deleted sections, sorted and with overlaps joined.
function mergeCuts(cuts: { start: number; end: number }[]) {
  const out: { start: number; end: number }[] = []
  for (const c of [...cuts].sort((a, b) => a.start - b.start)) {
    const last = out[out.length - 1]
    if (last && c.start <= last.end + 1e-6) last.end = Math.max(last.end, c.end)
    else out.push({ start: c.start, end: c.end })
  }
  return out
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
