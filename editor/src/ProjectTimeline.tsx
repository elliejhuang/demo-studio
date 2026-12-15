import { useEffect, useRef, useState } from 'react'
import { soundTitle, type LibraryItem, type MusicTrack, type SoundCue } from './audio'
import { tilesOf, type ClipState, type Tile } from './clipOps'
import { fmt, normalizeTrim, subtractRange, type EditState, type SpeedSection } from './edit'
import type { TextOverlay } from './overlay'
import { LAYER_POP_W, LayerPopover, MusicPopover, SoundPopover, TEXT_POP_W, TextPopover, type LayerInfo } from './Popovers'
import { freeTrack, inSection, isHiddenClick, layoutBoxes, projectTime, recordingTimeAt, shownClicks, zoomsFromClicks, type Layout } from './sequence.js'
import { dropEmpty, MIN_TOTAL, round3, SpeedPopover, useReveal, ZoomPopover, zoomOfSel, type Sel } from './Timeline'
import type { Layer, LayerLayout, Marker, ProjectEdit } from './types'
import { focusAt as panFocusAt, newId, panTimes, resolveZoom, zoomSpan, type ClickPoint, type PanPoint, type Zoom, type ZoomSettings } from './zoom'
import { Slider, Toggle } from './ui'
import { COLOR_KEYS, DEFAULT_TRANSITION_SECONDS, hasColor, normalizeColor, type ClipColor, type Transition, type TransitionKind } from './vlog'
import { Waveform } from './Waveform'

// The one timeline, in project time (seconds into the finished video). Top to bottom: the
// ruler with markers, the overlay tracks (layers, highest track on top), the main row of clips
// as filmstrip tiles, then the Zoom, Speed, Text and Sound lanes. One second is the same width
// everywhere. Zooms and speed sections belong to their clip's footage (recording time) and are
// shown and edited where that footage plays.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 100) / 100
const MIN_LEN = 0.3
const MIN_WIN = 1 // the closest you can zoom the timeline, in seconds

// Vertical layout, kept in step with the CSS (.ptl) so drags and pop-ups know the rows.
const RULER_H = 22
const MAIN_H = 44 // the clips row; a layer's block is the same height
const LANE_GAP = 6
const OV_ROW = MAIN_H + LANE_GAP // one overlay track: a block as tall as a clip, and a gap
const OV_EMPTY = 16 // the empty overlay track shown before there are any layers
const LANE_H = 30
const GHOST_ROW = 22 // the row of dotted "add back" buttons under the zoom lane
const POP_W = 340
const END_ROOM = 104 // px kept free after the last clip (fitted view): where files can be dropped

// A layer's recording, as the overlay tracks and the layer pop-up show it.
export interface LayerMedia extends LayerInfo {
  src: string
  aspect: number // width / height
}

// What the timeline needs to know about a clip's recording.
export interface ClipMeta {
  name: string
  src: string
  duration: number
  clicks: ClickPoint[] // every click, hidden ones too (recording time)
  needsFit: boolean // its shape differs from the frame's, so Fit matters
  hasSound: boolean // its recording has sound
  image: boolean // a still image
}

type Phase = 'start' | 'move' | 'end'

interface Props {
  total: number
  time: number
  playing: boolean
  clips: ClipState[]
  lay: Layout
  meta: (c: ClipState) => ClipMeta
  zoom: ZoomSettings
  project: ProjectEdit
  setProject: (f: (p: ProjectEdit) => ProjectEdit) => void
  setClipEdit: (id: string, f: (e: EditState) => EditState) => void
  patchClip: (id: string, patch: Partial<ClipState>) => void
  commentMarks: number[] // open comments
  markers: Marker[] // dropped with M
  setMarkers: (f: (ms: Marker[]) => Marker[]) => void
  selected: Sel | null
  setSelected: (s: Sel | null) => void
  onSeek: (T: number) => void
  onSeekClip: (i: number, r: number, free?: boolean) => void
  onFocusClip: (id: string) => void
  onSplit: () => void
  onDeleteTile: (t: Tile) => void
  onMoveTile: (t: Tile, to: number) => void
  onTrimTile: (t: Tile, which: 'l' | 'r', phase: Phase, dt: number) => void
  onTileToLayer: (t: Tile, start: number, track: number) => void
  onLayerToClip: (id: string, to: number) => void
  onHideClick: (clipId: string, t: number, hide: boolean) => void
  // Files dropped on the clips row (at place `to` among the tiles; left out: the end), or on
  // the overlay row (a layer at project time `at` on overlay track `track`).
  onAddFiles: (files: File[], to?: number) => void
  onAddLayerFiles: (files: File[], at: number, track: number) => void
  hoverSave: () => void
  hoverRestore: () => void
  hoverCommit: () => void
  library: LibraryItem[]
  onListen: (sound: string, volume: number) => void
  layers: Layer[]
  setLayers: (f: (ls: Layer[]) => Layer[]) => void
  layerMedia: (media: string) => LayerMedia | null
  areaAspect: number // the recording area's width / height, for the layouts
  // A drag starts (true) and ends (false): everything it changes undoes in one step.
  onGesture?: (on: boolean) => void
}

// A tile or a layer being dragged somewhere: along its row, up onto an overlay track, or
// down into the main row.
type Drag =
  | { kind: 'tile'; key: string; dx: number; zone: 'main'; to: number }
  | { kind: 'tile'; key: string; dx: number; zone: 'track'; track: number; start: number }
  | { kind: 'layer'; id: string; zone: 'track'; track: number; start: number }
  | { kind: 'layer'; id: string; zone: 'main'; to: number }

