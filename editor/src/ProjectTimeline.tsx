import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRowHeights } from './tallLayout'
import { createPortal, flushSync } from 'react-dom'
import { musicEnd, soundTitle, type LibraryItem, type MusicItem, type SoundCue } from './audio'
import { tilesOf, type ClipState, type Tile } from './clipOps'
import { fmt, lenText, normalizeTrim, subtractRange, type EditState, type SpeedSection } from './edit'
import { MEDIA_ACCEPT } from './importing'
import { aspectOf, filmSlots, frameHeight, frameNow, frameStep, nearestFrame, requestFrame } from './frames'
import type { TextOverlay } from './overlay'
import { MASK_TITLES, shiftMask, type MaskBox } from './masks'
import type { CaptionPopProps } from './CaptionsPanel'
import { ClipAudioPopover, LAYER_POP_W, LayerPopover, MASK_POP_W, MaskPopover, MusicPopover, SoundPopover, TEXT_POP_W, TextPopover, type LayerInfo } from './Popovers'
import { freeTrack, inSection, isHiddenClick, layoutBoxes, projectTime, recordingTimeAt, shownClicks, clickZooms, type Layout } from './sequence.js'
import { dropEmpty, MIN_TOTAL, round3, selIds, SpeedPopover, useReveal, ZoomPopover, zoomOfSel, type Sel } from './Timeline'
import type { Layer, LayerLayout, Marker, ProjectEdit } from './types'
import { focusAt as panFocusAt, newId, panTimes, resolveZoom, zoomFits, zoomRoom, zoomsHit, zoomSpan, type ClickPoint, type PanPoint, type Zoom, type ZoomSettings } from './zoom'
import { shortcutLetter, typingIn } from './keys'
import { togglePref, prefOn, usePref } from './prefs'
import { ContextMenu, Slider, Toggle, UndoGlyph } from './ui'
import { COLOR_KEYS, DEFAULT_TRANSITION_SECONDS, hasColor, normalizeColor, normalizeTransition, SOUND_SHIFT_MAX, type ClipColor, type Transition, type TransitionKind } from './vlog'
import { Waveform } from './Waveform'
import { chapters, chapterTime } from './chapters'
import { isHiddenKey, parseKeyId, trackSound, withTrackSound, type KeyPress, type TrackSource } from './recorder'
import { KeyPopover, KeyTicks, TakeSoundRows } from './RecorderTimeline'
import type { View } from './place'
import { insertRow, readOrder, ROW_IDS, ROW_NAMES, sameOrder, ORDER_KEY, type RowId } from './rows'
import { audioFades, volumeLabel, type ClipAudio } from './detach'
import { canGroup, dropFromEdit, isGroup, isPicked, itemsOf, moveGroup, ownTracks, pickKey, selOf, toggleItem, unpickKey, type GroupDoc } from './groupSel'
import { GAP_FRAME, gapSnap } from './gapSnap'
import type { PlayClock } from './playClock'
import { STRIP_H } from './stripFrames'

// The one timeline, in project time (seconds into the finished video). Top to bottom: the
// ruler with markers, the overlay tracks (layers, highest track on top), the main row of clips
// as filmstrip tiles, then the Zoom, Speed, Text and Sound lanes. One second is the same width
// everywhere. Zooms and speed sections belong to their clip's footage (recording time) and are
// shown and edited where that footage plays.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const round = (v: number) => Math.round(v * 100) / 100
// Snapping: a dragged edge lands on a clip's edge from this many pixels away, and stays until it's pulled this far off.
const SNAP_CATCH = 18
const SNAP_HOLD = 26
const MIN_LEN = 0.3
const MIN_WIN = 1 // the closest you can zoom the timeline, in seconds (closer on a short video: see minWin)

// Vertical layout. The rows take these heights inline, so drags and pop-ups always know them.
const RULER_H = 28
const LANE_GAP = 6
const LEN_FITS = 120 // px: a selected clip this wide holds its length; a narrower one shows it just above
const OV_H = 28 // a Clips 2+ block (a layer) is a title-label strip, about a third of a clip's height
const OV_ROW = OV_H + LANE_GAP // one overlay track: a block, and a gap
const OV_EMPTY = OV_H // the empty overlay track shown before there are any layers
const BLUR_ROW = 18 // a blur or spotlight's row, under the text
const BLUR_GAP = 2
const TEXT_GAP = 4 // between stacked text rows (Text 1, Text 2 …)
const AUDIO_H = 40 // the Clip audio row (detached sound)
const CUE_ROW = 22 // sound effects as tags
const MUSIC_H = 40 // the music bars, tall enough to grab an end, the volume or a fade
const FOCUS_H = 72 // the zoom lane with one zoom opened up
const POP_W = 340
const END_ROOM = 120 // px kept free after the last clip (fitted view): where files can be dropped
// Pieces of one clip with a cut between them sit this far apart, so the cut reads at a glance;
// clips next to each other keep a hairline gap.
const CUT_GAP = 28
const CLIP_GAP = 14 // clearly divided, like iMovie
const CUT_CARD_W = 168
// The trim zone inside each edge of a clip: 7px, or under a quarter of a narrow clip (half a
// pixel spare for where the browser rounds the edge to), so its middle still selects it.
const edgeZone = (boxPx: number) => `${Math.max(1, Math.min(12, Math.floor(boxPx * 0.25 - 0.5)))}px`
const THEME_KEY = 'demo-studio:timeline-theme'

const ROW_MS = 180
const ROW_EASE = 'cubic-bezier(0.2, 0, 0, 1)'
// Each row's top, from the ruler down, with the rows in this order and these heights.
function rowTops(order: RowId[], h: Record<RowId, number>) {
  const top = {} as Record<RowId, number>
  let y = RULER_H
  for (const id of order) {
    top[id] = y
    if (h[id]) y += h[id] + LANE_GAP // a hidden row (the empty On top one) takes no room
  }
  return top
}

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
  tracks?: TrackSource[] // a recorder take's sound files (mic, system)
  keys?: KeyPress[] // a recorder take's shortcuts (recording time)
  image: boolean // a still image
  camera: boolean // imported footage or a photo, not a screen recording (Auto colour is for these)
}

type Phase = 'start' | 'move' | 'end'

interface Props {
  picAspect: (t: number) => number // the width / height of the picture playing at project time t
  place?: React.RefObject<View | null> // the stretch it opens on, kept up to date (usePlace.ts)
  total: number
  time: number // while playing it lags a little: `clock` is exact
  clock: PlayClock
  playing: boolean
  clips: ClipState[]
  lay: Layout
  meta: (c: ClipState) => ClipMeta
  zoom: ZoomSettings
  project: ProjectEdit
  setProject: (f: (p: ProjectEdit) => ProjectEdit) => void
  setClipEdit: (id: string, f: (e: EditState) => EditState) => void
  // A short message under the video (why a drag stopped, say).
  onNotice?: (msg: string) => void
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
  // Several selected tiles (by key): taken out together, or moved together to place `to` among
  // the rest, keeping their order. Each is one undo step.
  onDeleteTiles: (keys: string[]) => void
  onMoveTiles: (keys: string[], to: number) => void
  // A change to several clips at once (the settings card with several selected): one undo step.
  patchClips: (ids: string[], f: (c: ClipState) => ClipState) => void
  // Trimming a tile's edge. 'move' returns where the edge would go (recording time) without
  // cutting anything yet; 'end' cuts there, 'cancel' (Esc) leaves the clip as it was.
  onTrimTile: (t: Tile, which: 'l' | 'r', phase: Phase | 'cancel', dt: number) => number | null
  onTileToLayer: (t: Tile, start: number, track: number) => void
  onLayerToClip: (id: string, to: number) => void
  onHideClick: (clipId: string, t: number, hide: boolean) => void
  onHideKey?: (clipId: string, t: number, hide: boolean) => void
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
  // The play button and clock, and the tools: the editor shows them beside and under the video, not
  // inside the timeline box. They're drawn into those places (see `hosts`) from here, where their state lives.
  transport?: React.ReactNode
  toolbar?: React.ReactNode
  hosts?: { transport: HTMLElement | null; tools: HTMLElement | null; icons: HTMLElement | null }
  // Undo, as an icon at the right of that row, beside the light / dark switch.
  undo?: { can: boolean; run: () => void }
  // Right-click on the timeline: the menu of tools, at that moment (project time t).
  onMenu?: (x: number, y: number, t: number, sel?: Sel) => void
  // Split at scene changes, for a clip (its settings card has the button too).
  // Auto captions: the clip card's Captions button, and a caption's own pop-up (CaptionsPanel.tsx).
  captions?: { popover: (o: TextOverlay) => CaptionPopProps | undefined }
  // Lets the video open a clip's or layer's settings card ('clip:<tile key>' or 'layer:<id>').
  cardApi?: { current: ((card: string) => void) | null }
  deleteApi?: { current: (() => void) | null } // the right-click menu's Delete
  // The I / O range (project time), shown as a band across every row; Delete takes it out.
  range?: { a: number; b: number } | null
  // Frames per second of the finished video: ← → step one of these.
  fps?: number
  // Auto colour for a clip (its settings card has an Auto button by the colour steppers).
  onAutoColor?: (clipId: string) => void
  onAudioTransition?: (clipId: string) => void
  autoColoring?: boolean
}

// A tile or a layer being dragged somewhere: along its row, up onto an overlay track, or
// down into the main row.
// The copy of a dragged clip or layer that follows the pointer. home is where it slides back to.
interface Ghost {
  label: string
  src?: string
  t?: number
  count: number
  layer: boolean
  w: number
  h: number
  ox: number
  oy: number
  home: { x: number; y: number }
  back: boolean
}
// out: the pointer has left the timeline, so letting go puts it back where it was.
type Drag = (
  | { kind: 'tile'; key: string; dx: number; zone: 'main'; to: number; keys?: string[] }
  | { kind: 'tile'; key: string; dx: number; zone: 'track'; track: number; start: number }
  | { kind: 'layer'; id: string; zone: 'track'; track: number; start: number; ids?: string[] }
  | { kind: 'layer'; id: string; zone: 'main'; to: number }
) & { out?: boolean }

// How long the selected clip is. `left` and `px` are where the clip sits in the `view` px on screen, so the
// tag stays in sight when the clip starts off the left, or is a sliver at the right.
function LenTag({ s, left, px, view }: { s: number; left: number; px: number; view: number }) {
  if (px >= LEN_FITS) return <span className="ptl-len" style={{ left: Math.min(Math.max(0, -left), px - LEN_FITS) + 19 }}>{lenText(s)}</span>
  return <span className="ptl-len out" style={left + 64 > view ? { right: 0 } : { left: Math.max(0, -left) }}>{lenText(s)}</span>
}