export function ProjectTimeline(p: Props) {
  const { total, project, setProject, selected, setSelected, clips, lay, zoom: defaults } = p
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [snap, setSnap] = useState<{ t: number; hit: boolean } | null>(null)
  const [hoverT, setHoverT] = useState<number | null>(null)
  const hovering = useRef(false)
  const snapAt = useRef<number | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  // Files being dragged over the timeline: where they'd land.
  const [dropping, setDropping] = useState<null | { zone: 'layer'; t: number; track: number } | { zone: 'clips'; to: number; at: number }>(null)
  // A zoom opened by double-clicking it: the timeline closes in on it.
  const [openZoom, setOpenZoom] = useState<{ id: string; clip: string } | null>(null)
  const lastTap = useRef<{ id: string; at: number } | null>(null)
  // Zoomed-in stretch of the timeline (+ / - / ⌘-scroll), or null to show everything.
  const [win, setWin] = useState<{ vs: number; len: number } | null>(null)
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

  // ---- Where things are ---------------------------------------------------------------
  const tiles = tilesOf(clips, lay)
  const slotStart = (i: number) => lay.slots[i]?.start ?? 0
  // Project time of recording time r in clip i (clamped into its kept footage), and back.
  const P = (i: number, r: number) => projectTime(lay, clips, i, r)
  const R = (i: number, T: number, edit = clips[i].edit) => {
    const s = lay.slots[i]
    return recordingTimeAt(edit, Math.max(0, Math.min(T, s ? s.end : T) - slotStart(i)))
  }
  const clipIndex = (id: string | undefined) => clips.findIndex((c) => c.id === id)

  // While a clip's edge is dragged the scale holds still, so the edge stays under the pointer.
  const [frozen, setFrozen] = useState<number | null>(null)
  // The scale never shrinks while the project is open: trimming, cutting or removing clips
  // leaves empty room at the end instead of stretching what's left. It refits on the next open.
  const widest = useRef(total)
  widest.current = Math.max(widest.current, total)
  const len = Math.max(total, frozen ?? 0, widest.current, 0.01)

  // The stretch on screen: everything, a stretch zoomed into, or the zoom that's open.
  const selZoomClip = selected?.clip ? clipIndex(selected.clip) : -1
  const openIdx = openZoom ? clipIndex(openZoom.clip) : -1
  const openZ = openIdx >= 0 ? clips[openIdx].edit.zooms.find((z) => z.id === openZoom!.id) : undefined
  const focusView = (() => {
    if (!openZ || openIdx < 0) return null
    const s = zoomSpan(openZ, defaults)
    const a = P(openIdx, Math.max(s.start, clips[openIdx].edit.trim.start))
    const b = P(openIdx, Math.min(s.end, clips[openIdx].edit.trim.end))
    const pad = Math.max(1.2, (b - a) * 0.8)
    const vs = Math.max(0, a - pad)
    return { vs, len: Math.max(MIN_WIN, Math.min(len, b + pad) - vs) }
  })()
  // Fitted to the whole video, the clips row keeps a little room at its end for dropping files.
  const room = w > 200 ? (len * END_ROOM) / (w - END_ROOM) : 0
  const view = focusView ?? win ?? { vs: 0, len: len + room }
  const vs = view.vs
  const vlen = Math.max(view.len, 0.01)
  const frac = (t: number) => (t - vs) / vlen
  const lp = (t: number) => `${frac(t) * 100}%`
  const lw = (a: number, b: number) => `${((b - a) / vlen) * 100}%`
  const inV = (t: number) => t >= vs - 1e-6 && t <= vs + vlen + 1e-6
  const timeAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    return clamp(vs + ((clientX - r.left) / r.width) * vlen, 0, len)
  }

  useEffect(() => {
    if (openZoom && !(selected && (selected.kind === 'zoom' || selected.kind === 'pan') && selected.clip === openZoom.clip && zoomOfSel(clips[clipIndex(openZoom.clip)]?.edit.zooms ?? [], selected)?.id === openZoom.id)) setOpenZoom(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  // ---- Dragging -----------------------------------------------------------------------
  const track = (e: React.PointerEvent, onMove: (clientX: number, clientY: number, ev: PointerEvent) => void, onEnd?: () => void) => {
    e.preventDefault()
    e.stopPropagation()
    // preventDefault keeps focus where it was: let go of a text field (the project name,
    // say), so Delete, ⌘B and ⌘Z reach the timeline instead of editing that text.
    blurField()
    setDragging(true)
    live.current.onGesture?.(true)
    const end = () => {
      window.removeEventListener('pointermove', mv)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      setDragging(false)
      onEnd?.()
      live.current.onGesture?.(false)
    }
    const mv = (ev: PointerEvent) => {
      if (ev.buttons === 0) return end()
      onMove(ev.clientX, ev.clientY, ev)
    }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
  }
  // dt is seconds of project time on screen.
  const startDrag = (e: React.PointerEvent, onMove: (dt: number) => void, onEnd?: () => void) => {
    const rect = ref.current!.getBoundingClientRect()
    const x0 = e.clientX
    track(e, (x) => onMove(((x - x0) / rect.width) * vlen), onEnd)
  }

  // Scrubbing the ruler moves the playhead.
  const scrub = (e: React.PointerEvent) => {
    if (!focusView) setSelected(null)
    let at = timeAt(e.clientX)
    p.onSeek(at)
    track(
      e,
      (x) => p.onSeek((at = timeAt(x))),
      () => focusClipAt(at),
    )
  }
  const focusClipAt = (t: number) => {
    const ts = tilesOf(live.current.clips, live.current.lay)
    const c = ts.find((x, i) => t < x.end || i === ts.length - 1)
    if (c) p.onFocusClip(c.clip.id)
  }

  // Hovering previews that moment; leaving puts the playhead back.
  const onHover = (e: React.PointerEvent) => {
    if (dragging || p.playing || e.buttons !== 0) return
    if ((e.target as Element).closest('.tl-pop, .tl-zoomctl')) return endHover()
    const t = Math.min(timeAt(e.clientX), total)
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
    const threshold = (10 / Math.max(w, 1)) * vlen
    return (t: number) => {
      const hit = Math.abs(t - at) < threshold
      setSnap({ t: at, hit })
      return hit ? at : t
    }
  }

  // Light snapping for a block moved along (a layer, or a clip going up onto a track): its start
  // or end lands on one of `targets` (the playhead where the drag began, clip edges, other
  // layers' edges) within about 8px, and stays there until pulled 12px away, so it doesn't
  // flick between two targets close together. Returns the snapped start.
  const moveSnapper = (targets: number[]) => {
    const spp = vlen / Math.max(w, 1) // seconds per pixel
    let held: { t: number; end: boolean } | null = null
    return (start: number, len: number) => {
      const at = (h: { t: number; end: boolean }) => (h.end ? h.t - len : h.t)
      if (held && Math.abs(at(held) - start) > 12 * spp) held = null
      if (!held) {
        let bd = 8 * spp
        for (const t of targets)
          for (const end of [false, true]) {
            const d = Math.abs((end ? t - len : t) - start)
            if (d <= bd) {
              bd = d
              held = { t, end }
            }
          }
      }
      setSnap(held ? { t: held.t, hit: true } : null)
      return held ? at(held) : start
    }
  }

  // ---- Zooming the timeline -------------------------------------------------------------
  const zoomBy = (factor: number, anchor = 0.5) => {
    if (focusView) return
    const cur = win ?? { vs: 0, len }
    const n = clamp(cur.len / factor, MIN_WIN, len)
    if (n >= len - 1e-6) return setWin(null)
    const at = cur.vs + anchor * cur.len
    setWin({ vs: clamp(at - anchor * n, 0, Math.max(0, len - n)), len: n })
  }
  const playAnchor = () => {
    const f = frac(live.current.time)
    return f >= 0 && f <= 1 ? f : 0.5
  }
  const api = useRef({ zoomBy, playAnchor, win, focus: false, vlen, len })
  api.current = { zoomBy, playAnchor, win, focus: !!focusView, vlen, len }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const onWheel = (e: WheelEvent) => {
      const a = api.current
      if (a.focus) return
      const rect = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        a.zoomBy(Math.exp(clamp(-e.deltaY * 0.02, -0.25, 0.25)), clamp((e.clientX - rect.left) / rect.width, 0, 1))
      } else if (a.win && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)) {
        e.preventDefault()
        const d = e.shiftKey && Math.abs(e.deltaX) < Math.abs(e.deltaY) ? e.deltaY : e.deltaX
        const wv = a.win
        setWin({ vs: clamp(wv.vs + (d / rect.width) * a.vlen, 0, Math.max(0, a.len - wv.len)), len: wv.len })
      }
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [])
  // While playing, a zoomed timeline turns the page to follow the playhead.
  useEffect(() => {
    if (!win || focusView || dragging) return
    if (p.time < win.vs - 1e-6 || p.time > win.vs + win.len) setWin({ vs: clamp(p.time - win.len * 0.15, 0, Math.max(0, len - win.len)), len: win.len })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.time])

  // ---- Vertical rows ---------------------------------------------------------------------
  const tracks = p.layers.length ? Math.max(...p.layers.map((l) => l.track ?? 0)) + 1 : 0
  // With no tracks yet, the empty one opens up to a full row while a clip is held over it, so
  // what it would become shows at its real height.
  const liftingTile = drag?.kind === 'tile' && drag.zone === 'track'
  const ovH = tracks ? tracks * OV_ROW : liftingTile ? OV_ROW : OV_EMPTY
  const ovTop = RULER_H
  const mainTop = ovTop + ovH + LANE_GAP
  const mainBottom = mainTop + MAIN_H
  const zoomTop = mainBottom + LANE_GAP
  // The rows as they are now, for drags that started a few renders ago.
  const rows = useRef({ tracks, mainTop })
  rows.current = { tracks, mainTop }
  // The overlay track at a height on the timeline (above the top one makes a new one), or
  // 'main' for the main row and below.
  const zoneAt = (y: number): number | 'main' => {
    const { tracks, mainTop } = rows.current
    if (y >= mainTop - LANE_GAP / 2) return 'main'
    if (!tracks) return 0
    if (y < ovTop) return tracks
    return clamp(tracks - 1 - Math.floor((y - ovTop) / OV_ROW), 0, tracks - 1)
  }
  // Above the top track (a new one) a block shows raised over the ruler, still inside the timeline.
  const trackTop = (t: number) => (t >= tracks ? ovTop - 16 : ovTop + (tracks - 1 - t) * OV_ROW)

  // ---- Clips -----------------------------------------------------------------------------
  // Press a tile to select it (purple outline and edge bars) and put the playhead there. Drag
  // it along to move it, or up onto an overlay track to put it on top of the video there.
  const pressTile = (t: Tile, k: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    const x0 = e.clientX
    const y0 = e.clientY
    const grab = timeAt(e.clientX) - t.start
    setSelected({ kind: 'clip', id: t.key })
    p.onFocusClip(t.clip.id)
    p.onSeek(clamp(timeAt(e.clientX), t.start, Math.max(t.start, t.end - 0.02)))
    const rect = ref.current!.getBoundingClientRect()
    const all = tilesOf(live.current.clips, live.current.lay)
    const others = all.filter((x) => x.key !== t.key)
    const tlen = t.end - t.start
    // Up on a track it can start anywhere in the video that's left once the main row closes up
    // behind it (its end is cut off at the video's end), snapping to the playhead, the edges
    // of the clips as they'll be, and the other layers' edges.
    const rest = total - tlen
    const edges: number[] = [0, rest]
    let acc = 0
    for (const o of others) edges.push((acc += o.end - o.start))
    const snapMove = moveSnapper([...edges, ...p.layers.flatMap((l) => [l.start, l.end])])
    let moved = false
    let last: Drag | null = null
    track(
      e,
      (x, y) => {
        if (!moved && Math.hypot(x - x0, y - y0) < 4) return
        moved = true
        const zone = zoneAt(y - rect.top)
        if (zone === 'main') {
          // Where the dragged tile's middle is now, against the middles of the others.
          const mid = (frac((t.start + t.end) / 2) * rect.width) + (x - x0)
          let to = 0
          others.forEach((o) => {
            if (mid > frac((o.start + o.end) / 2) * rect.width) to++
          })
          last = { kind: 'tile', key: t.key, dx: x - x0, zone: 'main', to }
          setSnap(null)
        } else {
          // Its place in time once the main row closes up behind it.
          const latest = Math.max(0, rest - MIN_LEN)
          const start = round(clamp(snapMove(clamp(timeAt(x) - grab, 0, latest), tlen), 0, latest))
          last = { kind: 'tile', key: t.key, dx: x - x0, zone: 'track', track: zone, start }
        }
        setDrag(last)
      },
      () => {
        setDrag(null)
        setSnap(null)
        const d = last as Drag | null
        if (!moved || !d || d.kind !== 'tile') return
        if (d.zone === 'main') {
          if (d.to !== k) p.onMoveTile(t, d.to)
        } else p.onTileToLayer(t, d.start, d.track)
      },
    )
  }

  // While a tile is being moved, the others close up and open a gap where it would land (or
  // just close up, when it's going onto an overlay track).
  const landing = new Map<string, number>()
  let insertAt: number | null = null
  if (drag) {
    const moving = drag.kind === 'tile' ? tiles.find((x) => x.key === drag.key) : undefined
    const order = tiles.filter((x) => x !== moving)
    if (drag.zone === 'main' && moving && drag.kind === 'tile') order.splice(drag.to, 0, moving)
    let acc = 0
    order.forEach((x, n) => {
      if (drag.zone === 'main' && drag.kind === 'layer' && n === drag.to) insertAt = acc
      landing.set(x.key, acc)
      acc += x.end - x.start
    })
    if (drag.zone === 'main' && drag.kind === 'layer' && drag.to >= order.length) insertAt = acc
    if (drag.zone === 'main' && drag.kind === 'tile' && moving) insertAt = landing.get(moving.key) ?? null
  }
  const tileBox = (t: Tile) => {
    if (!drag) return { left: lp(t.start), width: lw(t.start, t.end) }
    if (drag.kind === 'tile' && t.key === drag.key) return { left: `calc(${lp(t.start)} + ${drag.dx}px)`, width: lw(t.start, t.end) }
    const at = landing.get(t.key) ?? t.start
    return { left: lp(at), width: lw(at, at + t.end - t.start) }
  }

  const trimTile = (t: Tile, which: 'l' | 'r') => (e: React.PointerEvent) => {
    p.onTrimTile(t, which, 'start', 0)
    setFrozen(len)
    startDrag(
      e,
      (dt) => p.onTrimTile(t, which, 'move', dt),
      () => {
        setFrozen(null)
        p.onTrimTile(t, which, 'end', 0)
      },
    )
  }

  // ---- Zooms -------------------------------------------------------------------------------
  const patchZoom = (clipId: string, id: string, patch: Partial<Zoom>) =>
    p.setClipEdit(clipId, (e) => ({ ...e, zooms: e.zooms.map((z) => (z.id === id ? { ...z, ...patch } : z)) }))
  const zoomPos = (i: number, z: Zoom) => {
    const e = clips[i].edit
    const s = zoomSpan(z, defaults)
    const a = Math.max(s.start, e.trim.start)
    const b = Math.min(s.end, e.trim.end)
    if (b <= a) return null
    const pa = P(i, a)
    const pb = P(i, b)
    return pb - pa > 1e-4 ? { pa, pb } : null
  }
  // Press a zoom to select it (the playhead goes where you pressed), drag it to move it,
  // press twice quickly to open it on a closer timeline.
  const pressZoom = (i: number, z: Zoom) => (e: React.PointerEvent) => {
    const c = clips[i]
    const x0 = e.clientX
    const at0 = timeAt(e.clientX)
    const p0 = P(i, z.t)
    const t0 = z.t
    const pans0 = z.pans
    const rect = ref.current!.getBoundingClientRect()
    let moved = false
    track(
      e,
      (x) => {
        if (Math.abs(x - x0) > 3) moved = true
        if (!moved) return
        setSelected({ kind: 'zoom', id: z.id, clip: c.id })
        const nt = round3(R(i, p0 + ((x - x0) / rect.width) * vlen))
        // Its pans move with it.
        patchZoom(c.id, z.id, { t: nt, ...(pans0 ? { pans: pans0.map((q) => ({ ...q, t: round3(q.t + nt - t0) })) } : {}) })
        p.onSeekClip(i, nt, true)
      },
      () => {
        if (moved) return
        const now = Date.now()
        const prev = lastTap.current
        setSelected({ kind: 'zoom', id: z.id, clip: c.id })
        if (prev && prev.id === z.id && now - prev.at < 400) {
          lastTap.current = null
          setOpenZoom({ id: z.id, clip: c.id })
        } else {
          lastTap.current = { id: z.id, at: now }
          const pos = zoomPos(i, z)
          if (pos) p.onSeek(clamp(at0, pos.pa, Math.max(pos.pa, pos.pb - 0.02)))
        }
      },
    )
  }
  // The edges of a selected zoom make it longer or shorter: the zoom-in and zoom-out times stay
  // as they are and the hold takes up the change.
  const dragZoomEdge = (i: number, which: 'l' | 'r', z: Zoom) => (e: React.PointerEvent) => {
    const c = clips[i]
    setSelected({ kind: 'zoom', id: z.id, clip: c.id })
    const r = resolveZoom(z, defaults)
    const t0 = z.t
    const holdEnd0 = t0 + r.hold
    const MIN_HOLD = Math.max(0, MIN_TOTAL - r.easeIn - r.easeOut)
    const ps = P(i, t0 - r.easeIn)
    const pe = P(i, holdEnd0 + r.easeOut)
    const dur = p.meta(c).duration
    startDrag(e, (dt) => {
      if (which === 'l') {
        const start = clamp(R(i, ps + dt), 0, Math.max(0, holdEnd0 - MIN_HOLD - r.easeIn))
        const t = start + r.easeIn
        patchZoom(c.id, z.id, { t: round(t), hold: round(holdEnd0 - t) })
        p.onSeekClip(i, start, true)
      } else {
        const end = clamp(R(i, pe + dt), t0 + MIN_HOLD + r.easeOut, dur)
        patchZoom(c.id, z.id, { hold: round(end - r.easeOut - t0) })
        p.onSeekClip(i, end, true)
      }
    })
  }
  // The dividers of a selected zoom: the inner ones trade time between neighbouring parts; on an
  // open zoom the outer ones change how long the zoom in and out take.
  const dragDivider = (i: number, which: 0 | 1 | 2 | 3, z: Zoom) => (e: React.PointerEvent) => {
    const c = clips[i]
    const r = resolveZoom(z, defaults)
    const t0 = z.t
    const start0 = t0 - r.easeIn
    const holdEnd0 = t0 + r.hold
    const end0 = holdEnd0 + r.easeOut
    const at0 = [P(i, start0), P(i, t0), P(i, holdEnd0), P(i, end0)][which]
    startDrag(e, (dt) => {
      const x = R(i, at0 + dt)
      let t = t0
      let easeIn = r.easeIn
      let hold = r.hold
      let easeOut = r.easeOut
      if (which === 0) easeIn = t0 - Math.min(x, t0 - Math.max(0, MIN_TOTAL - r.hold - r.easeOut))
      else if (which === 1) {
        t = clamp(x, start0, holdEnd0)
        easeIn = t - start0
        hold = holdEnd0 - t
      } else if (which === 2) {
        const b = clamp(x, t0, end0)
        hold = b - t0
        easeOut = end0 - b
      } else easeOut = Math.max(x, holdEnd0 + Math.max(0, MIN_TOTAL - r.easeIn - r.hold)) - holdEnd0
      patchZoom(c.id, z.id, { t: round(t), easeIn: round(easeIn), hold: round(hold), easeOut: round(easeOut) })
      p.onSeekClip(i, [t - easeIn, t, t + hold, t + hold + easeOut][which], true)
    })
  }
  // Pans: press one to pick it (the playhead goes to it); drag it to change when it arrives.
  const patchPan = (clipId: string, zid: string, id: string, patch: Partial<PanPoint>) =>
    p.setClipEdit(clipId, (e) => ({
      ...e,
      zooms: e.zooms.map((x) => (x.id === zid ? { ...x, pans: (x.pans ?? []).map((q) => (q.id === id ? { ...q, ...patch } : q)).sort((a, b) => a.t - b.t) } : x)),
    }))
  const holdOf = (z: Zoom) => ({ a: z.t, b: z.t + resolveZoom(z, defaults).hold })
  const dragPan = (i: number, z: Zoom, pan: PanPoint) => (e: React.PointerEvent) => {
    const c = clips[i]
    setSelected({ kind: 'pan', id: pan.id, clip: c.id })
    const h = holdOf(z)
    const t0 = clamp(pan.t, h.a, h.b)
    const p0 = P(i, t0)
    p.onSeekClip(i, t0, true)
    startDrag(e, (dt) => {
      const t = round(clamp(R(i, p0 + dt), h.a, h.b))
      patchPan(c.id, z.id, pan.id, { t })
      p.onSeekClip(i, t, true)
    })
  }
  // The playhead's recording time in clip i, or NaN when it is in another clip.
  const playR = (i: number) => {
    const s = lay.slots[i]
    if (!s || p.time < s.start - 1e-6 || (p.time >= s.end && i < clips.length - 1)) return NaN
    return R(i, p.time)
  }
  const selZoomIdx = selected && (selected.kind === 'zoom' || selected.kind === 'pan') ? selZoomClip : -1
  const selZoom = selZoomIdx >= 0 ? zoomOfSel(clips[selZoomIdx].edit.zooms, selected, clips[selZoomIdx].id) : undefined
  const selPan = selected?.kind === 'pan' ? selZoom?.pans?.find((q) => q.id === selected.id) : undefined
  const canPan = (() => {
    if (!selZoom) return false
    const r = playR(selZoomIdx)
    const h = holdOf(selZoom)
    return Number.isFinite(r) && r >= h.a - 1e-3 && r <= h.b + 1e-3
  })()
  const addPan = (): boolean => {
    const z = selZoom
    if (!z || !canPan) return false
    const c = clips[selZoomIdx]
    const r = resolveZoom(z, defaults)
    const h = holdOf(z)
    const t = clamp(playR(selZoomIdx), h.a, h.b)
    const near = (z.pans ?? []).find((q) => Math.abs(q.t - t) < 0.1)
    if (near) {
      setSelected({ kind: 'pan', id: near.id, clip: c.id })
      return true
    }
    const f = panFocusAt(z, r, t, defaults.easing)
    const pan: PanPoint = { id: newId(), t: round3(t), x: round3(f.x), y: round3(f.y) }
    patchZoom(c.id, z.id, { pans: [...(z.pans ?? []), pan].sort((a, b) => a.t - b.t) })
    setSelected({ kind: 'pan', id: pan.id, clip: c.id })
    return true
  }

  // ---- Speed -------------------------------------------------------------------------------
  const patchSpeed = (clipId: string, id: string, patch: Partial<SpeedSection>) =>
    p.setClipEdit(clipId, (e) => ({ ...e, speeds: e.speeds.map((s) => (s.id === id ? { ...s, ...patch } : s)) }))
  const speedPos = (i: number, s: SpeedSection) => {
    const e = clips[i].edit
    const a = Math.max(s.start, e.trim.start)
    const b = Math.min(s.end, e.trim.end)
    if (b <= a) return null
    const pa = P(i, a)
    const pb = P(i, b)
    return pb - pa > 1e-4 ? { pa, pb } : null
  }
  // Drag a speed block along, or an edge to change where it starts or ends, in its clip. The
  // edge stays under the pointer even though the block plays faster or slower than the rest.
  const dragSpeed = (i: number, s: SpeedSection, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    const c = clips[i]
    setSelected({ kind: 'speed', id: s.id, clip: c.id })
    const pos = speedPos(i, s)
    if (!pos) return
    const orig = { start: s.start, end: s.end }
    const span = orig.end - orig.start
    const dur = p.meta(c).duration
    const without = { ...c.edit, speeds: c.edit.speeds.filter((x) => x.id !== s.id) }
    const reaching = { ...c.edit, speeds: [...c.edit.speeds.filter((x) => x.id !== s.id && x.start < orig.start), { ...s, end: dur }] }
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    startDrag(
      e,
      (dt) => {
        let start = orig.start
        let end = orig.end
        if (mode === 'move') {
          start = clamp(R(i, pos.pa + dt, without) - (Math.max(orig.start, c.edit.trim.start) - orig.start), 0, dur - span)
          end = start + span
        } else if (mode === 'l') start = clamp(R(i, snapTo(pos.pa + dt), without), 0, orig.end - MIN_LEN)
        else end = clamp(R(i, snapTo(pos.pb + dt), reaching), orig.start + MIN_LEN, dur)
        patchSpeed(c.id, s.id, { start: round3(start), end: round3(end) })
        p.onSeekClip(i, mode === 'r' ? end : start, true)
      },
      () => setSnap(null),
    )
  }

  // ---- Text and sounds -------------------------------------------------------------------
  const patchText = (id: string, patch: Partial<TextOverlay>) =>
    setProject((x) => ({ ...x, overlays: x.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)) }))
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

  // ---- Markers -------------------------------------------------------------------------------
  // Press a marker to go there; drag it to move it (the playhead follows).
  const pressMarker = (m: Marker) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    setSelected({ kind: 'marker', id: m.id })
    p.onSeek(m.t)
    startDrag(e, (dt) => {
      const t = Math.round(clamp(m.t + dt, 0, total) * 1000) / 1000
      p.setMarkers((ms) => ms.map((x) => (x.id === m.id ? { ...x, t } : x)).sort((a, b) => a.t - b.t))
      p.onSeek(t)
    })
  }

  // ---- Layers --------------------------------------------------------------------------------
  const patchLayer = (id: string, patch: Partial<Layer>) => p.setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const maxLen = (l: Layer, offset = l.offset, rate = l.rate) => {
    const info = p.layerMedia(l.media)
    return !info || info.image ? Infinity : Math.max(MIN_LEN, (info.duration - offset) / rate)
  }
  // Press a layer to select it (the playhead goes where you pressed, so it shows on the video).
  // Drag it along to move it in time, up or down to another track (above the top one makes a
  // new track), or down into the main row to put it back in the sequence there. Drag an edge to
  // change when it comes on or goes: the left edge trims its start, so what it shows stays put.
  const dragLayer = (l: Layer, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    setSelected({ kind: 'layer', id: l.id })
    const orig = { start: l.start, end: l.end, offset: l.offset, track: l.track ?? 0 }
    const span = orig.end - orig.start
    if (mode === 'move') p.onSeek(clamp(timeAt(e.clientX), l.start, Math.max(l.start, l.end - 0.02)))
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    const end0 = Math.max(p.total, 0.01)
    if (mode !== 'move') {
      startDrag(
        e,
        (dt) => {
          if (mode === 'l') {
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
      return
    }
    const rect = ref.current!.getBoundingClientRect()
    const x0 = e.clientX
    const y0 = e.clientY
    // It can start anywhere in the video; past the end it's cut short (and grows back if it's
    // brought back). Its start or end snaps to the playhead (where it was before the drag),
    // the clips' edges and the other layers' edges.
    const playhead = snapAt.current ?? p.time
    const snapMove = moveSnapper([0, end0, playhead, ...tiles.flatMap((x) => [x.start, x.end]), ...p.layers.filter((x) => x.id !== l.id).flatMap((x) => [x.start, x.end])])
    let moved = false
    let last: Drag | null = null
    track(
      e,
      (x, y) => {
        if (!moved && Math.hypot(x - x0, y - y0) < 4) return
        moved = true
        const zone = zoneAt(y - rect.top)
        const dt = ((x - x0) / rect.width) * vlen
        if (zone === 'main') {
          const at = timeAt(x)
          const ts = tilesOf(live.current.clips, live.current.lay)
          let to = 0
          ts.forEach((o) => {
            if (at > (o.start + o.end) / 2) to++
          })
          last = { kind: 'layer', id: l.id, zone: 'main', to }
          setSnap(null)
        } else {
          const latest = Math.max(0, end0 - MIN_LEN)
          const start = round(clamp(snapMove(clamp(orig.start + dt, 0, latest), span), 0, latest))
          last = { kind: 'layer', id: l.id, zone: 'track', track: zone, start }
          patchLayer(l.id, { start, end: round(Math.min(start + span, end0)) })
          p.onSeek(start)
        }
        setDrag(last)
      },
      () => {
        setDrag(null)
        setSnap(null)
        const d = last as Drag | null
        if (!moved || !d || d.kind !== 'layer') return
        if (d.zone === 'main') {
          patchLayer(l.id, { start: orig.start, end: orig.end })
          p.onLayerToClip(l.id, d.to)
          return
        }
        // Onto its track, or the first one above it where it doesn't run into another layer.
        p.setLayers((ls) => {
          const me = ls.find((x) => x.id === l.id)
          if (!me) return ls
          const t = freeTrack(ls, me.start, me.end, Math.min(d.track, tracks), me.id)
          return t === (me.track ?? 0) ? ls : ls.map((x) => (x.id === l.id ? { ...x, track: t } : x))
        })
      },
    )
  }
  const setLayout = (l: Layer, name: LayerLayout) => {
    const info = p.layerMedia(l.media)
    const b = info && layoutBoxes(name, p.areaAspect, info.aspect)
    if (!b) return
    patchLayer(l.id, { layout: name, box: b.box, mainBox: b.mainBox ?? undefined, fit: b.fit, radius: b.radius, shadow: b.shadow })
  }

  // A cut inside a clip (a pause taken out, say) put back: the footage between two of its tiles plays again.
  const putBack = (prev: Tile, next: Tile) => {
    p.setClipEdit(next.clip.id, (e) => normalizeTrim({ ...e, cuts: subtractRange(e.cuts, prev.b, next.a) }))
    setSelected({ kind: 'clip', id: prev.key })
  }

  // ---- Keys -------------------------------------------------------------------------------
  const keyApi = useRef({ addPan, deleteSel: () => {}, zoomBy, playAnchor })
  const deleteSel = () => {
    const sel = live.current.selected
    if (!sel) return
    const cur = live.current
    if (sel.kind === 'clip') {
      const t = tilesOf(cur.clips, cur.lay).find((x) => x.key === sel.id)
      if (t) cur.onDeleteTile(t)
    } else if (sel.kind === 'click') {
      const [clipId, ms] = sel.id.split('|')
      cur.onHideClick(clipId, Number(ms) / 1000, true)
    } else if (sel.kind === 'join') {
      // Delete on a join puts a cut back, or takes a transition off.
      const ts = tilesOf(cur.clips, cur.lay)
      const k = ts.findIndex((x) => x.key === sel.id)
      if (k < 1) return
      if (ts[k - 1].clip.id === ts[k].clip.id) putBack(ts[k - 1], ts[k])
      else {
        cur.patchClip(ts[k].clip.id, { transition: undefined })
        cur.setSelected(null)
      }
    } else if (sel.kind === 'marker') {
      cur.setMarkers((ms) => ms.filter((m) => m.id !== sel.id))
      cur.setSelected(null)
    } else if (sel.kind === 'layer') {
      cur.setLayers((ls) => ls.filter((l) => l.id !== sel.id))
      cur.setSelected(null)
    } else if (sel.kind === 'zoom' || sel.kind === 'speed') {
      if (!sel.clip) return
      cur.setClipEdit(sel.clip, (e) => ({
        ...e,
        zooms: sel.kind === 'zoom' ? e.zooms.filter((z) => z.id !== sel.id) : e.zooms,
        speeds: sel.kind === 'speed' ? e.speeds.filter((s) => s.id !== sel.id) : e.speeds,
      }))
      cur.setSelected(null)
    } else if (sel.kind === 'pan') {
      // Deleting a pan keeps its zoom selected.
      const i = cur.clips.findIndex((c) => c.id === sel.clip)
      const z = i >= 0 ? zoomOfSel(cur.clips[i].edit.zooms, sel, sel.clip) : undefined
      if (!z) return
      patchZoom(cur.clips[i].id, z.id, { pans: dropEmpty((z.pans ?? []).filter((q) => q.id !== sel.id)) })
      cur.setSelected({ kind: 'zoom', id: z.id, clip: sel.clip })
    } else {
      cur.setProject((x) => ({
        ...x,
        overlays: sel.kind === 'text' ? x.overlays.filter((o) => o.id !== sel.id) : x.overlays,
        sounds: sel.kind === 'sound' ? x.sounds.filter((s) => s.id !== sel.id) : x.sounds,
        music: sel.kind === 'music' ? null : x.music,
      }))
      cur.setSelected(null)
    }
  }
  keyApi.current = { addPan, deleteSel, zoomBy, playAnchor }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const tag = el.tagName
      const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || el.isContentEditable
      if (typing) return
      const cur = live.current
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        cur.onSplit()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // A frame (or a second with Shift), across every clip.
        e.preventDefault()
        const step = (e.shiftKey ? 1 : 1 / 30) * (e.key === 'ArrowRight' ? 1 : -1)
        cur.onSeek(clamp(cur.time + step, 0, cur.total))
        return
      }
      if (e.key === '+' || e.key === '=') return keyApi.current.zoomBy(1.6, keyApi.current.playAnchor())
      if (e.key === '-' || e.key === '_') return keyApi.current.zoomBy(1 / 1.6, keyApi.current.playAnchor())
      if (e.key === '0') return setWin(null)
      if (e.key.toLowerCase() === 'p' && keyApi.current.addPan()) {
        e.preventDefault()
        return
      }
      if (e.key === 'Escape' && cur.selected) {
        cur.setSelected(null)
        return
      }
      if (!cur.selected || (e.key !== 'Delete' && e.key !== 'Backspace')) return
      e.preventDefault()
      keyApi.current.deleteSel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // Clicking anywhere outside the timeline (and the things on the video it controls) closes
  // whatever is open.
  useEffect(() => {
    if (!selected) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest('.timeline, .ov, .aim, .layer-card, .box-mover, .box-handle, .floating-card')) setSelected(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [selected, setSelected])

  // ---- Layout -------------------------------------------------------------------------------
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
  const labelStep = steps.find((s) => vlen / s <= 10) ?? 600
  const labels: number[] = []
  for (let t = Math.ceil(vs / labelStep - 1e-9) * labelStep; t <= vs + vlen + 1e-6; t += labelStep) labels.push(round(t))

  const joins = tiles.slice(1).map((t) => t.start)
  // Auto zooms you removed, as dotted buttons to add them back (for clicks you didn't hide).
  const ghosts: { i: number; z: Zoom; at: number }[] = []
  clips.forEach((c, i) => {
    const cand = zoomsFromClicks(shownClicks(p.meta(c).clicks, c.edit))
    for (const z of cand) {
      if (c.edit.zooms.some((x) => x.id === z.id) || z.t < c.edit.trim.start || z.t > c.edit.trim.end || inSection(c.edit.cuts, z.t)) continue
      ghosts.push({ i, z, at: P(i, z.t) })
    }
  })
  const ghostRow = ghosts.length > 0 && !focusView ? GHOST_ROW : 0
  const zoomLaneH = focusView ? 56 : LANE_H
  const speedTop = zoomTop + zoomLaneH + ghostRow + LANE_GAP
  const textTop = speedTop + LANE_H + LANE_GAP
  const soundTop = textTop + LANE_H + LANE_GAP

  const popW = Math.min(POP_W, w || POP_W)
  const popPlace = (t: number, laneBottom: number, pw = popW) => {
    const center = clamp(frac(t), 0, 1) * w
    return { left: clamp(center - pw / 2, 0, Math.max(0, w - pw)), top: laneBottom + 8, width: pw }
  }
  const selTile = selected?.kind === 'clip' ? tiles.find((t) => t.key === selected.id) : undefined
  // A selected join: the tile after it and the one before.
  const selJoin = (() => {
    if (selected?.kind !== 'join') return undefined
    const k = tiles.findIndex((t) => t.key === selected.id)
    if (k < 1) return undefined
    return { t: tiles[k], prev: tiles[k - 1], cut: tiles[k - 1].clip.id === tiles[k].clip.id }
  })()
  const selClick = (() => {
    if (selected?.kind !== 'click') return undefined
    const [clipId, ms] = selected.id.split('|')
    const i = clipIndex(clipId)
    if (i < 0) return undefined
    const t = Number(ms) / 1000
    return { i, clip: clips[i], t, hidden: isHiddenClick(clips[i].edit, t), at: P(i, t) }
  })()
  const selText = selected?.kind === 'text' ? project.overlays.find((o) => o.id === selected.id) : undefined
  const selSound = selected?.kind === 'sound' ? project.sounds.find((s) => s.id === selected.id) : undefined
  const selMusic: MusicTrack | null = selected?.kind === 'music' ? project.music : null
  const selLayer = selected?.kind === 'layer' ? p.layers.find((l) => l.id === selected.id) : undefined
  const selSpeedIdx = selected?.kind === 'speed' ? selZoomClip : -1
  const selSpeed = selSpeedIdx >= 0 ? clips[selSpeedIdx].edit.speeds.find((s) => s.id === selected!.id) : undefined
  const ghostTile = drag?.kind === 'tile' && drag.zone === 'track' ? tiles.find((t) => t.key === drag.key) : undefined

  // Where files dragged over the timeline would go: the overlay row puts the first one on top
  // at that moment; the clips row (and anything below it) adds them as clips at the nearest join.
  const dropAt = (clientX: number, clientY: number): { zone: 'layer'; t: number; track: number } | { zone: 'clips'; to: number; at: number } => {
    const r = ref.current!.getBoundingClientRect()
    const zone = zoneAt(clientY - r.top)
    const t = timeAt(clientX)
    if (zone !== 'main') return { zone: 'layer', t: round(Math.min(t, Math.max(0, total - MIN_LEN))), track: zone }
    let to = 0
    for (const x of tiles) if (t > (x.start + x.end) / 2) to++
    return { zone: 'clips', to, at: to < tiles.length ? tiles[to].start : total }
  }

  return (
    <div
      className={`timeline ptl ${dropping ? `dropping drop-${dropping.zone}` : ''}`}
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        const d = dropAt(e.clientX, e.clientY)
        setDropping((o) => (o && JSON.stringify(o) === JSON.stringify(d) ? o : d))
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(null)
      }}
      onDrop={(e) => {
        e.preventDefault()
        const d = dropAt(e.clientX, e.clientY)
        setDropping(null)
        const files = [...e.dataTransfer.files]
        if (!files.length) return
        if (d.zone === 'layer') p.onAddLayerFiles(files, d.t, d.track)
        else p.onAddFiles(files, d.to)
      }}
    >
      <div className={`tl ${dragging ? 'dragging' : ''}`} ref={ref} onPointerMove={onHover} onPointerLeave={endHover} onPointerDownCapture={commitHover}>
        {!focusView && (
          <div className="tl-zoomctl" onPointerDown={(e) => e.stopPropagation()}>
            {win && (
              <button onClick={() => setWin(null)} title="Show the whole timeline (0)">
                Fit
              </button>
            )}
            <button onClick={() => zoomBy(1 / 1.6, playAnchor())} disabled={!win} title="Zoom the timeline out (-)" aria-label="Zoom timeline out">
              −
            </button>
            <button onClick={() => zoomBy(1.6, playAnchor())} title="Zoom the timeline in (+, or ⌘-scroll)" aria-label="Zoom timeline in">
              +
            </button>
          </div>
        )}
        <div className="tl-ruler" onPointerDown={scrub}>
          {p.commentMarks
            .filter((m) => inV(m))
            .map((m, i) => (
              <span key={`m${i}`} className="tl-comment" style={{ left: lp(m) }} title="Comment" />
            ))}
          {labels
            .filter((t) => frac(t) * w < w - (focusView ? 28 : win ? 132 : 96))
            .map((t) => (
              <span key={t} className="tl-label" style={{ left: lp(t) }}>
                {fmt(t)}
              </span>
            ))}
          {p.markers
            .filter((m) => inV(m.t))
            .map((m) => (
              <button
                key={m.id}
                className={`tl-marker ${selected?.kind === 'marker' && selected.id === m.id ? 'on' : ''}`}
                style={{ left: lp(m.t) }}
                title={`Marker at ${fmt(m.t)}. Click to go there, drag to move it, Delete to remove it.`}
                aria-label={`Marker at ${fmt(m.t)}`}
                onPointerDown={pressMarker(m)}
              />
            ))}
        </div>

        {/* Overlay tracks: the highest track at the top. */}
        <div className={`ov-tracks ${tracks ? '' : 'empty'}`} style={{ height: ovH }} onPointerDown={() => setSelected(null)}>
          {!tracks && (
            <span className="ov-hint">
              {drag || dropping?.zone === 'layer' ? 'Drop here to put it on top of the video' : 'Drag a clip up here, or drop a file, to play it on top of the video'}
            </span>
          )}
          {dropping?.zone === 'layer' && inV(dropping.t) && (
            <span className="ov-drop" style={{ left: lp(dropping.t), top: tracks ? trackTop(Math.min(dropping.track, tracks)) - ovTop + 3 : 0 }}>
              On top from {fmt(dropping.t)}
            </span>
          )}
          {Array.from({ length: tracks }, (_, r) => (
            <div key={r} className="ov-row" style={{ top: r * OV_ROW, height: OV_ROW }} />
          ))}
          {p.layers.map((l) => {
            const on = selected?.kind === 'layer' && selected.id === l.id
            if (!inV(l.start) && !inV(l.end) && !(l.start < vs && l.end > vs + vlen)) return null
            const info = p.layerMedia(l.media)
            const moving = drag?.kind === 'layer' && drag.id === l.id
            const t = moving && drag.zone === 'track' ? drag.track : (l.track ?? 0)
            const top = trackTop(t) - ovTop + 3
            return (
              <div
                key={l.id}
                className={`tl-block layer ${on ? 'on' : ''} ${moving ? 'moving' : ''} ${moving && drag.zone === 'main' ? 'leaving' : ''}`}
                style={{ left: lp(l.start), width: lw(l.start, l.end), top, height: MAIN_H, bottom: 'auto' }}
                onPointerDown={dragLayer(l, 'move')}
                title={`${info?.name ?? l.media}, on top of the video. Drag to move it, up or down to change its track, into the main row to put it back in the sequence. Drag its edges to choose when it shows.`}
              >
                {info && <ClipThumb src={info.src} t={l.offset + 0.05} />}
                {info && (
                  <Waveform media={l.media} on={info.hasSound && l.sound.on} a={l.offset} b={l.offset + (l.end - l.start) * l.rate} rate={l.rate} widthPx={((l.end - l.start) / vlen) * w} />
                )}
                <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change when it comes on" onPointerDown={dragLayer(l, 'l')} />
                <span className="ptl-name">{info?.name ?? l.media}</span>
                <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change when it goes" onPointerDown={dragLayer(l, 'r')} />
              </div>
            )
          })}
          {ghostTile && drag?.kind === 'tile' && drag.zone === 'track' && (
            <div
              className="tl-block layer ghost"
              style={{ left: lp(drag.start), width: lw(drag.start, Math.min(drag.start + ghostTile.end - ghostTile.start, total - (ghostTile.end - ghostTile.start))), top: (tracks ? trackTop(drag.track) - ovTop : 0) + 3, height: MAIN_H, bottom: 'auto' }}
            >
              <span className="ptl-name">{p.meta(ghostTile.clip).name}</span>
            </div>
          )}
        </div>

        <div className="ptl-clips" onPointerDown={(e) => e.target === e.currentTarget && scrub(e)}>
          {tiles.map((t, k) => {
            const on = selected?.kind === 'clip' && selected.id === t.key
            const box = tileBox(t)
            const m = p.meta(t.clip)
            const moving = drag?.kind === 'tile' && drag.key === t.key
            const lifting = moving && drag?.zone === 'track'
            const clicks = m.clicks.filter((c) => c.t >= t.a && c.t < t.b && !inSection(t.clip.edit.cuts, c.t))
            return (
              <div
                key={t.key}
                className={`ptl-clip ${on ? 'on' : ''} ${moving ? 'moving' : ''} ${drag ? 'shuffling' : ''} ${lifting ? 'lifting' : ''}`}
                style={{ left: `calc(${box.left} + 1px)`, width: `max(6px, calc(${box.width} - 2px))` }}
                onPointerDown={pressTile(t, k)}
                title={`${m.name} · ${(t.end - t.start).toFixed(1)}s. Click to select it, drag to move it, drag it up to put it on top of the video, Delete to take it out.`}
              >
                <Filmstrip src={m.src} a={t.a} b={t.b} widthPx={((t.end - t.start) / vlen) * w} />
                <Waveform media={t.clip.media} on={m.hasSound && t.clip.edit.videoSound.on} a={t.a} b={t.b} speeds={t.clip.edit.speeds} widthPx={((t.end - t.start) / vlen) * w} />
                <span className="ptl-name">{m.name}</span>
                {clicks.map((c) => {
                  const hidden = isHiddenClick(t.clip.edit, c.t)
                  const id = `${t.clip.id}|${Math.round(c.t * 1000)}`
                  const sel = selected?.kind === 'click' && selected.id === id
                  const x = ((P(t.index, c.t) - t.start) / Math.max(t.end - t.start, 1e-6)) * 100
                  return (
                    <span
                      key={id}
                      className={`tl-tick ${hidden ? 'hidden' : ''} ${sel ? 'on' : ''}`}
                      style={{ left: `${x}%` }}
                      title={hidden ? `Click at ${fmt(P(t.index, c.t))}, taken out. Click to bring it back.` : `Click at ${fmt(P(t.index, c.t))}. Select it and press Delete if you didn't mean to tap.`}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setSelected({ kind: 'click', id })
                        p.onSeekClip(t.index, c.t)
                      }}
                    />
                  )
                })}
                {on && !drag && (
                  <>
                    <span className="edge l bar" title={t.piece === 0 ? 'Drag to trim the start of this clip' : 'Drag to change where this piece starts'} onPointerDown={trimTile(t, 'l')} />
                    <span className="edge r bar" title={t.piece === t.pieces - 1 ? 'Drag to trim the end of this clip' : 'Drag to change where this piece ends'} onPointerDown={trimTile(t, 'r')} />
                  </>
                )}
              </div>
            )
          })}
          {insertAt !== null && <span className="ptl-insert" style={{ left: lp(insertAt) }} />}
          {dropping?.zone === 'clips' && inV(dropping.at) && <span className="ptl-insert" style={{ left: lp(dropping.at) }} />}
          {/* The joins: a transition between two clips, or a cut inside one (a pause taken out). */}
          {!drag &&
            tiles.slice(1).map((t, n) => {
              const prev = tiles[n]
              if (!inV(t.start)) return null
              const cut = prev.clip.id === t.clip.id
              const tr = cut ? undefined : t.clip.transition
              const on = selected?.kind === 'join' && selected.id === t.key
              return (
                <button
                  key={`join-${t.key}`}
                  className={`ptl-joint ${cut ? 'cut' : 'clip'} ${tr ? tr.kind : 'none'} ${on ? 'on' : ''}`}
                  style={{ left: lp(t.start) }}
                  title={
                    cut
                      ? `A cut: ${(t.a - prev.b).toFixed(1)}s taken out here. Click to put it back.`
                      : tr
                        ? `${tr.kind === 'dissolve' ? 'Dissolve' : 'Dip to black'}, ${tr.duration.toFixed(1)}s. Click to change it.`
                        : 'A cut between clips. Click to add a transition.'
                  }
                  aria-label={cut ? 'Cut' : 'Transition'}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    blurField()
                  }}
                  onClick={() => setSelected(on ? null : { kind: 'join', id: t.key })}
                >
                  <JoinGlyph kind={cut ? 'cut' : (tr?.kind ?? 'none')} />
                </button>
              )
            })}
          {/* Room at the end to drop files, which also says you can. */}
          {!win && !focusView && room > 0 && !drag && (
            <span className={`ptl-drop-slot ${dropping?.zone === 'clips' && dropping.to >= tiles.length ? 'on' : ''}`} style={{ left: `calc(${lp(total)} + 4px)`, width: `calc(${lw(total, len + room)} - 6px)` }}>
              Drop videos or images here
            </span>
          )}
        </div>

        <div className={`tl-lane zoom-lane ${focusView ? 'focus' : ''}`} style={{ height: zoomLaneH }} onPointerDown={(e) => (focusView ? scrub(e) : setSelected(null))}>
          {focusView ? (
            <button className="tl-back" onPointerDown={(e) => e.stopPropagation()} onClick={() => setSelected(null)}>
              ‹ All zooms
            </button>
          ) : (
            <span className="tl-lanename">Zoom</span>
          )}
          {joins.map((t, i) => (
            <span key={`j${i}`} className="ptl-join" style={{ left: lp(t) }} />
          ))}
          {clips.map((c, i) =>
            c.edit.zooms.map((z) => {
              const pos = zoomPos(i, z)
              if (!pos) return null
              const r = resolveZoom(z, defaults)
              const on = selZoomIdx === i && selZoom?.id === z.id
              const open = !!focusView && on
              const span = zoomSpan(z, defaults)
              // Where its parts meet, along the block.
              const at = (x: number) => ((P(i, clamp(x, span.start, span.end)) - pos.pa) / Math.max(pos.pb - pos.pa, 1e-6)) * 100
              const d1 = at(z.t)
              const d2 = at(z.t + r.hold)
              return (
                <div
                  key={`${c.id}:${z.id}`}
                  className={`tl-block zoom ${on ? 'on' : ''} ${open ? 'focused' : ''} ${focusView && !on ? 'hidden' : ''}`}
                  style={{ left: lp(pos.pa), width: lw(pos.pa, pos.pb) }}
                  onPointerDown={open ? scrub : pressZoom(i, z)}
                >
                  {!on && <span className="tl-text">{r.level.toFixed(1)}×</span>}
                  <span className="segs">
                    <span className="part in" style={{ flexGrow: Math.max(d1, 0.001) }}>
                      {open ? `Zoom in ${r.easeIn.toFixed(1)}s` : ''}
                    </span>
                    <span className="part hold" style={{ flexGrow: Math.max(d2 - d1, 0.001) }}>
                      {open && r.hold >= 0.4 ? `Hold ${r.hold.toFixed(1)}s` : ''}
                    </span>
                    <span className="part out" style={{ flexGrow: Math.max(100 - d2, 0.001) }}>
                      {open ? `Zoom out ${r.easeOut.toFixed(1)}s` : ''}
                    </span>
                  </span>
                  {on && (
                    <>
                      <span className="tl-div" style={{ left: `${d1}%` }} title="Drag to change where the zoom in ends" onPointerDown={dragDivider(i, 1, z)} />
                      <span className="tl-div" style={{ left: `${d2}%` }} title="Drag to change where the zoom out starts" onPointerDown={dragDivider(i, 2, z)} />
                    </>
                  )}
                  {panTimes(z, r).map(({ p: q, at: qa }) => (
                    <span
                      key={q.id}
                      className={`tl-pan ${selected?.kind === 'pan' && selected.id === q.id && selected.clip === c.id ? 'on' : ''}`}
                      style={{ left: `${at(qa)}%` }}
                      title={`Pan at ${fmt(P(i, qa))}. Drag to change when it arrives, Delete to remove it.`}
                      onPointerDown={dragPan(i, z, q)}
                    />
                  ))}
                  <span
                    className={`edge l ${on ? 'bar' : ''}`}
                    title={open ? 'Drag to change how long the zoom in takes' : 'Drag to change where the zoom starts'}
                    onPointerDown={open ? dragDivider(i, 0, z) : dragZoomEdge(i, 'l', z)}
                  />
                  <span
                    className={`edge r ${on ? 'bar' : ''}`}
                    title={open ? 'Drag to change how long the zoom out takes' : 'Drag to change where the zoom ends'}
                    onPointerDown={open ? dragDivider(i, 3, z) : dragZoomEdge(i, 'r', z)}
                  />
                </div>
              )
            }),
          )}
        </div>
        {ghostRow > 0 && (
          <div className="tl-ghostrow" onPointerDown={() => setSelected(null)}>
            {ghosts
              .filter((g) => inV(g.at))
              .map((g) => (
                <button
                  key={`${clips[g.i].id}:${g.z.id}`}
                  className="tl-ghost"
                  style={{ left: lp(g.at) }}
                  title="Add this zoom back"
                  aria-label={`Add zoom at ${fmt(g.at)} back`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={() => {
                    p.setClipEdit(clips[g.i].id, (e) => ({ ...e, zooms: [...e.zooms, g.z] }))
                    setSelected({ kind: 'zoom', id: g.z.id, clip: clips[g.i].id })
                  }}
                >
                  +
                </button>
              ))}
          </div>
        )}

        <div className={`tl-lane ${focusView ? 'dim' : ''}`} onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Speed</span>
          {joins.map((t, i) => (
            <span key={`j${i}`} className="ptl-join" style={{ left: lp(t) }} />
          ))}
          {clips.map((c, i) =>
            c.edit.speeds.map((s) => {
              const pos = speedPos(i, s)
              if (!pos) return null
              const on = selSpeedIdx === i && selected?.id === s.id
              return (
                <div
                  key={`${c.id}:${s.id}`}
                  className={`tl-block speed ${s.rate < 1 ? 'slow' : ''} ${on ? 'on' : ''}`}
                  style={{ left: lp(pos.pa), width: lw(pos.pa, pos.pb) }}
                  onPointerDown={dragSpeed(i, s, 'move')}
                >
                  <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change where it starts" onPointerDown={dragSpeed(i, s, 'l')} />
                  <span className="tl-text">{s.rate}×</span>
                  <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change where it ends" onPointerDown={dragSpeed(i, s, 'r')} />
                </div>
              )
            }),
          )}
        </div>

        <div className={`tl-lane text ${focusView ? 'dim' : ''}`} onPointerDown={() => setSelected(null)}>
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

        <div className={`tl-lane sound ${focusView ? 'dim' : ''}`} onPointerDown={() => setSelected(null)}>
          <span className="tl-lanename">Sound</span>
          {joins.map((t, i) => (
            <span key={`j${i}`} className="ptl-join" style={{ left: lp(t) }} />
          ))}
          {project.music && (
            <div
              className={`tl-block music ${selected?.kind === 'music' ? 'on' : ''}`}
              style={{ left: lp(0), width: lw(0, total) }}
              title="Music. Click to change the volume and fades."
              onPointerDown={(e) => {
                e.stopPropagation()
                setSelected({ kind: 'music', id: 'music' })
              }}
            >
              <span className="tl-text">♪ {soundTitle(project.music.sound, p.library)}</span>
            </div>
          )}
          {clips.map((c, i) =>
            c.edit.clickSound.on
              ? shownClicks(p.meta(c).clicks, c.edit)
                  .filter((k) => k.t >= c.edit.trim.start && k.t < c.edit.trim.end && !inSection(c.edit.cuts, k.t))
                  .map((k) => <span key={`${c.id}:${k.t}`} className="tl-clicksound" style={{ left: lp(P(i, k.t)) }} title="Click sound" />)
              : null,
          )}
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

        {hoverT !== null && !dragging && inV(hoverT) && <div className="tl-hover" style={{ left: lp(hoverT) }} />}
        {snap && inV(snap.t) && <div className={`tl-snap ${snap.hit ? 'hit' : ''}`} style={{ left: lp(snap.t) }} />}
        {inV(p.time) && (
          <>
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
                  () => focusClipAt(at),
                )
              }}
            />
          </>
        )}

        {selTile && w > 0 && !drag && (
          <ClipPopover
            key={selTile.key}
            tile={selTile}
            meta={p.meta(selTile.clip)}
            style={popPlace((selTile.start + selTile.end) / 2, mainBottom, Math.min(360, w))}
            onFit={(fit) => p.patchClip(selTile.clip.id, { fit })}
            onResetBox={() => p.patchClip(selTile.clip.id, { box: undefined })}
            onRemove={() => p.onDeleteTile(selTile)}
            onSound={(videoSound) => p.setClipEdit(selTile.clip.id, (e) => ({ ...e, videoSound }))}
            onCleanVoice={(on) => p.patchClip(selTile.clip.id, { cleanVoice: on || undefined })}
            onColor={(color) => p.patchClip(selTile.clip.id, { color })}
          />
        )}
        {selJoin && w > 0 && (
          <JoinPopover
            key={selJoin.t.key}
            cut={selJoin.cut}
            gap={selJoin.t.a - selJoin.prev.b}
            transition={selJoin.cut ? undefined : selJoin.t.clip.transition}
            style={popPlace(selJoin.t.start, mainBottom, Math.min(300, w))}
            onTransition={(transition) => p.patchClip(selJoin.t.clip.id, { transition })}
            onPutBack={() => putBack(selJoin.prev, selJoin.t)}
          />
        )}
        {selClick && w > 0 && (
          <ClickPopover
            key={selected!.id}
            at={selClick.at}
            hidden={selClick.hidden}
            style={popPlace(selClick.at, mainBottom, Math.min(300, w))}
            onHide={(hide) => p.onHideClick(selClick.clip.id, selClick.t, hide)}
          />
        )}
        {selZoom && w > 0 && (
          <ZoomPopover
            key={`${clips[selZoomIdx].id}:${selZoom.id}`}
            zoom={selZoom}
            at={P(selZoomIdx, selZoom.t)}
            pan={selPan}
            defaults={defaults}
            style={(() => {
              const pos = zoomPos(selZoomIdx, selZoom)
              return popPlace(pos ? (pos.pa + pos.pb) / 2 : P(selZoomIdx, selZoom.t), zoomTop + zoomLaneH)
            })()}
            onChange={(patch) => patchZoom(clips[selZoomIdx].id, selZoom.id, patch)}
            onParts={(patch) => patchZoom(clips[selZoomIdx].id, selZoom.id, patch)}
            canPan={canPan}
            onAddPan={() => void addPan()}
            onPickPan={(q) => {
              const id = clips[selZoomIdx].id
              if (!q) {
                setSelected({ kind: 'zoom', id: selZoom.id, clip: id })
                p.onSeekClip(selZoomIdx, selZoom.t, true)
                return
              }
              setSelected({ kind: 'pan', id: q.id, clip: id })
              p.onSeekClip(selZoomIdx, clamp(q.t, holdOf(selZoom).a, holdOf(selZoom).b), true)
            }}
            onPan={(id, patch) => patchPan(clips[selZoomIdx].id, selZoom.id, id, patch)}
            onRemovePan={() => deleteSel()}
          />
        )}
        {selSpeed && w > 0 && (
          <SpeedPopover
            key={`${clips[selSpeedIdx].id}:${selSpeed.id}`}
            rate={selSpeed.rate}
            style={(() => {
              const pos = speedPos(selSpeedIdx, selSpeed)
              return popPlace(pos ? (pos.pa + pos.pb) / 2 : p.time, speedTop + LANE_H)
            })()}
            onChange={(rate) => patchSpeed(clips[selSpeedIdx].id, selSpeed.id, { rate })}
          />
        )}
        {selLayer && w > 0 && !drag && (
          <LayerPopover
            key={selLayer.id}
            layer={selLayer}
            info={p.layerMedia(selLayer.media)}
            // Below the main row, so it never covers the other tracks or the clips.
            style={popPlace((selLayer.start + selLayer.end) / 2, mainBottom, Math.min(LAYER_POP_W, w || LAYER_POP_W))}
            onChange={(patch) => patchLayer(selLayer.id, patch)}
            onLayout={(name) => setLayout(selLayer, name)}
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
            style={popPlace((selText.start + selText.end) / 2, textTop + LANE_H, Math.min(TEXT_POP_W, w || TEXT_POP_W))}
            onChange={(patch) => patchText(selText.id, patch)}
          />
        )}
        {selSound && w > 0 && (
          <SoundPopover
            key={selSound.id}
            cue={selSound}
            library={p.library}
            style={popPlace(selSound.t, soundTop + LANE_H)}
            onChange={(patch) => setProject((x) => ({ ...x, sounds: x.sounds.map((s) => (s.id === selSound.id ? { ...s, ...patch } : s)) }))}
            onListen={p.onListen}
          />
        )}
        {selMusic && w > 0 && (
          <MusicPopover
            music={selMusic}
            library={p.library}
            style={popPlace(total / 2, soundTop + LANE_H)}
            onChange={(patch) => setProject((x) => ({ ...x, music: x.music ? { ...x.music, ...patch } : x.music }))}
            onListen={p.onListen}
          />
        )}
      </div>
    </div>
  )
}