export function ProjectTimeline(p: Props) {
  const { total, project, setProject, selected, setSelected, clips, lay, zoom: defaults } = p
  const { MAIN_H, LANE_H } = useRowHeights() // taller in a tall window
  const ref = useRef<HTMLDivElement>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  const [dragging, setDragging] = useState(false)
  const [dragMoved, setDragMoved] = useState(false)
  const [snap, setSnap] = useState<{ t: number; hit: boolean } | null>(null)
  const addInput = useRef<HTMLInputElement>(null)
  // A speed block being dragged: where its outline is drawn until release.
  const [speedGhost, setSpeedGhost] = useState<{ key: string; pa: number; pb: number; label: string } | null>(null)
  // Where the hover line is. While you skim it's moved straight on the page (slideHover): drawing the whole timeline again
  // for each step of the mouse is what made skimming a long project drag. Anything else about it goes through React.
  const hoverNow = useRef<number | null>(null)
  const hoverEl = useRef<HTMLDivElement>(null)
  const [, redrawHover] = useState<number | null>(null)
  const setHoverT = (t: number | null) => {
    hoverNow.current = t
    redrawHover(t)
  }
  // Where the playhead was when skimming began: it stays drawn there (the shadow playhead follows
  // the pointer) until you click, which moves it.
  const [heldT, setHeldT] = useState<number | null>(null)
  const hovering = useRef(false)
  const snapAt = useRef<number | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  // Files being dragged over the timeline: where they'd land.
  const [dropping, setDropping] = useState<null | { zone: 'layer'; t: number; track: number } | { zone: 'clips'; to: number; at: number }>(null)
  // A zoom opened by double-clicking it: the timeline closes in on it.
  const [openZoom, setOpenZoom] = useState<{ id: string; clip: string } | null>(null)
  const lastTap = useRef<{ id: string; at: number } | null>(null)
  // A clip's or a layer's settings card. A click only selects; a double-click (or the ⋯ on the
  // selected block) opens its settings. 'clip:<tile key>' or 'layer:<id>'.
  const [card, setCard] = useState<string | null>(null)
  // The rows' order (kept on this Mac), a row being dragged by its name, and the name's menu.
  const [rowOrder, setRowOrder] = useState<RowId[]>(readOrder)
  const [rowDrag, setRowDrag] = useState<{ id: RowId; y: number; to: number; settle: boolean } | null>(null)
  const [rowMenu, setRowMenu] = useState<{ x: number; y: number } | null>(null)
  const keepOrder = (o: RowId[]) => {
    setRowOrder(o)
    try {
      if (sameOrder(o, ROW_IDS)) localStorage.removeItem(ORDER_KEY)
      else localStorage.setItem(ORDER_KEY, JSON.stringify(o))
    } catch {
      // Private mode: it just isn't remembered.
    }
  }
  const cardRef = useRef(card)
  cardRef.current = card
  if (p.cardApi) p.cardApi.current = setCard
  // Two presses on the same block within this long open its settings.
  const tapTwice = (id: string) => {
    const now = Date.now()
    const prev = lastTap.current
    if (prev && prev.id === id && now - prev.at < 400) {
      lastTap.current = null
      return true
    }
    lastTap.current = { id, at: now }
    return false
  }
  // Zoomed-in stretch of the timeline (+ / - keys, pinch or ⌘-scroll; 0 fits it again), or null to show everything.
  const [win, setWin] = useState<View | null>(p.place?.current ?? null)
  useEffect(() => {
    if (p.place) p.place.current = win
  }, [win, p.place])
  // The card over a cut: opens on hover (or focus), and stays a moment after the pointer leaves
  // so it can travel into the card. A click pins it open until you press elsewhere.
  const [cutCard, setCutCard] = useState<{ key: string; pinned: boolean } | null>(null)
  const cutTimer = useRef<number | undefined>(undefined)
  // Like the transition card, after a short wait, so skimming past cuts doesn't flash a card for each; with one open, the
  // next opens at once. From the keyboard there's no wait.
  const openCut = (key: string, wait = 0) => {
    window.clearTimeout(cutTimer.current)
    cutTimer.current = window.setTimeout(() => setCutCard((c) => (c?.key === key ? c : { key, pinned: false })), cutCard ? 0 : wait)
  }
  const leaveCut = () => {
    window.clearTimeout(cutTimer.current)
    cutTimer.current = window.setTimeout(() => setCutCard((c) => (c?.pinned ? c : null)), 320)
  }
  useEffect(() => () => window.clearTimeout(cutTimer.current), [])
  // The transition card of a join between clips opens on hover after a short wait, and stays a
  // moment after the pointer leaves so it can travel into the card. A click keeps it open (it
  // selects the join, so Delete takes the transition off).
  const [joinHover, setJoinHover] = useState<string | null>(null)
  const joinTimer = useRef<number | undefined>(undefined)
  const enterJoin = (key: string) => {
    window.clearTimeout(joinTimer.current)
    joinTimer.current = window.setTimeout(() => setJoinHover(key), joinHover ? 0 : 220)
  }
  const leaveJoin = () => {
    window.clearTimeout(joinTimer.current)
    joinTimer.current = window.setTimeout(() => setJoinHover(null), 320)
  }
  useEffect(() => () => window.clearTimeout(joinTimer.current), [])
  useEffect(() => {
    if (!cutCard?.pinned) return
    const down = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('.cut-card, .ptl-cut')) setCutCard(null)
    }
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setCutCard(null)
    document.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', down)
      window.removeEventListener('keydown', key)
    }
  }, [cutCard?.pinned])
  const hoverT = hoverNow.current // for drawing; what a press or key does reads hoverNow itself
  // The playhead for drawing and for what a click or key does: exact while it plays too.
  const phT = p.playing ? p.clock.t : p.time
  const live = useRef(p)
  live.current = p.playing ? { ...p, time: phT } : p
  // Light or dark timeline (the sun / moon button), remembered on this Mac.
  const [light, setLight] = useState(() => {
    try {
      return localStorage.getItem(THEME_KEY) === 'light'
    } catch {
      return false
    }
  })
  const skimming = usePref('skimming')
  const snapping = usePref('snapping')
  const flipTheme = () =>
    setLight((l) => {
      try {
        localStorage.setItem(THEME_KEY, l ? 'dark' : 'light')
      } catch {
        // Private mode: it just isn't remembered.
      }
      return !l
    })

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
  const tiles = useMemo(() => tilesOf(clips, lay), [clips, lay])
  // Everything picked, of any kind, for the highlights (a set: every block asks on every draw).
  const pickedKeys = useMemo(() => new Set(itemsOf(selected).map(pickKey)), [selected])
  const has = (kind: Sel['kind'], id: string, clip?: string) => pickedKeys.has(pickKey({ kind, id, clip }))
  const grouped = isGroup(selected)
  const selKeys = selIds(selected, 'clip')
  const selLayerIds = selIds(selected, 'layer')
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
  const [trim, setTrim] = useState<{ key: string; which: 'l' | 'r'; r: number; len0: number; a0: number } | null>(null)
  // Trimming a clip's start moves only its edge: the ruler, the clips before it and everything after it stay
  // where they are, so you can see how far it has come from where it was (the part taken off stays there, faded).
  // `slide` is how much longer the clip is now than when the drag began, and `at` is its start: whatever comes
  // after `at` is drawn that much earlier. After letting go it runs down to 0 (glideBack), which closes the gap.
  const [settle, setSettle] = useState<{ key: string; by: number } | null>(null)
  const trimShift = (() => {
    if (!trim || trim.which !== 'l') return 0
    const t = tiles.find((x) => x.key === trim.key)
    return t ? t.end - t.start - trim.len0 : 0
  })()
  const slideKey = trim?.which === 'l' ? trim.key : settle?.key
  const slide = { at: tiles.find((x) => x.key === slideKey)?.start ?? Infinity, by: trim ? trimShift : (settle?.by ?? 0) }
  const shiftRef = useRef(0)
  shiftRef.current = trimShift
  // The scale never shrinks while the project is open: trimming, cutting or removing clips
  // leaves empty room at the end instead of stretching what's left. It refits on the next open.
  const widest = useRef(total)
  widest.current = Math.max(widest.current, total)
  // While an edge is dragged the scale holds still, even when the clip grows past the end.
  const len = frozen ?? Math.max(total, widest.current, 0.01)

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
  // A clip that grows past the left of the view (the first one has nowhere else to go) moves everything right instead.
  const vs = slide.by > 0 && slide.at >= view.vs ? Math.min(view.vs, slide.at - slide.by) : view.vs
  const vlen = Math.max(view.len, 0.01)
  // Where something that starts at t is drawn, and something that ends there (a clip ending where the trimmed one starts stays put).
  const placed = (t: number) => (t >= slide.at - 1e-6 ? t - slide.by : t)
  const placedEnd = (t: number) => (t > slide.at + 1e-6 ? t - slide.by : t)
  const frac = (t: number) => (placed(t) - vs) / vlen
  const lp = (t: number) => `${frac(t) * 100}%`
  const lw = (a: number, b: number) => `${((placedEnd(b) - placed(a)) / vlen) * 100}%`
  // Whether a stretch is on screen, or close enough to be a moment away: the rest isn't drawn.
  const near = (a: number, b: number, beside = 0.1) => placedEnd(b) >= vs - vlen * beside && placed(a) <= vs + vlen * (1 + beside)
  // Zooming and scrolling place everything at once: blocks only glide when they themselves move.
  const lastView = useRef({ vs, vlen, by: slide.by })
  const viewMoved = lastView.current.vs !== vs || lastView.current.vlen !== vlen || lastView.current.by !== slide.by
  useLayoutEffect(() => {
    lastView.current = { vs, vlen, by: slide.by }
  })
  const inV = (t: number) => placed(t) >= vs - 1e-6 && placed(t) <= vs + vlen + 1e-6
  // A block from a to b: where it sits, and how wide its edge handles are. On a narrow block
  // the handles shrink (to a quarter of it each, at least 4px), so its middle is always there
  // to grab and move it without changing its length.
  const blockAt = (a: number, b: number): React.CSSProperties =>
    ({ left: lp(a), width: lw(a, b), '--edge': `${Math.round(clamp((((b - a) / vlen) * w) / 4, 4, 14))}px` }) as React.CSSProperties
  // The time under a pointer, kept inside the stretch on screen: zoomed in, a press or drag
  // past either end stops at that end, so the playhead never lands somewhere you can't see it.
  const timeAt = (clientX: number) => {
    const r = ref.current!.getBoundingClientRect()
    return clamp(vs + ((clientX - r.left) / r.width) * vlen, Math.max(0, vs), Math.min(len, vs + vlen))
  }

  useEffect(() => {
    if (card && !(selected && `${selected.kind}:${selected.id}` === card)) setCard(null)
    if (openZoom && !(selected && (selected.kind === 'zoom' || selected.kind === 'pan') && selected.clip === openZoom.clip && zoomOfSel(clips[clipIndex(openZoom.clip)]?.edit.zooms ?? [], selected)?.id === openZoom.id)) setOpenZoom(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected])

  // ---- Dragging -----------------------------------------------------------------------
  // Returns a function that ends the drag early (Esc while trimming). With onCancel, Esc ends
  // the drag too, calling onCancel first. The pressed element holds on to the pointer, so the
  // drag carries on outside the timeline and even outside the window, and still ends on release.
  const track = (e: React.PointerEvent, onMove: (clientX: number, clientY: number, ev: PointerEvent) => void, onEnd?: () => void, onCancel?: () => void) => {
    e.preventDefault()
    e.stopPropagation()
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // Not every press can be captured (a synthetic one, say); the window listeners still work.
    }
    // preventDefault keeps focus where it was: let go of a text field (the project name,
    // say), so Delete, ⌘B and ⌘Z reach the timeline instead of editing that text.
    blurField()
    setDragging(true)
    setDragMoved(false)
    const sx = e.clientX
    const sy = e.clientY
    live.current.onGesture?.(true)
    let done = false
    const end = () => {
      if (done) return
      done = true
      window.removeEventListener('pointermove', mv)
      window.removeEventListener('pointerup', end)
      window.removeEventListener('pointercancel', end)
      window.removeEventListener('keydown', esc, true)
      window.removeEventListener('blur', away)
      setDragging(false)
      onEnd?.()
      live.current.onGesture?.(false)
    }
    // Each move is drawn right away (in the same frame as the pointer), not a frame later.
    const mv = (ev: PointerEvent) => {
      if (ev.buttons === 0) return end()
      if (Math.hypot(ev.clientX - sx, ev.clientY - sy) > 3) setDragMoved(true)
      flushSync(() => onMove(ev.clientX, ev.clientY, ev))
    }
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape' || !onCancel) return
      ev.preventDefault()
      ev.stopImmediatePropagation()
      onCancel()
      end()
    }
    // Switching away mid-drag (⌘Tab) never delivers the release: a cancellable drag goes back.
    const away = () => {
      onCancel?.()
      end()
    }
    window.addEventListener('pointermove', mv)
    window.addEventListener('pointerup', end)
    window.addEventListener('pointercancel', end)
    window.addEventListener('keydown', esc, true)
    window.addEventListener('blur', away)
    return end
  }
  // dt is seconds of project time on screen.
  const startDrag = (e: React.PointerEvent, onMove: (dt: number, ev?: PointerEvent) => void, onEnd?: () => void) => {
    const rect = ref.current!.getBoundingClientRect()
    const x0 = e.clientX
    return track(e, (x, _y, ev) => onMove(((x - x0) / rect.width) * vlen, ev), onEnd)
  }

  // ---- The lifted copy ------------------------------------------------------------------------
  // While a clip or layer is dragged, a copy of it (same height, lifted, with a shadow) follows
  // the pointer anywhere on screen; the timeline shows where it will land. Letting go outside
  // the timeline, or Esc, slides the copy back to where it came from and changes nothing.
  const [ghost, setGhost] = useState<Ghost | null>(null)
  const ghostEl = useRef<HTMLDivElement>(null)
  const ghostAt = useRef({ x: 0, y: 0 })
  const ghostTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(ghostTimer.current), [])
  const GHOST_MAX_W = 320
  const liftGhost = (from: DOMRect, x0: number, y0: number, look: Pick<Ghost, 'label' | 'src' | 't' | 'count' | 'layer'>) => {
    window.clearTimeout(ghostTimer.current)
    const gw = Math.max(24, Math.min(from.width, GHOST_MAX_W))
    // A long clip's copy is cut down to GHOST_MAX_W; the pointer keeps hold of it near where it pressed.
    const ox = clamp(x0 - from.left, 8, gw - 8)
    const oy = y0 - from.top
    ghostAt.current = { x: x0, y: y0 }
    setGhost({ ...look, w: gw, h: from.height, ox, oy, home: { x: from.left + ox, y: from.top + oy }, back: false })
  }
  const moveGhost = (x: number, y: number) => {
    ghostAt.current = { x, y }
    const g = ghostEl.current
    if (g) g.style.transform = `translate(${x - Number(g.dataset.ox)}px, ${y - Number(g.dataset.oy)}px)`
  }
  // back: slide home first (Esc, or let go somewhere it can't go).
  const dropGhost = (back: boolean) => {
    window.clearTimeout(ghostTimer.current)
    if (!back || matchMedia('(prefers-reduced-motion: reduce)').matches) return setGhost(null)
    setGhost((g) => {
      if (!g) return g
      ghostAt.current = g.home
      return { ...g, back: true }
    })
    ghostTimer.current = window.setTimeout(() => setGhost(null), 190)
  }
  // Outside the timeline (with a little slack around it), a drop goes nowhere.
  const outside = (x: number, y: number) => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return false
    return x < r.left - 40 || x > r.right + 24 || y < r.top - 48 || y > r.bottom + 24
  }

  // Scrubbing the ruler moves the playhead.
  const scrub = (e: React.PointerEvent) => {
    if (!focusView) setSelected(null)
    let at = playTimeAt(e.clientX)
    p.onSeek(at)
    track(
      e,
      (x) => p.onSeek((at = playTimeAt(x))),
      () => focusClipAt(at),
    )
  }
  // Drag from an empty part of the timeline (or with Shift or ⌘ held, from anywhere on the clips) to draw a box: every clip it
  // and block it touches is selected, whatever row it's on. Shift or ⌘ adds to what's selected; Esc puts it back.
  // A press without a drag does what it did before. The box is drawn straight on the page, not through React.
  const pressed = useRef<{ time: number; sel: Sel | null }>({ time: 0, sel: null })
  const boxRef = useRef<HTMLDivElement>(null)
  const boxSelect = (e: React.PointerEvent) => {
    const root = ref.current
    if (e.button !== 0 || focusView || !root) return
    const { time, sel } = pressed.current
    const add = e.shiftKey || e.metaKey
    const boxes = [...root.querySelectorAll<HTMLElement>('[data-pick]')].map((el) => ({ item: unpickKey(el.dataset.pick!), r: el.getBoundingClientRect() }))
    const kept = add ? itemsOf(sel).filter(canGroup) : []
    const r = root.getBoundingClientRect()
    const x0 = e.clientX
    const y0 = e.clientY
    const inRows = (y: number) => clamp(y, r.top + RULER_H, r.bottom)
    let shown = ''
    let drawing = false
    track(
      e,
      (mx, my) => {
        if (!drawing) {
          if (Math.hypot(mx - x0, my - y0) < 4) return
          drawing = true
          p.onSeek(time) // the press moved the playhead; drawing a box doesn't
        }
        const [l, rt] = [Math.min(x0, mx), Math.max(x0, mx)].map((x) => clamp(x, r.left, r.right))
        const [t, b] = [Math.min(inRows(y0), inRows(my)), Math.max(inRows(y0), inRows(my))]
        const el = boxRef.current
        if (el) Object.assign(el.style, { display: 'block', left: `${l - r.left}px`, top: `${t - r.top}px`, width: `${rt - l}px`, height: `${b - t}px` })
        // Markers sit in the ruler, above the rows: a box dragged up into it picks those too.
        const up = Math.min(y0, my) < r.top + RULER_H ? Math.min(y0, my) : t
        const hits = boxes.filter((x) => x.r.right > l && x.r.left < rt && x.r.bottom > (x.item.kind === 'marker' ? up : t) && x.r.top < b).map((x) => x.item)
        const all = new Map([...kept, ...hits].map((x) => [pickKey(x), x]))
        const now = [...all.keys()].join()
        if (now === shown) return
        shown = now
        setSelected(selOf([...all.values()], true))
      },
      () => {
        if (boxRef.current) boxRef.current.style.display = 'none'
        const now = live.current.selected
        const first = drawing && now?.kind === 'clip' ? tilesOf(live.current.clips, live.current.lay).find((x) => x.key === now.id) : undefined
        if (first) p.onFocusClip(first.clip.id)
      },
      () => drawing && setSelected(sel),
    )
  }
  const focusClipAt = (t: number) => {
    const ts = tilesOf(live.current.clips, live.current.lay)
    const c = ts.find((x, i) => t < x.end || i === ts.length - 1)
    if (c) p.onFocusClip(c.clip.id)
  }

  // Hovering previews that moment (skimming); leaving puts the playhead back. Like Final Cut,
  // while the video plays, or with skimming off (S), the pointer only draws a thin line with its
  // time (where a cut would go) and the viewer keeps showing the playhead.
  // Skim seeks go out at most once a frame, the latest pointer position winning.
  const skimT = useRef<number | null>(null)
  const hoverFree = useRef(false)
  const skimRaf = useRef(0)
  const skimTo = (t: number) => {
    skimT.current = t
    if (skimRaf.current) return
    skimRaf.current = requestAnimationFrame(() => {
      skimRaf.current = 0
      const at = skimT.current
      skimT.current = null
      if (at !== null && hovering.current) p.onSeek(at)
    })
  }
  useEffect(() => () => cancelAnimationFrame(skimRaf.current), [])
  const lastX = useRef<number | null>(null)
  const onHover = (e: React.PointerEvent) => {
    lastX.current = e.clientX
    if (dragging || e.buttons !== 0) return
    if ((e.target as Element).closest('.tl-pop, .cut-card, .ptl-more')) return endHover()
    // Over a block in its own row (a layer, text, a zoom) the time is exactly under the pointer,
    // so a layer previews its own frames; elsewhere a gap between clips jumps to the next clip.
    hoverFree.current = !!(e.target as Element).closest('.tl-block')
    const t = Math.min(hoverFree.current ? timeAt(e.clientX) : playTimeAt(e.clientX), total)
    if (p.playing || !prefOn('skimming')) {
      if (hovering.current) endHover()
      if (!p.playing) snapAt.current = null // so a drag snaps to the playhead where it is
      // A nudge of the mouse while it plays isn't a new spot: pause and Play carry on from there.
      if (p.playing && playFrom.current !== null && Math.abs(e.clientX - playFrom.current) < 6) return
      playFrom.current = null
      aimed.current = null
      setHoverT(t)
      rested(e.timeStamp)
      lastMove.current = { t, at: e.timeStamp }
      return
    }
    if (!hovering.current) {
      hovering.current = true
      rest.current = lastMove.current = null
      snapAt.current = null
      setHeldT(phT)
      p.hoverSave()
      setHoverT(t)
    } else slideHover(t)
    skimTo(t)
    rested(e.timeStamp)
    lastMove.current = { t, at: e.timeStamp }
  }
  const slideHover = (t: number) => {
    const el = hoverEl.current
    if (!el || el.classList.contains('line') || !inV(t)) return setHoverT(t)
    hoverNow.current = t
    el.style.transform = hoverFree.current ? moved(t) : headAt(t)
  }
  // A redraw for some other reason leaves it where the pointer is.
  useLayoutEffect(() => {
    if (hovering.current && hoverNow.current !== null && hoverEl.current) hoverEl.current.style.transform = hoverFree.current ? moved(hoverNow.current) : headAt(hoverNow.current)
  })
  const restored = useRef<number | null>(null)
  // With the thin line (skimming off, or hovered while it played), Space and Play start at the line
  // too. `aimed` is the line's spot while the pointer goes up to Play; `playFrom` is where the
  // pointer was when it started playing.
  const aimed = useRef<number | null>(null)
  const playFrom = useRef<number | null>(null)
  // The spot the pointer last stopped at, and when it left it. On the way up to Play the pointer
  // crosses other moments; the one you stopped on is the one Play means.
  const rest = useRef<{ t: number; at: number } | null>(null)
  const lastMove = useRef<{ t: number; at: number } | null>(null)
  const rested = (at: number) => {
    const m = lastMove.current
    if (m && at - m.at > 120) rest.current = { t: m.t, at }
  }
  const endHover = () => {
    window.removeEventListener('pointermove', sideAway.current)
    skimT.current = null
    if (hovering.current) {
      if (heldT !== null && Math.abs(heldT - p.time) > 1e-6) restored.current = heldT
      p.hoverRestore()
    }
    hovering.current = false
    aimed.current = null
    setHoverT(null)
    setHeldT(null)
  }
  // Skimming out of the lanes through their left or right side (past the start or the end, into
  // the row names, say) holds the playhead at that end. It only goes back to where it was once
  // the pointer leaves the timeline altogether; back over the lanes, skimming carries on.
  const sideAway = useRef<(ev: PointerEvent) => void>(() => {})
  useEffect(() => () => window.removeEventListener('pointermove', sideAway.current), [])
  const leaveLanes = (e: React.PointerEvent) => {
    const r = ref.current?.getBoundingClientRect()
    const box = rootRef.current?.getBoundingClientRect()
    const side = r && (e.clientX <= r.left || e.clientX >= r.right) && e.clientY >= r.top && e.clientY <= r.bottom
    // Going up to Play or the zoom buttons keeps the skimmed spot, so Play starts there.
    const bar = p.hosts?.transport?.getBoundingClientRect()
    const zone = box && new DOMRect(box.left, Math.min(box.top, bar?.top ?? box.top), box.width, box.bottom - Math.min(box.top, bar?.top ?? box.top))
    const up = zone && r && e.clientY <= r.top && e.clientY >= zone.top && e.clientX >= zone.left && e.clientX <= zone.right
    if (!hovering.current && up && !p.playing && hoverNow.current !== null) {
      rested(e.timeStamp)
      const was = rest.current
      aimed.current = was && e.timeStamp - was.at < 3000 ? was.t : hoverNow.current
      setHoverT(aimed.current)
    } else if (!hovering.current || !r || !zone || !(side || up)) return endHover()
    if (side && hovering.current) {
      const t = e.clientX <= r.left ? Math.max(0, vs) : Math.min(total, vs + vlen)
      setHoverT(t)
      p.onSeek(t)
    }
    if (up && hovering.current) {
      rested(e.timeStamp)
      const was = rest.current
      if (was && e.timeStamp - was.at < 3000) {
        skimT.current = null
        setHoverT(was.t)
        p.onSeek(was.t)
      }
    }
    const inside = (b: DOMRect, ev: PointerEvent) => ev.clientX >= b.left && ev.clientX <= b.right && ev.clientY >= b.top && ev.clientY <= b.bottom
    window.removeEventListener('pointermove', sideAway.current)
    sideAway.current = (ev: PointerEvent) => {
      if (inside(r, ev)) return window.removeEventListener('pointermove', sideAway.current)
      if (!inside(zone, ev)) endHoverRef.current()
    }
    window.addEventListener('pointermove', sideAway.current)
  }
  // Space plays from the shadow playhead: the playhead moves there first. Any other key that acts
  // at the playhead (arrows, ⌘B, M, T, Delete…) acts at the real one: skimming ends first and the
  // viewer goes back to it. S and N (skimming, snapping), + - 0 (zooming the timeline, around the
  // pointer) and the modifier keys alone leave it be.
  const seekRef = useRef(p.onSeek)
  seekRef.current = p.onSeek
  const heldRef = useRef<number | null>(null)
  heldRef.current = heldT
  const endHoverRef = useRef(endHover)
  endHoverRef.current = endHover
  const playHover = () => {
    const t = skimT.current ?? hoverNow.current
    window.removeEventListener('pointermove', sideAway.current)
    skimT.current = null
    if (t !== null) p.onSeek(t)
    p.hoverCommit()
    hovering.current = false
    setHoverT(null)
    setHeldT(null)
  }
  const playHoverRef = useRef(playHover)
  playHoverRef.current = playHover
  // The line's spot while it isn't playing and the playhead is somewhere else.
  const lineT = useRef<number | null>(null)
  lineT.current = p.playing || hovering.current ? null : hoverNow.current
  useEffect(() => {
    // A button you tabbed to is pressed by Space; one you clicked isn't (see Preview).
    // Moving the mouse over the timeline since then means Space is for the timeline, whatever button
    // still has the focus (the project you just opened, say).
    let clicked: Element | null = null
    let tabbed = false
    const onMove = () => {
      tabbed = false
    }
    const onPress = (e: PointerEvent) => {
      tabbed = false
      clicked = (e.target as Element).closest?.('button') ?? null
      const at = aimed.current
      if (at !== null && lineT.current !== null && clicked && /^play/i.test(clicked.getAttribute('aria-label') ?? '')) seekRef.current(at)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        clicked = null
        tabbed = true
      }
      if ((!hovering.current && lineT.current === null) || typingIn(e.target)) return
      if (!hovering.current && e.code !== 'Space') return
      if (['Shift', 'Meta', 'Control', 'Alt', 'CapsLock'].includes(e.key)) return
      if (!e.metaKey && !e.ctrlKey && ['s', 'S', 'n', 'N', '+', '=', '-', '_', '0'].includes(e.key)) return
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey && !((e.target as Element).tagName === 'BUTTON' && e.target !== clicked && tabbed)) {
        // The button must not be pressed as well.
        if ((e.target as Element).tagName === 'BUTTON') (e.target as HTMLElement).blur()
        return playHoverRef.current()
      }
      // The keys below read the time from here before the next render: the playhead's.
      if (heldRef.current !== null) live.current = { ...live.current, time: heldRef.current }
      endHoverRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('pointerdown', onPress, true)
    window.addEventListener('pointermove', onMove, true)
    return () => {
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('pointerdown', onPress, true)
    }
  }, [])
  // Playing from a skimmed spot keeps it, as in Final Cut (Space: above; the Play button: here).
  useEffect(() => {
    if (p.playing) {
      playFrom.current = lastX.current
      aimed.current = null
      if (!hovering.current) setHoverT(null)
    }
    if (!p.playing || !hovering.current) return
    hovering.current = false
    window.removeEventListener('pointermove', sideAway.current)
    skimT.current = null
    p.hoverCommit()
    setHoverT(null)
    setHeldT(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.playing])
  // A press on the timeline puts the playhead where you pressed, and it stays there. Within 8px
  // of the very start or end it lands exactly on it.
  const atEnds = (t: number) => {
    const px = (vlen / Math.max(w, 1)) * 8
    if (vs <= 1e-6 && t < px) return 0
    if (Math.abs(t - total) < px) return total
    return t
  }
  const commitHover = (e?: React.PointerEvent) => {
    const t = e ? atEnds(Math.min(playTimeAt(e.clientX), total)) : hovering.current && hoverNow.current !== null ? atEnds(skimT.current ?? hoverNow.current) : skimT.current
    if (t !== null && (hovering.current || e)) p.onSeek(t)
    skimT.current = null
    if (hovering.current) {
      snapAt.current = t ?? live.current.time
      p.hoverCommit()
    }
    hovering.current = false
    setHoverT(null)
    setHeldT(null)
  }
  // The row names, left of the start: a click there (not a drag to reorder rows) takes the
  // playhead to the start.
  const pressGutter = (e: React.PointerEvent) => {
    const x0 = e.clientX
    const y0 = e.clientY
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointerup', up, true)
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 4) return
      const t = Math.max(0, vs)
      p.onSeek(t)
      snapAt.current = t
    }
    window.addEventListener('pointerup', up, true)
    if (hovering.current) {
      hovering.current = false
      skimT.current = null
      p.hoverCommit()
      setHoverT(null)
      setHeldT(null)
    }
  }

  // Pulls an edge (of a text, blur, sound, music or speed section) onto the edges of the clips. Nothing
  // in the middle of a clip pulls: not the playhead, not the other blocks.
  const clipEdges = () => [0, Math.max(p.total, 0.01), ...tiles.flatMap((x) => [x.start, x.end])]
  const snapper = () => {
    const snap = cutSnapper(clipEdges(), [])
    return (t: number) => snap(t).t
  }
  // On a clip's edge a time is exactly that, not a hundredth to the side: that could show a frame too many.
  const onEdge = (t: number) => (clipEdges().includes(t) ? t : round(t))

  // A press on a block (a zoom, speed, text, box or music) puts the playhead where it was
  // pressed, inside the block, like a press on a clip. With snapping on (Option skips it), a
  // press just inside either end handle (within 16px of the end) lands on that end, on a block
  // wide enough to have a middle (64px).
  const seekInBlock = (e: { clientX: number; altKey: boolean }, a: number, b: number) => {
    let t = timeAt(e.clientX)
    const spp = vlen / Math.max(w, 1) // seconds per pixel
    if (prefOn('snapping') && !e.altKey && b - a >= 64 * spp) {
      if (t - a < 16 * spp) t = a
      else if (b - t < 16 * spp) t = b
    }
    p.onSeek(clamp(t, a, Math.max(a, b - 0.02)))
  }

  const tapBlock = (item: Sel, a: number, b: number) => (at: { clientX: number; altKey: boolean }) => {
    setSelected(item)
    seekInBlock(at, a, b)
  }

  // Lining a layer up with the clips under it. An edge of the layer (`edges`: how far each one is
  // from the time being dragged) lands exactly on a cut when it comes within SNAP_CATCH, and lets go
  // SNAP_HOLD away, so it can still run past the cut. Cuts packed closer together than that pull
  // from only a third of the way to the next one, so there is always room to rest in between. Layers
  // on the same track pull too (8px), but only where no cut does. Hold Option to skip it.
  // `ok` leaves out times the edge can't get to. Returns the time, and what it landed on.
  type Caught = { t: number; edge: number }
  const cutSnapper = (cuts: number[], others: number[], edges: number[] = [0], ok: (c: Caught) => boolean = () => true) => {
    const spp = vlen / Math.max(w, 1) // seconds per pixel
    // One clip's end is the next one's start, give or take a rounding error: that's one cut.
    const uniq = [...cuts].sort((a, b) => a - b).filter((t, i, all) => i === 0 || t - all[i - 1] > 0.002)
    const reach = (i: number, px: number, share: number) =>
      Math.min(px * spp, share * Math.min(i > 0 ? uniq[i] - uniq[i - 1] : Infinity, i < uniq.length - 1 ? uniq[i + 1] - uniq[i] : Infinity))
    const pulls = [
      ...uniq.map((t, i) => ({ t, cut: true, hold: reach(i, SNAP_HOLD, 0.45), catch: reach(i, SNAP_CATCH, 1 / 3) })),
      ...others.filter((t) => !uniq.some((c) => Math.abs(c - t) < 0.05)).map((t) => ({ t, cut: false, hold: 12 * spp, catch: 8 * spp })),
    ].flatMap((x) => edges.map((edge) => ({ ...x, edge })))
    let held: (typeof pulls)[number] | null = null
    return (t: number, skip = false): { t: number; on: Caught | null } => {
      const far = (x: Caught) => Math.abs(x.t - x.edge - t)
      const open = prefOn('snapping') && !skip ? pulls.filter((x) => ok(x) && far(x) <= (x === held ? x.hold : x.catch)) : []
      // What holds it keeps it, unless that is only the playhead or a layer and a cut is in reach.
      const best = (xs: typeof pulls) => xs.reduce<(typeof pulls)[number] | null>((b, x) => (!b || far(x) < far(b) ? x : b), null)
      held = (held?.cut && open.includes(held) ? held : null) ?? best(open.filter((x) => x.cut)) ?? (held && open.includes(held) ? held : best(open))
      setSnap(held ? { t: held.t, hit: true } : null)
      return held ? { t: held.t - held.edge, on: held } : { t, on: null }
    }
  }

  // Light snapping for a block moved along (a clip or a sound going along the tracks): its start
  // or end lands on one of `targets` (clip edges, other layers' edges) within SNAP_CATCH, and stays
  // there until pulled SNAP_HOLD away, so it doesn't flick between two targets close together.
  // Returns the snapped start.
  const moveSnapper = (targets: number[]) => {
    const spp = vlen / Math.max(w, 1) // seconds per pixel
    let held: { t: number; end: boolean } | null = null
    return (start: number, len: number) => {
      if (!prefOn('snapping')) return start
      const at = (h: { t: number; end: boolean }) => (h.end ? h.t - len : h.t)
      if (held && Math.abs(at(held) - start) > SNAP_HOLD * spp) held = null
      if (!held) {
        let bd = SNAP_CATCH * spp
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
  // The closest zoom: a second, or an eighth of a short video (a 1-second video still zooms in
  // to an eighth of a second, instead of not zooming at all).
  const fitLen = len + room
  // The furthest a view this long scrolls: the same room after the last clip as fitted.
  const lastVs = (n: number) => Math.max(0, len + (w > 200 ? (n * END_ROOM) / w : 0) - n)
  const minWin = Math.min(MIN_WIN, Math.max(0.1, len / 8))
  const zoomBy = (factor: number, anchor = 0.5) => {
    if (focusView) return
    // From what's on screen, the room at the end included, so the anchor stays put from Fit too.
    const cur = win ?? { vs: 0, len: fitLen }
    const n = clamp(cur.len / factor, minWin, fitLen)
    if (n >= fitLen - 1e-6) return setWin(null)
    const at = cur.vs + anchor * cur.len
    setWin({ vs: clamp(at - anchor * n, 0, lastVs(n)), len: n })
  }
  const playAnchor = () => {
    // Where the pointer is on the timeline, else the playhead, else the middle.
    const f = frac(hoverNow.current ?? live.current.time)
    return f >= 0 && f <= 1 ? f : 0.5
  }
  const scrolled = () => {
    userScroll.current = performance.now()
  }
  const api = useRef({ zoomBy, playAnchor, win, focus: false, vlen, lastVs, scrolled })
  api.current = { zoomBy, playAnchor, win, focus: !!focusView, vlen, lastVs, scrolled }
  // Pinch and ⌘-scroll anywhere over the timeline (its top row and row names too, not just the
  // rows) zoom it; elsewhere a pinch would zoom the whole page instead.
  useEffect(() => {
    const box = rootRef.current
    if (!box) return
    // A trackpad sends several steps a frame: they add up and are drawn once.
    let zoom = 0
    let pan = 0
    let at = 0.5
    let raf = 0
    const draw = () => {
      raf = 0
      const a = api.current
      const el = ref.current
      if (zoom) a.zoomBy(Math.exp(zoom), at)
      else if (pan && a.win && el) {
        a.scrolled()
        setWin({ vs: clamp(a.win.vs + (pan / el.getBoundingClientRect().width) * a.vlen, 0, a.lastVs(a.win.len)), len: a.win.len })
      }
      zoom = pan = 0
    }
    const onWheel = (e: WheelEvent) => {
      const a = api.current
      const el = ref.current
      if (a.focus || !el) return
      if ((e.target as Element).closest?.('.tl-pop, .cut-card')) return
      const rect = el.getBoundingClientRect()
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault()
        zoom += clamp(-e.deltaY * 0.02, -0.25, 0.25)
        at = clamp((e.clientX - rect.left) / rect.width, 0, 1)
        raf ||= requestAnimationFrame(draw)
      } else if (a.win && (Math.abs(e.deltaX) > Math.abs(e.deltaY) || e.shiftKey)) {
        e.preventDefault()
        pan += e.shiftKey && Math.abs(e.deltaX) < Math.abs(e.deltaY) ? e.deltaY : e.deltaX
        raf ||= requestAnimationFrame(draw)
      }
    }
    box.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      cancelAnimationFrame(raf)
      box.removeEventListener('wheel', onWheel)
    }
  }, [])
  // While playing, a zoomed timeline follows the playhead, like Final Cut: the playhead moves to
  // the middle of the view and stays there while the clips slide under it. It never scrolls back
  // while playing forward, and only goes back to an earlier spot if playback really is there (a
  // moment's stale time while clips change doesn't count). Just after you scroll the timeline
  // yourself it leaves the view alone. Paused, the view jumps to show the playhead when it lands
  // out of sight (a seek from the keyboard, say).
  const userScroll = useRef(-Infinity)
  const behind = useRef(0)
  const followT = useRef<number | null>(null)
  const phLine = useRef<HTMLDivElement>(null)
  const phGrip = useRef<HTMLDivElement>(null)
  const opening = useRef(!!win) // it opens on the view it was left with, a moment before the playhead gets there
  const follow = (t: number) => {
    if (!win || focusView || dragging) return
    if (opening.current && t < win.vs) return
    opening.current = false
    const max = lastVs(win.len)
    const vs = win.vs
    if (!p.playing) {
      behind.current = 0
      followT.current = null
      if (t < win.vs - 1e-6 || t > win.vs + win.len) {
        setWin({ vs: clamp(t - win.len * 0.15, 0, max), len: win.len })
      }
      return
    }
    if (performance.now() - userScroll.current < 1500) return
    if (t < vs - 1e-6) {
      const now = performance.now()
      if (!behind.current) behind.current = now
      if (now - behind.current < 300) return
      behind.current = 0
      setWin({ vs: clamp(t - win.len * 0.1, 0, max), len: win.len })
      return
    }
    behind.current = 0
    // Final Cut's "scroll continuously": once the playhead reaches the middle it stays there and
    // the clips slide under it, a little each frame (until the end of the video comes into view).
    // From further right (playing from near the edge) it eases over to the middle: each update
    // moves as far as the playhead did plus an eighth of the rest, so the playhead stays in view
    // and nothing jumps.
    const want = clamp(t - win.len / 2, 0, max)
    const ran = Math.max(0, t - (followT.current ?? t))
    followT.current = t
    if (want > vs + 1e-6) {
      setWin({ vs: Math.min(want, vs + ran + (want - vs) / 8), len: win.len })
    }
  }
  // Before paint, so the playhead and the view move in the same frame.
  useLayoutEffect(() => {
    if (p.playing) return
    if (heldT === null) placeHead(p.time) // React doesn't know how far onTick moved it
    // The pointer leaving puts the playhead back where it was: that isn't a jump to go and see,
    // so the stretch you zoomed into stays.
    const back = restored.current !== null && Math.abs(p.time - restored.current) < 1e-3
    restored.current = null
    if (!back) follow(p.time)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.time, p.playing])
  // While it plays, only the playhead moves on every frame (and the view, zoomed in): the rest of
  // the timeline is left as it is.
  const placeHead = (t: number) => {
    const transform = headAt(t)
    const visibility = inV(t) ? '' : 'hidden'
    for (const el of [phLine.current, phGrip.current]) if (el) Object.assign(el.style, { transform, visibility })
  }
  const onTick = (t: number) => {
    if (!p.playing) return
    live.current = { ...live.current, time: t }
    if (heldT === null) placeHead(t)
    follow(t)
  }
  const tick = useRef(onTick)
  tick.current = onTick
  useEffect(() => p.clock.on((t) => tick.current(t)), [p.clock])

  // ---- Vertical rows ---------------------------------------------------------------------
  const tracks = p.layers.length ? Math.max(...p.layers.map((l) => l.track ?? 0)) + 1 : 0
  // With no tracks yet, the empty one opens up to a full row while a clip is held over it, so
  // what it would become shows at its real height.
  const liftingTile = drag?.kind === 'tile' && drag.zone === 'track'
  // The empty one only shows while a clip or a file is dragged, as somewhere to drop it.
  const ovShown = tracks > 0 || drag?.kind === 'tile' || !!dropping
  const ovH = tracks ? tracks * OV_ROW : liftingTile ? OV_ROW : ovShown ? OV_EMPTY : 0
  const zoomLaneH = focusView ? FOCUS_H : LANE_H
  // Text that overlaps in time gets a row each (Text 1, Text 2 …), packed first-fit by start time, so
  // two labels over the same stretch never sit on top of each other. Blur and spotlight boxes pack
  // the same way into thin rows of their own under the text: moving a text never moves a blur.
  const packRows = (items: { id: string; start: number; end: number }[]) => {
    const at = new Map<string, number>()
    const ends: number[] = []
    for (const it of [...items].sort((x, y) => x.start - y.start || x.end - y.end || (x.id < y.id ? -1 : 1))) {
      let k = ends.findIndex((e) => e <= it.start + 1e-6)
      if (k < 0) k = ends.push(0) - 1
      ends[k] = it.end
      at.set(it.id, k)
    }
    return { at, count: ends.length }
  }
  const { at: textRow, count: textRows } = useMemo(() => packRows(project.overlays), [project.overlays])
  const { at: blurRow, count: blurRows } = useMemo(() => packRows(project.boxes ?? []), [project.boxes])
  // Never fewer rows while the project is open, so moving a text doesn't shift the rows under it.
  const mostRows = useRef(1)
  mostRows.current = Math.max(mostRows.current, textRows)
  const textRowCount = mostRows.current
  const textOnlyH = textRowCount * LANE_H + (textRowCount - 1) * TEXT_GAP
  const blurTop = (k: number) => textOnlyH + TEXT_GAP + k * (BLUR_ROW + BLUR_GAP)
  const textH = textOnlyH + (blurRows ? TEXT_GAP + blurRows * (BLUR_ROW + BLUR_GAP) : 0)
  const cueRow = project.sounds.length || clips.some((c) => c.edit.clickSound.on) ? CUE_ROW : 0
  const SOUND_H = project.music.length ? cueRow + MUSIC_H : Math.max(LANE_H, MUSIC_H)
  const clipAudio = project.audio ?? []
  const rowH: Record<RowId, number> = { layers: ovH, clips: MAIN_H, audio: clipAudio.length ? AUDIO_H : 0, zoom: zoomLaneH, speed: LANE_H, text: textH, sound: SOUND_H }
  const tops = rowTops(rowOrder, rowH)
  const ovTop = tops.layers
  const mainTop = tops.clips
  const mainBottom = mainTop + MAIN_H
  const zoomTop = tops.zoom
  const speedTop = tops.speed
  const textTop = tops.text
  const soundTop = tops.sound
  // The lanes keep their order when you add things (Zoom, Speed, Text, Sound); only a drag by the grip changes it.
  // The rows as they are now, for drags that started a few renders ago.
  const rows = useRef({ tracks, mainTop, ovTop, ovH })
  rows.current = { tracks, mainTop, ovTop, ovH }
  // The overlay track at a height on the timeline (above the top one makes a new one), or
  // 'main' for the clips row. Anywhere else goes to whichever of the two is nearer, so it works
  // with the rows in any order.
  const zoneAt = (y: number): number | 'main' => {
    const { tracks, mainTop, ovTop, ovH } = rows.current
    const inMain = y >= mainTop - LANE_GAP / 2 && y <= mainTop + MAIN_H + LANE_GAP / 2
    const inOv = y >= ovTop - LANE_GAP / 2 && y <= ovTop + ovH + LANE_GAP / 2
    if (inMain) return 'main'
    // With no layer rows yet, a clip only goes up into one when it's clearly lifted above the
    // clips row, not on a small wobble while moving it along.
    if (!tracks && y > mainTop - 28) return 'main'
    if (!inOv && Math.abs(y - (mainTop + MAIN_H / 2)) <= Math.abs(y - (ovTop + ovH / 2))) return 'main'
    if (!tracks) return 0
    if (y < ovTop) return tracks
    return clamp(tracks - 1 - Math.floor((y - ovTop) / OV_ROW), 0, tracks - 1)
  }
  // ---- Moving a row ----------------------------------------------------------------------
  // Press a row's name and drag it up or down: the row lifts and follows the pointer, the others
  // slide out of its way, and a line shows where it will go. Let go to put it there; Esc (or
  // switching away) puts it back. A right-click on a name offers the usual order again.
  const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  const rowTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(rowTimer.current), [])
  const shownTops = rowDrag ? rowTops(insertRow(rowOrder, rowDrag.id, rowDrag.to), rowH) : tops
  // Where the dragged row would land (the line), before it's drawn where the pointer has it.
  const landTop = rowDrag ? shownTops[rowDrag.id] : 0
  if (rowDrag) shownTops[rowDrag.id] = rowDrag.y
  // Whether a row (or its name) glides to where it's shown: the others always do while one is
  // dragged; the dragged one only as it settles into place.
  const rowMoves = (id: RowId) => !!rowDrag && (rowDrag.id !== id || rowDrag.settle) && !still()
  // The names shown in the gutter for a row: one each, except the overlay tracks (Clips 2, Clips 3 …, one
  // per track, the clips row being Clips 1) and stacked text rows (Text 1, Text 2 …).
  const rowLabels = (id: RowId): { key: string; text: string; dy: number; h: number }[] => {
    if (id === 'clips') return [{ key: 'c', text: tracks > 0 ? 'Clips 1' : ROW_NAMES.clips, dy: 0, h: rowH.clips }]
    if (id === 'layers') {
      if (!tracks) return [{ key: 'l', text: 'Clips 2', dy: 0, h: rowH.layers }]
      return Array.from({ length: tracks }, (_, k) => {
        const t = tracks - 1 - k // the top track is the highest number
        return { key: `l${t}`, text: `Clips ${t + 2}`, dy: k * OV_ROW + 3, h: OV_H }
      })
    }
    if (id === 'text')
      return [
        ...Array.from({ length: textRowCount }, (_, r) => ({ key: `t${r}`, text: textRowCount > 1 ? `Text ${r + 1}` : ROW_NAMES.text, dy: r * (LANE_H + TEXT_GAP), h: LANE_H })),
        ...(blurRows ? [{ key: 'blur', text: 'Blurs', dy: blurTop(0), h: Math.min(LANE_H, blurRows * (BLUR_ROW + BLUR_GAP)) }] : []),
      ]
    return [{ key: id, text: ROW_NAMES[id], dy: 0, h: rowH[id] }]
  }
  const rowStyle = (id: RowId): React.CSSProperties => ({
    order: rowOrder.indexOf(id),
    margin: 0,
    ...(rowDrag
      ? {
          transform: `translateY(${shownTops[id] - tops[id]}px)`,
          transition: rowMoves(id) ? `transform ${ROW_MS}ms ${ROW_EASE}` : 'none',
          zIndex: rowDrag.id === id ? 9 : undefined,
        }
      : {}),
  })
  const rowCls = (id: RowId) => (rowDrag?.id === id ? ' row-lifted' : '')
  const pressRowName = (id: RowId) => (e: React.PointerEvent) => {
    if (e.button !== 0 || rowDrag) return
    e.preventDefault()
    e.stopPropagation()
    try {
      ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
    } catch {
      // A synthetic press can't be captured; the window listeners still work.
    }
    blurField()
    setRowMenu(null)
    const order0 = rowOrder
    const h = rowH
    const from = order0.indexOf(id)
    const top0 = tops[id]
    const y0 = e.clientY
    const grab = y0 - ref.current!.getBoundingClientRect().top - top0
    const lowest = rowTops(insertRow(order0, id, order0.length - 1), h)[id]
    // The slot each place in the order would give it, to find the nearest one as it moves.
    const slots = order0.map((_, k) => rowTops(insertRow(order0, id, k), h)[id])
    let moved = false
    let to = from
    let lastY = y0
    // The page scrolls under the pinned video: near the top of what's in view (just under the
    // video) or near the bottom, it scrolls along, so a row can be taken anywhere. The timeline
    // is measured afresh each time, since it moves as the page scrolls.
    const scroller = rootRef.current?.closest('main') as HTMLElement | null
    const place = () => {
      const y = clamp(lastY - ref.current!.getBoundingClientRect().top - grab, RULER_H - 24, lowest + 24)
      to = slots.reduce((best, t, k) => (Math.abs(t - y) < Math.abs(slots[best] - y) ? k : best), from)
      setRowDrag({ id, y, to, settle: false })
    }
    let raf = 0
    const edge = () => {
      raf = requestAnimationFrame(edge)
      if (!moved || !scroller) return
      const m = scroller.getBoundingClientRect()
      const viewTop = m.top
      const zone = 48
      const step =
        lastY < viewTop + zone ? -Math.ceil((viewTop + zone - lastY) / 4) : lastY > m.bottom - zone ? Math.ceil((lastY - (m.bottom - zone)) / 4) : 0
      if (!step) return
      const before = scroller.scrollTop
      scroller.scrollTop = before + step
      if (scroller.scrollTop !== before) place()
    }
    raf = requestAnimationFrame(edge)
    const mv = (ev: PointerEvent) => {
      if (ev.buttons === 0) return finish(false)
      lastY = ev.clientY
      if (!moved && Math.abs(ev.clientY - y0) < 3) return
      moved = true
      place()
    }
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopImmediatePropagation()
      finish(true)
    }
    const away = () => finish(true)
    const up = () => finish(false)
    let done = false
    function finish(back: boolean) {
      if (done) return
      done = true
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', mv, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', away, true)
      window.removeEventListener('keydown', esc, true)
      window.removeEventListener('blur', away)
      if (!moved) return
      const k = back ? from : to
      const next = insertRow(order0, id, k)
      // It glides into its slot, then the order is kept (with nothing left to move).
      setRowDrag({ id, y: slots[k], to: k, settle: true })
      window.clearTimeout(rowTimer.current)
      rowTimer.current = window.setTimeout(
        () => {
          if (!sameOrder(next, order0)) keepOrder(next)
          setRowDrag(null)
        },
        still() ? 0 : ROW_MS,
      )
    }
    // Capture phase: the row's name stops pointer moves from reaching the timeline (they'd skim), which also kept them from the window.
    window.addEventListener('pointermove', mv, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', away, true)
    window.addEventListener('keydown', esc, true)
    window.addEventListener('blur', away)
  }

  // Above the top track (a new one) a block shows raised over the ruler, still inside the timeline.
  const trackTop =(t: number) => (t >= tracks ? ovTop - 16 : ovTop + (tracks - 1 - t) * OV_ROW)

  // ---- Clips -----------------------------------------------------------------------------
  // Press a tile to select it (purple outline and edge bars) and put the playhead there. Drag
  // it along to move it, or up onto an overlay track to put it on top of the video there.
  // Shift- or ⌘-click adds a tile to the selection (or takes it out). Pressing one of several
  // selected tiles keeps them all, so they can be dragged together; a click without a drag then
  // picks just that one (after a moment, so a double-click can still open the settings for all).
  const collapseTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(collapseTimer.current), [])
  const pressTile = (t: Tile, k: number) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    window.clearTimeout(collapseTimer.current)
    if (e.shiftKey || e.metaKey) {
      e.preventDefault()
      e.stopPropagation()
      setSelected(toggleItem(live.current.selected, { kind: 'clip', id: t.key }))
      p.onFocusClip(t.clip.id)
      return boxSelect(e)
    }
    // Picked with other things, the clips move on their own: what's on them goes along with its footage.
    const group = itemsOf(live.current.selected).flatMap((x) => (x.kind === 'clip' ? [x.id] : []))
    if (group.length > 1 && group.includes(t.key)) return pressGroup(t, group, e)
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
    const from = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const m = p.meta(t.clip)
    let moved = false
    let cancelled = false
    let last: Drag | null = null
    track(
      e,
      (x, y) => {
        if (!moved && Math.hypot(x - x0, y - y0) < 4) return
        if (!moved) liftGhost(from, x0, y0, { label: m.name, src: m.src, t: t.a + 0.05, count: 1, layer: false })
        moved = true
        moveGhost(x, y)
        const zone = zoneAt(y - rect.top)
        if (outside(x, y)) {
          // Off the timeline: everything shows where it was, ready to go back.
          last = { kind: 'tile', key: t.key, dx: 0, zone: 'main', to: k, out: true }
          setSnap(null)
        } else if (zone === 'main') {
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
        if (!moved) {
          if (tapTwice(`clip:${t.key}`)) setCard(`clip:${t.key}`)
          return
        }
        const d = last as Drag | null
        const back = cancelled || !d || !!d.out
        dropGhost(back)
        if (back || !d || d.kind !== 'tile') return
        if (d.zone === 'main') {
          if (d.to !== k) p.onMoveTile(t, d.to)
        } else p.onTileToLayer(t, d.start, d.track)
      },
      () => (cancelled = true),
    )
  }

  // Several selected tiles dragged along the clips row move together, in their order, to where
  // the pressed one lands among the others. (They stay in the clips row.)
  const pressGroup = (t: Tile, group: string[], e: React.PointerEvent) => {
    const x0 = e.clientX
    const y0 = e.clientY
    const all = tilesOf(live.current.clips, live.current.lay)
    const keys = all.filter((x) => group.includes(x.key)).map((x) => x.key)
    const others = all.filter((x) => !keys.includes(x.key))
    const from = all.findIndex((x) => x.key === keys[0])
    setSelected({ kind: 'clip', id: t.key, ids: keys })
    p.onFocusClip(t.clip.id)
    p.onSeek(clamp(timeAt(e.clientX), t.start, Math.max(t.start, t.end - 0.02)))
    const rect = ref.current!.getBoundingClientRect()
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const m = p.meta(t.clip)
    let moved = false
    let cancelled = false
    let last: Drag | null = null
    track(
      e,
      (x, y) => {
        if (!moved && Math.hypot(x - x0, y - y0) < 4) return
        if (!moved) liftGhost(box, x0, y0, { label: `${keys.length} clips`, src: m.src, t: t.a + 0.05, count: keys.length, layer: false })
        moved = true
        moveGhost(x, y)
        if (outside(x, y)) {
          last = { kind: 'tile', key: t.key, keys, dx: 0, zone: 'main', to: from, out: true }
          setDrag(last)
          return
        }
        const mid = frac((t.start + t.end) / 2) * rect.width + (x - x0)
        let to = 0
        others.forEach((o) => {
          if (mid > frac((o.start + o.end) / 2) * rect.width) to++
        })
        last = { kind: 'tile', key: t.key, keys, dx: x - x0, zone: 'main', to }
        setDrag(last)
      },
      () => {
        setDrag(null)
        setSnap(null)
        if (!moved) {
          if (tapTwice(`clip:${t.key}`)) setCard(`clip:${t.key}`)
          else collapseTimer.current = window.setTimeout(() => setSelected({ kind: 'clip', id: t.key }), 300)
          return
        }
        const d = last as Drag | null
        const back = cancelled || !d || !!d.out
        dropGhost(back)
        if (back || !d || d.kind !== 'tile' || d.zone !== 'main') return
        // Already together in that place: nothing moves.
        const together = keys.every((key) => all.findIndex((x) => x.key === key) - from === keys.indexOf(key))
        if (together && d.to === from) return
        p.onMoveTiles(keys, d.to)
      },
      () => (cancelled = true),
    )
  }

  // While a tile is being moved, the others close up and open a gap where it would land (or
  // just close up, when it's going onto an overlay track).
  const landing = new Map<string, number>()
  let insertAt: number | null = null
  // The tiles being moved: the one pressed, or all the selected ones dragged together.
  const movingKeys = drag?.kind === 'tile' ? (drag.zone === 'main' && drag.keys ? drag.keys : [drag.key]) : []
  if (drag && !drag.out) {
    const movers = tiles.filter((x) => movingKeys.includes(x.key))
    const moving = drag.kind === 'tile' ? tiles.find((x) => x.key === drag.key) : undefined
    const order = tiles.filter((x) => !movingKeys.includes(x.key))
    if (drag.zone === 'main' && movers.length && drag.kind === 'tile') order.splice(drag.to, 0, ...movers)
    let acc = 0
    order.forEach((x, n) => {
      if (drag.zone === 'main' && drag.kind === 'layer' && n === drag.to) insertAt = acc
      landing.set(x.key, acc)
      acc += x.end - x.start
    })
    if (drag.zone === 'main' && drag.kind === 'layer' && drag.to >= order.length) insertAt = acc
    if (drag.zone === 'main' && drag.kind === 'tile' && moving) insertAt = landing.get(movers[0]?.key ?? moving.key) ?? null
  }
  // The room either side of a clip: a gap between clips (wider at a cut), none at the very start
  // or end, so the first clip starts exactly at 0:00 under the playhead and the last one ends
  // exactly where the video does.
  const edgeGap = (k: number, side: 'l' | 'r') => {
    const n = side === 'l' ? k - 1 : k + 1
    if (n < 0 || n >= tiles.length) return 0
    return (tiles[n].clip.id === tiles[k].clip.id ? CUT_GAP : CLIP_GAP) / 2
  }
  const tileBox = (t: Tile, k: number) => {
    if (!drag) {
      // Wider gaps either side of a cut (the tile next door is more of the same clip).
      const l = edgeGap(k, 'l')
      const r = edgeGap(k, 'r')
      // A tiny clip gives up at most a quarter of itself to each gap, so it never overlaps its neighbours.
      const W = lw(t.start, t.end)
      const gl = `min(${l}px, calc(${W} * 0.25))`
      const gr = `min(${r}px, calc(${W} * 0.25))`
      // Whole pixels, so a narrow clip's 1px trim zones sit squarely on the pixel grid.
      return { left: `round(calc(${lp(t.start)} + ${gl}), 1px)`, width: `round(max(6px, calc(${W} - ${gl} - ${gr})), 1px)` }
    }
    const g = CLIP_GAP / 2
    // The dragged tiles themselves stay in the row as empty slots where they'd land (the copy
    // under the pointer is the one that moves).
    const at = landing.get(t.key) ?? t.start
    return { left: `calc(${lp(at)} + ${g}px)`, width: `max(6px, calc(${lw(at, at + t.end - t.start)} - ${2 * g}px))` }
  }

  // The playhead never sits in the gap between two clips, like iMovie: near a join it jumps from
  // the end of one clip straight to the start of the next. joinAt gives the join whose gap a time
  // falls in on screen: the last few px of the clip before it (ga, drawn in the gap) and the first
  // few of the clip after it (gb).
  const joinAt = (T: number) => {
    if (drag) return null
    const spp = vlen / Math.max(w, 1)
    for (let k = 0; k < tiles.length - 1; k++) {
      const a = tiles[k]
      const b = tiles[k + 1]
      const ga = Math.min(edgeGap(k, 'r'), ((a.end - a.start) / spp) * 0.25) * spp
      const gb = Math.min(edgeGap(k + 1, 'l'), ((b.end - b.start) / spp) * 0.25) * spp
      if (T >= a.end - ga && T < b.start + gb) return { k, cut: b.start, ga, gb }
      if (T < a.end - ga) return null
    }
    return null
  }
  // Where a time is drawn: a time in a gap is held at the edge of the clip it belongs to.
  const phTime = (T: number) => {
    const j = joinAt(T)
    if (!j) return T
    return T < j.cut ? j.cut - j.ga : j.cut + j.gb
  }
  // The playhead and the hover line are moved, not placed (a transform, on layers of their own in App.css): with `left`,
  // the browser drew the clips under them again for every pixel they moved. To whole screen pixels, as `left` was.
  const moved = (T: number) => {
    const dpr = window.devicePixelRatio || 1
    return `translateX(${Math.round(frac(T) * w * dpr) / dpr}px)`
  }
  const headAt = (T: number) => moved(phTime(T))
  // The time under the pointer: in a gap, the end of the clip before it or the start of the one after.
  // The first half of the gap holds the previous clip's last frame, the second half is the next clip's first.
  const onClips = (x: number) => {
    const j = joinAt(x)
    return j ? gapSnap(x, j.cut, GAP_FRAME, tiles[j.k].start) : x
  }
  const playTimeAt = (clientX: number) => onClips(timeAt(clientX))
  // Just outside a clip's edge, in the gap, still grabs that edge (7px out, on top of the 12px
  // inside it), so edges are easy to catch.
  const edgeNear = (clientX: number): { t: Tile; side: 'l' | 'r' } | null => {
    if (drag) return null
    let best: { t: Tile; side: 'l' | 'r'; d: number } | null = null
    for (const t of tiles) {
      const el = ref.current?.querySelector<HTMLElement>(`.ptl-clip[data-key="${CSS.escape(t.key)}"]`)
      const r = el?.getBoundingClientRect()
      if (!r || r.width < 8) continue
      const dl = r.left - clientX
      const dr = clientX - r.right
      if (dl >= 0 && dl <= 7 && (!best || dl < best.d)) best = { t, side: 'l', d: dl }
      if (dr >= 0 && dr <= 7 && (!best || dr < best.d)) best = { t, side: 'r', d: dr }
    }
    return best && { t: best.t, side: best.side }
  }

  // For a moment after letting go, the clips slide into place instead of jumping.
  const [settling, setSettling] = useState(false)
  const settleTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(settleTimer.current), [])
  // Trimming: the edge follows the pointer, with the new length and the change shown by it. From the end, the clips
  // after it slide along; from the start, everything else holds still until you let go (see `slide` above).
  // With snapping on (Option skips it) the edge snaps to the playhead and markers within 8px,
  // with the snap line shown. Esc puts it back as it was. Pressing an edge selects the clip.
  const glideRaf = useRef(0)
  const glideTimer = useRef<number | undefined>(undefined)
  useEffect(() => () => {
    cancelAnimationFrame(glideRaf.current)
    window.clearTimeout(glideTimer.current)
  }, [])
  const glideBack = (key: string, from: number) => {
    cancelAnimationFrame(glideRaf.current)
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return setSettle(null)
    const t0 = performance.now()
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / 240)
      setSettle(k >= 1 ? null : { key, by: from * Math.pow(1 - k, 3) })
      if (k < 1) glideRaf.current = requestAnimationFrame(step)
    }
    setSettle({ key, by: from })
    glideRaf.current = requestAnimationFrame(step)
    // If frames don't come (a hidden tab), it still ends at the start.
    window.clearTimeout(glideTimer.current)
    glideTimer.current = window.setTimeout(() => {
      cancelAnimationFrame(glideRaf.current)
      setSettle(null)
    }, 320)
  }
  const trimTile = (t: Tile, which: 'l' | 'r') => (e: React.PointerEvent) => {
    cancelAnimationFrame(glideRaf.current)
    window.clearTimeout(glideTimer.current)
    setSettle(null)
    if (!selKeys.includes(t.key)) setSelected({ kind: 'clip', id: t.key })
    p.onTrimTile(t, which, 'start', 0)
    setFrozen(len)
    const edge0 = which === 'l' ? t.start : t.end
    const len0 = t.end - t.start
    const widest0 = widest.current
    const snapOn = prefOn('snapping')
    const targets = [snapAt.current ?? live.current.time, ...p.markers.map((m) => m.t)]
    const thr = (8 / Math.max(w, 1)) * vlen
    let cancelled = false
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      cancelled = true
      stop()
    }
    window.addEventListener('keydown', esc, true)
    const stop = startDrag(
      e,
      (dt0, ev) => {
        let dt = dt0
        let hit: number | null = null
        if (snapOn && !ev?.altKey) {
          for (const x of targets) if ((which === 'r' || x > edge0 + 1e-6) && Math.abs(edge0 + dt0 - x) < thr && (hit === null || Math.abs(edge0 + dt0 - x) < Math.abs(edge0 + dt0 - hit))) hit = x
          if (hit !== null) dt = hit - edge0
        }
        const r = p.onTrimTile(t, which, 'move', dt)
        // On a start trim the clip still starts at edge0, drawn where the pointer (and the target it's on) is.
        setSnap(hit !== null ? { t: which === 'l' ? edge0 : hit, hit: true } : null)
        setTrim(r === null ? null : { key: t.key, which, r, len0, a0: t.a })
      },
      () => {
        window.removeEventListener('keydown', esc, true)
        const shift = cancelled ? 0 : shiftRef.current
        if (cancelled) widest.current = widest0 // stretched and put back: the scale goes back too
        setTrim(null)
        setSnap(null)
        setFrozen(null)
        window.clearTimeout(settleTimer.current)
        if (shift) glideBack(t.key, shift)
        else {
          setSettling(true)
          settleTimer.current = window.setTimeout(() => setSettling(false), 260)
        }
        p.onTrimTile(t, which, cancelled ? 'cancel' : 'end', 0)
      },
    )
  }
  // How much of a tile is greyed out while its edge is dragged in (0 to 1 from its left edge).
  const trimCut = (t: Tile) => {
    if (!trim || trim.key !== t.key) return null
    const inward = trim.which === 'l' ? trim.r > t.a + 1e-6 : trim.r < t.b - 1e-6
    if (!inward) return null
    const f = clamp((P(t.index, trim.r) - t.start) / Math.max(t.end - t.start, 1e-6), 0, 1)
    return { which: trim.which, f }
  }

  // ---- Zooms -------------------------------------------------------------------------------
  // A change that would run a zoom into its neighbour is left out: never two zooms on top of each other.
  const patchZoom = (clipId: string, id: string, patch: Partial<Zoom>) =>
    p.setClipEdit(clipId, (e) => {
      const old = e.zooms.find((z) => z.id === id)
      if (!old) return e
      const next = { ...old, ...patch }
      if (!zoomFits(e.zooms, next, defaults) && zoomFits(e.zooms, old, defaults)) return e
      return { ...e, zooms: e.zooms.map((z) => (z.id === id ? next : z)) }
    })
  // A zoom can run on past the end of its clip into the clips after it (see zoomsOn). These
  // are P and R for clip i's zooms, going on past its end at one second a second.
  const runsOn = (i: number) => {
    const a = clips[i]
    const b = clips[i + 1]
    return !(b && b.media === a.media && Math.abs(b.edit.trim.start - a.edit.trim.end) <= 1e-6)
  }
  const PX = (i: number, r: number) => {
    const end = clips[i].edit.trim.end
    return r > end && runsOn(i) ? P(i, end) + (r - end) : P(i, r)
  }
  const RX = (i: number, T: number) => {
    const end = clips[i].edit.trim.end
    const Te = P(i, end)
    return T > Te && runsOn(i) ? end + (T - Te) : R(i, T)
  }
  // How far on a zoom of clip i may run: to the first zoom of a later clip, or the end of the video.
  const zoomRunLimit = (i: number) => {
    let T = total
    for (let k = i + 1; k < clips.length; k++) for (const x of clips[k].edit.zooms) {
      const sp = zoomSpan(x, defaults)
      if (sp.end > clips[k].edit.trim.start) T = Math.min(T, P(k, Math.max(sp.start, clips[k].edit.trim.start)))
    }
    return RX(i, T)
  }
  const zoomPos = (i: number, z: Zoom) => {
    const e = clips[i].edit
    const s = zoomSpan(z, defaults)
    const a = Math.max(s.start, e.trim.start)
    const b = Math.min(s.end, e.trim.end)
    if (b <= a) return null
    const pa = P(i, a)
    // Past its clip's end it carries on, unless the next clip has its own copy (a split clip).
    const nx = clips[i + 1]
    const copied = nx?.edit.zooms.some((x) => {
      if (x.id !== z.id) return false
      const sp = zoomSpan(x, defaults)
      return sp.end > nx.edit.trim.start + 1e-6 && sp.start < nx.edit.trim.end - 1e-6
    })
    const pb = s.end > e.trim.end && runsOn(i) && !copied ? Math.min(total, PX(i, s.end)) : P(i, b)
    return pb - pa > 1e-4 ? { pa, pb } : null
  }
  // Press a zoom to select it (the playhead goes where you pressed), drag it to move it,
  // press twice quickly to open it on a closer timeline.
  const pressZoom = (i: number, z: Zoom) => (e: React.PointerEvent) => {
    const c = clips[i]
    if ((e.shiftKey || e.metaKey) && pressPicked({ kind: 'zoom', id: z.id, clip: c.id }, 0, e)) return
    const x0 = e.clientX
    const down = { clientX: e.clientX, altKey: e.altKey }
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
        // It stops against the zooms either side of it.
        const rz = resolveZoom(z, defaults)
        const room = zoomRoom(clips[i].edit.zooms, z, defaults)
        const lo = room.lo + rz.easeIn
        const hi = room.hi - rz.hold - rz.easeOut
        const nt = round3(lo <= hi ? clamp(R(i, p0 + ((x - x0) / rect.width) * vlen), lo, hi) : t0)
        // Its pans move with it.
        patchZoom(c.id, z.id, { t: nt, ...(pans0 ? { pans: pans0.map((q) => ({ ...q, t: round3(q.t + nt - t0) })) } : {}) })
        p.onSeekClip(i, nt, true)
      },
      () => {
        if (moved) return
        const now = Date.now()
        const prev = lastTap.current
        setSelected({ kind: 'zoom', id: z.id, clip: c.id })
        // Editing happens in place (a selected zoom shows its parts to drag): a second press
        // doesn't rescale the timeline or grow the row any more.
        if (prev && prev.id === z.id && now - prev.at < 400) {
          lastTap.current = null
        } else {
          lastTap.current = { id: z.id, at: now }
          const pos = zoomPos(i, z)
          if (pos) seekInBlock(down, pos.pa, pos.pb)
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
    const pe = PX(i, holdEnd0 + r.easeOut)
    const room = zoomRoom(c.edit.zooms, z, defaults)
    // Its end can go on into the clips after it, up to their first zoom.
    const most = Math.min(room.hi, zoomRunLimit(i))
    startDrag(e, (dt) => {
      if (which === 'l') {
        const start = clamp(R(i, ps + dt), Math.max(0, Math.min(room.lo, t0 - r.easeIn)), Math.max(0, holdEnd0 - MIN_HOLD - r.easeIn))
        const t = start + r.easeIn
        patchZoom(c.id, z.id, { t: round(t), hold: round(holdEnd0 - t) })
        p.onSeekClip(i, start, true)
      } else {
        const end = clamp(RX(i, pe + dt), t0 + MIN_HOLD + r.easeOut, Math.max(holdEnd0 + r.easeOut, most))
        patchZoom(c.id, z.id, { hold: round(end - r.easeOut - t0) })
        p.onSeek(Math.min(total, PX(i, end)))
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
    const at0 = [PX(i, start0), PX(i, t0), PX(i, holdEnd0), PX(i, end0)][which]
    startDrag(e, (dt) => {
      const x = RX(i, at0 + dt)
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
    if (mode === 'move' && (e.shiftKey || e.metaKey) && pressPicked({ kind: 'speed', id: s.id, clip: c.id }, 0, e)) return
    setSelected({ kind: 'speed', id: s.id, clip: c.id })
    const pos = speedPos(i, s)
    if (!pos) return
    const orig = { start: s.start, end: s.end }
    const span = orig.end - orig.start
    const dur = p.meta(c).duration
    const without = { ...c.edit, speeds: c.edit.speeds.filter((x) => x.id !== s.id) }
    const reaching = { ...c.edit, speeds: [...c.edit.speeds.filter((x) => x.id !== s.id && x.start < orig.start), { ...s, end: dur }] }
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    if (mode === 'move') seekInBlock(e, pos.pa, pos.pb)
    // Nothing reflows while dragging: the block's outline follows the pointer with the new length
    // in a readout, and the clips take their new timing once, on release (one undo step).
    let pending: { start: number; end: number } | null = null
    startDrag(
      e,
      (dt) => {
        let start = orig.start
        let end = orig.end
        let ga = pos.pa
        let gb = pos.pb
        if (mode === 'move') {
          start = clamp(R(i, pos.pa + dt, without) - (Math.max(orig.start, c.edit.trim.start) - orig.start), 0, dur - span)
          end = start + span
          ga = pos.pa + dt
          gb = pos.pb + dt
        } else if (mode === 'l') {
          ga = snapTo(pos.pa + dt)
          start = clamp(R(i, ga, without), 0, orig.end - MIN_LEN)
        } else {
          gb = snapTo(pos.pb + dt)
          end = clamp(R(i, gb, reaching), orig.start + MIN_LEN, dur)
        }
        pending = { start: round3(start), end: round3(end) }
        const was = (orig.end - orig.start) / s.rate
        const now = (pending.end - pending.start) / s.rate
        setSpeedGhost({ key: `${c.id}:${s.id}`, pa: Math.min(ga, gb - 0.01), pb: gb, label: `${s.rate}× · ${was.toFixed(1)}s → ${now.toFixed(1)}s` })
        p.onSeekClip(i, mode === 'r' ? end : start, true)
      },
      () => {
        setSnap(null)
        setSpeedGhost(null)
        if (pending && (pending.start !== orig.start || pending.end !== orig.end)) patchSpeed(c.id, s.id, pending)
      },
    )
  }

  // ---- Several things at once ----------------------------------------------------------------
  // A right-click on a block that isn't picked picks it; on one of several, they all stay picked.
  const pressRight = (item: Sel, e: React.PointerEvent) => {
    e.stopPropagation() // the row behind would clear what's picked
    if (!isPicked(live.current.selected, item.kind, item.id)) setSelected(item)
  }
  // Shift- or ⌘-click on a block picks it with the others, or takes it out. Pressing one of several
  // picked blocks and dragging moves them all together, keeping their timing to each other (clips,
  // zooms and speed sections stay with the footage); without a drag, it picks just that one.
  // Returns whether it took the press.
  const pressPicked = (item: Sel, start: number, e: React.PointerEvent) => {
    const sel = live.current.selected
    if (e.shiftKey || e.metaKey) {
      e.preventDefault()
      e.stopPropagation()
      blurField()
      setSelected(toggleItem(sel, item))
      return true
    }
    if (!isGroup(sel) || !isPicked(sel, item.kind, item.id, item.clip)) return false
    const doc = { edit: project, layers: p.layers, markers: p.markers }
    const put = (x: GroupDoc) => {
      setProject(() => x.edit)
      p.setLayers(() => x.layers)
      p.setMarkers(() => x.markers)
    }
    const x0 = e.clientX
    const rect = ref.current!.getBoundingClientRect()
    let moved = false
    let cancelled = false
    p.onSeek(start)
    track(
      e,
      (x) => {
        if (!moved && Math.abs(x - x0) < 4) return
        moved = true
        const to = moveGroup(doc, sel, ((x - x0) / rect.width) * vlen, len)
        put(to)
        p.onSeek(clamp(start + to.d, 0, len))
      },
      () => {
        if (!moved) return setSelected(item)
        if (cancelled) return
        const ids = new Set(itemsOf(sel).filter((x) => x.kind === 'layer').map((x) => x.id))
        if (ids.size) p.setLayers((ls) => ownTracks(ls, ids))
      },
      () => {
        cancelled = true
        if (moved) put(doc)
        p.onSeek(start)
      },
    )
    return true
  }

  // ---- Text and sounds -------------------------------------------------------------------
  const patchText = (id: string, patch: Partial<TextOverlay>) =>
    setProject((x) => ({ ...x, overlays: x.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)) }))
  const dragText = (o: TextOverlay, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button !== 0) return pressRight({ kind: 'text', id: o.id }, e)
    if (mode === 'move' && pressPicked({ kind: 'text', id: o.id }, o.start, e)) return
    setSelected({ kind: 'text', id: o.id })
    const orig = { start: o.start, end: o.end }
    const span = orig.end - orig.start
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    if (mode === 'move') seekInBlock(e, o.start, Math.min(o.end, len))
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
        patchText(o.id, { start: onEdge(start), end: onEdge(end) })
        p.onSeek(mode === 'r' ? Math.max(start, end - 0.02) : start)
      },
      () => setSnap(null),
    )
  }
  // Blur and spotlight boxes sit in the Text lane and move like text.
  const dragMask = (m: MaskBox, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button !== 0) return pressRight({ kind: 'mask', id: m.id }, e)
    if (mode === 'move' && pressPicked({ kind: 'mask', id: m.id }, m.start, e)) return
    setSelected({ kind: 'mask', id: m.id })
    const span = m.end - m.start
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    if (mode === 'move') seekInBlock(e, m.start, Math.min(m.end, len))
    startDrag(
      e,
      (dt) => {
        let start = m.start
        let end = m.end
        if (mode === 'move') {
          start = clamp(m.start + dt, 0, Math.max(0, len - span))
          end = start + span
        } else if (mode === 'l') start = clamp(snapTo(m.start + dt), 0, m.end - MIN_LEN)
        else end = clamp(snapTo(m.end + dt), m.start + MIN_LEN, Math.max(len, m.end))
        // Moved along: its keys go with it. Stretched: they stay with the footage.
        const moved = mode === 'move' ? shiftMask(m, onEdge(start) - m.start) : m
        setProject((x) => ({ ...x, boxes: (x.boxes ?? []).map((b) => (b.id === m.id ? { ...moved, start: onEdge(start), end: onEdge(end) } : b)) }))
        p.onSeek(mode === 'r' ? Math.max(start, end - 0.02) : start)
      },
      () => setSnap(null),
    )
  }
  const dragSound = (c: SoundCue) => (e: React.PointerEvent) => {
    e.stopPropagation()
    if (e.button !== 0) return pressRight({ kind: 'sound', id: c.id }, e)
    if (pressPicked({ kind: 'sound', id: c.id }, c.t, e)) return
    setSelected({ kind: 'sound', id: c.id })
    const orig = c.t
    const snapTo = snapper()
    // A sound is a moment: the playhead goes to where it starts.
    p.onSeek(c.t)
    startDrag(
      e,
      (dt) => {
        const t = onEdge(clamp(snapTo(orig + dt), 0, Math.max(0, len - 0.05)))
        setProject((x) => ({ ...x, sounds: x.sounds.map((s) => (s.id === c.id ? { ...s, t } : s)) }))
        p.onSeek(t)
      },
      () => setSnap(null),
    )
  }

  // Detached clip audio: drag a block to move it, its left edge to start later in its sound (like
  // trimming a clip: what it plays stays on the same moments), its right edge to stop sooner or
  // later, as far as its recording goes.
  const patchAudio = (id: string, patch: Partial<ClipAudio>) => setProject((x) => ({ ...x, audio: (x.audio ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) }))
  const dragAudio = (a: ClipAudio, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    if (mode === 'move' && pressPicked({ kind: 'audio', id: a.id }, a.start, e)) return
    setSelected({ kind: 'audio', id: a.id })
    const dur = p.layerMedia(a.media)?.duration ?? a.offset + (a.end - a.start) * a.rate
    const span = a.end - a.start
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    const snapMove = mode === 'move' ? moveSnapper([0, ...tilesOf(clips, lay).flatMap((t) => [t.start, t.end]), ...(project.audio ?? []).filter((x) => x.id !== a.id).flatMap((x) => [x.start, x.end])]) : null
    if (mode === 'move') seekInBlock(e, a.start, Math.min(a.end, len))
    startDrag(
      e,
      (dt) => {
        if (mode === 'move') {
          const start = round3(clamp(snapMove!(clamp(a.start + dt, 0, Math.max(0, len - span)), span), 0, Math.max(0, len - span)))
          patchAudio(a.id, { start, end: round3(start + span) })
          p.onSeek(start)
        } else if (mode === 'l') {
          // No earlier than the start of its recording.
          const start = round3(clamp(snapTo(a.start + dt), Math.max(0, a.start - a.offset / a.rate), a.end - MIN_LEN))
          patchAudio(a.id, { start, offset: round3(Math.max(0, a.offset + (start - a.start) * a.rate)) })
          p.onSeek(start)
        } else {
          const end = round3(clamp(snapTo(a.end + dt), a.start + MIN_LEN, Math.min(len, a.start + (dur - a.offset) / a.rate)))
          patchAudio(a.id, { end })
          p.onSeek(Math.max(a.start, end - 0.02))
        }
      },
      () => setSnap(null),
    )
  }

  // Music tracks: drag one to move it, its left edge to start it later (the track's own
  // timing stays put, like trimming), its right edge to stop it sooner or later.
  const patchMusic = (id: string, patch: Partial<MusicItem>) => setProject((x) => ({ ...x, music: x.music.map((m) => (m.id === id ? { ...m, ...patch } : m)) }))
  const dragMusic = (m: MusicItem, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    if (mode === 'move' && pressPicked({ kind: 'music', id: m.id }, m.start, e)) return
    setSelected({ kind: 'music', id: m.id })
    const orig = { start: m.start, end: musicEnd(m, len), offset: m.offset }
    const span = orig.end - orig.start
    const snapTo = mode === 'move' ? (t: number) => t : snapper()
    if (mode === 'move') seekInBlock(e, orig.start, orig.end)
    startDrag(
      e,
      (dt) => {
        if (mode === 'move') {
          const start = round(clamp(orig.start + dt, 0, Math.max(0, len - Math.min(span, 0.5))))
          patchMusic(m.id, { start, ...(m.end !== undefined ? { end: round(Math.min(len, start + span)) } : {}) })
          p.onSeek(start)
        } else if (mode === 'l') {
          const start = onEdge(clamp(snapTo(orig.start + dt), Math.max(0, orig.start - orig.offset), orig.end - MIN_LEN))
          patchMusic(m.id, { start, offset: Math.max(0, round(orig.offset + start - orig.start)) })
          p.onSeek(start)
        } else {
          const end = onEdge(clamp(snapTo(orig.end + dt), orig.start + MIN_LEN, len))
          patchMusic(m.id, { end: end >= len - 0.01 ? undefined : end })
          p.onSeek(Math.max(orig.start, end - 0.02))
        }
      },
      () => setSnap(null),
    )
  }

  // The dots at the top of a music bar set how long it fades in and out: drag one along the bar.
  const [fading, setFading] = useState<{ id: string; which: 'in' | 'out' } | null>(null)
  const dragFade = (kind: 'music' | 'audio', m: { id: string; fadeIn: number; fadeOut: number }, span: number, which: 'in' | 'out') => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    setSelected({ kind, id: m.id })
    const key = which === 'in' ? 'fadeIn' : 'fadeOut'
    const v0 = Math.min(m[key], span)
    const most = Math.max(0, span - Math.min(span, which === 'in' ? m.fadeOut : m.fadeIn))
    setFading({ id: m.id, which })
    startDrag(
      e,
      (dt) => {
        const v = Math.round(clamp(v0 + (which === 'in' ? dt : -dt), 0, most) * 20) / 20
        if (kind === 'music') patchMusic(m.id, { [key]: v })
        else patchAudio(m.id, { [key]: v || undefined })
      },
      () => setFading(null),
    )
  }
  // A sound block's fades: the shaded corners, and the dots once there's room to tell them apart.
  const fadeMarks = (kind: 'music' | 'audio', m: { id: string; fadeIn: number; fadeOut: number }, span: number) => {
    const px = (span / vlen) * w
    const fi = clamp(m.fadeIn / span, 0, 1) * px
    const fo = clamp(m.fadeOut / span, 0, 1) * px
    return (
      <>
        {(fi > 1 || fo > 1) && (
          <svg className="fade-shape" width={px} height="100%" viewBox={`0 0 ${px} 36`} preserveAspectRatio="none" aria-hidden>
            <path d={`M0 0H${fi}L0 36ZM${px} 0H${px - fo}L${px} 36Z`} />
          </svg>
        )}
        {px >= 72 &&
          (['in', 'out'] as const).map((k) => (
            <span
              key={k}
              className={`fade-dot ${k}`}
              style={{ [k === 'in' ? 'left' : 'right']: clamp(k === 'in' ? fi : fo, 20, px - 20) - 12 }}
              title={`Fade ${k} ${(k === 'in' ? m.fadeIn : m.fadeOut).toFixed(1)}s. Drag to change it`}
              onPointerDown={dragFade(kind, m, span, k)}
            >
              {fading?.id === m.id && fading.which === k && <span className="vol-readout">{(k === 'in' ? m.fadeIn : m.fadeOut).toFixed(1)}s</span>}
            </span>
          ))}
      </>
    )
  }

  // ---- Markers -------------------------------------------------------------------------------
  // Press a marker to go there; drag it to move it (the playhead follows).
  const pressMarker = (m: Marker) => (e: React.PointerEvent) => {
    if (e.button !== 0) return
    if (pressPicked({ kind: 'marker', id: m.id }, m.t, e)) return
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
    window.clearTimeout(collapseTimer.current)
    // Shift- or ⌘-click picks several layers; dragging one of them moves them all in time.
    if (mode === 'move' && pressPicked({ kind: 'layer', id: l.id }, l.start, e)) return
    const group = selIds(live.current.selected, 'layer')
    if (mode === 'move' && group.length > 1 && group.includes(l.id)) return dragLayers(l, group, e)
    if (mode === 'move' || !group.includes(l.id)) setSelected({ kind: 'layer', id: l.id })
    const orig = { start: l.start, end: l.end, offset: l.offset, track: l.track ?? 0 }
    const span = orig.end - orig.start
    if (mode === 'move') p.onSeek(clamp(timeAt(e.clientX), l.start, Math.max(l.start, l.end - 0.02)))
    const end0 = Math.max(p.total, 0.01)
    // It snaps to the cuts between the clips, then the edges of the other layers on its track.
    const cuts = [0, end0, ...tiles.flatMap((x) => [x.start, x.end])]
    const others = p.layers.filter((x) => x.id !== l.id && (x.track ?? 0) === orig.track).flatMap((x) => [x.start, x.end])
    // A still picture at the end of the clips row can be held longer to make room (see below).
    const tail = tiles[tiles.length - 1]
    const lastMeta = tail ? p.meta(tail.clip) : undefined
    const lastEnd = tail ? tail.clip.edit.trim.end : 0
    const plain = tail && !tail.clip.edit.speeds.length && !tail.clip.edit.cuts.some((c) => c.end > lastEnd - 1e-6)
    const stillRoom = mode === 'r' && lastMeta?.image && plain ? Math.max(0, lastMeta.duration - lastEnd) : 0
    let told = false
    if (mode !== 'move') {
      const lo = mode === 'l' ? Math.max(0, orig.start - orig.offset / l.rate) : orig.start + MIN_LEN
      const hi = mode === 'l' ? orig.end - MIN_LEN : Math.min(end0 + stillRoom, orig.start + maxLen(l))
      const snapEdge = cutSnapper(cuts, others, [0], (c) => c.t >= lo - 1e-6 && c.t <= hi + 1e-6)
      // On a cut it is exactly on it, not a hundredth to the side: that could show a frame of the clip below.
      const edgeAt = (t: number, skip?: boolean) => {
        const s = snapEdge(clamp(t, lo, hi), skip)
        return s.on ? s.t : round(s.t)
      }
      startDrag(
        e,
        (dt, ev) => {
          if (mode === 'l') {
            const start = edgeAt(orig.start + dt, ev?.altKey)
            const offset = Math.max(0, Math.round((orig.offset + (start - orig.start) * l.rate) * 1000) / 1000)
            patchLayer(l.id, { start, offset })
            p.onSeek(start)
          } else {
            // A layer can't run past the end of the video (the end of the clips row). When the
            // last clip is a still picture, pulling past the end holds the picture longer, so the
            // video grows with the layer (up to the still's own length).
            const room = stillRoom
            const end = edgeAt(orig.end + dt, ev?.altKey)
            patchLayer(l.id, { end })
            if (tail && room > 0) {
              const grow = round(Math.max(0, end - end0))
              p.setClipEdit(tail.clip.id, (ed) => (Math.abs(ed.trim.end - (lastEnd + grow)) < 1e-6 ? ed : { ...ed, trim: { ...ed.trim, end: lastEnd + grow } }))
            }
            if (!told && orig.end + dt > end0 + room + 0.05 && orig.start + maxLen(l) > end0 + room + 0.05) {
              told = true
              p.onNotice?.(`The video ends at ${fmt(end0 + room)}, at the end of the clips row, so this layer stops there. Make the clips longer to show more of it.`)
            }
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
    // brought back). Its start or its end snaps (see cutSnapper).
    const latest = Math.max(0, end0 - MIN_LEN)
    const snapMove = cutSnapper(cuts, others, [0, span], (c) => c.t - c.edge >= -1e-6 && c.t - c.edge <= latest + 1e-6)
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const info = p.layerMedia(l.media)
    let moved = false
    let cancelled = false
    let last: Drag | null = null
    track(
      e,
      (x, y, ev) => {
        if (!moved && Math.hypot(x - x0, y - y0) < 4) return
        if (!moved) liftGhost(box, x0, y0, { label: info?.name ?? l.media, src: info?.src, t: l.offset + 0.05, count: 1, layer: true })
        moved = true
        moveGhost(x, y)
        const zone = zoneAt(y - rect.top)
        const dt = ((x - x0) / rect.width) * vlen
        if (outside(x, y)) {
          // Off the timeline: it shows back where it was.
          last = { kind: 'layer', id: l.id, zone: 'track', track: orig.track, start: orig.start, out: true }
          patchLayer(l.id, { start: orig.start, end: orig.end })
          setSnap(null)
        } else if (zone === 'main') {
          const at = timeAt(x)
          const ts = tilesOf(live.current.clips, live.current.lay)
          let to = 0
          ts.forEach((o) => {
            if (at > (o.start + o.end) / 2) to++
          })
          last = { kind: 'layer', id: l.id, zone: 'main', to }
          setSnap(null)
        } else {
          const s = snapMove(clamp(orig.start + dt, 0, latest), ev.altKey)
          const start = Math.max(0, s.on ? s.t : round(s.t))
          last = { kind: 'layer', id: l.id, zone: 'track', track: zone, start }
          patchLayer(l.id, { start, end: s.on?.edge ? s.on.t : Math.min(s.on ? start + span : round(start + span), end0) })
          p.onSeek(start)
        }
        setDrag(last)
      },
      () => {
        setDrag(null)
        setSnap(null)
        if (!moved) {
          if (tapTwice(`layer:${l.id}`)) setCard(`layer:${l.id}`)
          return
        }
        const d = last as Drag | null
        const back = cancelled || !d || !!d.out
        dropGhost(back)
        if (back) {
          patchLayer(l.id, { start: orig.start, end: orig.end })
          return
        }
        if (!d || d.kind !== 'layer') return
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
      () => (cancelled = true),
    )
  }
  // Several selected layers dragged along: all move by the same time, each on its own track,
  // none earlier than the start (one undo step). A click without a drag picks just that one.
  const dragLayers = (l: Layer, ids: string[], e: React.PointerEvent) => {
    setSelected({ kind: 'layer', id: l.id, ids })
    const orig = new Map(p.layers.filter((x) => ids.includes(x.id)).map((x) => [x.id, { start: x.start, end: x.end }]))
    const earliest = Math.min(...[...orig.values()].map((o) => o.start))
    const end0 = Math.max(p.total, 0.01)
    const rect = ref.current!.getBoundingClientRect()
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const info = p.layerMedia(l.media)
    const x0 = e.clientX
    const y0 = e.clientY
    const restore = () => p.setLayers((ls) => ls.map((x) => (orig.has(x.id) ? { ...x, ...orig.get(x.id)! } : x)))
    let moved = false
    let cancelled = false
    let out = false
    track(
      e,
      (x, y) => {
        if (!moved && Math.hypot(x - x0, y - y0) < 4) return
        if (!moved) liftGhost(box, x0, y0, { label: `${ids.length} layers`, src: info?.src, t: l.offset + 0.05, count: ids.length, layer: true })
        moved = true
        moveGhost(x, y)
        out = outside(x, y)
        if (out) return restore()
        const d = Math.max(-earliest, ((x - x0) / rect.width) * vlen)
        p.setLayers((ls) =>
          ls.map((x) => {
            const o = orig.get(x.id)
            if (!o) return x
            const start = round(Math.min(o.start + d, end0 - MIN_LEN))
            return { ...x, start, end: round(Math.min(start + (o.end - o.start), end0)) }
          }),
        )
      },
      () => {
        if (moved) {
          const back = cancelled || out
          dropGhost(back)
          if (back) restore()
          return
        }
        if (tapTwice(`layer:${l.id}`)) {
          setSelected({ kind: 'layer', id: l.id })
          setCard(`layer:${l.id}`)
        } else collapseTimer.current = window.setTimeout(() => setSelected({ kind: 'layer', id: l.id }), 300)
      },
      () => (cancelled = true),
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
  }

  // ---- Keys -------------------------------------------------------------------------------
  // Control = / Control − (Final Cut): the selected clips', detached audio's or layers' sound 1 dB
  // louder or quieter.
  const nudgeVolume = (db: number) => {
    const k = Math.pow(10, db / 20)
    const step = (v: number, max = 1) => Math.round(clamp(v > 0 ? v * k : db > 0 ? 0.05 : 0, 0, max) * 1000) / 1000
    if (grouped) {
      const up = <T extends { id: string; volume: number }>(kind: Sel['kind'], max: number) => (x: T): T => (has(kind, x.id) ? { ...x, volume: step(x.volume, max) } : x)
      setProject((x) => ({ ...x, music: x.music.map(up('music', 1.5)), sounds: x.sounds.map(up('sound', 2)), ...(x.audio ? { audio: x.audio.map(up('audio', 1)) } : {}) }))
      p.setLayers((ls) => ls.map((l) => (has('layer', l.id) ? { ...l, sound: { ...l.sound, volume: step(l.sound.volume) } } : l)))
      return
    }
    if (selected?.kind === 'audio') {
      const a = (project.audio ?? []).find((x) => x.id === selected.id)
      if (a) patchAudio(a.id, { volume: step(a.volume) })
      return
    }
    if (selLayerIds.length) {
      p.setLayers((ls) => ls.map((l) => (selLayerIds.includes(l.id) ? { ...l, sound: { ...l.sound, volume: step(l.sound.volume) } } : l)))
      return
    }
    const ids = [...new Set(tiles.filter((t) => selKeys.includes(t.key)).map((t) => t.clip.id))]
    for (const id of ids) {
      const m = p.meta(tiles.find((t) => t.clip.id === id)!.clip)
      p.setClipEdit(id, (e) => (m.hasSound ? { ...e, videoSound: { ...e.videoSound, volume: step(e.videoSound.volume) } } : withTrackSound({ edit: e }, 'mic', { ...trackSound(e, 'mic'), volume: step(trackSound(e, 'mic').volume) }).edit))
    }
  }
  const keyApi = useRef({ addPan, deleteSel: () => {}, zoomBy, playAnchor, nudgeVolume })
  const deleteSel = () => {
    const sel = live.current.selected
    if (!sel) return
    const cur = live.current
    if (isGroup(sel)) {
      const items = itemsOf(sel)
      const keys = items.flatMap((x) => (x.kind === 'clip' ? [x.id] : []))
      const ts = tilesOf(cur.clips, cur.lay)
      // The clips go first (that starts the undo step). With every clip picked nothing goes: a video needs one.
      if (keys.length) cur.onDeleteTiles(keys)
      if (keys.length && ts.every((x) => keys.includes(x.key))) return
      const inClips = items.filter((x) => (x.kind === 'zoom' || x.kind === 'speed') && x.clip)
      for (const id of new Set(inClips.map((x) => x.clip!)))
        cur.setClipEdit(id, (e) => ({ ...e, zooms: e.zooms.filter((z) => !isPicked(sel, 'zoom', z.id, id)), speeds: e.speeds.filter((s) => !isPicked(sel, 'speed', s.id, id)) }))
      cur.setProject((x) => dropFromEdit(x, sel))
      cur.setLayers((ls) => ls.filter((l) => !isPicked(sel, 'layer', l.id)))
      cur.setMarkers((ms) => ms.filter((m) => !isPicked(sel, 'marker', m.id)))
      cur.setSelected(null)
    } else if (sel.kind === 'clip') {
      const keys = selIds(sel, 'clip')
      if (keys.length > 1) return cur.onDeleteTiles(keys)
      const t = tilesOf(cur.clips, cur.lay).find((x) => x.key === sel.id)
      if (t) cur.onDeleteTile(t)
    } else if (sel.kind === 'click') {
      const [clipId, ms] = sel.id.split('|')
      cur.onHideClick(clipId, Number(ms) / 1000, true)
    } else if (sel.kind === 'key') {
      const k = parseKeyId(sel.id)
      cur.onHideKey?.(k.clipId, k.t, true)
    } else if (sel.kind === 'join') {
      // Delete on a join between clips takes its transition off.
      const ts = tilesOf(cur.clips, cur.lay)
      const k = ts.findIndex((x) => x.key === sel.id)
      if (k < 1 || ts[k - 1].clip.id === ts[k].clip.id) return
      cur.patchClip(ts[k].clip.id, { transition: undefined })
      cur.setSelected(null)
    } else if (sel.kind === 'marker') {
      cur.setMarkers((ms) => ms.filter((m) => m.id !== sel.id))
      cur.setSelected(null)
    } else if (sel.kind === 'layer') {
      const ids = selIds(sel, 'layer')
      cur.setLayers((ls) => ls.filter((l) => !ids.includes(l.id)))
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
        music: sel.kind === 'music' ? x.music.filter((m) => m.id !== sel.id) : x.music,
        ...(sel.kind === 'mask' ? { boxes: (x.boxes ?? []).filter((m) => m.id !== sel.id) } : {}),
        ...(sel.kind === 'audio' ? { audio: (x.audio ?? []).filter((a) => a.id !== sel.id) } : {}),
      }))
      cur.setSelected(null)
    }
  }
  keyApi.current = { addPan, deleteSel, zoomBy, playAnchor, nudgeVolume }
  const deleteRef = p.deleteApi
  useEffect(() => {
    if (!deleteRef) return
    deleteRef.current = () => keyApi.current.deleteSel()
    return () => {
      deleteRef.current = null
    }
  }, [deleteRef])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      const tag = el.tagName
      const typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || el.isContentEditable
      if (typing) return
      const cur = live.current
      if (e.ctrlKey && !e.metaKey && !e.altKey && (e.code === 'Equal' || e.code === 'Minus' || e.key === '=' || e.key === '-')) {
        e.preventDefault()
        keyApi.current.nudgeVolume(e.code === 'Equal' || e.key === '=' ? 1 : -1)
        return
      }
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === 'b') {
        e.preventDefault()
        cur.onSplit()
        return
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return
      // S skimming, N snapping (remembered on this Mac).
      const letter = e.shiftKey || e.isComposing ? '' : shortcutLetter(e)
      if (letter === 's' || letter === 'n') {
        e.preventDefault()
        if (!e.repeat) togglePref(letter === 's' ? 'skimming' : 'snapping')
        return
      }
      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
        // A frame (or a second with Shift), across every clip.
        e.preventDefault()
        const step = (e.shiftKey ? 1 : 1 / (cur.fps ?? 30)) * (e.key === 'ArrowRight' ? 1 : -1)
        cur.onSeek(clamp(cur.time + step, 0, cur.total))
        return
      }
      // Home and End: the start and the end of the video.
      if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault()
        cur.onSeek(e.key === 'Home' ? 0 : cur.total)
        return
      }
      if (e.key === '+' || e.key === '=') return keyApi.current.zoomBy(1.6, keyApi.current.playAnchor())
      if (e.key === '-' || e.key === '_') return keyApi.current.zoomBy(1 / 1.6, keyApi.current.playAnchor())
      if (e.key === '0') return setWin(null)
      if (e.key.toLowerCase() === 'p' && keyApi.current.addPan()) {
        e.preventDefault()
        return
      }
      if (e.key === 'Escape' && cardRef.current) {
        setCard(null)
        return
      }
      if (e.key === 'Escape' && cur.selected) {
        cur.setSelected(null)
        return
      }
      // With an I / O range set, Delete takes the range out instead (see Preview).
      if (!cur.selected || cur.range || (e.key !== 'Delete' && e.key !== 'Backspace')) return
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
      if (!(e.target as Element).closest('.timeline, .ov, .aim, .layer-card, .box-mover, .box-handle, .floating-card, .ctx-menu, .keeps-sel')) setSelected(null)
    }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [selected, setSelected])

  // ---- Layout -------------------------------------------------------------------------------
  const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300]
  const labelStep = steps.find((s) => vlen / s <= 10) ?? 600
  const labels: number[] = []
  for (let t = Math.ceil(vs / labelStep - 1e-9) * labelStep; t <= vs + vlen + 1e-6; t += labelStep) if (t >= -1e-9) labels.push(round(t))

  const joins = tiles.slice(1).map((t) => t.start)
  // One drawing with every join in it, the same in each lane: a long video has hundreds of joins,
  // and a line of its own for each, in each lane, was most of the work of a zoom.
  const joinsKey = joins.join()
  const joinLines = useMemo(
    () => {
      const d = joins.filter(inV).map((t) => `M${Math.round(frac(t) * w) + 0.5} 0V600`).join('')
      return d ? <svg className="ptl-joins" aria-hidden><path d={d} /></svg> : null
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [joinsKey, vs, vlen, w, slide.at, slide.by],
  )
  // Auto zooms you removed, as small dotted buttons at their click to add them back (for clicks
  // you didn't hide). Small, so they don't get in the way of adding other zooms around them; ones
  // close together are nudged apart so each can still be clicked.
  const GHOST_W = 18
  const ghosts: { i: number; z: Zoom; at: number; x: number }[] = []
  clips.forEach((c, i) => {
    const cand = clickZooms(shownClicks(p.meta(c).clicks, c.edit))
    for (const z of cand) {
      if (c.edit.zooms.some((x) => x.id === z.id) || z.t < c.edit.trim.start || z.t > c.edit.trim.end || inSection(c.edit.cuts, z.t)) continue
      const at = P(i, z.t)
      if (inV(at)) ghosts.push({ i, z, at, x: frac(at) * w - GHOST_W / 2 })
    }
  })
  ghosts.sort((a, b) => a.x - b.x)
  ghosts.forEach((g, k) => {
    if (k > 0) g.x = Math.max(g.x, ghosts[k - 1].x + GHOST_W + 2)
  })
  // Pushed off the right end: pull the run back in from there.
  for (let k = ghosts.length - 1; k >= 0; k--) {
    const limit = k === ghosts.length - 1 ? w - GHOST_W : ghosts[k + 1].x - GHOST_W - 2
    if (ghosts[k].x > limit) ghosts[k].x = limit
  }

  const popW = Math.min(POP_W, w || POP_W)
  const popPlace = (t: number, laneBottom: number, pw = popW) => {
    const center = clamp(frac(t), 0, 1) * w
    return { left: clamp(center - pw / 2, 0, Math.max(0, w - pw)), top: laneBottom + 8, width: pw }
  }
  const selTile = selected?.kind === 'clip' ? tiles.find((t) => t.key === selected.id) : undefined
  // Every selected tile, in timeline order (one, or several picked with Shift or ⌘).
  const selTiles = tiles.filter((t) => selKeys.includes(t.key))
  // A selected join between two clips: the tile after it and the one before.
  const selJoin = (() => {
    const key = selected?.kind === 'join' ? selected.id : joinHover
    if (!key || drag) return undefined
    const k = tiles.findIndex((t) => t.key === key)
    if (k < 1 || tiles[k - 1].clip.id === tiles[k].clip.id) return undefined
    return { t: tiles[k], prev: tiles[k - 1] }
  })()
  const selClick = (() => {
    if (selected?.kind !== 'click') return undefined
    const [clipId, ms] = selected.id.split('|')
    const i = clipIndex(clipId)
    if (i < 0) return undefined
    const t = Number(ms) / 1000
    return { i, clip: clips[i], t, hidden: isHiddenClick(clips[i].edit, t), at: P(i, t) }
  })()
  const selKey = (() => {
    if (selected?.kind !== 'key') return undefined
    const k = parseKeyId(selected.id)
    const i = clipIndex(k.clipId)
    const press = i < 0 ? undefined : p.meta(clips[i]).keys?.find((x) => Math.round(x.t * 1000) === Math.round(k.t * 1000))
    return press && { clip: clips[i], t: press.t, label: press.label, hidden: isHiddenKey(clips[i].edit, press.t), at: P(i, press.t) }
  })()
  const selText = selected?.kind === 'text' ? project.overlays.find((o) => o.id === selected.id) : undefined
  const selMask = selected?.kind === 'mask' ? (project.boxes ?? []).find((m) => m.id === selected.id && m.kind === 'blur') : undefined
  const selSound = selected?.kind === 'sound' ? project.sounds.find((s) => s.id === selected.id) : undefined
  const selAudio = selected?.kind === 'audio' ? (project.audio ?? []).find((a) => a.id === selected.id) : undefined
  const selMusic = selected?.kind === 'music' ? project.music.find((m) => m.id === selected.id) : undefined
  const selLayer = selected?.kind === 'layer' ? p.layers.find((l) => l.id === selected.id) : undefined
  const selMarker = selected?.kind === 'marker' ? p.markers.find((m) => m.id === selected.id) : undefined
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

  // In a window tall and narrow enough that the tools share the Play row, a whole bar would add a row
  // and push the timeline down: there it is just − and +, in the empty corner by the ruler.
  const zoomCorner = !!p.hosts?.icons?.closest('.transport')
  const zoomBar = (
    <div className={`tl-zoombar keeps-sel ${zoomCorner ? 'corner' : ''}`} role="group" aria-label="Timeline zoom">
      <button type="button" onClick={() => zoomBy(1 / 1.6, playAnchor())} disabled={!!focusView || !win} aria-label="Zoom timeline out" title="Zoom the timeline out (−)">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
          <path d="M3.5 8h9" />
        </svg>
      </button>
      {!zoomCorner && (
        <input
          type="range"
          min={0}
          max={1000}
          value={Math.round((Math.log(fitLen / (win?.len ?? fitLen)) / Math.log(fitLen / minWin)) * 1000)}
          disabled={!!focusView}
          aria-label="Timeline zoom"
          title="Zoom the timeline (pinch, or ⌘ and scroll, over it)"
          onChange={(e) => zoomBy((win?.len ?? fitLen) / (fitLen * (minWin / fitLen) ** (Number(e.target.value) / 1000)), playAnchor())}
          onPointerUp={(e) => e.currentTarget.blur()}
        />
      )}
      <button type="button" onClick={() => zoomBy(1.6, playAnchor())} disabled={!!focusView || (win?.len ?? fitLen) <= minWin + 1e-6} aria-label="Zoom timeline in" title="Zoom the timeline in (+)">
        <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
          <path d="M3.5 8h9M8 3.5v9" />
        </svg>
      </button>
      {!zoomCorner && (
        <button type="button" className="fit" onClick={() => setWin(null)} disabled={!!focusView || !win} title="Show the whole video (0)">
          Fit
        </button>
      )}
    </div>
  )
  return (
    <div
      ref={rootRef}
      className={`timeline ptl ${light ? 'light' : ''} ${dropping ? `dropping drop-${dropping.zone}` : ''}`}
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
      {p.hosts?.transport && p.transport && createPortal(p.transport, p.hosts.transport)}
      {/* At the right of the Play row. */}
      {!zoomCorner && p.hosts?.transport && createPortal(zoomBar, p.hosts.transport)}
      {p.hosts?.tools && p.toolbar && createPortal(p.toolbar, p.hosts.tools)}
      {p.hosts?.icons && createPortal(
        <div className="ptl-icons">
              <button
                type="button"
                className={`ptl-theme ptl-pref ${skimming ? 'on' : ''}`}
                onClick={() => togglePref('skimming')}
                aria-pressed={skimming}
                aria-label="Skimming"
                title={skimming ? 'Skimming on: the playhead follows the pointer (S)' : 'Skimming off (S)'}
              >
                <SkimGlyph />
              </button>
              <button
                type="button"
                className={`ptl-theme ptl-pref ${snapping ? 'on' : ''}`}
                onClick={() => togglePref('snapping')}
                aria-pressed={snapping}
                aria-label="Snapping"
                title={snapping ? 'Snapping on (N). Hold Option to skip it once' : 'Snapping off (N)'}
              >
                <SnapGlyph />
              </button>
              {p.undo && (
                <button type="button" className="ptl-theme ptl-undo" disabled={!p.undo.can} onClick={p.undo.run} aria-label="Undo" title="Undo the last change (⌘Z). ⇧⌘Z brings it back">
                  <UndoGlyph />
                </button>
              )}
              <button
                type="button"
                className="ptl-theme"
                onClick={flipTheme}
                aria-label={light ? 'Dark timeline' : 'Light timeline'}
                title={light ? 'Dark timeline' : 'Light timeline'}
              >
                {light ? <MoonGlyph /> : <SunGlyph />}
              </button>
            </div>,
        p.hosts.icons,
      )}
      <div
        className={`tl ${dragging ? 'dragging' : ''} ${viewMoved ? 'view-moving' : ''}`}
        ref={ref}
        style={{ '--strip-top': `${RULER_H}px`, '--strip-h': `${MAIN_H}px` } as React.CSSProperties}
        onPointerMove={onHover}
        onPointerLeave={leaveLanes}
        onPointerDown={(e) => {
          if (!(e.target as Element).closest('.tl-gutter, .tl-ruler, .tl-block, .ptl-clip, .tl-pop, .cut-card, .tl-ph-grip, button, input, select, textarea')) boxSelect(e)
        }}
        onPointerDownCapture={(e) => {
          const el = e.target as Element
          pressed.current = { time: heldT ?? live.current.time, sel: live.current.selected }
          if (el.closest('.tl-gutter')) return pressGutter(e)
          // Pop-ups and their buttons keep the playhead where it is.
          if (el.closest('.tl-pop, .cut-card, .ptl-more, .tl-ghost, button, input, select, textarea')) return commitHover()
          // On a block, a clip or an edge, the press is the start of a drag (or a select): those
          // put the playhead where they need it. Skimming, the playhead stays where you pressed.
          if (el.closest('.tl-block, .ptl-clip, .edge, .tl-tick, .tl-pan, .tl-div, .tl-marker, .tl-ph-grip, .tl-ruler')) return commitHover()
          // Just outside a clip's edge grabs the edge (see edgeNear).
          if (el.classList.contains('ptl-clips') && edgeNear(e.clientX)) return commitHover()
          commitHover(e)
        }}
        onContextMenu={(e) => {
          // Text boxes and the pop-ups keep the browser's own menu.
          if (!p.onMenu || typingIn(e.target) || (e.target as Element).closest('.tl-pop, .cut-card')) return
          e.preventDefault()
          endHover()
          // On a clip that isn't selected yet, the menu is for that clip (it gets selected).
          const key = (e.target as Element).closest<HTMLElement>('.ptl-clip')?.dataset.key
          let sel: Sel | undefined
          if (key && !has('clip', key)) {
            sel = { kind: 'clip', id: key }
            setSelected(sel)
          }
          // On a marker, the menu is for that marker (its name, YouTube chapters).
          const mk = (e.target as Element).closest<HTMLElement>('.tl-marker')?.dataset.id
          if (mk && !has('marker', mk)) {
            sel = { kind: 'marker', id: mk }
            setSelected(sel)
          }
          // On a block of detached audio or a layer, for that (Mute / Unmute).
          const au = (e.target as Element).closest<HTMLElement>('.tl-block.caudio')?.dataset.id
          if (au && !has('audio', au)) {
            sel = { kind: 'audio', id: au }
            setSelected(sel)
          }
          const mu = (e.target as Element).closest<HTMLElement>('[data-pick^="music|"]')?.dataset.pick
          if (mu && !has('music', unpickKey(mu).id)) {
            sel = unpickKey(mu)
            setSelected(sel)
          }
          const ly = (e.target as Element).closest<HTMLElement>('.tl-block.layer')?.dataset.id
          if (ly && !has('layer', ly)) {
            sel = { kind: 'layer', id: ly }
            setSelected(sel)
          }
          p.onMenu(e.clientX, e.clientY, Math.min(timeAt(e.clientX), total), sel)
        }}
      >
        {/* Each row's name, in a gutter to the left of the rows (which clip what runs past
            their ends when the timeline is zoomed in), so a name never sits on a block. */}
        <div className="tl-gutter">
          {zoomCorner && zoomBar}
          {ROW_IDS.map((id) =>
            !rowH[id] ? null : id === 'zoom' && focusView ? (
              <button key={id} className="tl-back" style={{ top: zoomTop + zoomLaneH / 2 }} onPointerDown={(e) => e.stopPropagation()} onClick={() => setSelected(null)}>
                ‹ All zooms
              </button>
            ) : (
              rowLabels(id).map((lb) => (
                <span
                  key={`${id}:${lb.key}`}
                  className={`tl-lanename movable ${rowDrag?.id === id ? 'lifted' : ''}`}
                  style={{ top: shownTops[id] + lb.dy, height: lb.h, transition: rowMoves(id) ? `top ${ROW_MS}ms ${ROW_EASE}` : undefined }}
                  title={`Drag to move the ${lb.text} row up or down`}
                  onPointerDown={pressRowName(id)}
                  onPointerMove={(e) => e.stopPropagation()}
                  onContextMenu={(e) => {
                    e.preventDefault()
                    e.stopPropagation()
                    setRowMenu({ x: e.clientX, y: e.clientY })
                  }}
                >
                  <span className="row-grip" aria-hidden>
                    <GripGlyph />
                  </span>
                  {lb.text}
                </span>
              ))
            ),
          )}
        </div>
        <div className="tl-ruler" style={{ height: RULER_H }} onPointerDown={scrub}>
          {p.commentMarks
            .filter((m) => inV(m))
            .map((m, i) => (
              <span key={`m${i}`} className="tl-comment" style={{ left: lp(m) }} title="Comment" />
            ))}
          {labels
            .filter((t) => ((t - vs) / vlen) * w < w - 40)
            .map((t) => (
              <span key={t} className="tl-label" style={{ left: `${((t - vs) / vlen) * 100}%` }}>
                {fmt(t)}
              </span>
            ))}
          {p.markers
            .filter((m) => inV(m.t))
            .map((m) => (
              <button
                key={m.id}
                data-id={m.id}
                data-pick={pickKey({ kind: 'marker', id: m.id })}
                className={`tl-marker ${has('marker', m.id) ? 'on' : ''}`}
                style={{ left: lp(m.t) }}
                title={`${m.label ? `${m.label}, at` : 'Marker at'} ${fmt(m.t)}. Click to name it or go there, drag to move it, Delete to remove it.`}
                aria-label={`${m.label ?? 'Marker'} at ${fmt(m.t)}`}
                onPointerDown={pressMarker(m)}
              />
            ))}
        </div>

        {/* The rows, in the order you've put them in (see pressRowName): a column whose items
            take that order, so each row keeps its own place in the code. */}
        <div className="tl-rows" style={{ gap: LANE_GAP }}>
        {/* Overlay tracks: the highest track at the top. */}
        <div className={`ov-tracks ${tracks ? '' : 'empty'}${rowCls('layers')}`} style={{ height: ovH, ...rowStyle('layers'), ...(ovShown ? {} : { display: 'none' }) }} onPointerDown={() => setSelected(null)}>
          {!tracks && (
            <span
              className={`ov-hint ${drag || dropping?.zone === 'layer' ? 'on' : ''}`}
              role="img"
              aria-label="Drag a clip up here, or drop a video or image, to play it on top of the video"
              title="Drag a clip up here, or drop a video or image, to play it on top of the video"
            >
              <MediaGlyph />
            </span>
          )}
          {dropping?.zone === 'layer' && inV(dropping.t) && (
            <span className="ov-drop" style={{ left: lp(dropping.t), top: tracks ? trackTop(Math.min(dropping.track, tracks)) - ovTop + 3 : 0 }}>
              {`Clips ${(tracks ? Math.min(dropping.track, tracks) : 0) + 2}`} from {fmt(dropping.t)}
            </span>
          )}
          {Array.from({ length: tracks }, (_, r) => (
            <div key={r} className="ov-row" style={{ top: r * OV_ROW, height: OV_ROW }} />
          ))}
          {p.layers.map((l) => {
            const on = has('layer', l.id)
            if (!inV(l.start) && !inV(l.end) && !(l.start < vs && l.end > vs + vlen)) return null
            const info = p.layerMedia(l.media)
            const moving = drag?.kind === 'layer' && drag.id === l.id
            const t = moving && drag.zone === 'track' ? drag.track : (l.track ?? 0)
            const top = trackTop(t) - ovTop + 3
            const named = !info || !clips.some((c) => c.media === l.media)
            const long = on && ((l.end - l.start) / vlen) * w >= LEN_FITS
            return (
              <div
                key={l.id}
                className={`tl-block glides layer ${on ? 'on' : ''} ${moving ? 'moving' : ''} ${moving && drag.zone === 'main' ? 'leaving' : ''}`}
                data-id={l.id}
                data-pick={pickKey({ kind: 'layer', id: l.id })}
                style={{ ...blockAt(l.start, l.end), top, height: OV_H, bottom: 'auto' }}
                onPointerDown={dragLayer(l, 'move')}
                title={`${info?.name ?? l.media}, on top of the video. Double-click for its settings. Drag to move it, up or down to change its track, into the main row to put it back in the sequence. Drag its edges to choose when it shows.`}
              >
                {info &&
                  (info.image ? (
                    <ClipThumb src={info.src} t={l.offset + 0.05} />
                  ) : (
                    <Filmstrip src={info.src} a={l.offset} b={l.offset + (l.end - l.start) * l.rate} widthPx={((l.end - l.start) / vlen) * w} leftPx={((l.start - vs) / vlen) * w} viewPx={w} />
                  ))}
                {info && (
                  <Waveform media={l.media} on={info.hasSound && l.sound.on} a={l.offset} b={l.offset + (l.end - l.start) * l.rate} rate={l.rate} widthPx={((l.end - l.start) / vlen) * w} />
                )}
                {/* From the same recording as the main row, the name says nothing: the frames show instead. */}
                {(named || long) && <span className="ptl-name">{[long && lenText(l.end - l.start), named && (info?.name ?? l.media)].filter(Boolean).join(' · ')}</span>}
                {on && ((l.end - l.start) / vlen) * w < LEN_FITS && <LenTag s={l.end - l.start} left={((l.start - vs) / vlen) * w} px={((l.end - l.start) / vlen) * w} view={w} />}
                {info?.hasSound && !drag && (
                  <VolumeLine value={l.sound.volume} muted={!l.sound.on} onChange={(v) => p.setLayers((ls) => ls.map((x) => (x.id === l.id ? { ...x, sound: { ...x.sound, volume: v } } : x)))} onGesture={p.onGesture} />
                )}
                <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change when it comes on" onPointerDown={dragLayer(l, 'l')} />
                <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change when it goes" onPointerDown={dragLayer(l, 'r')} />
                {on && !drag && ((l.end - l.start) / vlen) * w >= 76 && (
                  <button
                    className={`ptl-more ${card === `layer:${l.id}` ? 'open' : ''}`}
                    title="Settings: layout, sound, timing (or double-click it)"
                    aria-label={`${info?.name ?? l.media} settings`}
                    aria-expanded={card === `layer:${l.id}`}
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      blurField()
                    }}
                    onClick={() => {
                      // A layer's settings are for one layer: this one.
                      window.clearTimeout(collapseTimer.current)
                      if (selLayerIds.length > 1) setSelected({ kind: 'layer', id: l.id })
                      setCard((c) => (c === `layer:${l.id}` ? null : `layer:${l.id}`))
                    }}
                  >
                    <MoreGlyph />
                  </button>
                )}
              </div>
            )
          })}
          {ghostTile && drag?.kind === 'tile' && drag.zone === 'track' && (
            <div
              className="tl-block glides layer ghost"
              style={{ left: lp(drag.start), width: lw(drag.start, Math.min(drag.start + ghostTile.end - ghostTile.start, total - (ghostTile.end - ghostTile.start))), top: (tracks ? trackTop(drag.track) - ovTop : 0) + 3, height: OV_H, bottom: 'auto' }}
            />
          )}
        </div>

        <div className={`ptl-clips ${settling ? 'settling' : ''}${rowCls('clips')}`} style={{ height: MAIN_H, ...rowStyle('clips') }} onPointerDown={(e) => {
            if (e.target !== e.currentTarget) return
            const near = edgeNear(e.clientX)
            if (near) trimTile(near.t, near.side)(e)
            else if (focusView) scrub(e)
            else setSelected(null)
          }}
          onPointerMove={(e) => {
            if (e.buttons) return
            e.currentTarget.style.cursor = e.target === e.currentTarget && edgeNear(e.clientX) ? 'ew-resize' : ''
          }}>
          {tiles.map((t, k) => {
            const on = has('clip', t.key)
            // Out of sight: not drawn. While something is dragged, trimmed or sliding into place, a
            // screen's width either side is drawn too, so clips slide in from the edges. (Not all of
            // them: on a long video that made the first moment of a trim stick.)
            const wide = dragging || !!drag || !!trim || settling ? 1 : 0.1
            const lands = landing.get(t.key)
            if (!on && !movingKeys.includes(t.key) && !near(t.start, t.end, wide) && !(lands !== undefined && near(lands, lands + t.end - t.start, wide))) return null
            const box = tileBox(t, k)
            const m = p.meta(t.clip)
            const moving = movingKeys.includes(t.key)
            const lifting = moving && drag?.zone === 'track'
            const clicks = m.clicks.filter((c) => c.t >= t.a && c.t < t.b && !inSection(t.clip.edit.cuts, c.t))
            const cutAway = trimCut(t)
            const tilePx = ((t.end - t.start) / vlen) * w
            // Its width on screen, less the gaps either side.
            const gapL = Math.min(edgeGap(k, 'l'), tilePx * 0.25)
            const gapR = Math.min(edgeGap(k, 'r'), tilePx * 0.25)
            const boxPx = Math.max(6, tilePx - gapL - gapR)
            return (
              <div
                key={t.key}
                className={`ptl-clip ${on ? 'on' : ''} ${moving ? 'moving placeholder' : ''} ${drag ? 'shuffling' : ''} ${lifting ? 'lifting' : ''}`}
                data-key={t.key}
                data-pick={pickKey({ kind: 'clip', id: t.key })}
                style={box}
                onPointerDown={pressTile(t, k)}
                title="Drag to move. Double-click for settings."
              >
                <Filmstrip src={m.src} a={t.a} b={t.b} widthPx={tilePx} leftPx={frac(t.start) * w} viewPx={w} from={trim?.which === 'l' && trim.key === t.key ? trim.a0 : undefined} />
                <Waveform media={t.clip.media} on={near(t.start, t.end) && ((m.hasSound && t.clip.edit.videoSound.on) || (!!m.tracks?.includes('mic') && trackSound(t.clip.edit, 'mic').on))} a={t.a} b={t.b} speeds={t.clip.edit.speeds} widthPx={((t.end - t.start) / vlen) * w} />
                {/* Its sound's volume (the video's own, or a take's mic), one move away. */}
                {(m.hasSound || m.tracks?.includes('mic')) && !t.clip.edit.soundDetached && !drag && tilePx >= 24 && (
                  <VolumeLine
                    value={m.hasSound ? t.clip.edit.videoSound.volume : trackSound(t.clip.edit, 'mic').volume}
                    muted={m.hasSound ? !t.clip.edit.videoSound.on : !trackSound(t.clip.edit, 'mic').on}
                    onChange={(v) => p.setClipEdit(t.clip.id, (e) => (m.hasSound ? { ...e, videoSound: { ...e.videoSound, volume: v } } : withTrackSound({ edit: e }, 'mic', { ...trackSound(e, 'mic'), volume: v }).edit))}
                    onGesture={p.onGesture}
                  />
                )}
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
                {m.keys?.length ? (
                  <KeyTicks
                    clip={t.clip}
                    keys={m.keys}
                    a={t.a}
                    b={t.b}
                    x={(r) => ((P(t.index, r) - t.start) / Math.max(t.end - t.start, 1e-6)) * 100}
                    at={(r) => P(t.index, r)}
                    selectedId={selected?.kind === 'key' ? selected.id : null}
                    onPick={(id, r) => {
                      setSelected({ kind: 'key', id })
                      p.onSeekClip(t.index, r)
                    }}
                  />
                ) : null}
                {/* Trimmed from the start: what has been taken off, still in its place until you let go. */}
                {trim?.which === 'l' && trim.key === t.key && trimShift < -1e-6 && (
                  <span className="ptl-taken" style={{ width: (-trimShift / vlen) * w }} aria-hidden>
                    <Filmstrip src={m.src} a={trim.a0} b={t.a} widthPx={(-trimShift / vlen) * w} leftPx={(frac(t.start) + trimShift / vlen) * w} viewPx={w} from={trim.a0} />
                  </span>
                )}
                {/* The part a trim will take away, greyed out until you let go. */}
                {cutAway && (
                  <span
                    className={`ptl-trimmed ${cutAway.which}`}
                    style={cutAway.which === 'l' ? { left: 0, width: `${cutAway.f * 100}%` } : { left: `${cutAway.f * 100}%`, right: 0 }}
                  />
                )}
                {!drag && boxPx >= 8 && (
                  <>
                    {/* Under 8px a clip is too small to trim by its edges (a 1px zone can't be hit); it stays one
                        target (select, move, Delete) until you zoom in. */}
                    {/* Trim zones inside each edge, on every clip (a quarter of a narrow clip at most, so
                        its middle still selects it). Nothing shows until you hover one; a selected clip
                        has thin bars. */}
                    <span
                      className={`edge l ${on ? 'bar' : ''} ${trim?.key === t.key && trim.which === 'l' ? 'trimming' : ''}`}
                      style={{ width: edgeZone(boxPx) }}
                      title={on ? (t.piece === 0 ? 'Drag to trim the start of this clip' : 'Drag to change where this piece starts') : undefined}
                      onPointerDown={trimTile(t, 'l')}
                    />
                    <span
                      className={`edge r ${on ? 'bar' : ''} ${trim?.key === t.key && trim.which === 'r' ? 'trimming' : ''}`}
                      style={{ width: edgeZone(boxPx) }}
                      title={on ? (t.piece === t.pieces - 1 ? 'Drag to trim the end of this clip' : 'Drag to change where this piece ends') : undefined}
                      onPointerDown={trimTile(t, 'r')}
                    />
                  </>
                )}
                {on && !drag && !trim && <LenTag s={t.end - t.start} left={((t.start - vs) / vlen) * w} px={tilePx} view={w} />}
                {on && !drag && (
                  <>
                    {!trim && tilePx >= 76 && (
                      <button
                        className={`ptl-more ${card === `clip:${t.key}` ? 'open' : ''}`}
                        title="Settings: sound, colour, fit (or double-click the clip)"
                        aria-label={`${m.name} settings`}
                        aria-expanded={card === `clip:${t.key}`}
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          blurField()
                        }}
                        onClick={() => {
                          window.clearTimeout(collapseTimer.current)
                          if (selected && selected.id !== t.key) setSelected({ ...selected, id: t.key })
                          setCard((c) => (c === `clip:${t.key}` ? null : `clip:${t.key}`))
                        }}
                      >
                        <MoreGlyph />
                      </button>
                    )}
                  </>
                )}
              </div>
            )
          })}
          {/* Where a dragged layer would land in the sequence: a purple shadow its own length. (A dragged clip's own slot is the shadow.) */}
          {insertAt !== null && drag?.kind === 'layer' && (() => {
            const ly = p.layers.find((x) => x.id === drag.id)
            return <span className="ptl-insert" style={{ left: lp(insertAt), width: ly ? lw(0, ly.end - ly.start) : undefined }} />
          })()}
          {/* While an edge is dragged: the clip's new length and how much it changed, by the edge. */}
          {trim &&
            (() => {
              const tt = tiles.find((x) => x.key === trim.key)
              if (!tt) return null
              const L = tt.end - tt.start
              const d = L - trim.len0
              return (
                <span className={`ptl-trim-readout ${trim.which}`} style={{ left: lp(trim.which === 'l' ? tt.start : tt.end) }}>
                  {L.toFixed(2)}s · {Math.abs(d) < 0.005 ? '±0.00s' : `${d > 0 ? '+' : '−'}${Math.abs(d).toFixed(2)}s`}
                </span>
              )
            })()}
          {dropping?.zone === 'clips' && inV(dropping.at) && <span className="ptl-insert" style={{ left: lp(dropping.at) }} />}
          {/* The joins: a transition between two clips, or a cut inside one (a pause taken out).
              A cut is the wider gap itself: hover it for how much was taken out and Undo cut. */}
          {!drag &&
            tiles.slice(1).map((t, n) => {
              const prev = tiles[n]
              if (!inV(t.start)) return null
              const cut = prev.clip.id === t.clip.id
              // Zoomed out on a long video, the buttons would cover each other and the clips.
              const tight = (Math.min(prev.end - prev.start, t.end - t.start) / vlen) * w < 24
              // Its card comes right after it, so Tab goes from the cut into Undo cut.
              if (cut)
                return (
                  <Fragment key={`join-${t.key}`}>
                    <button
                      className={`ptl-cut ${cutCard?.key === t.key ? 'on' : ''} ${tight ? 'tight' : ''}`}
                      style={{ left: lp(t.start) }}
                      aria-label={`Cut, ${(t.a - prev.b).toFixed(1)}s taken out`}
                      aria-expanded={cutCard?.key === t.key}
                      onPointerEnter={() => openCut(t.key, 120)}
                      onPointerLeave={leaveCut}
                      onFocus={() => openCut(t.key)}
                      onBlur={leaveCut}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        blurField()
                      }}
                      onClick={() => setCutCard({ key: t.key, pinned: true })}
                    />
                    {cutCard?.key === t.key && w > 0 && (
                      <div
                        className="cut-card"
                        role="group"
                        aria-label="Cut"
                        style={popPlace(t.start, MAIN_H, CUT_CARD_W)}
                        onPointerEnter={() => openCut(t.key)}
                        onPointerLeave={leaveCut}
                        onFocus={() => openCut(t.key)}
                        onBlur={leaveCut}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <span className="cut-card-len">{(t.a - prev.b).toFixed(1)}s cut</span>
                        <button
                          type="button"
                          onClick={() => {
                            putBack(prev, t)
                            window.clearTimeout(cutTimer.current)
                            setCutCard(null)
                          }}
                        >
                          Undo cut
                        </button>
                      </div>
                    )}
                  </Fragment>
                )
              const tr = t.clip.transition
              const kind = tr && tr.kind !== 'cut' ? tr.kind : 'none'
              const shift = tr && ((tr.soundEarly ?? 0) > 0 || (tr.soundLate ?? 0) > 0)
              const on = selected?.kind === 'join' && selected.id === t.key
              return (
                <button
                  key={`join-${t.key}`}
                  className={`ptl-joint clip ${kind} ${shift ? 'shift' : ''} ${on ? 'on' : ''} ${tight ? 'tight' : ''}`}
                  style={{ left: lp(t.start) }}
                  title={[kind === 'none' ? 'Transition' : `${kind === 'dissolve' ? 'Dissolve' : 'Dip to black'}, ${tr!.duration.toFixed(1)}s`, tr?.soundEarly ? `sound ${tr.soundEarly}s early` : '', tr?.soundLate ? `sound runs on ${tr.soundLate}s` : ''].filter(Boolean).join(', ')}
                  aria-label="Transition"
                  onPointerEnter={() => enterJoin(t.key)}
                  onPointerLeave={leaveJoin}
                  onFocus={() => enterJoin(t.key)}
                  onBlur={leaveJoin}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    blurField()
                  }}
                  onClick={() => setSelected(on ? null : { kind: 'join', id: t.key })}
                >
                  <JoinGlyph kind={kind} />
                </button>
              )
            })}
          {/* Room at the end to drop files, which also says you can. */}
          {!win && !focusView && room > 0 && !drag && (
            <button
              type="button"
              className={`ptl-drop-slot ${dropping?.zone === 'clips' && dropping.to >= tiles.length ? 'on' : ''}`}
              style={{ left: `calc(${lp(total)} + 4px)`, width: `calc(${lw(total, len + room)} - 6px)` }}
              aria-label="Add videos or images as clips"
              title="Click to add videos or images as clips at the end, or drop them here"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={() => addInput.current?.click()}
            >
              <MediaGlyph />
            </button>
          )}
          <input
            ref={addInput}
            type="file"
            accept={MEDIA_ACCEPT}
            multiple
            hidden
            onChange={(e) => {
              const files = [...(e.target.files ?? [])]
              e.target.value = ''
              if (files.length) p.onAddFiles(files)
            }}
          />
        </div>

        {clipAudio.length > 0 && (
          <div className={`tl-lane clip-audio ${focusView ? 'dim' : ''}${rowCls('audio')}`} style={{ height: AUDIO_H, ...rowStyle('audio') }} onPointerDown={() => setSelected(null)}>
            {joinLines}
            {clipAudio.map((a) => {
              if (a.start >= len) return null
              const on = has('audio', a.id)
              const info = p.layerMedia(a.media)
              return (
                <div
                  key={a.id}
                  className={`tl-block glides caudio ${on ? 'on' : ''} ${a.muted ? 'muted' : ''} ${fading?.id === a.id ? 'fading' : ''}`}
                  data-pick={pickKey({ kind: 'audio', id: a.id })}
                  data-id={a.id}
                  style={blockAt(a.start, Math.min(a.end, len))}
                  onPointerDown={dragAudio(a, 'move')}
                  title={`${info?.name ?? a.media}'s sound${a.muted ? ', muted' : ''}. Drag to move it, its ends to trim it, the line to change its volume, the dots to fade. Right-click to mute it.`}
                >
                  <Waveform media={a.media} on a={a.offset} b={a.offset + (a.end - a.start) * a.rate} rate={a.rate} widthPx={((a.end - a.start) / vlen) * w} />
                  <VolumeLine value={a.volume} muted={a.muted} onChange={(v) => patchAudio(a.id, { volume: v })} onGesture={p.onGesture} onTap={tapBlock({ kind: 'audio', id: a.id }, a.start, Math.min(a.end, len))} />
                  <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to start its sound later or sooner" onPointerDown={dragAudio(a, 'l')} />
                  <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to stop its sound sooner or later" onPointerDown={dragAudio(a, 'r')} />
                  {fadeMarks('audio', { id: a.id, ...audioFades(a, Math.min(a.end, len) - a.start) }, Math.min(a.end, len) - a.start)}
                </div>
              )
            })}
          </div>
        )}
        <div className={`tl-lane zoom-lane ${focusView ? 'focus' : ''}${rowCls('zoom')}`} style={{ height: zoomLaneH, ...rowStyle('zoom') }} onPointerDown={(e) => (focusView ? scrub(e) : setSelected(null))}>
          {joinLines}
          {/* Auto zooms you removed, drawn where they'd be with a dotted outline: click to add one back. */}
          {!focusView &&
            w > 0 &&
            ghosts.map((g) => {
              return (
                <button
                  key={`ghost:${clips[g.i].id}:${g.z.id}`}
                  className="tl-ghost"
                  style={{ left: g.x, width: GHOST_W }}
                  title={`An auto zoom you removed, at ${fmt(g.at)}. Click to add it back.`}
                  aria-label={`Add the zoom at ${fmt(g.at)} back`}
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    blurField()
                  }}
                  onClick={() => {
                    // One zoom per spot: it takes the place of any zoom it would run into.
                    p.setClipEdit(clips[g.i].id, (e) => {
                      const hit = new Set(zoomsHit(e.zooms, g.z, defaults).map((x) => x.id))
                      return { ...e, zooms: [...e.zooms.filter((x) => !hit.has(x.id)), g.z] }
                    })
                    setSelected({ kind: 'zoom', id: g.z.id, clip: clips[g.i].id })
                  }}
                >
                  <span className="tl-ghost-label" aria-hidden>
                    +
                  </span>
                </button>
              )
            })}
          {clips.map((c, i) =>
            c.edit.zooms.map((z) => {
              const pos = zoomPos(i, z)
              if (!pos) return null
              const r = resolveZoom(z, defaults)
              const alone = selZoomIdx === i && selZoom?.id === z.id
              const on = alone || has('zoom', z.id, c.id)
              // Selected, a zoom opens in place: its zoom in, hold and zoom out, with the lines
              // between them to drag. Nothing else on the timeline moves.
              const open = alone
              const span = zoomSpan(z, defaults)
              // Where its parts meet, along the block.
              const at = (x: number) => ((PX(i, clamp(x, span.start, span.end)) - pos.pa) / Math.max(pos.pb - pos.pa, 1e-6)) * 100
              const d1 = at(z.t)
              const d2 = at(z.t + r.hold)
              // A part's label shows when the part is wide enough to hold it.
              const fits = (pct: number) => (((pos.pb - pos.pa) / vlen) * w * pct) / 100 >= 52
              return (
                <div
                  key={`${c.id}:${z.id}`}
                  data-pick={pickKey({ kind: 'zoom', id: z.id, clip: c.id })}
                  className={`tl-block glides zoom ${on ? 'on' : ''} ${focusView && !on ? 'hidden' : ''}`}
                  style={blockAt(pos.pa, pos.pb)}
                  onPointerDown={pressZoom(i, z)}
                >
                  {!open && <span className="tl-text">{r.level.toFixed(1)}×</span>}
                  <span className="segs">
                    <span className="part in" style={{ flexGrow: Math.max(d1, 0.001) }}>
                      {open && fits(d1) ? `In ${r.easeIn.toFixed(1)}s` : ''}
                    </span>
                    <span className="part hold" style={{ flexGrow: Math.max(d2 - d1, 0.001) }}>
                      {open && fits(d2 - d1) ? `Hold ${r.hold.toFixed(1)}s` : ''}
                    </span>
                    <span className="part out" style={{ flexGrow: Math.max(100 - d2, 0.001) }}>
                      {open && fits(100 - d2) ? `Out ${r.easeOut.toFixed(1)}s` : ''}
                    </span>
                  </span>
                  {open && (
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
                    title="Drag to change where the zoom starts"
                    onPointerDown={dragZoomEdge(i, 'l', z)}
                  />
                  <span
                    className={`edge r ${on ? 'bar' : ''}`}
                    title="Drag to change where the zoom ends"
                    onPointerDown={dragZoomEdge(i, 'r', z)}
                  />
                </div>
              )
            }),
          )}
        </div>
        <div className={`tl-lane speed-lane ${focusView ? 'dim' : ''}${rowCls('speed')}`} style={{ height: LANE_H, ...rowStyle('speed') }} onPointerDown={() => setSelected(null)}>
          {joinLines}
          {clips.map((c, i) =>
            c.edit.speeds.map((s) => {
              const pos = speedPos(i, s)
              if (!pos) return null
              const on = has('speed', s.id, c.id)
              const g = speedGhost?.key === `${c.id}:${s.id}` ? speedGhost : null
              return (
                <div
                  key={`${c.id}:${s.id}`}
                  data-pick={pickKey({ kind: 'speed', id: s.id, clip: c.id })}
                  className={`tl-block glides speed ${s.rate < 1 ? 'slow' : ''} ${on ? 'on' : ''} ${g ? 'pending' : ''}`}
                  style={blockAt(g ? g.pa : pos.pa, g ? g.pb : pos.pb)}
                  onPointerDown={dragSpeed(i, s, 'move')}
                >
                  <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change where it starts" onPointerDown={dragSpeed(i, s, 'l')} />
                  <span className="tl-text">{g ? g.label : `${s.rate}×`}</span>
                  <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change where it ends" onPointerDown={dragSpeed(i, s, 'r')} />
                </div>
              )
            }),
          )}
        </div>

        <div className={`tl-lane text ${focusView ? 'dim' : ''}${rowCls('text')}`} style={{ height: textH, ...rowStyle('text') }} onPointerDown={() => setSelected(null)}>
          {Array.from({ length: textRowCount }, (_, r) => (
            <div key={`s${r}`} className="tl-stripe" style={{ top: r * (LANE_H + TEXT_GAP), height: LANE_H }} />
          ))}
          {joinLines}
          {project.overlays.map((o) => {
            const on = has('text', o.id)
            if (o.start >= len || (!on && !near(o.start, o.end))) return null
            return (
              <div key={o.id} data-pick={pickKey({ kind: 'text', id: o.id })} className={`tl-block glides text ${on ? 'on' : ''}`} style={{ ...blockAt(o.start, o.end), top: (textRow.get(o.id) ?? 0) * (LANE_H + TEXT_GAP) + 4, bottom: 'auto', height: LANE_H - 8 }} onPointerDown={dragText(o, 'move')} title="Drag to move it. Click to change the text and look.">
                <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to change when the text appears" onPointerDown={dragText(o, 'l')} />
                <span className="tl-text">{o.text}</span>
                <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to change when the text goes" onPointerDown={dragText(o, 'r')} />
              </div>
            )
          })}
          {(project.boxes ?? []).map((m) => {
            const on = has('mask', m.id)
            if (m.start >= len || (!on && !near(m.start, m.end))) return null
            // Its keys show once there's room to tell them apart.
            const keyRoom = (((m.end - m.start) / vlen) * w) / Math.max(1, m.keys?.length ?? 1) >= 9
            return (
              <div key={m.id} data-pick={pickKey({ kind: 'mask', id: m.id })} className={`tl-block text tl-mask ${m.kind} ${on ? 'on' : ''}`} style={{ ...blockAt(m.start, m.end), top: blurTop(blurRow.get(m.id) ?? 0), bottom: 'auto', height: BLUR_ROW }} onPointerDown={dragMask(m, 'move')} title="Drag to move it. Move and resize the box on the video.">
                <span className={`edge l ${on ? 'bar' : ''}`} onPointerDown={dragMask(m, 'l')} />
                <span className="tl-text">{MASK_TITLES[m.kind]}</span>
                {keyRoom && m.keys?.map((k) => (k.t >= m.start && k.t <= m.end ? <span key={k.t} className="mask-key" style={{ left: `${((k.t - m.start) / (m.end - m.start)) * 100}%` }} /> : null))}
                <span className={`edge r ${on ? 'bar' : ''}`} onPointerDown={dragMask(m, 'r')} />
              </div>
            )
          })}
        </div>

        <div className={`tl-lane sound ${focusView ? 'dim' : ''}${rowCls('sound')}`} style={{ height: SOUND_H, ...rowStyle('sound') }} onPointerDown={() => setSelected(null)}>
          {joinLines}
          {project.music.map((m) => {
            const end = musicEnd(m, len)
            const on = has('music', m.id)
            if (m.start >= len || (!on && !near(m.start, end))) return null
            return (
              <div
                key={m.id}
                data-pick={pickKey({ kind: 'music', id: m.id })}
                className={`tl-block glides music ${on ? 'on' : ''} ${fading?.id === m.id ? 'fading' : ''}`}
                style={{ ...blockAt(m.start, end), top: cueRow + 4 }}
                title="Music. Drag to move it, its ends to make it longer or shorter, the line for volume, the dots to fade."
                onPointerDown={dragMusic(m, 'move')}
              >
                <span className="tl-text">♪ {soundTitle(m.sound, p.library)}</span>
                <VolumeLine value={m.volume} max={1.5} onChange={(v) => patchMusic(m.id, { volume: v })} onGesture={p.onGesture} onTap={tapBlock({ kind: 'music', id: m.id }, m.start, end)} />
                <span className={`edge l ${on ? 'bar' : ''}`} title="Drag to start it later or sooner" onPointerDown={dragMusic(m, 'l')} />
                <span className={`edge r ${on ? 'bar' : ''}`} title="Drag to stop it sooner or later" onPointerDown={dragMusic(m, 'r')} />
                {fadeMarks('music', m, end - m.start)}
              </div>
            )
          })}
          {clips.map((c, i) =>
            c.edit.clickSound.on
              ? shownClicks(p.meta(c).clicks, c.edit)
                  .filter((k) => k.t >= c.edit.trim.start && k.t < c.edit.trim.end && !inSection(c.edit.cuts, k.t))
                  .map((k) => <span key={`${c.id}:${k.t}`} className="tl-clicksound" style={{ left: lp(P(i, k.t)) }} title="Click sound" />)
              : null,
          )}
          {project.sounds.map((c) => {
            if (c.t < 0 || c.t >= len) return null
            const on = has('sound', c.id)
            return (
              <div key={c.id} data-pick={pickKey({ kind: 'sound', id: c.id })} className={`tl-block glides cue ${on ? 'on' : ''}`} style={{ left: lp(c.t) }} onPointerDown={dragSound(c)} title="Drag to move it">
                <span className="tl-text">{soundTitle(c.sound, p.library)}</span>
              </div>
            )
          })}
        </div>

        </div>
        {rowDrag && !rowDrag.settle && <div className="row-shadow" style={{ top: landTop, height: rowH[rowDrag.id] }} />}

        {p.range && p.range.b > vs && p.range.a < vs + vlen && (
          <div className="tl-range" style={{ left: lp(Math.max(p.range.a, vs)), width: `${((Math.min(p.range.b, vs + vlen) - Math.max(p.range.a, vs)) / vlen) * 100}%` }}>
            <span className="tl-range-len">{rangeLen(p.range.b - p.range.a)}</span>
          </div>
        )}
        {hoverT !== null && !dragging && inV(hoverT) && (
          <div ref={hoverEl} className={`tl-hover ${hovering.current ? '' : 'line'}`} style={{ transform: hoverFree.current ? moved(hoverT) : headAt(hoverT) }}>
            {!hovering.current && <span className="tl-hover-time">{fmt(hoverT)}</span>}
          </div>
        )}
        <div className="tl-box" ref={boxRef} aria-hidden />
        {snap && inV(snap.t) && <div className={`tl-snap ${snap.hit ? 'hit' : ''}`} style={{ left: lp(snap.t) }} />}
        {(p.playing || inV(heldT ?? phT)) && (
          <>
            <div className="tl-playhead" ref={phLine} style={{ transform: headAt(heldT ?? phT), visibility: inV(heldT ?? phT) ? undefined : 'hidden' }} />
            <div
              className="tl-ph-grip"
              ref={phGrip}
              style={{ transform: headAt(heldT ?? phT), visibility: inV(heldT ?? phT) ? undefined : 'hidden' }}
              title="Drag to move the playhead"
              onPointerDown={(e) => {
                let at = playTimeAt(e.clientX)
                p.onSeek(at)
                track(
                  e,
                  (x) => p.onSeek((at = playTimeAt(x))),
                  () => focusClipAt(at),
                )
              }}
            />
          </>
        )}

        {selTile && w > 0 && !drag && !trim && card === `clip:${selTile.key}` && selTiles.length > 1 && (
          <ClipsPopover
            key={selTiles.map((t) => t.key).join(',')}
            tiles={selTiles}
            meta={p.meta}
            style={popPlace((selTile.start + selTile.end) / 2, mainBottom, Math.min(300, w))}
            laneTop={mainTop}
            patch={(f) => p.patchClips([...new Set(selTiles.map((t) => t.clip.id))], f)}
            onRemove={() => p.onDeleteTiles(selTiles.map((t) => t.key))}
          />
        )}
        {selTile && w > 0 && !drag && !trim && card === `clip:${selTile.key}` && selTiles.length <= 1 && (
          <ClipPopover
            key={selTile.key}
            tile={selTile}
            meta={p.meta(selTile.clip)}
            style={popPlace((selTile.start + selTile.end) / 2, mainBottom, Math.min(300, w))}
            laneTop={mainTop}
            onFit={(fit) => p.patchClip(selTile.clip.id, { fit })}
            onResetBox={() => p.patchClip(selTile.clip.id, { box: undefined })}
            onRemove={() => p.onDeleteTile(selTile)}
            onSound={(videoSound) => p.setClipEdit(selTile.clip.id, (e) => ({ ...e, videoSound }))}
            onTrackSound={(s, v) => p.patchClips([selTile.clip.id], (c) => withTrackSound(c, s, v))}
            onCleanVoice={(on) => p.patchClip(selTile.clip.id, { cleanVoice: on || undefined })}
            onColor={(color) => p.patchClip(selTile.clip.id, { color })}
            onAutoColor={p.onAutoColor && p.meta(selTile.clip).camera ? () => p.onAutoColor!(selTile.clip.id) : undefined}
            autoColoring={p.autoColoring}
          />
        )}
        {selJoin && w > 0 && (
          <JoinPopover
            key={selJoin.t.key}
            transition={selJoin.t.clip.transition}
            style={popPlace(selJoin.t.start, mainBottom, Math.min(300, w))}
            onTransition={(transition) => p.patchClip(selJoin.t.clip.id, { transition })}
            onAudio={p.onAudioTransition && p.meta(selJoin.t.clip).hasSound && selJoin.t.clip.edit.videoSound.on ? () => p.onAudioTransition!(selJoin.t.clip.id) : undefined}
            onPointerEnter={() => window.clearTimeout(joinTimer.current)}
            onPointerLeave={leaveJoin}
          />
        )}
        {selKey && w > 0 && p.onHideKey && (
          <KeyPopover
            key={selected!.id}
            label={selKey.label}
            at={selKey.at}
            hidden={selKey.hidden}
            style={popPlace(selKey.at, mainBottom, Math.min(300, w))}
            onHide={(hide) => p.onHideKey!(selKey.clip.id, selKey.t, hide)}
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
        {/* Out of the way while a zoom is dragged, back where it was when you let go. */}
        {selZoom && w > 0 && !(dragging && dragMoved) && (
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
            onRemove={() => deleteSel()}
          />
        )}
        {selSpeed && w > 0 && (
          <SpeedPopover
            key={`${clips[selSpeedIdx].id}:${selSpeed.id}`}
            rate={selSpeed.rate}
            mute={selSpeed.mute}
            onMute={(mute) => patchSpeed(clips[selSpeedIdx].id, selSpeed.id, { mute: mute || undefined })}
            style={(() => {
              const pos = speedPos(selSpeedIdx, selSpeed)
              return popPlace(pos ? (pos.pa + pos.pb) / 2 : p.time, speedTop + LANE_H)
            })()}
            onChange={(rate) => patchSpeed(clips[selSpeedIdx].id, selSpeed.id, { rate })}
          />
        )}
        {selLayer && w > 0 && !drag && card === `layer:${selLayer.id}` && (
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
            style={popPlace((selText.start + selText.end) / 2, textTop + textH, Math.min(TEXT_POP_W, w || TEXT_POP_W))}
            onChange={(patch) => patchText(selText.id, patch)}
            captions={p.captions?.popover(selText)}
          />
        )}
        {selMask && w > 0 && (
          <MaskPopover
            key={selMask.id}
            mask={selMask}
            aspect={p.picAspect(selMask.start)}
            time={phT}
            now={() => live.current.time}
            style={popPlace((selMask.start + selMask.end) / 2, textTop + textH, Math.min(MASK_POP_W, w || MASK_POP_W))}
            onChange={(f) => setProject((x) => ({ ...x, boxes: (x.boxes ?? []).map((b) => (b.id === selMask.id ? f(b) : b)) }))}
          />
        )}
        {selSound && w > 0 && (
          <SoundPopover
            key={selSound.id}
            cue={selSound}
            library={p.library}
            style={popPlace(selSound.t, soundTop + SOUND_H)}
            onChange={(patch) => setProject((x) => ({ ...x, sounds: x.sounds.map((s) => (s.id === selSound.id ? { ...s, ...patch } : s)) }))}
            onListen={p.onListen}
          />
        )}
        {selMarker && w > 0 && (
          <MarkerPopover
            key={selMarker.id}
            marker={selMarker}
            markers={p.markers}
            total={total}
            style={popPlace(selMarker.t, RULER_H, Math.min(300, w))}
            onLabel={(label) => p.setMarkers((ms) => ms.map((m) => (m.id === selMarker.id ? { ...m, label: label || undefined } : m)))}
          />
        )}
        {selAudio && w > 0 && (
          <ClipAudioPopover
            key={selAudio.id}
            audio={selAudio}
            name={`${p.layerMedia(selAudio.media)?.name ?? selAudio.media}’s sound`}
            style={popPlace((selAudio.start + Math.min(selAudio.end, total)) / 2, shownTops.audio + AUDIO_H)}
            onChange={(patch) => patchAudio(selAudio.id, patch)}
          />
        )}
        {selMusic && w > 0 && (
          <MusicPopover
            key={selMusic.id}
            music={selMusic}
            library={p.library}
            style={popPlace((selMusic.start + musicEnd(selMusic, total)) / 2, soundTop + SOUND_H)}
            onChange={(patch) => patchMusic(selMusic.id, patch)}
            onListen={p.onListen}
          />
        )}
      </div>
      {ghost &&
        createPortal(
          <div
            ref={ghostEl}
            className={`drag-ghost ${ghost.layer ? 'layer' : ''} ${ghost.count > 1 ? 'stack' : ''} ${ghost.back ? 'back' : ''} ${light ? 'light' : ''}`}
            data-ox={ghost.ox}
            data-oy={ghost.oy}
            style={{ width: ghost.w, height: ghost.h, transform: `translate(${ghostAt.current.x - ghost.ox}px, ${ghostAt.current.y - ghost.oy}px)` }}
            aria-hidden
          >
            {ghost.src && ghost.t !== undefined && <ClipThumb src={ghost.src} t={ghost.t} />}
            {ghost.count > 1 && <span className="drag-count">{ghost.count}</span>}
          </div>,
          document.body,
        )}
      {rowMenu && (
        <ContextMenu
          x={rowMenu.x}
          y={rowMenu.y}
          label="Timeline rows"
          onClose={() => setRowMenu(null)}
          items={[{ label: 'Reset row order', disabled: sameOrder(rowOrder, ROW_IDS), onPick: () => keepOrder(ROW_IDS) }]}
        />
      )}
    </div>
  )
}

const FITS = [
  { id: 'blur', title: 'Blur', note: 'On a blurred, enlarged copy of itself' },
  { id: 'bars', title: 'Black bars', note: 'On black' },
  { id: 'crop', title: 'Crop', note: 'Cropped to fill the frame' },
] as const

// A card under the clip row that would run past the bottom of the window (or of the scrolling
// area it's in) opens upward instead, above the row, when there's room there.
function useOpenUp(ref: React.RefObject<HTMLDivElement | null>, style: React.CSSProperties, laneTop: number) {
  useLayoutEffect(() => {
    const el = ref.current
    const down = Number(style.top)
    if (!el || !Number.isFinite(down)) return
    el.style.top = `${down}px`
    el.classList.remove('up')
    const r = el.getBoundingClientRect()
    const area = el.closest('main')?.getBoundingClientRect()
    const bottom = Math.min(window.innerHeight, area?.bottom ?? Infinity) - 8
    if (r.bottom <= bottom) return
    const shift = laneTop - 8 - el.offsetHeight - down
    if (r.top + shift < Math.max(8, area?.top ?? 0)) return
    el.style.top = `${down + shift}px`
    el.classList.add('up')
  })
}

// A clip's settings card (double-click a clip, or its ⋯): its sound (volume, clean up voice) if
// it has any, how it fits the frame if that matters, its colour, its size on the video, remove.
function ClipPopover(props: {
  tile: Tile
  meta: ClipMeta
  style: React.CSSProperties
  laneTop: number
  onFit: (fit: ClipState['fit']) => void
  onResetBox: () => void
  onRemove: () => void
  onSound: (s: EditState['videoSound']) => void
  onTrackSound: (s: TrackSource, v: EditState['videoSound']) => void
  onCleanVoice: (on: boolean) => void
  onColor: (c: ClipColor | undefined) => void
  onAutoColor?: () => void
  autoColoring?: boolean
}) {
  const { tile, meta } = props
  const ref = useReveal()
  useOpenUp(ref, props.style, props.laneTop)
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
      {meta.tracks?.length ? <TakeSoundRows clip={c} tracks={meta.tracks} onChange={props.onTrackSound} /> : null}
      {(meta.hasSound || meta.tracks?.includes('mic')) && (
        <div className="pop-sound">
          {meta.hasSound && (
            <>
              <Toggle on={vs.on} onChange={(on) => props.onSound({ ...vs, on })} label={vs.on ? 'Sound on' : 'Muted'} />
              <div data-disabled={!vs.on}>
                <Slider label="Volume" value={Math.round(vs.volume * 100)} min={0} max={100} step={10} unit="%" onChange={(v) => props.onSound({ ...vs, volume: Math.round(v) / 100 })} />
              </div>
            </>
          )}
          <label
            className="check"
            data-disabled={meta.hasSound ? !vs.on : !trackSound(c.edit, 'mic').on}
            title="Takes out background hiss and hum, and low rumble, from this clip's sound in the export. The preview plays it as recorded."
          >
            <input type="checkbox" checked={!!c.cleanVoice} onChange={(e) => props.onCleanVoice(e.target.checked)} />
            Clean up voice
          </label>
        </div>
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
            <div className="pop-color-actions">
              {props.onAutoColor && (
                <button
                  className="reset-btn"
                  onClick={props.onAutoColor}
                  disabled={props.autoColoring}
                  title="Evens out this clip's exposure and white balance, gently. ⌘Z undoes it."
                >
                  {props.autoColoring ? 'Auto…' : 'Auto'}
                </button>
              )}
              {hasColor(c.color) && (
                <button className="reset-btn" onClick={() => props.onColor(undefined)}>
                  Reset colour
                </button>
              )}
            </div>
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
    </div>
  )
}

// The settings card for several selected clips ("3 clips"): the same controls, applied to them
// all. Where they differ, a control shows as mixed (no chip lit, a dash, the switch half way)
// until you set it.
function ClipsPopover(props: {
  tiles: Tile[]
  meta: (c: ClipState) => ClipMeta
  style: React.CSSProperties
  laneTop: number
  patch: (f: (c: ClipState) => ClipState) => void
  onRemove: () => void
}) {
  const ref = useReveal()
  useOpenUp(ref, props.style, props.laneTop)
  const clips = [...new Map(props.tiles.map((t) => [t.clip.id, t.clip])).values()]
  const metas = clips.map(props.meta)
  const same = <T,>(f: (c: ClipState) => T): T | undefined => {
    const v = f(clips[0])
    return clips.every((c) => f(c) === v) ? v : undefined
  }
  const anyFit = metas.some((m) => m.needsFit)
  const sounding = clips.filter((_, n) => metas[n].hasSound)
  const fit = same((c) => c.fit)
  const soundOn = sounding.length ? sounding.every((c) => c.edit.videoSound.on) : false
  const soundMixed = sounding.length > 0 && !soundOn && sounding.some((c) => c.edit.videoSound.on)
  const vol = sounding.length ? sounding[0].edit.videoSound.volume : 1
  const volMixed = sounding.some((c) => Math.abs(c.edit.videoSound.volume - vol) > 1e-6)
  const clean = sounding.every((c) => !!c.cleanVoice)
  const cleanMixed = !clean && sounding.some((c) => !!c.cleanVoice)
  const [colorOpen, setColorOpen] = useState(clips.some((c) => hasColor(c.color)))
  const len = props.tiles.reduce((a, t) => a + t.end - t.start, 0)
  // Only the clips with sound change when their sound settings do.
  const withSound = (f: (c: ClipState) => ClipState) => props.patch((c) => (props.meta(c).hasSound ? f(c) : c))
  const cleanRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (cleanRef.current) cleanRef.current.indeterminate = cleanMixed
  }, [cleanMixed])
  return (
    <div className="tl-pop clip-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong className="layer-pop-title">{props.tiles.length} clips</strong>
        <span className="muted small">{len.toFixed(1)}s</span>
      </div>
      {anyFit && (
        <div className="chips" role="group" aria-label="How these clips fit the frame">
          <span className="muted small chip-label">Fit</span>
          {FITS.map((f) => (
            <button key={f.id} className={fit === f.id ? 'on' : ''} title={f.note} onClick={() => props.patch((c) => ({ ...c, fit: f.id }))}>
              {f.title}
            </button>
          ))}
        </div>
      )}
      {sounding.length > 0 && (
        <div className="pop-sound">
          <Toggle
            on={soundOn}
            mixed={soundMixed}
            onChange={(on) => withSound((c) => ({ ...c, edit: { ...c.edit, videoSound: { ...c.edit.videoSound, on } } }))}
            label={soundMixed ? 'Some muted' : soundOn ? 'Sound on' : 'Muted'}
          />
          <div data-disabled={!soundOn && !soundMixed}>
            <Slider
              label="Volume"
              value={Math.round(vol * 100)}
              mixed={volMixed}
              min={0}
              max={Math.max(100, Math.round(vol * 100))}
              step={10}
              unit="%"
              onChange={(v) => withSound((c) => ({ ...c, edit: { ...c.edit, videoSound: { ...c.edit.videoSound, volume: Math.round(v) / 100 } } }))}
            />
          </div>
          <label className="check" data-disabled={!soundOn && !soundMixed} title="Takes out background hiss and hum, and low rumble, from these clips' sound in the export. The preview plays it as recorded.">
            <input
              ref={cleanRef}
              type="checkbox"
              checked={clean}
              onChange={(e) => {
                const on = cleanMixed ? true : e.target.checked
                withSound((c) => {
                  const n = { ...c }
                  if (on) n.cleanVoice = true
                  else delete n.cleanVoice
                  return n
                })
              }}
            />
            Clean up voice
          </label>
        </div>
      )}
      <div className="pop-color">
        <button className={`color-toggle ${colorOpen ? 'open' : ''}`} aria-expanded={colorOpen} onClick={() => setColorOpen((o) => !o)}>
          <svg className="caret" viewBox="0 0 12 12" aria-hidden>
            <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          Colour
          {clips.some((c) => hasColor(c.color)) && <span className="muted small">adjusted</span>}
        </button>
        {colorOpen && (
          <>
            <div className="pop-quad">
              {COLOR_KEYS.map((k) => {
                const v = clips[0].color?.[k] ?? 0
                const mixed = clips.some((c) => (c.color?.[k] ?? 0) !== v)
                return (
                  <Slider
                    key={k}
                    label={k[0].toUpperCase() + k.slice(1)}
                    value={v}
                    mixed={mixed}
                    min={-100}
                    max={100}
                    step={10}
                    unit=""
                    onChange={(x) =>
                      props.patch((c) => {
                        const color = normalizeColor({ ...(c.color ?? {}), [k]: x })
                        const n = { ...c }
                        if (color) n.color = color
                        else delete n.color
                        return n
                      })
                    }
                  />
                )
              })}
            </div>
            {clips.some((c) => hasColor(c.color)) && (
              <button
                className="reset-btn"
                onClick={() =>
                  props.patch((c) => {
                    const n = { ...c }
                    delete n.color
                    return n
                  })
                }
              >
                Reset colour
              </button>
            )}
          </>
        )}
      </div>
      <div className="pop-actions">
        {clips.some((c) => c.box) && (
          <button
            onClick={() =>
              props.patch((c) => {
                const n = { ...c }
                delete n.box
                return n
              })
            }
            title="Make them fill the frame again"
          >
            Full size
          </button>
        )}
        <button onClick={props.onRemove} title="Take these out of the video (Delete). Undo brings them back.">
          Remove {props.tiles.length}
        </button>
      </div>
    </div>
  )
}

// A marker's pop-up: its name, which is its YouTube chapter title, and Copy chapters (every
// marker as a chapter list for the video's description), with what YouTube would refuse.
function MarkerPopover(props: { marker: Marker; markers: Marker[]; total: number; style: React.CSSProperties; onLabel: (label: string) => void }) {
  const ref = useReveal(props.style)
  const [copied, setCopied] = useState(false)
  const ch = chapters(props.markers, props.total)
  return (
    <div className="tl-pop marker-pop" style={props.style} ref={ref} onPointerDown={(e) => e.stopPropagation()}>
      <div className="pop-head">
        <strong>Marker</strong>
        <span className="muted small">{chapterTime(props.marker.t)}</span>
      </div>
      <input
        className="text"
        type="text"
        aria-label="Chapter name"
        placeholder="Chapter name"
        value={props.marker.label ?? ''}
        onChange={(e) => props.onLabel(e.target.value)}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <div className="row-actions">
        <button
          className="reset-btn"
          onClick={() => {
            void navigator.clipboard.writeText(ch.text).then(() => setCopied(true))
          }}
          title={ch.text}
        >
          {copied ? 'Copied' : 'Copy chapters'}
        </button>
      </div>
      {ch.problems.map((x) => (
        <p key={x} className="muted small pop-hint warn">
          {x}
        </p>
      ))}
    </div>
  )
}

const TRANSITIONS: { id: TransitionKind | 'none'; title: string; note: string }[] = [
  { id: 'none', title: 'None', note: 'A straight cut' },
  { id: 'dissolve', title: 'Dissolve', note: 'One clip fades into the next' },
  { id: 'dip', title: 'Dip to black', note: 'Fades to black and back up' },
]

// The pop-up of a join between two clips: its transition. (A cut inside a clip has its own
// hover card, with Undo cut.)
function JoinPopover(props: {
  transition: Transition | undefined
  style: React.CSSProperties
  onTransition: (t: Transition | undefined) => void
  onAudio?: () => void // the next clip's first words start under this one (voice.ts)
  // Opened by hovering the join: it stays while the pointer is on it (or on its way to it).
  onPointerEnter?: () => void
  onPointerLeave?: () => void
}) {
  const ref = useReveal(props.style)
  const t = props.transition
  const look = t && t.kind !== 'cut' ? t : undefined
  // A change keeps the sound shifts; a straight cut with none is no transition at all.
  const set = (patch: Partial<Transition>) => props.onTransition(normalizeTransition({ kind: 'cut', duration: 0, ...t, ...patch }))
  return (
    <div className="tl-pop join-pop" style={props.style} ref={ref} onPointerEnter={props.onPointerEnter} onPointerLeave={props.onPointerLeave} onPointerDown={(e) => e.stopPropagation()}>
      <div className="pop-head">
        <strong>Transition</strong>
        {look && <span className="muted small">{look.duration.toFixed(1)}s</span>}
      </div>
      <div className="chips" role="group" aria-label="Transition">
        {TRANSITIONS.map((x) => (
          <button
            key={x.id}
            className={(look?.kind ?? 'none') === x.id ? 'on' : ''}
            title={x.note}
            onClick={() => set(x.id === 'none' ? { kind: 'cut', duration: 0 } : { kind: x.id, duration: look?.duration ?? DEFAULT_TRANSITION_SECONDS })}
          >
            {x.title}
          </button>
        ))}
      </div>
      {props.onAudio && (
        <div className="row-actions">
          <button className="reset-btn" onClick={props.onAudio} title="The next clip's first words start before its picture, with no dead air">
            Audio transition
          </button>
        </div>
      )}
      <div className="pop-fields">
        {look && <Slider label="Length" value={look.duration} min={0.2} max={2} step={0.1} unit="s" onChange={(duration) => set({ duration })} />}
        <Slider label="Sound starts early" value={t?.soundEarly ?? 0} min={0} max={SOUND_SHIFT_MAX} step={0.25} unit="s" onChange={(soundEarly) => set({ soundEarly })} />
        <Slider label="Sound runs on" value={t?.soundLate ?? 0} min={0} max={SOUND_SHIFT_MAX} step={0.25} unit="s" onChange={(soundLate) => set({ soundLate })} />
      </div>
    </div>
  )
}

// The little mark on a join between clips: a straight cut, a dissolve or a dip to black.
function JoinGlyph({ kind }: { kind: TransitionKind | 'none' }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden>
      {kind === 'dissolve' && <path d="M1.5 10.5 10.5 1.5" />}
      {kind === 'dip' && <path d="M1.5 2.5 6 9.5l4.5-7" />}
      {kind === 'none' && <path d="M6 2.5v7" />}
    </svg>
  )
}