const FITS = [
  { id: 'blur', title: 'Blur', note: 'On a blurred, enlarged copy of itself' },
  { id: 'bars', title: 'Black bars', note: 'On black' },
  { id: 'crop', title: 'Crop', note: 'Cropped to fill the frame' },
] as const

// The selected clip's pop-up: how it fits the frame, its sound (volume, clean up voice), its
// colour, its size on the video, and remove.
function ClipPopover(props: {
  tile: Tile
  meta: ClipMeta
  style: React.CSSProperties
  onFit: (fit: ClipState['fit']) => void
  onResetBox: () => void
  onRemove: () => void
  onSound: (s: EditState['videoSound']) => void
  onCleanVoice: (on: boolean) => void
  onColor: (c: ClipColor | undefined) => void
}) {
  const { tile, meta } = props
  const ref = useReveal()
  const c = tile.clip
  const vs = c.edit.videoSound
  const [colorOpen, setColorOpen] = useState(hasColor(c.color))
  const color = c.color ?? {}
  const setColor = (k: keyof ClipColor, v: number) => props.onColor(normalizeColor({ ...color, [k]: v }))
  return (
    <div className="tl-pop clip-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong className="layer-pop-title">{meta.name}</strong>
        <span className="muted small">
          {fmt(tile.start)} · {(tile.end - tile.start).toFixed(1)}s
        </span>
      </div>
      {meta.needsFit && (
        <div className="chips" role="group" aria-label="How this clip fits the frame">
          <span className="muted small chip-label">Fit</span>
          {FITS.map((f) => (
            <button key={f.id} className={c.fit === f.id ? 'on' : ''} title={f.note} onClick={() => props.onFit(f.id)}>
              {f.title}
            </button>
          ))}
        </div>
      )}
      {meta.hasSound ? (
        <div className="pop-sound">
          <Toggle on={vs.on} onChange={(on) => props.onSound({ ...vs, on })} label={vs.on ? 'Sound on' : 'Muted'} />
          <div data-disabled={!vs.on}>
            <Slider label="Volume" value={Math.round(vs.volume * 100)} min={0} max={100} step={10} unit="%" onChange={(v) => props.onSound({ ...vs, volume: Math.round(v) / 100 })} />
          </div>
          <label
            className="check"
            data-disabled={!vs.on}
            title="Takes out background hiss and hum, and low rumble, from this clip's sound in the export. The preview plays it as recorded."
          >
            <input type="checkbox" checked={!!c.cleanVoice} onChange={(e) => props.onCleanVoice(e.target.checked)} />
            Clean up voice
          </label>
        </div>
      ) : (
        <p className="muted small pop-sound-none">{meta.image ? 'A still image, no sound' : 'This clip has no sound'}</p>
      )}
      <div className="pop-color">
        <button className={`color-toggle ${colorOpen ? 'open' : ''}`} aria-expanded={colorOpen} onClick={() => setColorOpen((o) => !o)}>
          <svg className="caret" viewBox="0 0 12 12" aria-hidden>
            <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Colour
          {hasColor(c.color) && <span className="muted small">adjusted</span>}
        </button>
        {colorOpen && (
          <>
            <div className="pop-quad">
              {COLOR_KEYS.map((k) => (
                <Slider key={k} label={k[0].toUpperCase() + k.slice(1)} value={color[k] ?? 0} min={-100} max={100} step={10} unit="" onChange={(v) => setColor(k, v)} />
              ))}
            </div>
            {hasColor(c.color) && (
              <button className="reset-btn" onClick={() => props.onColor(undefined)}>
                Reset colour
              </button>
            )}
          </>
        )}
      </div>
      <div className="pop-actions">
        {c.box && (
          <button onClick={props.onResetBox} title="Make it fill the frame again">
            Full size
          </button>
        )}
        <button onClick={props.onRemove} title="Take this out of the video (Delete). Undo brings it back.">
          Remove
        </button>
      </div>
      <p className="muted small pop-hint">Drag its edges to trim it. Drag the box on the video to move or resize it. Drag the clip up to play it on top of the video.</p>
    </div>
  )
}