// Skimming: a playhead with a pointer beside it. Snapping: a magnet.
function SkimGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 2v12" />
      <path d="M8.5 6.5v6l1.6-1.5 1.2 2.6 1.3-.6-1.2-2.5h2.2z" />
    </svg>
  )
}
function SnapGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3.5 2.5v5.5a4.5 4.5 0 0 0 9 0V2.5H10v5.5a2 2 0 0 1-4 0V2.5z" />
      <path d="M3.5 5h2.5M10 5h2.5" />
    </svg>
  )
}
// A range's length for its label: tenths of a second, minutes past a minute.
const rangeLen = (d: number) => (d < 60 ? `${d.toFixed(1)}s` : `${Math.floor(d / 60)}:${(d % 60).toFixed(1).padStart(4, '0')}`)

function SunGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
      <circle cx="8" cy="8" r="3" />
      <path d="M8 1.75v1.5M8 12.75v1.5M1.75 8h1.5M12.75 8h1.5M3.6 3.6l1.05 1.05M11.35 11.35l1.05 1.05M3.6 12.4l1.05-1.05M11.35 4.65l1.05-1.05" />
    </svg>
  )
}
function MoonGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round">
      <path d="M13.25 9.6A5.5 5.5 0 0 1 6.4 2.75a5.5 5.5 0 1 0 6.85 6.85z" />
    </svg>
  )
}