const TRANSITIONS: { id: TransitionKind | 'none'; title: string; note: string }[] = [
  { id: 'none', title: 'None', note: 'A straight cut' },
  { id: 'dissolve', title: 'Dissolve', note: 'One clip fades into the next' },
  { id: 'dip', title: 'Dip to black', note: 'Fades to black and back up' },
]

// The pop-up of a join: between two clips, its transition; inside a clip, the cut there
// (a pause taken out, say), which can be put back.
function JoinPopover(props: {
  cut: boolean
  gap: number
  transition: Transition | undefined
  style: React.CSSProperties
  onTransition: (t: Transition | undefined) => void
  onPutBack: () => void
}) {
  const ref = useReveal()
  const t = props.transition
  if (props.cut)
    return (
      <div className="tl-pop join-pop" style={props.style} ref={ref}>
        <div className="pop-head">
          <strong>Cut</strong>
          <span className="muted small">{props.gap.toFixed(1)}s taken out</span>
        </div>
        <div className="pop-actions">
          <button onClick={props.onPutBack}>Put it back</button>
        </div>
        <p className="muted small pop-hint">Or drag the edges of the clips on either side to take out less. Delete puts it back too.</p>
      </div>
    )
  return (
    <div className="tl-pop join-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Transition</strong>
        <span className="muted small">{t ? `${t.duration.toFixed(1)}s` : 'Straight cut'}</span>
      </div>
      <div className="chips" role="group" aria-label="Transition">
        {TRANSITIONS.map((x) => (
          <button
            key={x.id}
            className={(t?.kind ?? 'none') === x.id ? 'on' : ''}
            title={x.note}
            onClick={() => props.onTransition(x.id === 'none' ? undefined : { kind: x.id, duration: t?.duration ?? DEFAULT_TRANSITION_SECONDS })}
          >
            {x.title}
          </button>
        ))}
      </div>
      {t && (
        <div className="pop-fields">
          <Slider label="Length" value={t.duration} min={0.2} max={2} step={0.1} unit="s" onChange={(duration) => props.onTransition({ ...t, duration })} />
        </div>
      )}
      <p className="muted small pop-hint">Centred on the join. Each clip holds its last or first frame for half of it.</p>
    </div>
  )
}