// A picture: where videos and images can be dropped.
function MediaGlyph() {
  return (
    <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
      <rect x="2.5" y="4" width="15" height="12" rx="2" />
      <circle cx="7" cy="8.25" r="1.4" />
      <path d="M2.75 14.25 7.5 10.5l3 2.5 2.75-2.25 4.25 3.5" />
    </svg>
  )
}

// Six dots (⋮⋮) beside a row's name: you can pick the row up and move it.
function GripGlyph() {
  return (
    <svg viewBox="0 0 8 12" width="8" height="12" aria-hidden fill="currentColor">
      {[1.5, 6].map((x) => [1.5, 6, 10.5].map((y) => <circle key={`${x}${y}`} cx={x + 0.5} cy={y} r="1.1" />))}
    </svg>
  )
}

// The ⋯ on a selected clip or layer: opens its settings.
function MoreGlyph() {
  return (
    <svg viewBox="0 0 16 16" aria-hidden>
      <circle cx="3.5" cy="8" r="1.4" />
      <circle cx="8" cy="8" r="1.4" />
      <circle cx="12.5" cy="8" r="1.4" />
    </svg>
  )
}

// A click's pop-up: take a click you didn't mean out of the video, or bring it back.
function ClickPopover(props: { at: number; hidden: boolean; style: React.CSSProperties; onHide: (hide: boolean) => void }) {
  const ref = useReveal(props.style)
  return (
    <div className="tl-pop click-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Click at {fmt(props.at)}</strong>
        <span className="muted small">{props.hidden ? 'Taken out' : 'Shown'}</span>
      </div>
      <div className="pop-actions">
        <button onClick={() => props.onHide(!props.hidden)}>{props.hidden ? 'Bring it back' : 'Take out this click'}</button>
      </div>
    </div>
  )
}

function blurField() {
  const el = document.activeElement as HTMLElement | null
  if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) el.blur()
}

// A tile's filmstrip, like Final Cut's: frames at their own shape (never stretched or cropped),
// side by side across the tile, each one showing the moment at its middle. Frames are made at
// the tile's height in device pixels, so they're drawn 1:1 (sharp on a Retina screen), and only
// for the part of the tile in view. Zooming in asks for more frames; until a new one is ready its
// slot shows the nearest frame already made, so nothing flickers blank.
// `from`: the recording time the pictures are counted from. While a clip's start is dragged it's where the clip began, so
// the edge passes over pictures that hold still. Otherwise they start at the clip's own edge.
function Filmstrip({ src, a, b, widthPx, leftPx, viewPx, from }: { src: string; a: number; b: number; widthPx: number; leftPx: number; viewPx: number; from?: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [box, setBox] = useState({ h: 0, aspect: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const read = () => setBox((o) => (o.h === el.clientHeight ? o : { ...o, h: el.clientHeight }))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useEffect(() => {
    let dead = false
    void aspectOf(src).then((r) => !dead && r && setBox((o) => ({ ...o, aspect: r })))
    return () => {
      dead = true
    }
  }, [src])
  const fw = box.h * (box.aspect || 16 / 9)
  const slots = filmSlots({ a, b, widthPx, leftPx, viewPx, frameW: fw, from })
  return (
    <span className="ptl-strip" ref={ref}>
      {box.h > 0 &&
        // Whole pixels, so two pictures meet without a dark line of the tile between them.
        slots.map((sl) => <FilmFrame key={sl.k} src={src} t={sl.t} h={box.h} a={a} b={b} step={frameStep(((b - a) / widthPx) * fw)} style={{ left: Math.round(sl.x), width: Math.round(sl.x + fw) - Math.round(sl.x) }} />)}
    </span>
  )
}

function FilmFrame({ src, t, h, a, b, step, style }: { src: string; t: number; h: number; a: number; b: number; step: number; style: React.CSSProperties }) {
  // At least the height the server's come at, so the ones made here are as sharp and are used at every row height.
  const px = Math.max(STRIP_H, frameHeight(h))
  const [url, setUrl] = useState<string | null>(() => frameNow(src, t, px) ?? nearestFrame(src, t, px))
  useEffect(() => {
    const ready = frameNow(src, t, px)
    if (ready) return setUrl(ready)
    const near = nearestFrame(src, t, px)
    if (near) setUrl(near)
    // One with nothing to show yet (the project just opened) is asked for at once.
    if (!near) return requestFrame(src, t, px, setUrl, { a, b, step })
    // Zooming passes through many sizes on the way: only one it stops at gets new pictures made.
    let undo: (() => void) | undefined
    const id = window.setTimeout(() => (undo = requestFrame(src, t, px, setUrl, { a, b, step })), 120)
    return () => {
      window.clearTimeout(id)
      undo?.()
    }
    // A trim changes a and b with every move; the frame asked for is what matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, t, px])
  return <span className="ptl-frame" style={url ? { ...style, backgroundImage: `url(${url})` } : style} />
}

// One frame of a clip as a background, repeated across (a layer of a still, the lifted copy).
export function ClipThumb({ src, t }: { src: string; t: number }) {
  const ref = useRef<HTMLSpanElement>(null)
  const [h, setH] = useState(0)
  useLayoutEffect(() => setH(ref.current?.clientHeight ?? 0), [])
  const px = frameHeight(h || 60)
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!h) return
    const ready = frameNow(src, t, px)
    if (ready) return setUrl(ready)
    return requestFrame(src, t, px, setUrl)
  }, [src, t, px, h])
  return <span className="ptl-thumb" ref={ref} style={url ? { backgroundImage: `url(${url})` } : undefined} />
}

// The volume line across a block's sound, like iMovie and Final Cut: drag it up or down to make
// it louder or quieter (Shift for finer steps), with the level shown while you drag. Its height
// on the block is the volume, from silent at the bottom to `max` at the top. The whole drag is
// one undo step. A muted one shows dashed.
function VolumeLine(props: { value: number; max?: number; muted?: boolean; label?: string; onChange: (v: number) => void; onGesture?: (on: boolean) => void; onTap?: (at: { clientX: number; altKey: boolean }) => void }) {
  const max = props.max ?? 1
  const [drag, setDrag] = useState<number | null>(null)
  const v = drag ?? props.value
  const f = clamp(v / max, 0, 1)
  const live = useRef(props)
  live.current = props
  const press = (e: React.PointerEvent<HTMLSpanElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    blurField()
    const el = e.currentTarget
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      // A synthetic press can't be captured; the listeners below still work.
    }
    const box = el.parentElement!.getBoundingClientRect()
    // 1% a pixel, at least (on a short block the line moves less than the pointer), Shift a quarter.
    const per = max / Math.max(100, box.height - 8)
    const v0 = live.current.value
    const tap = { clientX: e.clientX, altKey: e.altKey }
    let y0 = e.clientY
    let base = v0
    let shift = e.shiftKey
    let last = v0
    live.current.onGesture?.(true)
    setDrag(v0)
    const mv = (ev: PointerEvent) => {
      if (ev.shiftKey !== shift) {
        // Switching fine steps on or off carries on from where the line is.
        base = last
        y0 = ev.clientY
        shift = ev.shiftKey
      }
      const next = Math.round(clamp(base - (ev.clientY - y0) * per * (shift ? 0.25 : 1), 0, Math.max(max, v0)) * 100) / 100
      if (next === last) return
      last = next
      setDrag(next)
      live.current.onChange(next)
    }
    // The line holds the pointer, so its own listeners get every move, even off the block.
    // (Not window ones: a move over the timeline would never reach them past React.)
    let done = false
    const up = () => {
      if (done) return
      done = true
      el.removeEventListener('pointermove', mv)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      live.current.onGesture?.(false)
      if (last === v0) live.current.onTap?.(tap) // a click, not a drag: it picks the block
    }
    el.addEventListener('pointermove', mv)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    window.addEventListener('pointerup', up)
  }
  return (
    <span
      className={`vol-line ${drag !== null ? 'dragging' : ''} ${props.muted ? 'muted' : ''}`}
      style={{ top: `calc(4px + (100% - 8px) * ${(1 - f).toFixed(4)})` }}
      title={`${props.label ?? 'Volume'} ${volumeLabel(v)}. Drag up or down (Shift: finer)`}
      onPointerDown={press}
    >
      {drag !== null && <span className="vol-readout">{volumeLabel(v)}</span>}
    </span>
  )
}