// The little mark on a join: a straight cut, a dissolve, a dip to black, or a cut inside a clip.
function JoinGlyph({ kind }: { kind: TransitionKind | 'none' | 'cut' }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden>
      {kind === 'dissolve' && <path d="M1.5 10.5 10.5 1.5" />}
      {kind === 'dip' && <path d="M1.5 2.5 6 9.5l4.5-7" />}
      {kind === 'none' && <path d="M6 2.5v7" />}
      {kind === 'cut' && <path d="M3 3l6 6M9 3l-6 6" />}
    </svg>
  )
}

// A click's pop-up: take a click you didn't mean out of the video, or bring it back.
function ClickPopover(props: { at: number; hidden: boolean; style: React.CSSProperties; onHide: (hide: boolean) => void }) {
  const ref = useReveal()
  return (
    <div className="tl-pop click-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Click at {fmt(props.at)}</strong>
        <span className="muted small">{props.hidden ? 'Taken out' : 'Shown'}</span>
      </div>
      <div className="pop-actions">
        <button onClick={() => props.onHide(!props.hidden)}>{props.hidden ? 'Bring it back' : 'Take out this click'}</button>
      </div>
      <p className="muted small pop-hint">A click taken out has no ripple, no click sound and no auto zoom. Delete does the same.</p>
    </div>
  )
}

function blurField() {
  const el = document.activeElement as HTMLElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) el.blur()
}

// A tile's filmstrip: frames from across its stretch of the recording, side by side.
function Filmstrip({ src, a, b, widthPx }: { src: string; a: number; b: number; widthPx: number }) {
  const n = clamp(Math.round(widthPx / 70), 1, 10)
  return (
    <span className="ptl-strip">
      {Array.from({ length: n }, (_, k) => (
        <ClipThumb key={k} src={src} t={Math.round((a + ((k + 0.5) / n) * (b - a)) * 4) / 4} />
      ))}
    </span>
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
