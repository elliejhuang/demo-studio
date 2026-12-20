import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { avatarOf, BrowserHeader, type Avatar, type AvatarKind, type Cover } from './Chrome'
import { AudioEngine, audioPlan, clipGainAt, normalizeMusic, OverhangPlayer, type AudioPlan, type ClickSound, type LibraryItem, type SoundCue, type SoundId } from './audio'
import { AudioPanel, type ClicksSetting } from './AudioPanel'
import { fmt, frameTimes, inSection, keptRuns, normalizeTrim, outputTime, rateAt, type EditState, type Section, type SpeedSection } from './edit'
import { importFile, MEDIA_HINT, pickMedia } from './importing'
import { clipAudioPlays, clipAudioSources, detachAudio, normalizeClipAudio, type ClipAudio, type SoundInfo } from './detach'
import { BoxGrid, BoxHandles, BoxMover, dragBox, useDismiss, type BoxDrag, type Corner, type Guides } from './Layers'
import {
  DEFAULT_LOOK,
  GRADIENT_PRESETS,
  backgroundCss,
  imageLayer,
  frameLayout,
  lookSettingsOf,
  RATIOS,
  type BackgroundKind,
  type LookSettings,
} from './look'
import { ProjectTimeline, type ClipMeta, type LayerMedia } from './ProjectTimeline'
import { EXPORT_RATES, clipRangeAt, matchFps, rippleDelete, shiftPoint, shiftSpan, shiftSpeed, trimToPlayhead } from './editing'
import { clipRate, moveTileEdge, rearrange, segsOf, selectionAfterSplit, splitClip, tileEdgeAt, tilesOf, uniformRate, wholeClipSpeed, type ClipState, type Seg, type Tile } from './clipOps'
import {
  assignTracks,
  clicksIn,
  clipRect,
  drawOrder,
  fillClipEdit,
  fitInBox,
  followFootage,
  freeTrack,
  layerShows,
  layerSourceTime,
  layout,
  layoutBoxes,
  locate,
  mainBoxAt,
  openClip,
  shownClicks,
  zoomEnd,
  zoomsOn,
  type Layout,
} from './sequence.js'
import { pickedOf, selIds, toggleSel, togglePick, zoomOfSel, type Sel } from './Timeline'
import { normalizeOverlay, overlayOpacity, TEXT_TEMPLATES, type TextOverlay } from './overlay'
import { TextLayer } from './TextLayer'
import {
  CUSTOM_MAX,
  CUSTOM_MIN,
  CUSTOM_STEP,
  lengthsLabel,
  normalizeCustom,
  pauseLengths,
  PAUSE_DB,
  PAUSE_MODES,
  QUIET_MIN,
  readCustomPause,
  readPauseMode,
  saveCustomPause,
  savePauseMode,
  talkPauses,
  type CustomPause,
  type PauseMode,
  type Quiet,
} from './pauses'
import { paintGrain, GRAIN_STYLE } from './grain'
import { EndScreenGuides } from './EndScreen'
import { FillChoice, LookExtras, PresetRow } from './VlogTools'
import { applyPreset, appliedPreset, withFill, type PresetId, type PresetState } from './presets'
import { END_SCREEN_SECONDS, endScreenImage } from './EndScreen'
import { SCENE_LEVELS, SCENE_NORMAL, sceneCuts, type SceneScore } from './scenes'
import { useCaptions } from './CaptionsPanel'
import {
  DEFAULT_FADE_SECONDS,
  LOOKS,
  autoColor,
  blackAt,
  ghostAt,
  ghostSoon,
  masterGainAt,
  normalizeColor,
  normalizeTransition,
  pictureFilter,
  type FrameStats,
  transitionWindows,
  warmthMatrix,
  warmthId,
  warmthsInUse,
  type Fades,
  type Ghost,
} from './vlog'
import {
  migrateProject,
  type Box,
  type Clip,
  type ClipFit,
  type EventsFile,
  type Layer,
  type LayerLayout,
  type Marker,
  type ProjectEdit,
  type ProjectFile,
  type ReviewComment,
  type ReviewStatus,
  type StudioEvent,
} from './types'
import { Versions } from './Versions'
import { deviceGeometry, devicePlacement, normalizeDevice, screenCorners, type DeviceFrame, type DeviceKind } from './device'
import { DeviceBezel, DeviceShadow } from './DeviceFrame'
import { areaToMask, maskAt, maskToArea, MASK_SECONDS, MASK_TITLES, normalizeMask, type MaskBox, type MaskKind } from './masks'
import { MaskLayer, paintMasks } from './MaskLayer'
import { quietParts, savedBy, QUIET, type Motion } from './quiet'
import { defaultFrom, newClipFrame, newProjectLook, saveDefaultLook, savedDefault } from './defaultLook'
import { GIF_SIZES, gifEstimate, sizeLabel } from './gif'
import { shortcutLetter, typingIn } from './keys'
import { AlertGlyph, CheckGlyph, ColorSwatch, ContextMenu, CopyGlyph, CrossGlyph, ExportGlyph, FolderGlyph, Slider, SwitchRow, Toggle, type MenuItem } from './ui'
import {
  DEFAULT_ZOOM,
  activeFocus,
  cameraAt,
  cameraTransform,
  newId,
  shrinkBox,
  ZOOM_MAX,
  ZOOM_MIN,
  resolveZoom,
  fitZoom,
  zoomFits,
  zoomSpan,
  zoomsFromClicks,
  type Camera,
  type ClickPoint,
  type Zoom,
  type ZoomSettings,
  zoomSettingsOf,
} from './zoom'
import { PLAIN_CURSOR, SIZE_MAX, SIZE_MIN, SMOOTHINGS, cursorPos, cursorState, cursorTypeAt, drawCursor, type CursorSettings } from './cursor'
import {
  KEY_SIZE_MAX,
  KEY_SIZE_MIN,
  RecorderAudio,
  bubbleLayer,
  bubbleOrigin,
  bubbleScale,
  followTime,
  hideKey,
  keyCaps,
  keyPillAt,
  keySettingsOf,
  keysOf,
  recTracks,
  trackSound,
  withTrackSound,
  type KeySettings,
} from './recorder'
import './recorder.css'
import './stylepanel.css'

const RIPPLE_SECONDS = 0.6
// Seeks a paused video without piling seeks up (skimming fast, or far zoomed out): while one is
// still landing only the newest time is kept, and it goes once that one lands. A time set
// directly in between (play, a click) wins and the kept one is dropped.
const nextSeek = new WeakMap<HTMLVideoElement, { asked: number; next: number }>()
function seekLatest(el: HTMLVideoElement, t: number) {
  const q = nextSeek.get(el)
  if (el.seeking && q) {
    q.next = t
    return
  }
  if (el.seeking) {
    const asked = el.currentTime
    nextSeek.set(el, { asked, next: t })
    el.addEventListener(
      'seeked',
      () => {
        const w = nextSeek.get(el)
        nextSeek.delete(el)
        if (w && Math.abs(el.currentTime - w.asked) < 1e-3 && Math.abs(el.currentTime - w.next) > 1e-3) seekLatest(el, w.next)
      },
      { once: true },
    )
    return
  }
  el.currentTime = t
}


// The parts of a to b that aren't cut already.
function uncut(cuts: Section[], a: number, b: number) {
  let parts = b > a ? [{ a, b }] : []
  for (const c of cuts)
    parts = parts.flatMap((p) => (c.end <= p.a || c.start >= p.b ? [p] : [...(c.start > p.a ? [{ a: p.a, b: c.start }] : []), ...(c.end < p.b ? [{ a: c.end, b: p.b }] : [])]))
  return parts
}
// Video elements kept loaded at once: the clip playing, the next one, and one more.
const POOL = 3

type PointerEvent_ = Extract<StudioEvent, { type: 'move' | 'down' | 'up' }>

type Mode = 'edit' | 'style'

function cursorAt(moves: PointerEvent_[], t: number) {
  let lo = 0
  let hi = moves.length - 1
  if (hi < 0) return null
  if (t <= moves[0].t) return moves[0]
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (moves[mid].t <= t) lo = mid
    else hi = mid - 1
  }
  const a = moves[lo]
  const b = moves[Math.min(lo + 1, moves.length - 1)]
  if (a === b || b.t === a.t) return a
  const k = (t - a.t) / (b.t - a.t)
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k }
}

type SaveState = 'saved' | 'dirty' | 'saving' | 'error'

// Slack for range checks during playback (seconds); see the draw loop.
const EDGE = 0.06

// The export view drives the preview frame by frame through this hook.
declare global {
  interface Window {
    // Lets the sidebar save pending edits before it renames the project.
    __studioSave?: () => Promise<boolean>
    __studio?: {
      ready: Promise<void>
      aspect: number
      // One entry per frame of the finished video: its project time.
      frameTimes: (fps: number) => number[]
      // Shows frame k of the list frameTimes made; `sub` moves the camera, cursor and text
      // that many frames on (motion blur's sub-frames; the recording stays on frame k).
      // `quick`: frame k is already showing, only move them.
      renderFrame: (k: number, sub?: number, quick?: boolean) => Promise<void>
      moving: (k: number, shutter: number) => number
      // Shows the frame at project time T (Save frame as PNG).
      renderAt: (T: number) => Promise<void>
      audioPlan: () => AudioPlan
    }
  }
}

interface ExportState {
  state: 'idle' | 'running' | 'done' | 'error' | 'cancelled'
  name?: string
  done?: number
  total?: number
  file?: string
  error?: string
  phase?: 'audio' | 'gif'
  credits?: string[]
}

// Examples shown under Comments. Each one is something the review agent can really do.
// Export sizes: the longest side of the MP4.
const EXPORT_SIZES = [
  { width: 1280, title: '720p' },
  { width: 1920, title: 'Standard' },
  { width: 2560, title: 'Large' },
  { width: 3840, title: '4K' },
]

const AVATAR_KINDS: { id: AvatarKind; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'dot', label: 'Colour dot' },
  { id: 'initial', label: 'Initial' },
  { id: 'image', label: 'Image' },
]


// Everything that moves together when clips change: text, sounds, comments and markers
// follow the footage they're on (see followFootage in sequence.js).
interface Doc {
  clips: ClipState[]
  edit: ProjectEdit
  comments: ReviewComment[]
  markers: Marker[]
  // Recordings shown on top of the main sequence, in project time. They follow their
  // footage like text does, keeping their length.
  layers: Layer[]
  // Fades from and to black at the ends of the video.
  fades?: Fades
  // Loudness normalisation in the export (left out: on).
  loudness?: boolean
}

interface MediaInfo {
  data: EventsFile
  pointer: PointerEvent_[]
  realClicks: ClickPoint[]
  testClicks: ClickPoint[]
}

function readMedia(data: EventsFile): MediaInfo {
  const pointer = data.events.filter((e): e is PointerEvent_ => e.type === 'move' || e.type === 'down' || e.type === 'up')
  const { real, test } = clicksIn(data)
  return { data, pointer, realClicks: real, testClicks: test }
}

function defaultCover(data: EventsFile): Cover {
  const title = data.source.title ?? ''
  return {
    enabled: /chrome|safari|firefox|arc|edge|brave|browser/i.test(data.source.app ?? ''),
    height: 13,
    theme: 'light',
    label: title,
    url: title ? `${title.toLowerCase().replace(/[^a-z0-9]+/g, '')}.com` : '',
  }
}

// The narrowest the columns beside the video can be (the name, Edit / Style, and icon buttons for
// Export and the rest), and the gap between them and the video.
const SIDE_MIN = 96 // room for the tools column beside the video
const SIDE_GAP = 12
// The video and the timeline are one column, one width. It's what the video gets (no taller than its
// share of the window), but never narrower than this, so a tall video doesn't squeeze the timeline.
// The video's width: what its height allows (a tall one is narrow), never wider than the room. The timeline under it is always the full width.
const colWidth = (room: number, ideal: number) => Math.min(room, ideal)
// How tall the video may be, as a share of the window. The rest goes to the timeline, as in
// iMovie; drag the line between them to trade space (remembered on this Mac, double-click resets).
const VIEW_KEY = 'demo-studio:viewer-height'
const VIEW_DEFAULT = 0.44
const VIEW_MIN = 0.25
const VIEW_MAX = 0.8
const readView = () => {
  try {
    const v = Number(localStorage.getItem(VIEW_KEY))
    return v >= VIEW_MIN && v <= VIEW_MAX ? v : VIEW_DEFAULT
  } catch {
    return VIEW_DEFAULT
  }
}

const mediaSrc = (media: string, data: EventsFile) => `/recordings/${encodeURIComponent(media)}/${encodeURIComponent(data.video.file)}`

// Where a clip sits inside the frame's recording area (fractions of it). A clip of another
// shape is fitted inside it (blur, bars) or fills it (crop).
interface Rect {
  x: number
  y: number
  w: number
  h: number
  full: boolean
}
const contentRect = (screenAspect: number, clipAspect: number, fit: ClipState['fit']): Rect => clipRect(screenAspect, clipAspect, fit)
const FULL: Box = { x: 0, y: 0, w: 1, h: 1 }
const isBox = (b: unknown): b is Box =>
  !!b && typeof b === 'object' && (['x', 'y', 'w', 'h'] as const).every((k) => typeof (b as Box)[k] === 'number' && Number.isFinite((b as Box)[k])) && (b as Box).w > 0 && (b as Box).h > 0

// A zoom with its point (and its pans' points) moved from the clip's picture onto the frame,
// which is what the camera moves over.
const zoomOnFrame = (z: Zoom, r: Rect): Zoom =>
  r.full
    ? z
    : {
        ...z,
        x: r.x + z.x * r.w,
        y: r.y + z.y * r.h,
        ...(z.pans ? { pans: z.pans.map((q) => ({ ...q, x: r.x + q.x * r.w, y: r.y + q.y * r.h })) } : {}),
      }
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r3 = (v: number) => Math.round(v * 1000) / 1000

// What ⌘C copied: the selected thing(s) as they were then. Zooms and speed sections are in
// their clip's recording time; clips are the tiles (a whole clip or one piece of it).
type Copied =
  | { kind: 'text'; items: TextOverlay[] }
  | { kind: 'sound'; items: SoundCue[] }
  | { kind: 'layer'; items: Layer[] }
  | { kind: 'zoom'; items: Zoom[] }
  | { kind: 'speed'; items: SpeedSection[] }
  | { kind: 'clip'; items: Seg[] }

// A clip's copy with new ids for it and everything in it, so it never gets mixed up with the original.
function cloneClip(c: ClipState): ClipState {
  const e = c.edit
  return {
    ...c,
    id: newId(),
    edit: {
      ...e,
      cuts: e.cuts.map((x) => ({ ...x, id: newId() })),
      speeds: e.speeds.map((x) => ({ ...x, id: newId() })),
      zooms: e.zooms.map((z) => ({ ...z, id: newId(), ...(z.pans ? { pans: z.pans.map((q) => ({ ...q, id: newId() })) } : {}) })),
    },
  }
}

// The first kept moment of a clip.
function startOf(e: EditState) {
  let t = e.trim.start
  for (let i = 0; i < 20; i++) {
    const c = e.cuts.find((x) => x.start <= t + 1e-3 && x.end > t + 1e-3)
    if (!c) break
    t = c.end
  }
  return Math.min(t, e.trim.end)
}

// The last kept moment of a clip (a frame before its end).
function lastOf(e: EditState) {
  const runs = keptRuns(e)
  const rn = runs[runs.length - 1]
  return rn ? Math.max(rn.a, rn.b - 0.02) : e.trim.end
}
const stillTime = (e: EditState, end: Ghost['end']) => (end === 'first' ? startOf(e) : lastOf(e))

// The blurred copy of a clip behind it, when its shape isn't the frame's: its picture,
// cropped to the canvas's shape (the canvas is blurred by CSS).
function drawFill(fill: HTMLCanvasElement, v: HTMLVideoElement) {
  if (v.readyState < 2 || !v.videoWidth) return
  const fctx = fill.getContext('2d')!
  const va = v.videoWidth / v.videoHeight
  const fa = fill.width / fill.height
  let sw = v.videoWidth
  let sh = v.videoHeight
  if (va > fa) sw = sh * fa
  else sh = sw / fa
  fctx.drawImage(v, (v.videoWidth - sw) / 2, (v.videoHeight - sh) / 2, sw, sh, 0, 0, fill.width, fill.height)
}

// Sets an element's CSS filter only when it changes (the paint loop runs every frame).
function setFilter(el: HTMLElement, f: string) {
  if (el.dataset.f === f) return
  el.dataset.f = f
  el.style.filter = f
}

const sameTiming = (a: ClipState[], b: ClipState[]) =>
  a.length === b.length && a.every((c, i) => c.id === b[i].id && c.edit.trim === b[i].edit.trim && c.edit.cuts === b[i].edit.cuts && c.edit.speeds === b[i].edit.speeds)

export function Preview({
  name,
  media: initialMedia,
  saved,
  title,
  exportMode = false,
  onProjectsChanged,
}: {
  name: string
  media: Record<string, EventsFile>
  saved: ProjectFile | null
  title?: ReactNode
  exportMode?: boolean
  // The project's clips changed in a way the sidebar should know about (clips were added).
  onProjectsChanged?: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const fillRef = useRef<HTMLCanvasElement>(null)
  const zoomRef = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLDivElement>(null)
  // The main sequence's box inside the recording area: all of it, or a layer's mainBox.
  const mainRef = useRef<HTMLDivElement>(null)
  // Comment pins sit above the layers, in a copy of the main box and its camera.
  const pinsBoxRef = useRef<HTMLDivElement>(null)
  const pinsZoomRef = useRef<HTMLDivElement>(null)
  const layerEls = useRef(new Map<string, HTMLVideoElement>())
  const layerCards = useRef(new Map<string, HTMLDivElement>())
  const contentRef = useRef<HTMLDivElement>(null)
  const vids = useRef<(HTMLVideoElement | null)[]>([])
  // The other clip during a dissolve (a still of its first or last frame), and the black of
  // dips and fades over the whole frame.
  const ghostZoomRef = useRef<HTMLDivElement>(null)
  const ghostContentRef = useRef<HTMLDivElement>(null)
  const ghostVidRef = useRef<HTMLVideoElement>(null)
  const ghostFillRef = useRef<HTMLCanvasElement>(null)
  const blackRef = useRef<HTMLDivElement>(null)
  const grainRef = useRef<HTMLCanvasElement>(null)
  // A J- or L-cut's sound outside its own clip's picture plays from here (see audio.ts).
  const overhang = useRef<OverhangPlayer | null>(null)
  if (!overhang.current) overhang.current = new OverhangPlayer()
  // Detached clip audio (see detach.ts) plays from audio elements of its own the same way.
  const detached = useRef<OverhangPlayer | null>(null)
  if (!detached.current) detached.current = new OverhangPlayer()
  const [ghostIdx, setGhostIdx] = useState<number | null>(null)
  const ghostIdxRef = useRef<number | null>(null)
  // Every recording the project uses (events.json), by folder name. The ref is the
  // up-to-date copy; the state only re-renders when clips are added.
  const [mediaMap, setMediaMap] = useState<Record<string, EventsFile>>(initialMedia)
  const mediaRef = useRef(initialMedia)
  const infoCache = useRef(new Map<string, MediaInfo>())
  const infoOf = (m: string): MediaInfo => {
    const data = mediaRef.current[m]
    let i = infoCache.current.get(m)
    if (!i || i.data !== data) {
      i = readMedia(data)
      infoCache.current.set(m, i)
    }
    return i
  }
  // A clip's clicks: every one it has (hidden ones too), and the ones still shown.
  const allClicksOf = (c: { media: string; useTest: boolean }) => (c.useTest ? infoOf(c.media).testClicks : infoOf(c.media).realClicks)
  const clicksOf = (c: { media: string; useTest: boolean; edit?: EditState }) => shownClicks(allClicksOf(c), c.edit)

  const [time, setTime] = useState(0) // project time of the playhead
  const [clipTime, setClipTime] = useState(0) // recording time in the clip playing
  const [activeIdx, setActiveIdx] = useState(0)
  const [playing, setPlaying] = useState(false)
  const playingRef = useRef(false)
  const [zoom, setZoom] = useState<ZoomSettings>(() => zoomSettingsOf(saved?.zoom))
  // A new project (never saved with a look) starts with the saved default look, if any.
  const isNew = useRef(!saved?.look).current
  const [look, setLook] = useState<LookSettings>(() => (saved?.look ? lookSettingsOf(saved.look) : newProjectLook(savedDefault())))
  const [selected, setSelected] = useState<Sel | null>(null)
  const [mode, setMode] = useState<Mode>('edit')
  const [status, setStatus] = useState<ReviewStatus>(saved?.status ?? 'draft')
  // A file that had a layers list (even an empty one) keeps it when saved.
  const hadLayers = useRef(Array.isArray(saved?.layers))

  const loadClip = (c: Clip): ClipState => {
    const info = infoOf(c.media)
    const { useTest, edit } = openClip(c, info.data, zoomSettingsOf(saved?.zoom))
    // A new project's clips get the default look's header style and device frame.
    const fresh = isNew && !c.cover ? newClipFrame(savedDefault(), { browser: defaultCover(info.data).enabled, aspect: info.data.video.width / info.data.video.height }) : null
    const device = normalizeDevice(c.device) ?? fresh?.device
    return {
      id: c.id,
      media: c.media,
      edit,
      // Left out, a clip follows the project's fill (Style).
      fit: c.fit && ['blur', 'bars', 'crop'].includes(c.fit) ? c.fit : (look.fill ?? 'blur'),
      useTest,
      cover: { ...defaultCover(info.data), ...fresh?.cover, ...c.cover },
      ...(device ? { device } : {}),
      ...(isBox(c.box) ? { box: c.box } : {}),
      ...(c.cleanVoice === true ? { cleanVoice: true } : {}),
      ...(normalizeColor(c.color) ? { color: normalizeColor(c.color) } : {}),
      ...(normalizeTransition(c.transition) ? { transition: normalizeTransition(c.transition) } : {}),
      ...(c.endScreen === true ? { endScreen: true } : {}),
    }
  }
  const loadDoc = (f: ProjectFile | null): Doc => {
    if (!f || !f.clips.length) return { clips: [loadClip({ id: 'c1', media: name })], edit: { overlays: [], sounds: [], music: [] }, comments: [], markers: [], layers: [] }
    return {
      clips: f.clips.map(loadClip),
      edit: {
        // Hand-written files may leave the style of a text out.
        overlays: (f.edit.overlays ?? []).map(normalizeOverlay),
        sounds: f.edit.sounds ?? [],
        music: normalizeMusic(f.edit.music),
        ...(Array.isArray(f.edit.boxes) ? { boxes: f.edit.boxes.map(normalizeMask).filter((m): m is MaskBox => !!m) } : {}),
        ...(Array.isArray(f.edit.audio) ? { audio: normalizeClipAudio(f.edit.audio) } : {}),
      },
      comments: f.comments ?? [],
      markers: (f.markers ?? []).filter((m) => m && typeof m.t === 'number').sort((a, b) => a.t - b.t),
      // Layers from before overlay tracks get one each, drawn just as before.
      layers: assignTracks(f.layers ?? []),
      ...(f.fades && ((f.fades.in ?? 0) > 0 || (f.fades.out ?? 0) > 0) ? { fades: { ...(f.fades.in ? { in: f.fades.in } : {}), ...(f.fades.out ? { out: f.fades.out } : {}) } } : {}),
      ...(f.loudness === false ? { loudness: false } : {}),
    }
  }
  const [doc, setDocState] = useState<Doc>(() => loadDoc(saved))
  // What the project's text, sounds and comments are pinned to: the doc as it was when they
  // last changed. A trim dragged past a text and back leaves the text where it was.
  const anchor = useRef<Doc>(doc)
  const { clips } = doc
  const lay: Layout = useMemo(() => layout(clips), [clips])

  // `commit` is for one-off changes (a split, a move, a clip taken out or put on a track):
  // what follows the footage is pinned to the result. A drag isn't committed, so dragging a
  // trim past a text and back leaves the text where it was.
  const setClips = (f: (cs: ClipState[]) => ClipState[], opts: { commit?: boolean; layers?: (ls: Layer[]) => Layer[] } = {}) =>
    setDocState((d) => {
      const next = f(d.clips)
      if (next === d.clips && !opts.layers) return d
      let n: Doc
      if (sameTiming(d.clips, next)) n = { ...d, clips: next }
      else {
        const moved = followFootage(anchor.current, { clips: next, edit: d.edit, comments: d.comments, markers: d.markers, layers: d.layers })
        n = { ...d, clips: next, edit: moved.edit, comments: moved.comments, markers: moved.markers ?? d.markers, layers: moved.layers ?? d.layers }
      }
      if (opts.layers) n = { ...n, layers: opts.layers(n.layers) }
      if (opts.commit) anchor.current = n
      return n
    })
  const setProject = (f: (p: ProjectEdit) => ProjectEdit) =>
    setDocState((d) => {
      const n = { ...d, edit: f(d.edit) }
      anchor.current = n
      return n
    })
  const setComments = (f: (cs: ReviewComment[]) => ReviewComment[]) =>
    setDocState((d) => {
      const n = { ...d, comments: f(d.comments) }
      anchor.current = n
      return n
    })
  const setMarkers = (f: (ms: Marker[]) => Marker[]) =>
    setDocState((d) => {
      const n = { ...d, markers: f(d.markers) }
      anchor.current = n
      return n
    })
  const setLayers = (f: (ls: Layer[]) => Layer[]) =>
    setDocState((d) => {
      const next = f(d.layers)
      if (next === d.layers) return d
      const n = { ...d, layers: next }
      anchor.current = n
      return n
    })
  const patchLayer = (id: string, patch: Partial<Layer>) => setLayers((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)))
  const replaceDoc = (d: Doc) => {
    anchor.current = d
    setDocState(d)
  }
  const patchClip = (id: string, patch: Partial<ClipState>) => setClips((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  const setClipEdit = (id: string, f: (e: EditState) => EditState) => setClips((cs) => cs.map((c) => (c.id === id ? { ...c, edit: f(c.edit) } : c)))

  // The clip the clip settings act on (its sound, its browser header, its zooms on every click):
  // the one selected on the timeline, or the one under the playhead.
  const [focusId, setFocusId] = useState<string>(doc.clips[0].id)
  const focusIdx = Math.max(0, clips.findIndex((c) => c.id === focusId))
  const focus = clips[focusIdx]
  const focusInfo = infoOf(focus.media)
  const focusClicks = clicksOf(focus)
  useEffect(() => {
    if (!clips.some((c) => c.id === focusId)) setFocusId(clips[Math.min(focusIdx, clips.length - 1)].id)
  }, [clips, focusId, focusIdx])
  // There is one timeline now, so the clip settings follow the selected clip, or else the
  // clip under the playhead (not while playing, so the panel doesn't flicker).
  useEffect(() => {
    const id = selected?.kind === 'clip' ? selected.id.split('#')[0] : selected?.clip ?? (playing ? null : clips[activeIdx]?.id)
    if (id && id !== focusId && clips.some((c) => c.id === id)) setFocusId(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, activeIdx, playing])

  // The frame's recording area takes the first clip's shape.
  const first = infoOf(clips[0].media).data.video
  const screenAspect = first.width / first.height
  const rectOf = (c: ClipState) => {
    const v = infoOf(c.media).data.video
    // In a device frame, the clip is the device's screen.
    if (c.device) return { ...devicePlacement(screenAspect, deviceGeometry(c.device.kind, v.width / v.height)).screen, full: false }
    return contentRect(screenAspect, v.width / v.height, c.fit)
  }

  // Undo. Each pause between changes starts a new step, so a whole drag undoes in one go.
  type Snap = { doc: Doc; zoom: ZoomSettings; look: LookSettings }
  const undoStack = useRef<Snap[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const lastSnap = useRef<Snap>({ doc, zoom, look })
  const lastChangeAt = useRef(0)
  const restoring = useRef(false)
  // While a drag is on (a box on the video, a block on the timeline), all its changes are one
  // step, however long it pauses; the next change after it starts a new one.
  const gesture = useRef<{ pushed: boolean } | null>(null)
  const beginGesture = () => {
    gesture.current = { pushed: false }
  }
  const endGesture = () => {
    // A moment later, so the drag's last change (still rendering) joins its step.
    const g = gesture.current
    setTimeout(() => {
      if (gesture.current === g) gesture.current = null
    }, 100)
  }
  useEffect(() => {
    const prev = lastSnap.current
    if (prev.doc === doc && prev.zoom === zoom && prev.look === look) return
    lastSnap.current = { doc, zoom, look }
    if (restoring.current) {
      restoring.current = false
      return
    }
    const now = Date.now()
    const g = gesture.current
    if (g ? !g.pushed : now - lastChangeAt.current > 700) {
      undoStack.current = [...undoStack.current.slice(-49), prev]
      setCanUndo(true)
      if (g) g.pushed = true
    }
    lastChangeAt.current = now
  }, [doc, zoom, look])
  const undo = () => {
    const snap = undoStack.current.pop()
    if (!snap) return
    restoring.current = true
    lastChangeAt.current = 0
    replaceDoc(snap.doc)
    setZoom(snap.zoom)
    setLook(snap.look)
    setSelected(null)
    setCanUndo(undoStack.current.length > 0)
  }
  const undoRef = useRef(undo)
  undoRef.current = undo

  // ---- J K L ----------------------------------------------------------------------------
  // L plays forward, again for 2× and 4×; J the same backwards (stepping the playhead back on a
  // timer, since a video element can't play in reverse); K stops. `shuttle` is the direction and
  // speed while J or L is driving; Space and anything that pauses end it.
  const shuttle = useRef<{ dir: 1 | -1; mul: number } | null>(null)
  const playMul = () => (shuttle.current?.dir === 1 ? shuttle.current.mul : 1)
  const reverseRaf = useRef(0)
  const endShuttle = () => {
    shuttle.current = null
    cancelAnimationFrame(reverseRaf.current)
    reverseRaf.current = 0
  }
  const [rateBadge, setRateBadge] = useState<string | null>(null)
  const badgeTimer = useRef<number | undefined>(undefined)
  const showRate = (label: string) => {
    setRateBadge(label)
    window.clearTimeout(badgeTimer.current)
    badgeTimer.current = window.setTimeout(() => setRateBadge(null), 1200)
  }
  const shuttleKey = (dir: 1 | -1) => {
    const cur = shuttle.current ?? (playingRef.current ? { dir: 1 as const, mul: 1 } : null)
    const mul = cur && cur.dir === dir ? Math.min(4, cur.mul * 2) : 1
    if (dir === 1) {
      if (shuttle.current?.dir === -1) endShuttle()
      if (!playingRef.current) toggle()
      if (!playingRef.current) return
      shuttle.current = { dir, mul }
      const el = activeEl.current
      const c = live.current.doc.clips[pos.current.i]
      if (el && c) el.playbackRate = rateAt(c.edit, el.currentTime) * mul
      if (mul !== 1) engine.current!.stop()
    } else {
      if (playingRef.current) pause()
      shuttle.current = { dir, mul }
      cancelAnimationFrame(reverseRaf.current)
      let last = performance.now()
      const step = (now: number) => {
        const sh = shuttle.current
        if (!sh || sh.dir !== -1) return
        const dt = Math.min(0.1, (now - last) / 1000)
        last = now
        const T = nowT() - dt * sh.mul
        seekProject(Math.max(0, T))
        if (T <= 0) return endShuttle()
        reverseRaf.current = requestAnimationFrame(step)
      }
      reverseRaf.current = requestAnimationFrame(step)
    }
    showRate(`${dir < 0 ? '◀ ' : ''}${mul}×`)
  }
  // K with J or L held (or J or L with K held): one frame back or forward.
  const kHeld = useRef(false)
  useEffect(() => () => endShuttle(), [])

  // ---- Playback ---------------------------------------------------------------------
  // Where the playhead is: a clip and a recording time in it. Everything else (project
  // time, the timelines) follows from this.
  const pos = useRef<{ i: number; r: number }>({ i: 0, r: startOf(doc.clips[0].edit) })
  const activeEl = useRef<HTMLVideoElement | null>(null)
  const activeId = useRef<string>(doc.clips[0].id)
  const poolSrc = useRef<string[]>([])
  const poolUsed = useRef<number[]>([])
  const tick = useRef(0)
  const [notice, setNotice] = useState<string | null>(null)
  const [editingText, setEditingText] = useState<string | null>(null)
  const textEls = useRef(new Map<string, HTMLElement>())
  const maskEls = useRef(new Map<string, HTMLElement>())
  const maskRef = (id: string) => (el: HTMLElement | null) => {
    if (el) maskEls.current.set(id, el)
    else maskEls.current.delete(id)
  }
  const textRef = (id: string) => (el: HTMLElement | null) => {
    if (el) textEls.current.set(id, el)
    else textEls.current.delete(id)
  }

  const live = useRef({ doc, lay, zoom, selected, playing, editingText, look })
  live.current = { doc, lay, zoom, selected, playing, editingText, look }

  const projectTimeOf = (i: number, r: number) => {
    const { doc, lay } = live.current
    const c = doc.clips[i]
    return c ? (lay.slots[i]?.start ?? 0) + outputTime(c.edit, r) : 0
  }

  // The video element showing a recording, loading it into the least recently used one.
  const videoFor = (src: string): HTMLVideoElement => {
    const els = vids.current
    let k = poolSrc.current.indexOf(src)
    if (k < 0) {
      k = 0
      for (let j = 1; j < POOL; j++) {
        if (els[j] === activeEl.current) continue
        if (els[k] === activeEl.current || (poolUsed.current[j] ?? 0) < (poolUsed.current[k] ?? 0)) k = j
      }
      poolSrc.current[k] = src
      els[k]!.src = src
    }
    poolUsed.current[k] = ++tick.current
    return els[k]!
  }

  // Sizes the clip's area inside the frame, its cursor layer and the blurred fill behind it.
  const applyClipLayout = (i: number) => {
    const c = live.current.doc.clips[i]
    const box = contentRef.current
    const canvas = canvasRef.current
    const fill = fillRef.current
    if (!c || !box || !canvas) return
    const r = rectOf(c)
    box.style.left = `${r.x * 100}%`
    box.style.top = `${r.y * 100}%`
    box.style.width = `${r.w * 100}%`
    box.style.height = `${r.h * 100}%`
    const v = infoOf(c.media).data.video
    const h = Math.round((1600 * v.height) / v.width)
    if (canvas.height !== h) canvas.height = h
    if (fill) fill.style.display = !r.full && c.fit === 'blur' && !c.device ? 'block' : 'none'
    // In a device, the picture takes the screen's rounded corners.
    box.style.borderRadius = c.device ? screenCorners(c.device.kind, v.width / v.height) : ''
    box.style.overflow = c.device ? 'hidden' : ''
  }

  const applySound = (el: HTMLVideoElement, c: ClipState) => {
    const hasSound = !!infoOf(c.media).data.video.hasAudio
    el.muted = exportMode || !hasSound || !c.edit.videoSound.on
    el.volume = Math.max(0, Math.min(1, c.edit.videoSound.volume))
  }

  // Shows clip j at recording time r, and loads the clip after it so the join doesn't stall.
  const activate = (j: number, r: number, play: boolean) => {
    const { doc } = live.current
    const c = doc.clips[j]
    if (!c) return
    const el = videoFor(mediaSrc(c.media, infoOf(c.media).data))
    const prev = activeEl.current
    if (prev && prev !== el) {
      prev.pause()
      prev.muted = true
      prev.style.visibility = 'hidden'
    }
    el.style.visibility = 'visible'
    activeEl.current = el
    activeId.current = c.id
    pos.current = { i: j, r }
    applyClipLayout(j)
    applySound(el, c)
    setFilter(el, pictureFilter(c.color, live.current.look.grade, live.current.look.gradeStrength))
    if (Math.abs(el.currentTime - r) > 1e-3) el.currentTime = r
    el.playbackRate = play ? rateAt(c.edit, r) * playMul() : 1
    setActiveIdx(j)
    if (play) {
      playingRef.current = true
      setPlaying(true)
      el.play().catch((err: Error) => {
        if (err?.name === 'NotAllowedError') pause()
      })
    }
    const next = doc.clips[j + 1]
    if (next) {
      const nx = videoFor(mediaSrc(next.media, infoOf(next.media).data))
      if (nx !== el) {
        nx.pause()
        nx.muted = true
        const at = startOf(next.edit)
        if (Math.abs(nx.currentTime - at) > 1e-3) nx.currentTime = at
      }
    }
  }

  const pause = () => {
    endShuttle()
    playingRef.current = false
    setPlaying(false)
    for (const v of vids.current) v?.pause()
    for (const v of layerEls.current.values()) v.pause()
    if (activeEl.current) activeEl.current.playbackRate = 1
  }

  // Audio: music and sound effects play along with the preview, from the same plan the
  // export uses, so what you hear is what ends up in the MP4.
  const engine = useRef<AudioEngine | null>(null)
  if (!engine.current) engine.current = new AudioEngine()
  const [library, setLibrary] = useState<LibraryItem[]>([])
  const refreshLibrary = async () => {
    const l: LibraryItem[] = await fetch('/api/audio')
      .then((r) => (r.ok ? r.json() : []))
      .catch(() => [])
    setLibrary(l)
    return l
  }
  useEffect(() => {
    if (!exportMode) void refreshLibrary()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportMode])
  const planFor = (d: Doc, l: Layout) =>
    audioPlan(
      d.clips.map((c) => ({
        media: c.media,
        edit: c.edit,
        clicks: clicksOf(c).map((x) => x.t),
        hasSound: !!infoOf(c.media).data.video.hasAudio,
        duration: infoOf(c.media).data.video.duration,
        cleanVoice: c.cleanVoice,
        transition: c.transition,
        tracks: recTracks(infoOf(c.media).data),
      })),
      d.edit,
      l,
      d.layers
        .filter((x) => mediaRef.current[x.media])
        .map((x) => ({ layer: x, duration: infoOf(x.media).data.video.duration, hasSound: !!infoOf(x.media).data.video.hasAudio })),
      { windows: transitionWindows(d.clips, l), fades: d.fades, loudness: d.loudness !== false, audio: clipAudioSources(d.edit.audio, l.total, soundInfoOf) },
    )
  // What detaching (and playing detached audio) needs to know about a recording.
  const soundInfoOf = (m: string): SoundInfo | null => {
    const data = mediaRef.current[m]
    return data ? { hasSound: !!data.video.hasAudio, tracks: recTracks(data), duration: data.video.duration } : null
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const plan = useMemo(() => planFor(doc, lay), [doc, lay, mediaMap])
  const planRef = useRef(plan)
  planRef.current = plan
  const restartAudio = () => {
    if (playingRef.current && !exportMode && playMul() === 1) void engine.current!.start(planRef.current, projectTimeOf(pos.current.i, pos.current.r))
  }
  useEffect(() => {
    const eng = engine.current!
    if (exportMode) return
    // Played fast (L twice), music and sounds stay quiet; the clip's own sound still plays.
    if (!playing || playMul() !== 1) {
      eng.stop()
      return
    }
    void eng.start(plan, projectTimeOf(pos.current.i, pos.current.r))
    return () => eng.stop()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playing, plan, exportMode])

  // The clip's own sound plays straight from its video element in the preview.
  useEffect(() => {
    const el = activeEl.current
    const c = clips[pos.current.i]
    if (el && c) applySound(el, c)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips, activeIdx])

  // Clips were reordered, removed or re-fitted: keep showing the same clip if it's still
  // there, and size it for its new place.
  useEffect(() => {
    const i = clips.findIndex((c) => c.id === activeId.current)
    if (i < 0) {
      const j = Math.min(pos.current.i, clips.length - 1)
      activate(j, startOf(clips[j].edit), false)
      pause()
    } else if (i !== pos.current.i) {
      pos.current = { ...pos.current, i }
      setActiveIdx(i)
    }
    applyClipLayout(pos.current.i)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips, screenAspect])

  // Shows the layers on at project time T, keeps their videos on T, and moves the main
  // sequence into a layer's mainBox. In the editor a playing layer runs on its own and is
  // nudged back toward T (a little faster or slower), or put straight back when it's far
  // out; paused, it is put exactly on T. The export seeks them itself (renderFrame).
  // `clipBox` is where the clip playing has been put on the video (its own size), if anywhere.
  // `playing`: the clip playing, its recording time and its camera's scale (for layers that follow
  // a take, like its camera bubble, which also shrinks while the clip is zoomed in).
  // `out`: the camera, when it is zoomed out (below 1×): the main video's box shrinks round its point.
  const paintLayers = (T: number, clipBox?: Box, playing?: { i: number; r: number; scale: number }, out?: Camera) => {
    const { doc, lay, look } = live.current
    const total = lay.total
    const shown = drawOrder(doc.layers.filter((l) => mediaRef.current[l.media]))
    const main = mainRef.current
    const screen = screenRef.current
    const pins = pinsBoxRef.current
    const mb = mainBoxAt(shown, T, total)
    if (main && screen) {
      const boxes = pins ? [main, pins] : [main]
      // The main video glides from its clip's box (or the whole area) into a layer's mainBox.
      let cur: Box | null = null
      if (mb && mb.f > 0) {
        const to = fitInBox(mb.box, screenAspect, screenAspect, 'fit')
        const from = clipBox ? fitInBox(clipBox, screenAspect, screenAspect, 'fit') : FULL
        const f = mb.f
        cur = { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f, w: from.w + (to.w - from.w) * f, h: from.h + (to.h - from.h) * f }
      } else if (clipBox) cur = fitInBox(clipBox, screenAspect, screenAspect, 'fit')
      if (out) cur = shrinkBox(cur ?? FULL, out)
      if (cur) {
        const fl = frameLayout(look, first.width, first.height)
        const u = 1 / Math.max(fl.screenW, 0.01) // the look's sizes are in % of the frame; these are in % of the recording area
        for (const b of boxes) {
          b.style.left = `${cur.x * 100}%`
          b.style.top = `${cur.y * 100}%`
          b.style.width = `${cur.w * 100}%`
          b.style.height = `${cur.h * 100}%`
        }
        main.dataset.split = '1'
        main.style.overflow = 'hidden'
        main.style.borderRadius = `${look.radius * u}cqw`
        main.style.boxShadow = look.shadow > 0 ? `0 ${look.shadow * 1.6 * u}cqw ${look.shadow * 4 * u}cqw rgba(0,0,0,${0.15 + look.shadow * 0.35})` : 'none'
        screen.style.background = 'transparent'
        screen.style.boxShadow = 'none'
        screen.style.overflow = 'visible'
      } else if (main.dataset.split) {
        delete main.dataset.split
        for (const b of boxes) for (const k of ['left', 'top', 'width', 'height'] as const) b.style[k] = ''
        main.style.overflow = ''
        main.style.borderRadius = ''
        main.style.boxShadow = ''
        screen.style.background = ''
        screen.style.overflow = ''
        screen.style.boxShadow = String(frameLayout(look, first.width, first.height).screen.boxShadow ?? '')
      }
    }
    for (const l of shown) {
      const card = layerCards.current.get(l.id)
      const el = layerEls.current.get(l.id)
      if (!card || !el) continue
      const data = infoOf(l.media).data
      const ft = playing ? followTime(l, doc.clips[playing.i]?.media, playing.r) : l.follow ? null : undefined
      const on = layerShows(l, T, total) && ft !== null
      card.style.visibility = on ? 'visible' : 'hidden'
      if (l.follow) {
        const k = bubbleScale(playing?.scale ?? 1, live.current.zoom.level)
        const tf = k < 0.999 ? `scale(${Math.round(k * 1000) / 1000})` : ''
        if (card.style.transform !== tf) {
          card.style.transformOrigin = bubbleOrigin(l.box)
          card.style.transform = tf
        }
      }
      el.muted = exportMode || !data.video.hasAudio || !l.sound.on
      el.volume = clamp(l.sound.volume * masterGainAt(T, doc.fades, total), 0, 1)
      setFilter(el, pictureFilter(undefined, look.grade, look.gradeStrength))
      if (exportMode) continue
      const still = data.source.kind === 'image'
      const dur = data.video.duration
      if (!on) {
        if (!el.paused) el.pause()
        // Ready on its first frame a moment before it comes on.
        if (T < l.start && l.start - T < 2 && Math.abs(el.currentTime - l.offset) > 0.05 && !el.seeking) el.currentTime = Math.min(l.offset, dur)
        continue
      }
      const want = still ? Math.min(l.offset, Math.max(0, dur - 0.05)) : ft != null ? clamp(ft, 0, Math.max(0, dur - 0.02)) : layerSourceTime(l, T, dur)
      // A layer following the take plays at the take's speed.
      const lrate = ft != null ? (activeEl.current?.playbackRate ?? 1) : l.rate
      if (playingRef.current && !still && want < dur - 0.05) {
        const err = el.currentTime - want
        if (el.paused) {
          if (Math.abs(err) > 0.04) el.currentTime = want
          el.playbackRate = lrate
          el.play().catch(() => {})
        } else if (Math.abs(err) > 0.25) el.currentTime = want
        else {
          // Up to a quarter faster or slower to catch up after starting (or a stall in the
          // main video); gentler once it's close.
          const k = Math.abs(err) > 0.05 ? 0.25 : 0.08
          const rate = lrate * (1 - clamp(err * 3, -k, k))
          if (Math.abs(el.playbackRate - rate) > 0.003) el.playbackRate = rate
        }
      } else {
        if (!el.paused) el.pause()
        if (Math.abs(el.currentTime - want) > 1e-3) seekLatest(el, want)
      }
    }
  }

  // The camera on clip i at recording time r. Zoom targets are spots on the clip; the camera
  // moves over the whole frame.
  const clipCamera = (i: number, r: number) => {
    const { doc, zoom, lay } = live.current
    const c = doc.clips[i]
    const rect = rectOf(c)
    // Its own zooms, and any from earlier clips that run on into it.
    const own = zoomsOn(doc.clips, lay, i, zoom)
    const zooms = rect.full ? own : own.map((z) => zoomOnFrame(z, rect))
    return cameraAt(zooms, r, zoom, zoomEnd(doc.clips, lay, i), camCursor(c))
  }

  // Where clip c's cursor is on the frame (the space its zooms move over), for zooms that
  // follow it. Undefined when the clip has no cursor.
  const camCursor = (c: ClipState) => {
    const pts = infoOf(c.media).pointer
    if (!pts.length) return undefined
    const rect = rectOf(c)
    const sm = (live.current.look.cursor ?? PLAIN_CURSOR).smoothing
    return (u: number) => {
      const p = cursorPos(pts, u, sm)
      if (!p || p.x < 0 || p.x > 1 || p.y < 0 || p.y > 1) return null
      return rect.full ? p : { x: rect.x + p.x * rect.w, y: rect.y + p.y * rect.h }
    }
  }

  // The still of the other clip during a dissolve: its first or last frame, laid out and
  // zoomed as that clip is there, fading over the clip playing. Before it shows, it is loaded
  // and put on that frame so it's ready.
  const paintGhost = (g: Ghost | null) => {
    const box = ghostZoomRef.current
    const content = ghostContentRef.current
    const v = ghostVidRef.current
    if (!box || !content || !v) return
    const { doc, zoom, look } = live.current
    const gc = g ? doc.clips[g.clip] : undefined
    if (!g || !gc) {
      if (box.style.visibility !== 'hidden') box.style.visibility = 'hidden'
      return
    }
    const src = mediaSrc(gc.media, infoOf(gc.media).data)
    if (v.dataset.src !== src) {
      v.dataset.src = src
      v.src = src
    }
    const r = stillTime(gc.edit, g.end)
    if (Math.abs(v.currentTime - r) > 0.01 && !v.seeking) v.currentTime = r
    const show = g.opacity > 0.001
    box.style.visibility = show ? 'visible' : 'hidden'
    if (!show) return
    box.style.opacity = String(Math.round(g.opacity * 1000) / 1000)
    const rect = rectOf(gc)
    content.style.left = `${rect.x * 100}%`
    content.style.top = `${rect.y * 100}%`
    content.style.width = `${rect.w * 100}%`
    content.style.height = `${rect.h * 100}%`
    content.style.borderRadius = gc.device ? screenCorners(gc.device.kind, aspectOf(gc)) : ''
    content.style.overflow = gc.device ? 'hidden' : ''
    const own = zoomsOn(doc.clips, live.current.lay, g.clip, zoom)
    const zooms = rect.full ? own : own.map((z) => zoomOnFrame(z, rect))
    box.style.transform = cameraTransform(cameraAt(zooms, r, zoom, zoomEnd(doc.clips, live.current.lay, g.clip), camCursor(gc)))
    const pf = pictureFilter(gc.color, look.grade, look.gradeStrength)
    setFilter(v, pf)
    const gf = ghostFillRef.current
    if (gf) {
      const on = !rect.full && gc.fit === 'blur' && !gc.device
      gf.style.display = on ? 'block' : 'none'
      if (on) drawFill(gf, v)
      setFilter(gf, pf ? `blur(4cqw) brightness(0.85) ${pf}` : '')
    }
    if (ghostIdxRef.current !== g.clip) {
      ghostIdxRef.current = g.clip
      setGhostIdx(g.clip)
    }
  }

  // ---- Recorder extras (recorder.ts) -------------------------------------------------------
  // The take's mic.wav and system.wav in the preview: one <audio> each, with the clip's setting
  // for it and the same fades as its plan in the export.
  const recAudio = useRef(new RecorderAudio())
  useEffect(() => () => recAudio.current.stop(), [])
  const takeSoundsAt = (i: number, T: number) => {
    const c = live.current.doc.clips[i]
    if (!c) return []
    return recTracks(infoOf(c.media).data).map((tr) => {
      const ts = trackSound(c.edit, tr.source)
      return {
        url: `/recordings/${encodeURIComponent(c.media)}/${encodeURIComponent(tr.file)}`,
        start: tr.start,
        duration: tr.duration,
        volume: ts.on ? ts.volume * clipGainAt(planRef.current, i, T, tr.source) : 0,
      }
    })
  }
  // The shortcut on screen: a key-cap pill at the bottom of the frame (see keyPillAt).
  const keyPillRef = useRef<HTMLDivElement>(null)
  const paintKeyPill = (c: ClipState, r: number) => {
    const el = keyPillRef.current
    if (!el) return
    const ks = keySettingsOf(live.current.look.keys)
    const p = ks.show ? keyPillAt(keysOf(infoOf(c.media).data), r, c.edit.hiddenKeys) : null
    if (!p || p.alpha < 0.002) {
      if (el.style.visibility !== 'hidden') el.style.visibility = 'hidden'
      return
    }
    if (el.dataset.label !== p.label) {
      el.dataset.label = p.label
      el.replaceChildren(...keyCaps(p.label).map((k) => Object.assign(document.createElement('kbd'), { textContent: k })))
    }
    el.style.visibility = 'visible'
    el.style.opacity = String(Math.round(p.alpha * 1000) / 1000)
    el.style.setProperty('--key-size', String(ks.size))
    el.style.transform = `translateX(-50%) scale(${Math.round(p.scale * 1000) / 1000})`
  }

  // Draws the camera, the text, the layers and the cursor layer for clip i at recording time
  // r. `at` is the project time the export asks for (layers use it, so they switch on and
  // off on exactly the frames the audio plan expects).
  const paint = (i: number, r: number, at?: number) => {
    const canvas = canvasRef.current
    const stage = zoomRef.current
    if (!canvas || !stage) return
    const { doc, selected, playing, editingText, lay, look } = live.current
    const c = doc.clips[i]
    if (!c) return
    const info = infoOf(c.media)
    const edit = c.edit
    const rect = rectOf(c)
    const cam = clipCamera(i, r)
    // Zoomed out (below 1×), the main video's box shrinks instead (paintLayers), so the
    // background shows round it with the video's own corners and shadow.
    stage.style.transform = cameraTransform(cam.scale < 1 ? { scale: 1, cx: 0.5, cy: 0.5 } : cam)
    // The crosshair on the point a drag moves keeps its size whatever the zoom.
    stage.style.setProperty('--cam-scale', String(cam.scale))
    const pz = pinsZoomRef.current
    if (pz) {
      pz.style.transform = stage.style.transform
      pz.style.setProperty('--cam-scale', String(cam.scale))
    }

    // Text overlays show between their start and end and fade at the edges. The one you
    // are working on shows fully while paused, so you can see what you're changing.
    const T = (lay.slots[i]?.start ?? 0) + outputTime(edit, r)
    paintLayers(at ?? T, c.box, { i, r, scale: Math.max(1, cam.scale) }, cam.scale < 1 ? cam : undefined)
    for (const o of doc.edit.overlays) {
      const el = textEls.current.get(o.id)
      if (!el) continue
      let a = overlayOpacity(o, T, lay.total)
      if (o.id === editingText || (!playing && selected?.kind === 'text' && selected.id === o.id && T >= o.start && T < o.end)) a = 1
      el.style.opacity = String(a)
      el.style.visibility = a > 0.001 ? 'visible' : 'hidden'
    }
    paintMasks(maskEls.current, doc.edit.boxes ?? [], T, !playing && selected?.kind === 'mask' ? selected.id : null)

    // A clip of another shape sits on a blurred, enlarged copy of itself.
    const fill = fillRef.current
    const v = activeEl.current
    if (fill && !rect.full && c.fit === 'blur' && !c.device && v) drawFill(fill, v)

    // Colour: the clip's own, then the project's look.
    const pf = pictureFilter(c.color, look.grade, look.gradeStrength)
    if (v) setFilter(v, pf)
    if (fill) setFilter(fill, pf ? `blur(4cqw) brightness(0.85) ${pf}` : '')
    // Its sound: its volume, with the fades at transitions and at the ends of the video.
    if (!exportMode && v) v.volume = clamp(c.edit.videoSound.volume * clipGainAt(planRef.current, i, at ?? T), 0, 1)
    // A recorder take's mic and computer sound play along, kept on its picture's moment and speed.
    if (!exportMode) recAudio.current.sync(takeSoundsAt(i, at ?? T), r, v && !v.paused ? v.playbackRate : 1, playingRef.current)

    // Transitions and fades: the other clip's still during a dissolve, and black for a dip
    // or a fade from or to black, over everything.
    const wins = transitionWindows(doc.clips, lay)
    const black = blackRef.current
    if (black) {
      const b = blackAt(at ?? T, wins, doc.fades, lay.total)
      const s = b > 0.0005 ? String(Math.round(b * 1000) / 1000) : '0'
      if (black.style.opacity !== s) black.style.opacity = s
    }
    paintGhost(exportMode ? ghostAt(at ?? T, wins) : ghostSoon(at ?? T, wins))
    paintGrain(grainRef.current, at ?? T, !!look.grain)
    if (!exportMode)
      overhang.current!.update(
        planRef.current,
        T,
        playingRef.current,
        (o) => (o.file ? `/recordings/${encodeURIComponent(o.media)}/${encodeURIComponent(o.file)}` : mediaSrc(o.media, infoOf(o.media).data)),
        (o, t) => {
          const e = doc.clips[o.clip]?.edit
          const v = !e ? 1 : o.track ? trackSound(e, o.track).volume : e.videoSound.volume
          return v * clipGainAt(planRef.current, o.clip, t, o.track)
        },
      )
    if (!exportMode) {
      const plays = clipAudioPlays((planRef.current.sources ?? []).filter((x): x is typeof x & { id: string } => typeof (x as { id?: unknown }).id === 'string'))
      const vol = new Map(plays.map((o) => [o.key, o.volume]))
      detached.current!.update(
        { overhangs: plays },
        T,
        playingRef.current && playMul() === 1,
        (o) => (o.file ? `/recordings/${encodeURIComponent(o.media)}/${encodeURIComponent(o.file)}` : mediaSrc(o.media, infoOf(o.media).data)),
        (o, t) => (vol.get((o as { key?: string }).key ?? '') ?? 1) * masterGainAt(t, doc.fades, lay.total),
      )
    }

    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const k of clicksOf(c)) {
      const age = r - k.t
      if (age >= 0 && age < RIPPLE_SECONDS) {
        const f = age / RIPPLE_SECONDS
        ctx.beginPath()
        ctx.arc(k.x * canvas.width, k.y * canvas.height, 20 + f * 60, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(255,255,255,${0.9 * (1 - f)})`
        ctx.lineWidth = 6
        ctx.stroke()
      }
    }
    const p = cursorState(info.pointer, clicksOf(c).map((k) => k.t), r, look.cursor ?? PLAIN_CURSOR)
    if (p) drawCursor(ctx, p.x * canvas.width, p.y * canvas.height, (canvas.width / 1600) * p.scale, p.alpha, cursorTypeAt(info.data.cursorTypes, r))
    paintKeyPill(c, r)
  }
  const paintRef = useRef(paint)
  paintRef.current = paint

  // At the end of a clip, the next one carries on; at the end of the last, playback stops.
  const advance = (i: number) => {
    const { doc } = live.current
    const next = doc.clips[i + 1]
    if (next) activate(i + 1, startOf(next.edit), true)
    else pause()
  }
  const advanceRef = useRef(advance)
  advanceRef.current = advance

  // Open on the first kept frame of the first clip.
  useEffect(() => {
    if (exportMode) return
    activate(0, startOf(live.current.doc.clips[0].edit), false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (exportMode) return
    let raf = 0
    let checkAt = 0
    const draw = () => {
      const { doc } = live.current
      let el = activeEl.current
      const i = pos.current.i
      const c = doc.clips[i]
      if (el && c) {
        const edit = c.edit
        const r = el.currentTime
        if (playingRef.current) {
          // Seeks land on frame boundaries, so every range check needs a little slack:
          // without it a seek to trim.start can land a hair before it and re-seek forever.
          if (r >= edit.trim.end - 0.03 || el.ended) {
            advanceRef.current(i)
          } else if (r < edit.trim.start - EDGE) {
            el.currentTime = edit.trim.start
          } else {
            const cut = inSection(edit.cuts, r)
            if (cut && cut.end - r > EDGE) {
              if (cut.end >= edit.trim.end) advanceRef.current(i)
              else el.currentTime = cut.end
            }
            const rate = rateAt(edit, el.currentTime) * playMul()
            if (el.playbackRate !== rate) el.playbackRate = rate
          }
          // Music and sounds keep their own clock; if the picture stalls (or jumps), they catch up.
          const now = performance.now()
          if (now > checkAt) {
            checkAt = now + 500
            const want = engine.current!.position()
            const T = projectTimeOf(pos.current.i, activeEl.current?.currentTime ?? r)
            if (want !== null && playMul() === 1 && Math.abs(want - T) > 0.3) restartAudio()
          }
        }
        el = activeEl.current!
        const j = pos.current.i
        const t = el.currentTime
        pos.current = { i: j, r: t }
        setClipTime(t)
        setTime(projectTimeOf(j, t))
        paintRef.current(j, t)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportMode])

  // The export renders frame by frame through window.__studio.
  useEffect(() => {
    if (!exportMode) return
    const loaded = (el: HTMLVideoElement) =>
      new Promise<void>((resolve) => {
        if (el.readyState >= 2) return resolve()
        const done = () => el.readyState >= 2 && resolve()
        el.addEventListener('loadeddata', done)
        el.addEventListener('canplay', done)
      })
    const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    let frames: { c: number; t: number }[] = []
    let fps = 30
    // Motion blur: frame f's moment moved by `sub` frames, in its clip's recording time. A
    // moment in a cut or outside the trim stays on the frame itself.
    const subTime = (f: { c: number; t: number }, sub: number) => {
      const e = live.current.doc.clips[f.c]?.edit
      if (!sub || !e) return f.t
      const r = f.t + (sub / fps) * rateAt(e, f.t)
      return r < e.trim.start || r > e.trim.end || inSection(e.cuts, r) ? f.t : r
    }
    activate(0, startOf(live.current.doc.clips[0].edit), false)
    window.__studio = {
      ready: loaded(activeEl.current!),
      aspect: frameLayout(live.current.look, first.width, first.height).aspect,
      frameTimes: (rate) => {
        fps = rate
        frames = frameTimes(
          live.current.doc.clips.map((c) => c.edit),
          rate,
        )
        return frames.map((_, k) => k / rate)
      },
      audioPlan: () => planFor(live.current.doc, live.current.lay),
      // How far, in output pixels, frame k moves over a shutter of `shutter` frames: the camera,
      // or the cursor when it moves fast (8 px or more). 0: nothing worth blurring.
      moving: (k, shutter) => {
        const f = frames[k]
        const c = f && live.current.doc.clips[f.c]
        if (!c) return 0
        const span = window.innerWidth * frameLayout(live.current.look, first.width, first.height).screenW
        const at = (sub: number) => {
          const r = subTime(f, sub)
          const p = cursorState(infoOf(c.media).pointer, clicksOf(c).map((q) => q.t), r, live.current.look.cursor ?? PLAIN_CURSOR)
          return { cam: clipCamera(f.c, r), p }
        }
        const a = at(-shutter / 2)
        const b = at(shutter / 2)
        const s = Math.max(a.cam.scale, b.cam.scale)
        const camPx = (Math.hypot(a.cam.cx - b.cam.cx, a.cam.cy - b.cam.cy) * s + Math.abs(a.cam.scale - b.cam.scale) / s) * span
        const rect = rectOf(c)
        const curPx = a.p && b.p ? Math.hypot((a.p.x - b.p.x) * rect.w, (a.p.y - b.p.y) * rect.h) * s * span : 0
        return Math.max(camPx, curPx >= 8 ? curPx : 0)
      },
      renderFrame: async (k, sub = 0, quick = false) => {
        const f = frames[k]
        if (!f) return
        // Another sub-frame of the frame just shown: nothing to load or seek.
        if (quick) {
          paintRef.current(f.c, subTime(f, sub), (k + sub) / fps)
          await new Promise((r) => requestAnimationFrame(r))
          return
        }
        return renderOne(f, k / fps, sub)
      },
      renderAt: (T) => {
        const { doc, lay } = live.current
        const at = Math.min(Math.max(T, 0), Math.max(0, lay.total - 1e-3))
        const { index, r } = locate(lay, doc.clips, at)
        return index >= 0 ? renderOne({ c: index, t: r }, at) : Promise.resolve()
      },
    }
    // Draws frame f (a clip and its recording time) at project time T, every video on its frame.
    // `sub`: motion blur's sub-frame (the camera, cursor and text move that many frames on).
    async function renderOne(f: { c: number; t: number }, T: number, sub = 0) {
      let el = activeEl.current!
      if (f.c !== pos.current.i) {
        activate(f.c, f.t, false)
        el = activeEl.current!
        await loaded(el)
        // Let React draw this clip's browser header before the frame is taken.
        await new Promise((r) => setTimeout(r, 30))
      }
      if (Math.abs(el.currentTime - f.t) > 1e-4) {
        await new Promise<void>((resolve) => {
          el.addEventListener('seeked', () => resolve(), { once: true })
          el.currentTime = f.t
        })
      }
      pos.current = { i: f.c, r: f.t }
      // Each layer on this frame shows its own moment, seeked exactly.
      const { doc, lay } = live.current
      for (const l of doc.layers) {
        const lv = layerEls.current.get(l.id)
        const ft = followTime(l, doc.clips[f.c]?.media, f.t)
        if (!lv || !mediaRef.current[l.media] || !layerShows(l, T, lay.total) || ft === null) continue
        const data = infoOf(l.media).data
        const dur = data.video.duration
        const want = data.source.kind === 'image' ? Math.min(l.offset, Math.max(0, dur - 0.05)) : ft !== undefined ? clamp(ft, 0, Math.max(0, dur - 0.02)) : layerSourceTime(l, T, dur)
        await loaded(lv)
        if (Math.abs(lv.currentTime - want) > 1e-4) {
          await new Promise<void>((resolve) => {
            lv.addEventListener('seeked', () => resolve(), { once: true })
            lv.currentTime = want
          })
        }
      }
      // During a dissolve, the other clip's still is loaded and on its frame first.
      const g = ghostAt(T, transitionWindows(doc.clips, lay))
      const gv = ghostVidRef.current
      if (g && g.opacity > 0.001 && gv && doc.clips[g.clip]) {
        const gc = doc.clips[g.clip]
        const src = mediaSrc(gc.media, infoOf(gc.media).data)
        if (gv.dataset.src !== src) {
          gv.dataset.src = src
          gv.src = src
        }
        await loaded(gv)
        const want = stillTime(gc.edit, g.end)
        if (Math.abs(gv.currentTime - want) > 1e-4) {
          await new Promise<void>((resolve) => {
            gv.addEventListener('seeked', () => resolve(), { once: true })
            gv.currentTime = want
          })
        }
        if (ghostIdxRef.current !== g.clip) {
          ghostIdxRef.current = g.clip
          setGhostIdx(g.clip)
          await new Promise((r) => setTimeout(r, 30))
        }
      }
      paintRef.current(f.c, subTime(f, sub), T + sub / fps)
      await nextFrame()
    }
    return () => {
      delete window.__studio
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportMode])

  // ---- Seeking ------------------------------------------------------------------------
  // The playhead stays inside a clip's trim: footage trimmed or deleted off either end is
  // gone. `free` is for dragging the trim handles themselves.
  const seekClip = (i: number, r: number, free = false) => {
    const c = live.current.doc.clips[i]
    if (!c) return
    const { duration } = infoOf(c.media).data.video
    const t = free ? Math.min(Math.max(r, 0), duration) : Math.min(Math.max(r, c.edit.trim.start), c.edit.trim.end)
    const el = activeEl.current
    if (i !== pos.current.i || !el) activate(i, t, playingRef.current)
    else {
      if (el.paused) seekLatest(el, t)
      else el.currentTime = t
      pos.current = { i, r: t }
    }
    setClipTime(t)
    setTime(projectTimeOf(i, t))
    restartAudio()
  }
  const seekProject = (T: number) => {
    const { doc, lay } = live.current
    const { index, r } = locate(lay, doc.clips, Math.min(Math.max(T, 0), lay.total))
    if (index >= 0) seekClip(index, r)
  }
  // Hover previews put the playhead back where it was, even in another clip.
  const hoverAt = useRef<{ i: number; r: number } | null>(null)
  const hoverSave = () => {
    hoverAt.current = { ...pos.current }
  }
  const hoverRestore = () => {
    const h = hoverAt.current
    hoverAt.current = null
    if (h) seekClip(h.i, h.r, true)
  }
  const hoverCommit = () => {
    hoverAt.current = null
  }

  const toggle = () => {
    if (playingRef.current || shuttle.current) return pause()
    const { doc } = live.current
    let { i, r } = pos.current
    const last = doc.clips.length - 1
    const e = doc.clips[i].edit
    if (r >= e.trim.end - 0.05) {
      i = i >= last ? 0 : i + 1
      r = startOf(doc.clips[i].edit)
    } else if (r < e.trim.start - EDGE) r = e.trim.start
    const cut = inSection(doc.clips[i].edit.cuts, r)
    if (cut && cut.end - r > EDGE) {
      if (cut.end < doc.clips[i].edit.trim.end) r = cut.end
      else {
        i = i >= last ? 0 : i + 1
        r = startOf(doc.clips[i].edit)
      }
    }
    activate(i, r, true)
  }
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    // A button you tabbed to still presses with Space. One you clicked with the mouse keeps
    // focus too, but there Space should play, not press "Zoom" again.
    let clicked: Element | null = null
    const onPointer = (e: PointerEvent) => {
      clicked = (e.target as Element).closest?.('button') ?? null
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') clicked = null
      if (e.code !== 'Space') return
      const el = e.target as HTMLElement
      const tag = el.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || el.isContentEditable) return
      if (tag === 'BUTTON' && el !== clicked) return
      e.preventDefault()
      toggleRef.current()
    }
    // The button would still click on key-up, so that is held back too.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && (e.target as HTMLElement).tagName === 'BUTTON' && e.target === clicked) e.preventDefault()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])

  // ---- Comments -----------------------------------------------------------------------
  // Pinned comments: pause, click a spot in the video, type a note.
  const [commenting, setCommenting] = useState(false)
  const [draft, setDraft] = useState<{ t: number; x: number; y: number; text: string } | null>(null)
  const [activeComment, setActiveComment] = useState<string | null>(null)
  // A comment whose Delete was pressed once, waiting for Delete? to confirm.
  const [deleting, setDeleting] = useState<string | null>(null)
  const { comments } = doc
  const openComments = comments.filter((c) => !c.resolved)
  // Comments wait here until you press Send to agent: that sets Changes requested and saves
  // straight away, so the watcher runs once on the whole batch.
  const agentBusy = status === 'changes_requested' && openComments.length > 0
  const sendToAgent = () => {
    if (!openComments.length) return
    saveSoon.current = true
    setStatus('changes_requested')
  }
  const startCommenting = () => {
    pause()
    setDraft(null)
    setCommenting(true)
  }
  const placePin = (e: React.PointerEvent) => {
    const box = zoomRef.current?.getBoundingClientRect()
    if (!box) return
    e.preventDefault()
    e.stopPropagation()
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width))
    const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height))
    const now = projectTimeOf(pos.current.i, pos.current.r)
    setDraft({ t: Math.min(lay.total, Math.max(0, now)), x, y, text: '' })
  }
  const saveDraft = () => {
    if (!draft || !draft.text.trim()) return
    const c: ReviewComment = {
      id: newId(),
      t: Math.round(draft.t * 100) / 100,
      x: Math.round(draft.x * 1000) / 1000,
      y: Math.round(draft.y * 1000) / 1000,
      text: draft.text.trim(),
      createdAt: new Date().toISOString(),
      resolved: false,
    }
    setComments((cs) => [...cs, c].sort((a, b) => a.t - b.t))
    setDraft(null)
    setCommenting(false)
    setActiveComment(c.id)
  }
  const patchComment = (id: string, patch: Partial<ReviewComment>) => setComments((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)))
  const toggleDone = (c: ReviewComment) => patchComment(c.id, c.resolved ? { resolved: false } : { resolved: true, resolvedAt: new Date().toISOString() })
  const deleteComment = (id: string) => {
    setComments((cs) => cs.filter((x) => x.id !== id))
    setDeleting(null)
    setActiveComment((a) => (a === id ? null : a))
  }
  // Mark done / Reopen and Delete (pressed twice: Delete, then Delete?), the same in the
  // Comments panel and in a pin's note on the video.
  const commentActions = (c: ReviewComment) =>
    deleting === c.id ? (
      <div className="comment-actions">
        <button className="reset-btn danger" autoFocus onClick={() => deleteComment(c.id)}>
          Delete?
        </button>
        <button className="reset-btn" onClick={() => setDeleting(null)}>
          Cancel
        </button>
      </div>
    ) : (
      <div className="comment-actions">
        <button className={`reset-btn ${c.resolved ? '' : 'primary'}`} onClick={() => toggleDone(c)}>
          {c.resolved ? 'Reopen' : 'Mark done'}
        </button>
        <button className="reset-btn" onClick={() => setDeleting(c.id)}>
          Delete
        </button>
      </div>
    )
  const pinEls = useRef(new Map<string, HTMLElement>())
  const pinRef = (id: string) => (el: HTMLElement | null) => {
    if (el) pinEls.current.set(id, el)
    else pinEls.current.delete(id)
  }
  // Press a pin and drag to move it; a press without moving opens its note.
  const dragPin = (onMove: (x: number, y: number) => void, onClick?: () => void) => (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const box = zoomRef.current?.getBoundingClientRect()
    if (!box) return
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      moved = true
      const b = zoomRef.current!.getBoundingClientRect()
      onMove(
        Math.round(Math.min(1, Math.max(0, (ev.clientX - b.left) / b.width)) * 1000) / 1000,
        Math.round(Math.min(1, Math.max(0, (ev.clientY - b.top) / b.height)) * 1000) / 1000,
      )
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      if (!moved) onClick?.()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const cancelCommenting = () => {
    setCommenting(false)
    setDraft(null)
  }
  // C (and the Comment button) toggles placing a comment. A note half written isn't thrown
  // away by it: C takes you back to its text box instead.
  const toggleCommenting = () => {
    if (draft?.text.trim()) {
      document.querySelector<HTMLTextAreaElement>('.pin-form textarea')?.focus({ preventScroll: true })
      return
    }
    if (commenting) cancelCommenting()
    else startCommenting()
  }
  const toggleCommentingRef = useRef(toggleCommenting)
  toggleCommentingRef.current = toggleCommenting
  const cancelCommentingRef = useRef(cancelCommenting)
  cancelCommentingRef.current = cancelCommenting

  const [confirmRegen, setConfirmRegen] = useState(false)
  const regenerate = (fromTest = focus.useTest) => {
    const info = infoOf(focus.media)
    setClipEdit(focus.id, (e) => ({ ...e, zooms: zoomsFromClicks(shownClicks(fromTest ? info.testClicks : info.realClicks, e), live.current.zoom) }))
    setSelected(null)
  }

  // ---- Saving -------------------------------------------------------------------------
  // Auto-save: every change is written to projects/<name>.json shortly after.
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const lastSaved = useRef<string | null>(null)
  const pending = useRef<string | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)
  const saveSoon = useRef(false)
  const url = `/api/projects/${encodeURIComponent(name)}`

  // The revision this editor's state is based on. Saves send it, so a save never
  // silently overwrites changes the review agent made in the meantime.
  const knownRev = useRef<number>(saved?.revision ?? 0)
  const [conflict, setConflict] = useState<ProjectFile | null>(null)
  const bodyOf = (s: { status: ReviewStatus; doc: Doc; zoom: ZoomSettings; look: LookSettings }) =>
    JSON.stringify({
      version: 3,
      status: s.status,
      clips: s.doc.clips.map((c) => ({
        id: c.id,
        media: c.media,
        edit: c.edit,
        // A clip on the project's fill follows it, so it isn't saved.
        ...(c.fit !== (s.look.fill ?? 'blur') ? { fit: c.fit } : {}),
        useTest: c.useTest,
        cover: c.cover,
        ...(c.device ? { device: c.device } : {}),
        ...(c.box ? { box: c.box } : {}),
        ...(c.cleanVoice ? { cleanVoice: true } : {}),
        ...(c.color ? { color: c.color } : {}),
        ...(c.transition ? { transition: c.transition } : {}),
        ...(c.endScreen ? { endScreen: true } : {}),
      })),
      edit: s.doc.edit,
      zoom: s.zoom,
      look: s.look,
      comments: s.doc.comments,
      ...(s.doc.markers.length ? { markers: s.doc.markers } : {}),
      ...(s.doc.layers.length || hadLayers.current ? { layers: s.doc.layers } : {}),
      ...(s.doc.fades ? { fades: s.doc.fades } : {}),
      ...(s.doc.loudness === false ? { loudness: false } : {}),
    } satisfies ProjectFile)
  const firstDuration = infoOf(doc.clips[0].media).data.video.duration
  const migrate = (raw: unknown) => migrateProject(raw, name, mediaRef.current[name]?.video.duration ?? firstDuration)

  // Saves in flight. The file watcher below holds off while one is, so it can't mistake
  // this editor's own save (already on disk, reply not back yet) for someone else's.
  const inFlight = useRef(0)
  const write = async (body: string, keepalive = false, force = false) => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (!force) headers['X-Base-Revision'] = String(knownRev.current)
    inFlight.current++
    try {
      const res = await fetch(url, { method: 'PUT', headers, body, keepalive })
      if (res.ok) {
        const r = await res.json().catch(() => null)
        if (r && typeof r.revision === 'number') knownRev.current = r.revision
      } else if (res.status === 409) {
        const disk = migrate(await res.json().catch(() => null))
        if (disk) setConflict(disk)
      }
      return res
    } finally {
      inFlight.current--
    }
  }

  // Loads any recordings a project uses that this editor hasn't loaded yet.
  const ensureMedia = async (names: string[]) => {
    const missing = [...new Set(names)].filter((m) => !mediaRef.current[m])
    if (!missing.length) return true
    const got = await Promise.all(
      missing.map((m) =>
        fetch(`/recordings/${encodeURIComponent(m)}/events.json`)
          .then((r) => (r.ok ? (r.json() as Promise<EventsFile>) : null))
          .catch(() => null),
      ),
    )
    if (got.some((g) => !g)) return false
    const add: Record<string, EventsFile> = {}
    missing.forEach((m, i) => (add[m] = got[i]!))
    mediaRef.current = { ...mediaRef.current, ...add }
    setMediaMap(mediaRef.current)
    return true
  }

  // Layers can show any recording. One that can't be loaded is kept in the file but not drawn.
  const ensureLayerMedia = async (names: string[]) => {
    for (const m of [...new Set(names)]) if (!mediaRef.current[m]) await ensureMedia([m])
  }

  // A recorder take with a camera gets its bubble, an ordinary layer, the first time it's opened
  // in a project: with no project file yet, or as a clip saved without an edit (just added). It
  // is saved then, so a bubble you delete stays gone.
  useEffect(() => {
    if (exportMode) return
    const fresh = new Set((saved ? saved.clips.filter((c) => !c.edit) : [{ media: name }]).map((c) => c.media))
    const want = [...fresh].filter((m) => mediaRef.current[m]?.camera && !live.current.doc.layers.some((l) => l.follow?.media === m))
    if (!want.length) return
    let stop = false
    void (async () => {
      const made: Layer[] = []
      for (const m of want) {
        const res = (await fetch(`/api/recordings/${encodeURIComponent(m)}/camera`, { method: 'POST' })
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)) as { name?: string } | null
        if (stop || !res?.name || !(await ensureMedia([res.name]))) continue
        const { doc, lay } = live.current
        const slots = lay.slots.filter((sl) => doc.clips[sl.index]?.media === m)
        if (!slots.length) continue
        const start = Math.min(...slots.map((sl) => sl.start))
        const end = Math.max(...slots.map((sl) => sl.end))
        made.push(bubbleLayer(newId(), res.name, m, mediaRef.current[m].camera!.start, start, end, screenAspect))
      }
      if (stop || !made.length) return
      saveSoon.current = true
      setLayers((ls) => {
        const add = made.filter((b) => !ls.some((l) => l.follow?.media === b.follow?.media))
        return [...ls, ...add.map((b) => ({ ...b, track: freeTrack(ls, b.start, b.end) }))]
      })
    })()
    return () => {
      stop = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportMode])

  // Loads a spec someone else saved (usually the review agent) into the editor.
  const applyExternal = async (f: ProjectFile) => {
    if (!(await ensureMedia(f.clips.map((c) => c.media)))) {
      setNotice('This project changed outside the editor, but one of its clips is missing from recordings/, so it was not loaded.')
      return
    }
    await ensureLayerMedia((f.layers ?? []).map((l) => l.media))
    const nextDoc = loadDoc(f)
    const next = { status: f.status, doc: nextDoc, zoom: zoomSettingsOf(f.zoom), look: lookSettingsOf(f.look) }
    hadLayers.current = Array.isArray(f.layers)
    window.clearTimeout(saveTimer.current)
    lastSaved.current = bodyOf(next)
    pending.current = null
    knownRev.current = f.revision ?? knownRev.current
    setStatus(next.status)
    replaceDoc(nextDoc)
    setZoom(next.zoom)
    setLook(next.look)
    setSelected(null)
    setConflict(null)
    setSaveState('saved')
  }
  const applyExternalRef = useRef(applyExternal)
  applyExternalRef.current = applyExternal

  // Watch the file for changes made outside the editor, such as the review agent.
  useEffect(() => {
    if (exportMode) return
    let stop = false
    const check = async () => {
      if (document.hidden) return
      const raw = await fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      const f = migrate(raw)
      if (stop || inFlight.current > 0 || !f || typeof f.revision !== 'number' || f.revision <= knownRev.current) return
      if (pending.current === null) {
        await applyExternalRef.current(f)
        setNotice(f.status === 'in_review' ? 'The review agent applied your comments. Undo steps back through its changes.' : 'This video was changed outside the editor, so the latest version is loaded.')
      } else {
        setConflict(f)
      }
    }
    const id = window.setInterval(() => void check(), 2500)
    return () => {
      stop = true
      window.clearInterval(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, exportMode])

  // Writes unsaved edits to disk. A project that was never saved gets its file written
  // too, so the export and "Save version" always find one. Resolves true when the file
  // on disk matches the editor.
  const saveNow = async (): Promise<boolean> => {
    window.clearTimeout(saveTimer.current)
    const body = pending.current ?? (knownRev.current === 0 ? lastSaved.current : null)
    if (body === null) return true
    setSaveState('saving')
    try {
      const res = await write(body)
      if (res.ok) {
        lastSaved.current = body
        if (pending.current === body) pending.current = null
      }
      setSaveState(res.ok ? (pending.current === null ? 'saved' : 'dirty') : res.status === 409 ? 'dirty' : 'error')
      return res.ok
    } catch {
      setSaveState('error')
      return false
    }
  }
  const saveNowRef = useRef(saveNow)
  saveNowRef.current = saveNow

  // Edits wait for the Save button (or ⌘S); a quiet few seconds saves them too, as a safety net.
  useEffect(() => {
    if (exportMode) return
    const body = bodyOf({ status, doc, zoom, look })
    if (lastSaved.current === null) {
      lastSaved.current = body
      return
    }
    window.clearTimeout(saveTimer.current)
    if (body === lastSaved.current) {
      pending.current = null
      setSaveState('saved')
      return
    }
    pending.current = body
    setSaveState('dirty')
    // Adding clips saves straight away, so the sidebar can tell the new recordings belong here.
    if (saveSoon.current && !conflict) {
      saveSoon.current = false
      void saveNowRef.current().then(() => onProjectsChanged?.())
      return
    }
    // While there's a conflict, nothing saves until you choose which version to keep.
    if (!conflict) saveTimer.current = window.setTimeout(() => void saveNowRef.current(), 4000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, zoom, look, status, conflict])

  // Don't lose the last change if the page is closed or you switch projects.
  useEffect(() => {
    const flush = () => {
      if (pending.current === null) return
      void write(pending.current, pending.current.length < 60000)
      pending.current = null
    }
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('pagehide', flush)
      window.clearTimeout(saveTimer.current)
      flush()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (exportMode) return
    window.__studioSave = () => saveNowRef.current()
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void saveNowRef.current()
      }
      // One-key shortcuts work wherever focus is, except in a real text field (see typingIn):
      // a checkbox, switch, select or button you clicked last doesn't swallow them.
      const typing = typingIn(e.target)
      const plain = !typing && !e.metaKey && !e.ctrlKey && !e.altKey && !e.isComposing
      const letter = plain ? shortcutLetter(e) : ''
      // J K L, I O X, Option-X, Option-[ ], Option-F, comma and period (see "Ranges, trims…").
      if (!typing && !e.metaKey && !e.ctrlKey && !e.isComposing) {
        const k = fckeys.current
        if (e.altKey && !e.shiftKey) {
          const act = e.code === 'KeyX' ? k.clearMarks : e.code === 'BracketLeft' ? () => k.trimToHere('start') : e.code === 'BracketRight' ? () => k.trimToHere('end') : e.code === 'KeyF' ? () => void k.freezeFrame() : null
          if (act) {
            e.preventDefault()
            if (!e.repeat) act()
            return
          }
        }
        if (!e.altKey && (e.code === 'Comma' || e.code === 'Period')) {
          e.preventDefault()
          k.nudge((e.code === 'Comma' ? -1 : 1) * (e.shiftKey ? 10 : 1))
          return
        }
        if (!e.altKey && !e.shiftKey && (letter === 'j' || letter === 'k' || letter === 'l')) {
          e.preventDefault()
          if (letter === 'k') {
            kHeld.current = true
            if (!e.repeat) k.pause()
          } else if (kHeld.current) k.stepFrame(letter === 'j' ? -1 : 1)
          else if (!e.repeat) k.shuttleKey(letter === 'j' ? -1 : 1)
          return
        }
        if (!e.altKey && !e.shiftKey && (letter === 'i' || letter === 'o' || letter === 'x')) {
          e.preventDefault()
          if (!e.repeat) (letter === 'i' ? k.markIn : letter === 'o' ? k.markOut : k.markClip)()
          return
        }
        if ((e.key === 'Delete' || e.key === 'Backspace') && rangeRef.current) {
          e.preventDefault()
          if (!e.repeat) k.deleteRange()
          return
        }
        if (e.key === 'Escape' && rangeRef.current) k.clearMarks()
      }
      if (letter === 't' || letter === 'c' || letter === 'm') {
        // preventDefault also keeps a focused select from jumping to an option starting with it.
        e.preventDefault()
        if (e.repeat) return
        if (letter === 't') addTextRef.current()
        else if (letter === 'c') toggleCommentingRef.current()
        else addMarkerRef.current()
        return
      }
      if (e.key === 'Escape' && !typing) cancelCommentingRef.current()
      // ⌥⌘B detaches the selected clip's sound (or the one under the playhead), like iMovie.
      if ((e.metaKey || e.ctrlKey) && e.altKey && !e.shiftKey && e.code === 'KeyB' && !typing) {
        e.preventDefault()
        if (!e.repeat) detachRef.current()
        return
      }
      // ⌘C ⌘V ⌘D on the timeline's things; never in a text field, and ⌘C leaves words you've
      // highlighted on the page to the browser.
      const cmd = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && !typing && (cmd === 'c' || cmd === 'v' || cmd === 'd')) {
        if (cmd === 'c' && window.getSelection()?.toString()) return
        if (cmd === 'd') e.preventDefault() // never the browser's bookmark
        if (e.repeat && cmd !== 'd') return
        if (copyKeys.current[cmd]()) e.preventDefault()
        return
      }
      // ⌘Z is the editor's Undo everywhere except in words you're typing: a number box (a
      // stepper) counts as not typing, so ⌘Z there undoes the last change too. There is no
      // plain Z shortcut, so a ⌘Z pressed a little out of order never does anything else.
      const numberBox = e.target instanceof HTMLElement && !!e.target.closest('.stepper')
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && (!typing || numberBox)) {
        e.preventDefault()
        undoRef.current()
      }
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (shortcutLetter(e) === 'k') kHeld.current = false
    }
    const onBlur = () => (kHeld.current = false)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    window.addEventListener('blur', onBlur)
    return () => {
      delete window.__studioSave
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
      window.removeEventListener('blur', onBlur)
    }
  }, [exportMode])

  // ---- Toolbar actions ----------------------------------------------------------------
  // They act on the clip under the playhead, and open it on the clip timeline.
  const here = () => {
    const { i, r } = pos.current
    const c = live.current.doc.clips[i]
    if (c && c.id !== focusId) setFocusId(c.id)
    return { i, r, c }
  }

  const [raise, setRaise] = useState<{ row: 'zoom'; n: number } | null>(null)
  const addZoom = () => {
    const { r, c } = here()
    const p = cursorAt(infoOf(c.media).pointer, r)
    const inside = p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
    const z0 = { id: newId(), t: r, x: inside ? p.x : 0.5, y: inside ? p.y : 0.5 }
    // One zoom per spot: the playhead already in a zoom selects that one; otherwise the new zoom
    // is made short enough to fit between its neighbours.
    const zs = live.current.zoom
    const inside0 = c.edit.zooms.find((x) => {
      const s = zoomSpan(x, zs)
      return r >= s.start && r <= s.end
    })
    if (inside0) {
      setRaise((x) => ({ row: 'zoom', n: (x?.n ?? 0) + 1 }))
      return setSelected({ kind: 'zoom', id: inside0.id, clip: c.id })
    }
    const z = fitZoom(c.edit.zooms, z0, zs)
    if (!z) return
    setClipEdit(c.id, (e) => ({ ...e, zooms: [...e.zooms, z] }))
    setSelected({ kind: 'zoom', id: z.id, clip: c.id })
  }

  // ⌘B: splits the clip under the playhead into two clips there. It plays exactly as before.
  const splitAtPlayhead = () => {
    const { i, r } = pos.current
    const before = live.current.doc.clips
    const next = splitClip(before, i, r, live.current.zoom)
    if (!next) return
    setClips(() => next, { commit: true })
    // A selected clip's first half stays selected (Final Cut does the same).
    setSelected(selectionAfterSplit(live.current.selected, before, next, i))
  }

  const addSpeed = () => {
    const { r, c } = here()
    const { trim, speeds } = c.edit
    let start = Math.min(Math.max(r, trim.start), trim.end - 0.5)
    // Speed sections never stack: on one already, open it instead of adding a second on top.
    const under = speeds.find((s) => start >= s.start - 0.01 && start < s.end)
    if (under) {
      setSelected({ kind: 'speed', id: under.id, clip: c.id })
      return
    }
    const next = Math.min(...speeds.filter((s) => s.start > start).map((s) => s.start), Infinity)
    const end = Math.min(start + 2, trim.end, next)
    if (end - start < 0.3) {
      const nextSpeed = speeds.find((s) => s.start === next)
      if (nextSpeed) setSelected({ kind: 'speed', id: nextSpeed.id, clip: c.id })
      return
    }
    const prevEnd = Math.max(...speeds.filter((s) => s.end <= start + 0.01).map((s) => s.end), trim.start)
    start = Math.max(prevEnd, Math.min(start, end - 0.5))
    const sp: SpeedSection = { id: newId(), start, end, rate: 2 }
    setClipEdit(c.id, (e) => ({ ...e, speeds: [...e.speeds, sp] }))
    setSelected({ kind: 'speed', id: sp.id, clip: c.id })
  }

  const nowT = () => projectTimeOf(pos.current.i, pos.current.r)

  const addSound = (sound: SoundId = 'builtin/pop') => {
    const t = Math.min(Math.max(nowT(), 0), Math.max(0, lay.total - 0.05))
    const cue: SoundCue = { id: newId(), t: Math.round(t * 1000) / 1000, sound, volume: 0.8 }
    setProject((e) => ({ ...e, sounds: [...e.sounds, cue] }))
    setSelected({ kind: 'sound', id: cue.id })
    engine.current!.preview(cue.sound, cue.volume)
  }

  // Text (T): a 2-second label in the middle of the frame at the playhead, ready to type into.
  // The Text button's menu adds one of the ready-made titles the same way.
  const addText = (template: (typeof TEXT_TEMPLATES)[number] = TEXT_TEMPLATES[0]) => {
    pause()
    setTextMenu(false)
    const total = live.current.lay.total
    const start = Math.round(Math.min(Math.max(nowT(), 0), Math.max(0, total - 0.5)) * 1000) / 1000
    const end = Math.min(start + template.seconds, total)
    const o: TextOverlay = normalizeOverlay({ ...template.make, id: newId(), start, end })
    setProject((e) => ({ ...e, overlays: [...e.overlays, o] }))
    setMode('edit') // T works from the Style tab too; the Text lane is in Edit
    setSelected({ kind: 'text', id: o.id })
    setEditingText(o.id)
    if (Math.abs(nowT() - start) > 1e-3) seekProject(start)
  }
  const addTextRef = useRef(() => addText())
  addTextRef.current = () => addText()
  const [textMenu, setTextMenu] = useState(false)
  const textBtn = useRef<HTMLButtonElement>(null)
  const closeTextMenu = useCallback(() => setTextMenu(false), [])
  useDismiss(textMenu, '.text-menu, .text-btn', closeTextMenu)
  // Tools: the whole-clip helpers (each works on the selected clip, or every clip).
  const [toolsMenu, setToolsMenu] = useState(false)
  const toolsBtn = useRef<HTMLButtonElement>(null)
  const closeToolsMenu = useCallback(() => setToolsMenu(false), [])
  useDismiss(toolsMenu, '.tools-menu, .tools-btn', closeToolsMenu)
  const runTool = (f: () => unknown) => {
    setToolsMenu(false)
    void f()
  }

  // ---- Markers ------------------------------------------------------------------------
  // M drops a marker at the playhead (project time), like iMovie. One already there is
  // picked instead of stacking a second on it.
  const addMarker = () => {
    const { lay } = live.current
    const t = Math.round(Math.min(Math.max(nowT(), 0), lay.total) * 1000) / 1000
    const near = live.current.doc.markers.find((m) => Math.abs(m.t - t) < 0.05)
    if (near) {
      setSelected({ kind: 'marker', id: near.id })
      return
    }
    const m: Marker = { id: newId(), t }
    setMarkers((ms) => [...ms, m].sort((a, b) => a.t - b.t))
    setSelected({ kind: 'marker', id: m.id })
  }
  // Right-click on the timeline (at a moment) or on the video (at the playhead): the tools, at
  // that moment. On the video, Comment pins the note where you clicked.
  const [menu, setMenu] = useState<{ x: number; y: number; pin?: { x: number; y: number }; sel: Sel | null } | null>(null)
  const openMenu = (x: number, y: number, t?: number, sel?: Sel) => {
    if (t !== undefined) seekProject(t)
    pause()
    let pin: { x: number; y: number } | undefined
    const box = t === undefined ? zoomRef.current?.getBoundingClientRect() : undefined
    if (box && x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) pin = { x: (x - box.left) / box.width, y: (y - box.top) / box.height }
    setMenu({ x, y, pin, sel: sel ?? live.current.selected })
  }
  // ---- Sound and speed of a clip (right-click) ------------------------------------------------
  // The clips a right-click acts on: the selected ones, or the one under the playhead.
  const soundClipIds = (sel: Sel | null) => {
    if (sel?.kind === 'clip') return [...new Set(selIds(sel, 'clip').map((k) => k.split('#')[0]))]
    const c = live.current.doc.clips[pos.current.i]
    return c && !sel ? [c.id] : []
  }
  // Whether a clip has any sound of its own still on (the video's, or a take's mic or computer sound).
  const clipSounds = (c: ClipState) => {
    const info = soundInfoOf(c.media)
    if (!info) return { has: false, on: false }
    const has = info.hasSound || info.tracks.length > 0
    const on = (info.hasSound && c.edit.videoSound.on) || info.tracks.some((t) => trackSound(c.edit, t.source).on)
    return { has, on }
  }
  // Detach audio (⌥⌘B): each clip's sound becomes blocks on the Clip audio row, in one undo step.
  const detachSel = (sel: Sel | null = live.current.selected) => {
    const ids = soundClipIds(sel)
    const { doc, lay: l } = live.current
    const made: ClipAudio[] = []
    const edits = new Map<string, EditState>()
    doc.clips.forEach((c, i) => {
      const info = soundInfoOf(c.media)
      if (!ids.includes(c.id) || !info || !l.slots[i]) return
      const r = detachAudio(c.edit, c.media, l.slots[i].start, info)
      if (!r) return
      edits.set(c.id, r.edit)
      made.push(...r.audio)
    })
    if (!made.length) {
      showToast(ids.some((id) => doc.clips.find((c) => c.id === id)?.edit.soundDetached) ? 'Its sound is already detached' : 'No sound to detach')
      return
    }
    setDocState((d) => {
      const n = { ...d, clips: d.clips.map((c) => (edits.has(c.id) ? { ...c, edit: edits.get(c.id)! } : c)), edit: { ...d.edit, audio: [...(d.edit.audio ?? []), ...made] } }
      anchor.current = n
      return n
    })
    setMode('edit')
    setSelected({ kind: 'audio', id: made[0].id })
  }
  const detachRef = useRef(detachSel)
  detachRef.current = detachSel
  // Mute / Unmute what was right-clicked: clips (all their sound), a layer's sound, or a block of
  // detached audio. Its volume is kept for when it's back on.
  const muteItem = (sel: Sel | null): MenuItem | null => {
    const { doc } = live.current
    if (sel?.kind === 'layer') {
      const ls = doc.layers.filter((l) => selIds(sel, 'layer').includes(l.id) && soundInfoOf(l.media)?.hasSound)
      if (!ls.length) return { label: 'Mute', disabled: true, onPick: () => {} }
      const on = ls.some((l) => l.sound.on)
      return { label: on ? 'Mute' : 'Unmute', onPick: () => setLayers((xs) => xs.map((l) => (ls.some((x) => x.id === l.id) ? { ...l, sound: { ...l.sound, on: !on } } : l))) }
    }
    if (sel?.kind === 'audio') {
      const a = (doc.edit.audio ?? []).find((x) => x.id === sel.id)
      if (!a) return null
      return { label: a.muted ? 'Unmute' : 'Mute', onPick: () => setProject((e) => ({ ...e, audio: (e.audio ?? []).map((x) => (x.id === a.id ? { ...x, muted: a.muted ? undefined : true } : x)) })) }
    }
    const cs = doc.clips.filter((c) => soundClipIds(sel).includes(c.id))
    if (!cs.length) return null
    const live_ = cs.filter((c) => clipSounds(c).has && !c.edit.soundDetached)
    if (!live_.length) return { label: cs.some((c) => c.edit.soundDetached) ? 'Sound detached' : 'No sound', disabled: true, onPick: () => {} }
    const on = live_.some((c) => clipSounds(c).on)
    return {
      label: on ? 'Mute' : 'Unmute',
      onPick: () =>
        setClips((xs) =>
          xs.map((c) => {
            if (!live_.some((x) => x.id === c.id)) return c
            let edit: EditState = { ...c.edit, videoSound: { ...c.edit.videoSound, on: !on } }
            for (const t of soundInfoOf(c.media)?.tracks ?? []) edit = withTrackSound({ edit }, t.source, { ...trackSound(edit, t.source), on: !on }).edit
            return { ...c, edit }
          }),
        ),
    }
  }
  // Right-click → Speed: one speed for the whole of each clip, in one undo step.
  const SPEEDS = [0.5, 1, 1.5, 2, 4]
  const setClipSpeed = (ids: string[], rate: number) => setClips((cs) => cs.map((c) => (ids.includes(c.id) ? { ...c, edit: wholeClipSpeed(c.edit, rate) } : c)), { commit: true })
  const soundItems = (sel: Sel | null): MenuItem[] => {
    const out: MenuItem[] = []
    const mute = muteItem(sel)
    if (mute) out.push({ ...mute, sep: true })
    if (sel?.kind === 'clip' || !sel) {
      const ids = soundClipIds(sel)
      const cs = live.current.doc.clips.filter((c) => ids.includes(c.id))
      if (cs.length) {
        const can = cs.some((c) => clipSounds(c).on && !c.edit.soundDetached)
        out.push({ label: 'Detach audio', keys: '⌥⌘B', disabled: !can, onPick: () => detachSel(sel) })
        const rates = new Set(cs.map((c) => clipRate(c.edit)))
        const cur = rates.size === 1 ? [...rates][0] : null
        out.push({ label: 'Speed', onPick: () => {}, chips: SPEEDS.map((x) => ({ label: `${x}×`, on: cur !== null && Math.abs(cur - x) < 1e-6, onPick: () => setClipSpeed(ids, x) })) })
      }
    }
    return out
  }
  // Only what acts on the moment or spot you clicked: the tools with a toolbar button and a key
  // (Zoom, Speed, Sound, Text, Comment, Marker) and the whole-video tools (in Tools) aren't here.
  // Duplicate isn't either: ⌘D does it.
  const deleteApi = useRef<(() => void) | null>(null)
  const menuItems = (pin?: { x: number; y: number }, sel: Sel | null = null): MenuItem[] => [
    { label: 'Split', keys: '⌘B', onPick: splitAtPlayhead },
    { label: freezing ? 'Making freeze frame…' : 'Freeze frame', keys: '⌥F', disabled: freezing, onPick: () => void freezeFrame() },
    range
      ? { label: `Delete range (${(range.b - range.a).toFixed(1)}s)`, keys: '⌫', onPick: deleteRange }
      : { label: 'Delete', keys: '⌫', disabled: !sel, onPick: () => deleteApi.current?.() },
    ...soundItems(sel),
    { label: 'Copy', keys: '⌘C', disabled: !copyOf(sel), onPick: () => copySel(sel), sep: true },
    { label: 'Paste', keys: '⌘V', disabled: !hasCopy, onPick: () => pasteCopy() },
    { label: 'Blur area', onPick: () => addMask('blur', pin), sep: true },
    { label: 'Spotlight', onPick: () => addMask('spotlight', pin) },
    { ...captions.menuItem(sel), sep: true },
  ]
  // ---- End screen ---------------------------------------------------------------------
  // A 15-second still card after the last clip (the end-screen colour, or the last frame
  // blurred) with a title on it, for YouTube's end-screen elements. It's a still-image clip.
  const [makingEnd, setMakingEnd] = useState(false)
  const addEndScreen = async (blurred = false) => {
    if (makingEnd) return
    pause()
    setTextMenu(false)
    setMakingEnd(true)
    const { doc, look: lk, lay: l0 } = live.current
    const last = doc.clips[doc.clips.length - 1]
    try {
      const w = 1920
      const blob = await endScreenImage({
        width: w,
        height: Math.round(w / screenAspect / 2) * 2,
        color: lk.endColor,
        frame: blurred ? { src: mediaSrc(last.media, infoOf(last.media).data), t: last.edit.trim.end - 0.05 } : undefined,
      })
      const r = await importFile(new File([blob], 'End screen.png', { type: 'image/png' }), true, END_SCREEN_SECONDS)
      if ('error' in r) return setNotice(r.error)
      if (!(await ensureMedia([r.name]))) return setNotice("Couldn't read the end screen after making it.")
      const clip: ClipState = { ...loadClip({ id: newId(), media: r.name }), endScreen: true }
      const start = l0.total
      lastChangeAt.current = 0
      setClips((cs) => [...cs, clip], { commit: true })
      const tpl = TEXT_TEMPLATES.find((t) => t.id === 'title') ?? TEXT_TEMPLATES[0]
      const o: TextOverlay = normalizeOverlay({ ...tpl.make, id: newId(), start, end: start + END_SCREEN_SECONDS, text: 'Thanks for watching', y: 0.17 })
      setProject((e) => ({ ...e, overlays: [...e.overlays, o] }))
      setMode('edit')
      setSelected({ kind: 'text', id: o.id })
      afterRender.current = () => seekProject(start)
    } catch (err) {
      setNotice(err instanceof Error ? err.message : String(err))
    } finally {
      setMakingEnd(false)
    }
  }
  const addMarkerRef = useRef(addMarker)
  addMarkerRef.current = addMarker

  // ---- Ranges, trims, nudges and stills (like iMovie and Final Cut) ----------------------
  // The frame rate the clips were made at ("Match source" on export); ← → , and . step one
  // frame of it.
  const sourceFps = matchFps(clips.map((c) => ({ fps: infoOf(c.media).data.video.fps, still: infoOf(c.media).data.source.kind === 'image' })))
  const fpsRef = useRef(sourceFps)
  fpsRef.current = sourceFps

  // I and O mark a range of the finished video (project time); with only one of them set it runs
  // to the end or from the start. X marks the clip under the playhead. Delete takes it out.
  const [marks, setMarks] = useState<{ in: number | null; out: number | null }>({ in: null, out: null })
  const range = (() => {
    if (marks.in === null && marks.out === null) return null
    const a = Math.min(marks.in ?? 0, lay.total)
    const b = Math.min(marks.out ?? lay.total, lay.total)
    return b - a > 0.01 ? { a, b } : null
  })()
  const rangeRef = useRef(range)
  rangeRef.current = range
  const markIn = () => {
    const T = r3(clamp(nowT(), 0, lay.total))
    setMarks((m) => ({ in: T, out: m.out !== null && m.out <= T + 0.01 ? null : m.out }))
  }
  const markOut = () => {
    const T = r3(clamp(nowT(), 0, lay.total))
    setMarks((m) => ({ in: m.in !== null && m.in >= T - 0.01 ? null : m.in, out: T }))
  }
  const markClip = () => {
    const r = clipRangeAt(live.current.doc.clips, nowT())
    if (r) setMarks({ in: r3(r.start), out: r3(r.end) })
  }
  const clearMarks = () => setMarks({ in: null, out: null })
  // Delete with a range: that stretch of the video goes from every clip it covers, and the rest
  // closes up, in one undo step (see rippleDelete in editing.ts).
  const deleteRange = () => {
    const r = rangeRef.current
    if (!r) return
    const out = rippleDelete(live.current.doc, r.a, r.b, live.current.zoom)
    if (!out) {
      showToast(r.a <= 0.01 && r.b >= live.current.lay.total - 0.01 ? "That's the whole video. A video needs something left in it." : 'Nothing to take out there')
      return
    }
    const { from, to, ...next } = out
    pause()
    lastChangeAt.current = 0 // its own undo step
    replaceDoc(next)
    setSelected(null)
    clearMarks()
    afterRender.current = () => seekProject(from)
    showToast(`Took out ${(to - from).toFixed(1)}s`)
  }

  // Option-[ and Option-]: trim the start or end of the clip under the playhead to the playhead.
  const trimToHere = (which: 'start' | 'end') => {
    const { doc } = live.current
    const T = nowT()
    const tile = clipRangeAt(doc.clips, T)
    const out = trimToPlayhead(doc.clips, T, which, (m) => infoOf(m).data.video.duration)
    if (!out || !tile) return
    pause()
    lastChangeAt.current = 0
    setClips(() => out.clips, { commit: true })
    afterRender.current = () => seekProject(which === 'start' ? tile.start : T)
  }

  // Comma and period: the selected thing a frame earlier or later (Shift: 10 frames). With
  // nothing selected that can move, the playhead does.
  const nudge = (frames: number) => {
    const { doc, lay, selected: sel } = live.current
    const d = frames / fpsRef.current
    const total = lay.total
    if (sel?.kind === 'text') {
      setProject((e) => ({ ...e, overlays: e.overlays.map((o) => (o.id === sel.id ? { ...o, ...shiftSpan(o.start, o.end, d, 0, total) } : o)) }))
    } else if (sel?.kind === 'sound') {
      setProject((e) => ({ ...e, sounds: e.sounds.map((x) => (x.id === sel.id ? { ...x, t: shiftPoint(x.t, d, 0, Math.max(0, total - 0.05)) } : x)) }))
    } else if (sel?.kind === 'marker') {
      setMarkers((ms) => ms.map((m) => (m.id === sel.id ? { ...m, t: shiftPoint(m.t, d, 0, total) } : m)).sort((a, b) => a.t - b.t))
    } else if (sel?.kind === 'layer') {
      const ids = selIds(sel, 'layer')
      const picked = doc.layers.filter((l) => ids.includes(l.id))
      if (!picked.length) return
      const lo = Math.min(...picked.map((l) => l.start))
      const hi = Math.max(...picked.map((l) => l.end))
      const dd = shiftSpan(lo, hi, d, 0, total).start - lo
      setLayers((ls) => ls.map((l) => (ids.includes(l.id) ? { ...l, start: r3(l.start + dd), end: r3(l.end + dd) } : l)))
    } else if ((sel?.kind === 'zoom' || sel?.kind === 'speed') && sel.clip) {
      // In the clip's recording time: a frame of the video is more of the recording when sped up.
      setClipEdit(sel.clip, (e) => {
        if (sel.kind === 'speed') {
          const sp = e.speeds.find((x) => x.id === sel.id)
          return sp ? { ...e, speeds: shiftSpeed(e.speeds, sel.id, d * sp.rate, e.trim) } : e
        }
        const z = e.zooms.find((x) => x.id === sel.id)
        if (!z) return e
        const t = shiftPoint(z.t, d * rateAt(e, z.t), e.trim.start, e.trim.end)
        const k = t - z.t
        return { ...e, zooms: e.zooms.map((x) => (x === z ? { ...x, t, ...(x.pans ? { pans: x.pans.map((q) => ({ ...q, t: r3(q.t + k) })) } : {}) } : x)) }
      })
    } else seekProject(clamp(nowT() + d, 0, total))
  }

  // Freeze frame (Option-F): 2 s of the frame at the playhead, as a still clip of its own, put in
  // right after the playhead (the clip is split there). A normal clip: trim it, drag it out to
  // hold it longer (up to 10 s). One undo step.
  const FREEZE_SECONDS = 2
  const [freezing, setFreezing] = useState(false)
  const freezeFrame = async () => {
    if (freezing) return
    pause()
    const { i, r } = pos.current
    const c = live.current.doc.clips[i]
    if (!c) return
    setFreezing(true)
    const res = (await fetch(`/api/recordings/${encodeURIComponent(c.media)}/freeze?t=${r.toFixed(3)}`, { method: 'POST' })
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null)) as { name?: string } | null
    const ok = !!res?.name && (await ensureMedia([res.name]))
    setFreezing(false)
    if (!ok) return showToast("Couldn't make a freeze frame here")
    const still = loadClip({
      id: newId(),
      media: res!.name!,
      edit: fillClipEdit({ trim: { start: 0, end: FREEZE_SECONDS }, zooms: [] }, infoOf(res!.name!).data.video.duration),
      fit: c.fit,
      cover: c.cover,
      ...(c.box ? { box: c.box } : {}),
      ...(c.color ? { color: c.color } : {}),
    })
    const zs = live.current.zoom
    let list = live.current.doc.clips
    const k = list.findIndex((x) => x.id === c.id)
    if (k < 0) return
    const T = projectTimeOf(k, r)
    const split = splitClip(list, k, r, zs)
    if (split) list = split
    const tiles = tilesOf(list, layout(list))
    const to = tiles.filter((t) => (t.start + t.end) / 2 < T).length
    const segs = segsOf(tiles)
    segs.splice(to, 0, { clip: still, piece: 0, a: 0, b: FREEZE_SECONDS })
    saveSoon.current = true
    lastChangeAt.current = 0
    setClips(() => rearrange(segs, zs), { commit: true })
    setFocusId(still.id)
    setSelected({ kind: 'clip', id: `${still.id}#0` })
    afterRender.current = () => {
      const j = live.current.doc.clips.findIndex((x) => x.id === still.id)
      if (j >= 0) seekClip(j, 0)
    }
  }

  // Save frame as PNG: the frame at the playhead exactly as the export draws it (background,
  // frame, text and all), at the export size, in outputs/. For thumbnails.
  const [savingFrame, setSavingFrame] = useState(false)
  const saveFramePng = async () => {
    if (savingFrame) return
    pause()
    if (!(await saveNow())) return showToast("Your edits aren't saved yet, so the frame wasn't made. Save, then try again.")
    setSavingFrame(true)
    showToast('Saving frame…', undefined, true)
    const outWidth = layoutFrame.aspect >= 1 ? exportWidth : Math.round((exportWidth * layoutFrame.aspect) / 2) * 2
    const res = (await fetch(`/api/export/frame?name=${encodeURIComponent(name)}&width=${outWidth}&t=${nowT().toFixed(3)}`, { method: 'POST' })
      .then((x) => x.json())
      .catch(() => null)) as { file?: string; error?: string } | null
    setSavingFrame(false)
    if (!res?.file) return showToast(`Couldn't save the frame. ${res?.error ?? ''}`.trim())
    const file = res.file
    showToast(`Saved ${file}`, [{ label: 'Show in Finder', onPick: () => void fetch(`/api/export/reveal?file=${encodeURIComponent(file)}`, { method: 'POST' }) }])
  }

  // Auto colour: measures a few frames of the clip (server, ffmpeg signalstats) and sets its
  // colour steppers to even out exposure and white balance, gently. One undo step.
  const [autoColoring, setAutoColoring] = useState(false)
  const autoColorClip = async (clipId: string) => {
    const c = live.current.doc.clips.find((x) => x.id === clipId)
    if (!c || autoColoring) return
    setAutoColoring(true)
    const list = (await fetch(`/api/recordings/${encodeURIComponent(c.media)}/colorstats?from=${c.edit.trim.start}&to=${c.edit.trim.end}`)
      .then((x) => (x.ok ? x.json() : null))
      .catch(() => null)) as FrameStats[] | null
    setAutoColoring(false)
    if (!Array.isArray(list) || !list.length) return showToast("Couldn't read this clip's colour")
    const color = autoColor(list)
    lastChangeAt.current = 0
    setClips((cs) =>
      cs.map((x) => {
        if (x.id !== clipId) return x
        const n = { ...x }
        if (color) n.color = color
        else delete n.color
        return n
      }),
    )
    showToast(color ? 'Colour evened out. ⌘Z undoes it.' : 'This clip already looks balanced')
  }

  // Holding K: J and L step one frame (slow motion, a frame at a time).
  const stepFrame = (dir: 1 | -1) => {
    pause()
    seekProject(clamp(nowT() + dir / fpsRef.current, 0, live.current.lay.total))
  }
  const keyActs = { shuttleKey, markIn, markOut, markClip, clearMarks, deleteRange, trimToHere, nudge, freezeFrame, stepFrame, pause }
  const fckeys = useRef(keyActs)
  fckeys.current = keyActs

  // ---- Copy, paste, duplicate (⌘C ⌘V ⌘D) -----------------------------------------------
  // Copy keeps the selected thing(s). Paste puts them at the playhead, several keeping their
  // timing to each other; Duplicate puts the copy right after the original (a clip goes in
  // right after it). Each is one undo step and selects what it made.
  const copied = useRef<Copied | null>(null)
  const [hasCopy, setHasCopy] = useState(false)
  const copyOf = (sel: Sel | null): Copied | null => {
    if (!sel) return null
    const { doc } = live.current
    const some = <T,>(items: T[]) => (items.length ? items : null)
    if (sel.kind === 'text') {
      const items = some(doc.edit.overlays.filter((o) => o.id === sel.id))
      return items && { kind: 'text', items }
    }
    if (sel.kind === 'sound') {
      const items = some(doc.edit.sounds.filter((s) => s.id === sel.id))
      return items && { kind: 'sound', items }
    }
    if (sel.kind === 'layer') {
      const ids = selIds(sel, 'layer')
      const items = some(doc.layers.filter((l) => ids.includes(l.id)))
      return items && { kind: 'layer', items }
    }
    if (sel.kind === 'zoom' || sel.kind === 'speed') {
      const c = doc.clips.find((x) => x.id === sel.clip)
      if (!c) return null
      if (sel.kind === 'zoom') {
        const items = some(c.edit.zooms.filter((z) => z.id === sel.id))
        return items && { kind: 'zoom', items }
      }
      const items = some(c.edit.speeds.filter((s) => s.id === sel.id))
      return items && { kind: 'speed', items }
    }
    if (sel.kind === 'clip') {
      const keys = selIds(sel, 'clip')
      const items = some(segsOf(tilesNow().filter((t) => keys.includes(t.key))))
      return items && { kind: 'clip', items }
    }
    return null
  }
  const copySel = (sel: Sel | null = live.current.selected) => {
    const c = copyOf(sel)
    if (!c) return false
    copied.current = c
    setHasCopy(true)
    return true
  }
  // Puts `what` in: at the playhead, or (`after`) right after where it came from.
  const place = (what: Copied, after: boolean, from?: Sel | null) => {
    const { doc, lay, zoom: zs } = live.current
    const total = lay.total
    const T = clamp(nowT(), 0, total)
    const noRoom = () => {
      showToast(after ? 'No room after it' : 'No room for it at the playhead')
      return false
    }
    lastChangeAt.current = 0 // its own undo step
    if (what.kind === 'text') {
      const s0 = Math.min(...what.items.map((o) => o.start))
      const d = after ? Math.max(...what.items.map((o) => o.end)) - s0 : T - s0
      const made = what.items
        .map((o) => ({ ...o, id: newId(), start: r3(o.start + d), end: r3(Math.min(o.end + d, total)) }))
        .filter((o) => o.end - o.start >= 0.1)
      if (!made.length) return noRoom()
      setProject((e) => ({ ...e, overlays: [...e.overlays, ...made] }))
      setSelected({ kind: 'text', id: made[0].id })
      return true
    }
    if (what.kind === 'sound') {
      const t0 = Math.min(...what.items.map((s) => s.t))
      const d = after ? Math.max(...what.items.map((s) => s.t)) - t0 + 0.5 : T - t0
      const made = what.items.map((s) => ({ ...s, id: newId(), t: r3(s.t + d) })).filter((s) => s.t < total - 0.05)
      if (!made.length) return noRoom()
      setProject((e) => ({ ...e, sounds: [...e.sounds, ...made] }))
      setSelected({ kind: 'sound', id: made[0].id })
      return true
    }
    if (what.kind === 'layer') {
      const s0 = Math.min(...what.items.map((l) => l.start))
      const d = after ? Math.max(...what.items.map((l) => l.end)) - s0 : T - s0
      const all = [...doc.layers]
      const made: Layer[] = []
      for (const l of what.items) {
        const start = r3(l.start + d)
        const end = r3(Math.min(l.end + d, total))
        if (end - start < 0.2) continue
        const n: Layer = { ...l, id: newId(), start, end, track: freeTrack(all, start, end, l.track ?? 0) }
        all.push(n)
        made.push(n)
      }
      if (!made.length) return noRoom()
      setLayers((ls) => [...ls, ...made])
      const ids = made.map((l) => l.id)
      setSelected(ids.length > 1 ? { kind: 'layer', id: ids[0], ids } : { kind: 'layer', id: ids[0] })
      return true
    }
    if (what.kind === 'zoom' || what.kind === 'speed') {
      // Into the same clip (Duplicate) or the clip under the playhead (Paste).
      const c = after ? doc.clips.find((x) => x.id === from?.clip) : doc.clips[pos.current.i]
      if (!c) return false
      const { trim } = c.edit
      if (what.kind === 'zoom') {
        const spans = what.items.map((z) => zoomSpan(z, zs))
        const t0 = Math.min(...what.items.map((z) => z.t))
        const d = after ? Math.max(...spans.map((s) => s.end)) - Math.min(...spans.map((s) => s.start)) : pos.current.r - t0
        const made = what.items
          .map((z) => ({
            ...z,
            id: newId(),
            t: r3(z.t + d),
            ...(z.pans ? { pans: z.pans.map((q) => ({ ...q, id: newId(), t: r3(q.t + d) })) } : {}),
          }))
          .filter((z) => z.t >= trim.start && z.t <= trim.end)
          // Never on top of another zoom.
          .filter((z, k, all) => zoomFits([...c.edit.zooms, ...all.slice(0, k)], z, zs))
        if (!made.length) return noRoom()
        setClipEdit(c.id, (e) => ({ ...e, zooms: [...e.zooms, ...made] }))
        setSelected({ kind: 'zoom', id: made[0].id, clip: c.id })
        return true
      }
      // Speed sections never overlap: each copy is cut short at the next one, and none goes
      // where one already is.
      const s0 = Math.min(...what.items.map((s) => s.start))
      const d = after ? Math.max(...what.items.map((s) => s.end)) - s0 : pos.current.r - s0
      const taken = [...c.edit.speeds]
      const made: SpeedSection[] = []
      for (const s of what.items) {
        const start = r3(Math.max(s.start + d, trim.start))
        if (taken.some((x) => start >= x.start - 0.01 && start < x.end - 0.01)) continue
        const next = Math.min(...taken.filter((x) => x.start >= start).map((x) => x.start), Infinity)
        const end = r3(Math.min(s.end + d, trim.end, next))
        if (end - start < 0.3) continue
        const n = { ...s, id: newId(), start, end }
        taken.push(n)
        made.push(n)
      }
      if (!made.length) return noRoom()
      setClipEdit(c.id, (e) => ({ ...e, speeds: [...e.speeds, ...made] }))
      setSelected({ kind: 'speed', id: made[0].id, clip: c.id })
      return true
    }
    // Clips: Duplicate puts the copies right after the last one copied; Paste puts them at the
    // join nearest the playhead.
    const all = tilesNow()
    let to: number
    if (after) {
      const keys = selIds(from ?? null, 'clip')
      to = Math.max(...all.map((t, k) => (keys.includes(t.key) ? k + 1 : -1)))
      if (to < 0) return false
    } else {
      to = all.findIndex((t) => (projectTimeOf(t.index, t.a) + projectTimeOf(t.index, t.b)) / 2 > T)
      if (to < 0) to = all.length
    }
    const clones = new Map<string, ClipState>()
    const made: Seg[] = what.items.map((s) => {
      let c = clones.get(s.clip.id)
      if (!c) clones.set(s.clip.id, (c = cloneClip(s.clip)))
      return { ...s, clip: c }
    })
    const segs = segsOf(all)
    segs.splice(to, 0, ...made)
    const next = rearrange(segs, zs)
    const ts = tilesOf(next, layout(next)).slice(to, to + made.length)
    setClips(() => next, { commit: true })
    if (!ts.length) return true
    setFocusId(ts[0].clip.id)
    setSelected(ts.length > 1 ? { kind: 'clip', id: ts[0].key, ids: ts.map((t) => t.key) } : { kind: 'clip', id: ts[0].key })
    afterRender.current = () => {
      const i = live.current.doc.clips.findIndex((c) => c.id === ts[0].clip.id)
      if (i >= 0) seekClip(i, ts[0].a)
    }
    return true
  }
  const pasteCopy = () => !!copied.current && place(copied.current, false)
  const duplicateSel = (sel: Sel | null = live.current.selected) => {
    const c = copyOf(sel)
    return !!c && place(c, true, sel)
  }
  const copyKeys = useRef({ c: copySel, v: pasteCopy, d: duplicateSel })
  copyKeys.current = { c: () => copySel(), v: pasteCopy, d: () => duplicateSel() }
  const patchText = (id: string, patch: Partial<TextOverlay>) =>
    setProject((e) => ({ ...e, overlays: e.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)) }))

  // ---- Remove pauses ------------------------------------------------------------------
  // Finds the short pauses inside talking in the selected clip's sound (or every clip's, with
  // none selected; see pauses.ts for which) and cuts them out as ordinary cuts, so each one shows
  // as a gap between tiles you can drag back or put back from its join. Long quiet stretches and
  // clips with no talking are left alone. The whole thing undoes in one step.
  // A short message at the foot of the screen, with up to two small buttons. `stay` keeps it up
  // until the next one (for "Finding…"); one with buttons stays a little longer.
  type ToastAction = { label: string; onPick: () => void }
  const [toast, setToast] = useState<{ msg: string; actions?: ToastAction[] } | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const showToast = (msg: string, actions?: ToastAction[], stay = false) => {
    setToast({ msg, actions })
    window.clearTimeout(toastTimer.current)
    if (!stay) toastTimer.current = window.setTimeout(() => setToast(null), actions?.length ? 8000 : 4500)
  }
  // Auto captions (CaptionsPanel.tsx): the Tools and right-click item, a caption's pop-up, the .srt.
  const captions = useCaptions({
    overlays: doc.edit.overlays,
    live,
    setProject,
    showToast,
    pause,
    seek: seekProject,
    selectText: (id) => setSelected({ kind: 'text', id }),
    newStep: () => (lastChangeAt.current = 0),
    isImage: (m) => infoOf(m).data.source.kind === 'image',
  })
  const [findingPauses, setFindingPauses] = useState(false)
  // Gentle, Tight or Custom (see pauses.ts); the last choices are kept on this Mac.
  const [pauseMode, setPauseMode] = useState<PauseMode>(readPauseMode)
  const [customPause, setCustomPause] = useState<CustomPause>(readCustomPause)
  const choosePauseMode = (m: PauseMode) => {
    setPauseMode(m)
    savePauseMode(m)
  }
  const changeCustomPause = (c: Partial<CustomPause>) => {
    const n = normalizeCustom({ ...customPause, ...c })
    setCustomPause(n)
    saveCustomPause(n)
  }
  const pauseSet = pauseLengths(pauseMode, customPause)
  const removePauses = async () => {
    if (findingPauses) return
    pause()
    const sel = live.current.selected
    // The selected clips (one or several), or every clip when none is selected.
    const selClipIds = new Set(selIds(sel, 'clip').map((k) => k.split('#')[0]))
    const selId = selClipIds.size ? [...selClipIds][0] : null
    const targets = live.current.doc.clips.filter((c) => !selClipIds.size || selClipIds.has(c.id))
    // A recorder take's talking is in its mic.wav (the server reads that one when it's there).
    const withSound = targets.filter((c) => infoOf(c.media).data.video.hasAudio || recTracks(infoOf(c.media).data).some((t) => t.source === 'mic'))
    if (!withSound.length) {
      showToast(selId ? 'No talking found in this clip (it has no sound)' : 'No talking found: no clip has sound')
      return
    }
    setFindingPauses(true)
    const media = [...new Set(withSound.map((c) => c.media))]
    const found = new Map<string, Quiet[]>()
    await Promise.all(
      media.map(async (m) => {
        const list = await fetch(`/api/recordings/${encodeURIComponent(m)}/silences?noise=${PAUSE_DB}&min=${QUIET_MIN}&band=voice`)
          .then((r) => (r.ok ? (r.json() as Promise<Quiet[]>) : []))
          .catch(() => [])
        found.set(m, Array.isArray(list) ? list : [])
      }),
    )
    setFindingPauses(false)
    const ids = new Set(withSound.map((c) => c.id))
    let count = 0
    let removed = 0
    let quietClips = 0
    const next = live.current.doc.clips.map((c) => {
      if (!ids.has(c.id)) return c
      const e = c.edit
      // Only short pauses inside talking (see pauses.ts); a clip with no talking is left alone.
      const pauses = talkPauses(found.get(c.media) ?? [], e.trim.start, e.trim.end, pauseSet)
      if (!pauses) {
        quietClips++
        return c
      }
      const add: Section[] = []
      for (const p of pauses) for (const q of uncut(e.cuts, p.start, p.end)) if (q.b - q.a >= 0.05) add.push({ id: newId(), start: r3(q.a), end: r3(q.b) })
      if (!add.length) return c
      const edit = normalizeTrim({ ...e, cuts: [...e.cuts, ...add].sort((x, y) => x.start - y.start) })
      count += add.length
      removed += outputTime(e) - outputTime(edit)
      return { ...c, edit }
    })
    const one = withSound.length === 1
    if (!count) {
      if (quietClips === withSound.length) showToast(one ? 'No talking found in this clip' : 'No talking found in these clips')
      else showToast(one ? 'No short pauses in the talking in this clip' : 'No short pauses in the talking')
      return
    }
    lastChangeAt.current = 0 // its own undo step
    setClips(() => next, { commit: true })
    setSelected(null)
    const first = next.findIndex((c) => ids.has(c.id))
    afterRender.current = () => {
      const { lay } = live.current
      seekProject(lay.slots[Math.max(0, first)]?.start ?? 0)
    }
    const skipped = quietClips ? ` · ${quietClips} clip${quietClips === 1 ? '' : 's'} with no talking left alone` : ''
    showToast(`Removed ${count} pause${count === 1 ? '' : 's'} · ${removed.toFixed(1)}s saved${skipped}`)
  }

  // ---- Split at scene changes ----------------------------------------------------------
  // Finds where the picture changes all at once in a clip (a cut, or the join between videos
  // that were put together into one file) and splits the clip there, like ⌘B at each one, in
  // one undo step. The message offers More / Fewer, which redo it at another sensitivity
  // (the scores are kept, so that's instant) as long as nothing else changed in between.
  const [findingScenes, setFindingScenes] = useState(false)
  const splitScenes = async (clipId: string, level = SCENE_NORMAL) => {
    if (findingScenes) return
    const c0 = live.current.doc.clips.find((c) => c.id === clipId)
    if (!c0) return
    pause()
    setFindingScenes(true)
    showToast('Finding scene changes…', undefined, true)
    const list = await fetch(`/api/recordings/${encodeURIComponent(c0.media)}/scenes`)
      .then((r) => (r.ok ? (r.json() as Promise<SceneScore[]>) : null))
      .catch(() => null)
    setFindingScenes(false)
    if (!Array.isArray(list)) {
      showToast("Couldn't look for scene changes in this clip")
      return
    }
    const i = live.current.doc.clips.findIndex((c) => c.id === clipId)
    if (i < 0) return setToast(null)
    const c = live.current.doc.clips[i]
    let clips = live.current.doc.clips
    let k = i
    let n = 0
    for (const r of sceneCuts(list, level, c.edit.trim.start, c.edit.trim.end)) {
      const next = splitClip(clips, k, r, live.current.zoom)
      if (!next) continue // in a cut, or too near a piece's end
      clips = next
      k++
      n++
    }
    const more = level < SCENE_LEVELS.length - 1
    const fewer = level > 0
    if (!n) {
      showToast(level > SCENE_NORMAL ? 'No scene changes found in this clip, even looking closely' : 'No scene changes found in this clip', more ? [{ label: 'Look closer', onPick: () => void splitScenes(clipId, level + 1) }] : undefined)
      return
    }
    lastChangeAt.current = 0 // its own undo step
    setClips(() => clips, { commit: true })
    setSelected(null)
    let after: Doc | null = null
    afterRender.current = () => {
      after = live.current.doc
      const j = live.current.doc.clips.findIndex((x) => x.id === clipId)
      if (j >= 0) setFocusId(clipId)
    }
    // More or Fewer: back to before the split and again at the other level, if it's still the
    // last thing that happened.
    const redo = (to: number) => () => {
      if (after && live.current.doc !== after) {
        showToast('Something changed since: undo the split first, then try again')
        return
      }
      undo()
      afterRender.current = () => void splitScenes(clipId, to)
    }
    const acts: ToastAction[] = []
    if (fewer) acts.push({ label: 'Fewer', onPick: redo(level - 1) })
    if (more) acts.push({ label: 'More', onPick: redo(level + 1) })
    showToast(`Split into ${n + 1} clips`, acts)
  }
  const sceneClipOf = (sel: Sel | null) => {
    if (sel?.kind !== 'clip' || (sel.ids?.length ?? 0) > 1) return null
    const id = sel.id.split('#')[0]
    const c = live.current.doc.clips.find((x) => x.id === id)
    return c && infoOf(c.media).data.source.kind !== 'image' ? c.id : null
  }
  // What the Tools menu says it acts on: the selected clip(s), or every clip (nothing with one clip).
  const toolScope = doc.clips.length < 2 ? '' : selected?.kind === 'clip' ? (selIds(selected, 'clip').length > 1 ? 'Selected clips' : 'Selected clip') : 'Every clip'
  // Scene changes: the selected clip, or the clip at the playhead (read when it's picked).
  const sceneTargetNow = () => {
    const sel = live.current.selected
    if (sel?.kind === 'clip') return sceneClipOf(sel)
    const c = live.current.doc.clips[pos.current.i]
    return c && infoOf(c.media).data.source.kind !== 'image' ? c.id : null
  }
  const captionTool = captions.menuItem(selected)

  // ---- Clips on the timeline -----------------------------------------------------------
  // Each tile is a kept piece of a clip (see clipOps.ts). These change the clip list; what
  // follows the footage (text, sounds, comments, markers, layers) moves with it.
  const tilesNow = () => tilesOf(live.current.doc.clips, live.current.lay)
  const afterRender = useRef<(() => void) | null>(null)
  useEffect(() => {
    const f = afterRender.current
    afterRender.current = null
    f?.()
  })
  // After a change, select the tile at place k and put the playhead at its start.
  const landOn = (k: number, select = true) => {
    afterRender.current = () => {
      const ts = tilesNow()
      const t = ts[Math.max(0, Math.min(k, ts.length - 1))]
      if (!t) return
      setFocusId(t.clip.id)
      seekClip(t.index, t.a)
      if (select) setSelected({ kind: 'clip', id: t.key })
    }
  }
  // Drag a tile along the main row: it moves to place `to` among the others. A piece of a clip
  // with cuts becomes a clip of its own.
  const moveTile = (t: Tile, to: number) => {
    const all = tilesNow()
    const me = all.find((x) => x.key === t.key)
    if (!me) return
    const segs: Seg[] = segsOf(all.filter((x) => x.key !== t.key))
    segs.splice(to, 0, { clip: me.clip, piece: me.piece, a: me.a, b: me.b })
    setClips(() => rearrange(segs, live.current.zoom), { commit: true })
    landOn(to)
  }
  // Several selected tiles dragged together: they go, in their order, to place `to` among the
  // rest, and stay selected.
  const moveTiles = (keys: string[], to: number) => {
    const all = tilesNow()
    const group = all.filter((x) => keys.includes(x.key))
    if (!group.length) return
    const segs: Seg[] = segsOf(all.filter((x) => !keys.includes(x.key)))
    segs.splice(to, 0, ...segsOf(group))
    const next = rearrange(segs, live.current.zoom)
    // The moved tiles as they'll be (a piece of a clip can become a clip of its own, with a new key).
    const ts = tilesOf(next, layout(next)).slice(to, to + group.length)
    lastChangeAt.current = 0 // its own undo step
    setClips(() => next, { commit: true })
    if (!ts.length) return
    setFocusId(ts[0].clip.id)
    setSelected(ts.length > 1 ? { kind: 'clip', id: ts[0].key, ids: ts.map((t) => t.key) } : { kind: 'clip', id: ts[0].key })
    afterRender.current = () => {
      const i = live.current.doc.clips.findIndex((c) => c.id === ts[0].clip.id)
      if (i >= 0) seekClip(i, ts[0].a)
    }
  }
  // Delete with several tiles selected takes them all out in one step.
  const deleteTiles = (keys: string[]) => {
    const all = tilesNow()
    const rest = all.filter((x) => !keys.includes(x.key))
    if (!rest.length) {
      setNotice('A video needs at least one clip. To remove the whole project, delete it in the sidebar.')
      return
    }
    if (rest.length === all.length) return
    const k = all.findIndex((x) => keys.includes(x.key))
    lastChangeAt.current = 0
    setClips(() => rearrange(segsOf(rest), live.current.zoom), { commit: true })
    setSelected(null)
    landOn(k, false)
  }
  // A change to several clips at once (the settings card with several selected): one undo step.
  const patchClips = (ids: string[], f: (c: ClipState) => ClipState) => {
    lastChangeAt.current = 0
    setClips((cs) => cs.map((c) => (ids.includes(c.id) ? f(c) : c)))
  }
  // Delete on a tile takes it out (the clip, or that piece of it); the rest closes up.
  const deleteTile = (t: Tile) => {
    const all = tilesNow()
    if (all.length < 2) {
      setNotice('A video needs at least one clip. To remove the whole project, delete it in the sidebar.')
      return
    }
    const k = all.findIndex((x) => x.key === t.key)
    if (k < 0) return
    setClips(() => rearrange(segsOf(all.filter((x) => x.key !== t.key)), live.current.zoom), { commit: true })
    setSelected(null)
    landOn(k, false)
  }
  // Dragging a tile's edge bars (dt is seconds on screen; inside a sped-up stretch a second on
  // screen is more of the recording, so the edge stays under the pointer). Like iMovie, dragging
  // an edge in cuts nothing until you let go: the timeline greys out what will go, and the video
  // shows the frame at the new edge. Dragging it out past where it was brings trimmed footage
  // back as you go. One undo step either way; Esc ('cancel') leaves the clip as it was.
  const trimBase = useRef<{ key: string; edit: EditState; a: number; b: number; target: number | null } | null>(null)
  const trimTile = (t: Tile, which: 'l' | 'r', phase: 'start' | 'move' | 'end' | 'cancel', dt: number): number | null => {
    const i = live.current.doc.clips.findIndex((c) => c.id === t.clip.id)
    const c = live.current.doc.clips[i]
    if (!c) return null
    if (phase === 'start') {
      trimBase.current = { key: t.key, edit: c.edit, a: t.a, b: t.b, target: null }
      return null
    }
    const base = trimBase.current
    if (!base || base.key !== t.key) return null
    const { duration } = infoOf(c.media).data.video
    // Back to the frame at the edge, once the tile is as it will stay.
    const settle = () => {
      afterRender.current = () => {
        const n = live.current.doc.clips.findIndex((x) => x.id === t.clip.id)
        const piece = tilesNow().find((x) => x.key === t.key)
        if (n >= 0 && piece) seekClip(n, which === 'l' ? piece.a : Math.max(piece.a, piece.b - 0.04))
      }
    }
    if (phase === 'cancel') {
      trimBase.current = null
      if (c.edit !== base.edit) setClipEdit(c.id, () => base.edit)
      else seekClip(i, which === 'l' ? base.a : Math.max(base.a, base.b - 0.04))
      settle()
      return null
    }
    if (phase === 'end') {
      trimBase.current = null
      const at = base.target
      if (at !== null) setClipEdit(c.id, () => moveTileEdge(base.edit, base.a, which, at, duration))
      settle()
      return null
    }
    const edge = which === 'l' ? base.a : base.b
    const growing = which === 'l' ? dt < 0 : dt > 0
    const rate = rateAt(base.edit, edge + (growing === (which === 'r') ? 1e-3 : -1e-3))
    const at = tileEdgeAt(base.edit, base.a, which, Math.min(Math.max(edge + dt * rate, 0), duration), duration)
    base.target = at
    // The clip takes its new length as you drag (the clips after it slide along); Esc puts it back.
    const want = moveTileEdge(base.edit, base.a, which, at, duration)
    const cur = live.current.doc.clips[i].edit
    const shape = (x: EditState) => JSON.stringify([x.trim, x.splits, x.cuts])
    if (shape(cur) !== shape(want)) setClipEdit(c.id, () => want)
    seekClip(i, at, true)
    return at
  }
  // Dragging a tile up onto an overlay track: it leaves the main row (which closes up) and
  // plays on top of the video from `start`, in the bottom-right corner to begin with.
  const tileToLayer = (t: Tile, start: number, trackNo: number) => {
    const all = tilesNow()
    if (all.length < 2) {
      setNotice('A video needs at least one clip in the main row, so this one has to stay there. Add another clip first.')
      return
    }
    const c = t.clip
    const rate = uniformRate(c.edit, t.a, t.b) ?? 1
    const len = (t.b - t.a) / rate
    const next = rearrange(segsOf(all.filter((x) => x.key !== t.key)), live.current.zoom)
    const total = layout(next).total
    // It can start anywhere in what's left of the video; a layer never makes the video longer,
    // so whatever runs past the end is cut off.
    const s0 = Math.min(Math.max(start, 0), Math.max(0, total - 0.3))
    const preset: LayerLayout = 'pip-bottom-right'
    const b = layoutBoxes(preset, screenAspect, mediaAspect(c.media))!
    const l: Layer = {
      id: newId(),
      media: c.media,
      start: Math.round(s0 * 1000) / 1000,
      end: Math.round(Math.min(s0 + len, total) * 1000) / 1000,
      offset: Math.round(t.a * 1000) / 1000,
      rate,
      box: b.box,
      fit: b.fit,
      radius: b.radius,
      shadow: b.shadow,
      opacity: 1,
      sound: { on: c.edit.videoSound.on, volume: c.edit.videoSound.volume },
      layout: preset,
    }
    setClips(() => next, { commit: true, layers: (ls) => [...ls, { ...l, track: freeTrack(ls, l.start, l.end, trackNo) }] })
    setSelected({ kind: 'layer', id: l.id })
    afterRender.current = () => seekProject(l.start)
  }
  // Dragging a layer down into the main row puts it back in the sequence at place `to`.
  const layerToClip = (id: string, to: number) => {
    const l = live.current.doc.layers.find((x) => x.id === id)
    const data = l && mediaRef.current[l.media]
    if (!l || !data) return
    const dur = data.video.duration
    const a = Math.min(l.offset, Math.max(0, dur - 0.1))
    const b = Math.min(dur, a + (Math.min(l.end, live.current.lay.total) - l.start) * l.rate)
    if (b - a < 0.1) return
    const clicks = infoOf(l.media).realClicks.filter((k) => k.t >= a && k.t <= b)
    const filled = fillClipEdit({ trim: { start: a, end: b }, speeds: l.rate !== 1 ? [{ id: newId(), start: a, end: b, rate: l.rate }] : [], zooms: zoomsFromClicks(clicks, live.current.zoom) }, dur)
    const clip: ClipState = { id: newId(), media: l.media, edit: { ...filled, videoSound: { on: l.sound.on, volume: l.sound.volume } }, fit: 'blur', useTest: false, cover: defaultCover(data) }
    const segs = segsOf(tilesNow())
    segs.splice(to, 0, { clip, piece: 0, a: clip.edit.trim.start, b: clip.edit.trim.end })
    setClips(() => rearrange(segs, live.current.zoom), { commit: true, layers: (ls) => ls.filter((x) => x.id !== id) })
    landOn(to)
  }
  // Takes a shortcut's pill out, or brings it back (like a click).
  const hideShortcut = (clipId: string, t: number, hide: boolean) => setClipEdit(clipId, (e) => hideKey(e, t, hide))
  // Takes a click out (no ripple, click sound or auto zoom), or brings it back.
  const hideClick = (clipId: string, t: number, hide: boolean) => {
    const ms = Math.round(t * 1000)
    setClipEdit(clipId, (e) => {
      const list = (e.hiddenClicks ?? []).filter((x) => Math.round(x * 1000) !== ms)
      if (hide) return { ...e, hiddenClicks: [...list, ms / 1000].sort((x, y) => x - y), zooms: e.zooms.filter((z) => z.id !== `auto-${ms}`) }
      const rest = { ...e }
      delete rest.hiddenClicks
      return list.length ? { ...rest, hiddenClicks: list } : rest
    })
  }

  // Files dropped on the timeline: each becomes a recording and a new clip, in file-name
  // order, at place `to` among the tiles (left out: the end of the project).
  const [adding, setAdding] = useState<string | null>(null)
  const addFiles = async (files: FileList | File[], to?: number) => {
    if (adding) return
    const { list, skipped } = pickMedia(files)
    if (!list.length) {
      setNotice(MEDIA_HINT)
      return
    }
    const added: ClipState[] = []
    const errors: string[] = []
    for (let k = 0; k < list.length; k++) {
      setAdding(list.length > 1 ? `Adding ${k + 1} of ${list.length}…` : `Adding ${list[k].name}…`)
      const r = await importFile(list[k], true)
      if ('error' in r) {
        errors.push(r.error)
        continue
      }
      if (!(await ensureMedia([r.name]))) {
        errors.push(`Couldn't read "${list[k].name}" after importing it.`)
        continue
      }
      added.push(loadClip({ id: newId(), media: r.name }))
    }
    setAdding(null)
    if (skipped) errors.push(`Only the first 50 files were added (${skipped} left out).`)
    if (errors.length) setNotice(errors.join(' '))
    if (!added.length) return
    saveSoon.current = true
    const tiles = tilesNow()
    if (to === undefined || to >= tiles.length) setClips((cs) => [...cs, ...added], { commit: true })
    else {
      const segs = segsOf(tiles)
      segs.splice(Math.max(0, to), 0, ...added.map((clip) => ({ clip, piece: 0, a: clip.edit.trim.start, b: clip.edit.trim.end })))
      setClips(() => rearrange(segs, live.current.zoom), { commit: true })
    }
    setFocusId(added[0].id)
    afterRender.current = () => {
      const { doc, lay } = live.current
      const i = doc.clips.findIndex((c) => c.id === added[0].id)
      if (i >= 0) seekProject(lay.slots[i].start)
    }
  }

  // ---- Style --------------------------------------------------------------------------
  const setL = <K extends keyof LookSettings>(key: K, value: LookSettings[K]) => setLook((l) => ({ ...l, [key]: value }))
  const cover = focus.cover
  const setCover = (f: (c: Cover) => Cover) => setClips((cs) => cs.map((c) => (c.id === focus.id ? { ...c, cover: f(c.cover) } : c)))
  const setC = <K extends keyof Cover>(key: K, value: Cover[K]) => setCover((c) => ({ ...c, [key]: value }))
  const avatar = avatarOf(cover)
  const setAvatar = (patch: Partial<Avatar>) => setCover((c) => ({ ...c, avatar: { ...avatarOf(c), ...patch } }))
  const avatarInput = useRef<HTMLInputElement>(null)
  const bgInput = useRef<HTMLInputElement>(null)
  // The profile picture is drawn tiny, so the picked image is cropped square and shrunk to
  // 128 px before it goes into the edit file.
  const pickAvatar = (file: File | undefined) => {
    if (!file) return
    if (file.size > 12 * 1024 * 1024) {
      setNotice('That image is too big (the limit is 12 MB). Pick a smaller one.')
      return
    }
    const url = URL.createObjectURL(file)
    const img = new Image()
    img.onload = () => {
      const side = Math.min(img.naturalWidth, img.naturalHeight)
      const c = document.createElement('canvas')
      c.width = c.height = 128
      c.getContext('2d')?.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, 128, 128)
      URL.revokeObjectURL(url)
      setAvatar({ kind: 'image', image: c.toDataURL('image/png') })
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      setNotice("Couldn't read that image.")
    }
    img.src = url
  }

  // Each style section can go back to its defaults on its own.
  const SHAPE_KEYS = ['ratio'] as const
  const BACKGROUND_KEYS = ['kind', 'colorA', 'colorB', 'angle', 'solid', 'image', 'blur', 'padding', 'radius', 'shadow'] as const
  const lookIsDefault = (keys: readonly (keyof LookSettings)[]) => keys.every((k) => look[k] === DEFAULT_LOOK[k])
  const coverIsDefault = JSON.stringify(cover) === JSON.stringify(defaultCover(focusInfo.data))
  // The Style tab's one Reset: the shape, background, colour look, fades, cursor and shortcut
  // pills go back to how a new project starts. (The browser header is per clip and keeps its own.)
  const LOOK_KEYS = [...SHAPE_KEYS, ...BACKGROUND_KEYS] as const
  const styleIsDefault =
    lookIsDefault(LOOK_KEYS) &&
    !look.grade &&
    look.gradeStrength === undefined &&
    !look.grain &&
    !look.fill &&
    !look.endColor &&
    !doc.fades &&
    JSON.stringify(look.cursor ?? PLAIN_CURSOR) === JSON.stringify(DEFAULT_LOOK.cursor) &&
    JSON.stringify(keySettingsOf(look.keys)) === JSON.stringify(keySettingsOf(undefined))
  const resetStyle = () => {
    setLook((l) => {
      const next = { ...l, cursor: DEFAULT_LOOK.cursor }
      for (const k of LOOK_KEYS) (next as Record<string, unknown>)[k] = DEFAULT_LOOK[k]
      delete next.grade
      delete next.gradeStrength
      delete next.grain
      delete next.fill
      delete next.endColor
      delete next.keys
      return next
    })
    setFades(() => undefined)
  }
  const zoomIsDefault = JSON.stringify(zoom) === JSON.stringify(DEFAULT_ZOOM)
  const cursor: CursorSettings = look.cursor ?? PLAIN_CURSOR
  const setCursor = (c: CursorSettings) => setLook((l) => ({ ...l, cursor: c }))
  const hasCursor = doc.clips.some((c) => infoOf(c.media).pointer.length > 0)
  const hasKeys = doc.clips.some((c) => keysOf(infoOf(c.media).data).length > 0)
  const keySet = keySettingsOf(look.keys)
  const setKeys = (k: KeySettings) => setLook((l) => ({ ...l, keys: k }))

  // ---- Demo extras: device frames, blur and spotlight boxes, quiet parts, default look ------
  const aspectOf = (c: ClipState) => {
    const v = infoOf(c.media).data.video
    return v.width / v.height
  }
  // The clip's frame: nothing, the browser header, or an iPhone or iPad around it.
  const frameKind: 'none' | 'browser' | DeviceKind = focus.device?.kind ?? (cover.enabled ? 'browser' : 'none')
  const setFrame = (k: typeof frameKind, color?: DeviceFrame['color']) =>
    setClips((cs) =>
      cs.map((c) => {
        if (c.id !== focus.id) return c
        const n: ClipState = { ...c, cover: { ...c.cover, enabled: k === 'browser' } }
        if (k === 'iphone' || k === 'ipad') n.device = { kind: k, color: color ?? c.device?.color ?? 'dark' }
        else delete n.device
        return n
      }),
    )
  const [hasDefault, setHasDefault] = useState(!!savedDefault())
  const [defaultMenu, setDefaultMenu] = useState<{ x: number; y: number } | null>(null)
  const saveAsDefault = async () => {
    if (await saveDefaultLook(defaultFrom(look, focus.cover, focus.device))) {
      setHasDefault(true)
      showToast('New projects will start with this look')
    } else showToast("Couldn't save the default look")
  }
  const resetDefault = async () => {
    if (await saveDefaultLook(null)) {
      setHasDefault(false)
      showToast('New projects start with the built-in look again')
    } else showToast("Couldn't reset the default look")
  }

  // Blur and spotlight boxes: added at the playhead (where you right-clicked on the video), for
  // MASK_SECONDS; moved and resized on the video like text and layers.
  const patchMask = (id: string, patch: Partial<MaskBox>) => setProject((e) => ({ ...e, boxes: (e.boxes ?? []).map((m) => (m.id === id ? { ...m, ...patch } : m)) }))
  const addMask = (kind: MaskKind, pin?: { x: number; y: number }) => {
    pause()
    const { lay, doc } = live.current
    const c = doc.clips[pos.current.i] ?? doc.clips[0]
    const rect = rectOf(c)
    const x = pin ? clamp((pin.x - rect.x) / rect.w, 0, 1) : 0.5
    const y = pin ? clamp((pin.y - rect.y) / rect.h, 0, 1) : 0.5
    // Rounded down, so the box is already on at the playhead it was added at.
    const start = Math.floor(clamp(nowT(), 0, Math.max(0, lay.total - 0.5)) * 1000) / 1000
    const m = maskAt(kind, newId(), start, r3(Math.min(start + MASK_SECONDS, lay.total)), x, y, aspectOf(c))
    setProject((e) => ({ ...e, boxes: [...(e.boxes ?? []), m] }))
    setMode('edit')
    setSelected({ kind: 'mask', id: m.id })
  }
  // A box as the handles over the video show it (on the recording area, through the camera),
  // and the way back from a dragged box to the picture's fractions.
  const maskSel = (m: MaskBox) => {
    const c = clips[activeIdx]
    if (!c) return null
    const rect = rectOf(c)
    const cam = clipCamera(activeIdx, clipTime)
    const main = fitInBox(mainBoxNow().box, screenAspect, screenAspect, 'fit')
    return { box: maskToArea(m, rect, cam, main), except: 'mask', label: MASK_TITLES[m.kind], onChange: (b: Box) => patchMask(m.id, areaToMask(b, rect, cam, main)) }
  }
  const pressMask = (m: MaskBox, e: React.PointerEvent) => {
    if (e.button !== 0) return
    e.stopPropagation()
    pause()
    setSelected({ kind: 'mask', id: m.id })
    const sel = maskSel(m)
    if (sel) startBoxDrag(e, { box: sel.box, mode: 'move', others: [], onChange: sel.onChange })
  }

  // Speed up quiet parts: in the selected clips (or every clip), the stretches over 2 s with no
  // clicks, scrolls or cursor movement, little change on screen and no talking become 4× speed
  // sections (quiet.ts), in one undo step.
  const [findingQuiet, setFindingQuiet] = useState(false)
  const speedUpQuiet = async () => {
    if (findingQuiet) return
    pause()
    const selClipIds = new Set(selIds(live.current.selected, 'clip').map((k) => k.split('#')[0]))
    const targets = live.current.doc.clips.filter((c) => (!selClipIds.size || selClipIds.has(c.id)) && infoOf(c.media).data.source.kind !== 'image')
    if (!targets.length) return showToast('Nothing to speed up in a still')
    setFindingQuiet(true)
    showToast('Finding quiet parts…', undefined, true)
    const get = <T,>(u: string) => fetch(u).then((r) => (r.ok ? (r.json() as Promise<T>) : null)).catch(() => null)
    const found = new Map<string, { motion: Motion | null; scenes: SceneScore[] | null; silences: Quiet[] | null }>()
    await Promise.all(
      [...new Set(targets.map((c) => c.media))].map(async (m) => {
        const enc = encodeURIComponent(m)
        const sound = !!infoOf(m).data.video.hasAudio
        const [motion, scenes, silences] = await Promise.all([
          get<Motion>(`/api/recordings/${enc}/motion`),
          get<SceneScore[]>(`/api/recordings/${enc}/scenes`),
          sound ? get<Quiet[]>(`/api/recordings/${enc}/silences?noise=${PAUSE_DB}&min=${QUIET_MIN}&band=voice`) : null,
        ])
        // With sound we couldn't read, every moment counts as talking, so nothing is sped up.
        found.set(m, { motion, scenes: Array.isArray(scenes) ? scenes : null, silences: sound ? (Array.isArray(silences) ? silences : []) : null })
      }),
    )
    setFindingQuiet(false)
    const ids = new Set(targets.map((c) => c.id))
    let count = 0
    let saved = 0
    const next = live.current.doc.clips.map((c) => {
      const f = found.get(c.media)
      if (!ids.has(c.id) || !f) return c
      const e = c.edit
      const pointer = infoOf(c.media).data.events.filter((x) => x.type === 'move' || x.type === 'down' || x.type === 'up' || x.type === 'scroll')
      const parts = quietParts({ from: e.trim.start, to: e.trim.end, pointer, motion: f.motion, scenes: f.scenes, silences: f.silences, taken: [...e.cuts, ...e.speeds] })
      if (!parts.length) return c
      count += parts.length
      saved += savedBy(parts)
      const speeds = [...e.speeds, ...parts.map((q) => ({ id: newId(), start: q.start, end: q.end, rate: QUIET.rate }))].sort((a, b) => a.start - b.start)
      return { ...c, edit: { ...e, speeds } }
    })
    if (!count) return showToast(targets.length === 1 ? 'No quiet parts in this clip' : 'No quiet parts found')
    lastChangeAt.current = 0 // its own undo step
    setClips(() => next, { commit: true })
    showToast(`Sped up ${count} part${count === 1 ? '' : 's'} (saved ${saved.toFixed(1)} s)`)
  }

  const pickImage = (file: File | undefined) => {
    if (!file) return
    // The image is saved inside the edit file, which the server caps at 25 MB.
    if (file.size > 12 * 1024 * 1024) {
      setNotice('That image is too big to use as a background (the limit is 12 MB). Pick a smaller one.')
      return
    }
    const reader = new FileReader()
    reader.onload = () => setLook((l) => ({ ...l, kind: 'image', image: String(reader.result) }))
    reader.onerror = () => setNotice("Couldn't read that image.")
    reader.readAsDataURL(file)
  }

  const set = <K extends keyof ZoomSettings>(key: K, value: ZoomSettings[K]) => setZoom((z) => ({ ...z, [key]: value }))
  // Fades from and to black: a fade that's off is left out of the file.
  const setFades = (f: (x: Fades) => Fades | undefined) =>
    setDocState((d) => {
      const n = f(d.fades ?? {})
      const fades: Fades = {}
      if (n?.in) fades.in = n.in
      if (n?.out) fades.out = n.out
      return { ...d, fades: fades.in || fades.out ? fades : undefined }
    })

  // How clips of another shape fill the frame: clips on the project's fill follow it.
  const presetState = (): PresetState => ({
    look: live.current.look,
    clips: live.current.doc.clips,
    overlays: live.current.doc.edit.overlays,
    music: live.current.doc.edit.music,
    pauseMode,
  })
  const setFill = (fill: ClipFit) => {
    const n = withFill(presetState(), fill)
    setLook(n.look)
    setDocState((d) => ({ ...d, clips: d.clips.map((c, i) => (n.clips[i] && n.clips[i].fit !== c.fit ? { ...c, fit: n.clips[i].fit } : c)) }))
  }
  // A style preset: sets only existing controls, in one undo step.
  const applyStylePreset = (id: PresetId) => {
    const n = applyPreset(id, presetState())
    lastChangeAt.current = 0
    setLook(n.look)
    setDocState((d) => {
      const clips = d.clips.map((c, i) => {
        const x = n.clips[i]
        if (!x || (x.fit === c.fit && x.transition === c.transition)) return c
        const t = normalizeTransition(x.transition)
        const out: ClipState = { ...c, fit: x.fit }
        if (t) out.transition = t
        else delete out.transition
        return out
      })
      const next = { ...d, clips, edit: { ...d.edit, overlays: n.overlays as TextOverlay[], music: n.music } }
      anchor.current = next
      return next
    })
    if (n.pauseMode !== pauseMode) choosePauseMode(n.pauseMode)
  }

  // ---- Export -------------------------------------------------------------------------
  // MP4 export runs on the dev server; this just starts it and follows progress.
  const [exp, setExp] = useState<ExportState>({ state: 'idle' })
  const [exportWidth, setExportWidth] = useState(1920)
  const [exportGif, setExportGif] = useState(false)
  // A GIF's size is its width (Small, Medium, Large); an MP4's its longest side.
  const pickFormat = (gif: boolean) => {
    setExportGif(gif)
    const sizes = gif ? GIF_SIZES : EXPORT_SIZES
    if (!sizes.some((x) => x.width === exportWidth)) setExportWidth(gif ? 800 : 1920)
  }
  const copyExport = async (file: string) => {
    const r = await fetch(`/api/export/copy?file=${encodeURIComponent(file)}`, { method: 'POST' }).catch(() => null)
    showToast(r?.ok ? 'Copied. Paste it into Slack, Figma or Finder.' : "Couldn't copy it to the clipboard")
  }
  // Frames per second of the MP4: the clips' own ("Match source") or a fixed rate.
  const [exportFps, setExportFps] = useState<'match' | (typeof EXPORT_RATES)[number]>('match')
  // Motion blur on moving frames (export only). Until it's switched, it's on when something
  // moves: a zoom or a cursor.
  const [blurChoice, setBlurChoice] = useState<boolean | null>(null)
  const motionBlur = blurChoice ?? doc.clips.some((c) => c.edit.zooms.length > 0 || infoOf(c.media).pointer.length > 0)
  // Export opens a small panel: format, size and Export, with the rest under More.
  const [exportOpen, setExportOpen] = useState(false)
  const [exportMore, setExportMore] = useState(false)
  const closeExport = useCallback(() => setExportOpen(false), [])
  useDismiss(exportOpen, '.export-anchor', closeExport)
  // Asks the server once on open (an export may already be running), then follows a running
  // one. Only polling while running keeps a message set here, like a failed save, on screen.
  const [expChecked, setExpChecked] = useState(false)
  useEffect(() => {
    if (exportMode || (expChecked && exp.state !== 'running')) return
    let stop = false
    const poll = async () => {
      try {
        const r = (await fetch('/api/export').then((x) => x.json())) as ExportState
        if (!stop) setExp(r)
      } catch {
        /* server restarting */
      } finally {
        if (!stop) setExpChecked(true)
      }
    }
    void poll()
    if (exp.state !== 'running') {
      return () => {
        stop = true
      }
    }
    const id = window.setInterval(poll, 600)
    return () => {
      stop = true
      window.clearInterval(id)
    }
  }, [exp.state, exportMode, expChecked])

  const layoutFrame = frameLayout(look, first.width, first.height)

  const startExport = async () => {
    // The server renders what's on disk, so every edit has to be saved first. If the save
    // is refused (the video changed outside the editor) the conflict banner asks which to keep.
    if (!(await saveNow())) {
      setExp({ state: 'error', name, error: "Your edits aren't saved yet, so the export didn't start. Save, then export." })
      return
    }
    // The size menu is the longest side, so portrait shapes come out e.g. 1080×1920.
    const outWidth = layoutFrame.aspect >= 1 || exportGif ? exportWidth : Math.round((exportWidth * layoutFrame.aspect) / 2) * 2
    try {
      const fps = exportFps === 'match' ? sourceFps : exportFps
      const res = await fetch(`/api/export?name=${encodeURIComponent(name)}&width=${outWidth}&fps=${fps}${exportGif ? '&format=gif' : `${motionBlur ? '&blur=1' : ''}${captions.srtParam}`}`, { method: 'POST' })
      if (res.ok) setExp({ state: 'running', name, done: 0, total: 0 })
      else setExp({ state: 'error', name, error: ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not start the export.' })
    } catch {
      setExp({ state: 'error', name, error: 'Could not reach the editor server to start the export.' })
    }
  }

  // ---- Aiming a zoom by dragging the video ---------------------------------------------
  // With a zoom (or one of its pans) selected and the paused playhead inside it, dragging the
  // video moves the point the camera looks at there: the zoom's own, or the pan it is on. The
  // picture follows the pointer, like moving a photo under a magnifier.
  const [aiming, setAiming] = useState(false)
  const aim = (() => {
    if (exportMode || playing || commenting || !selected) return null
    const c = clips[activeIdx]
    if (!c) return null
    const z = zoomOfSel(c.edit.zooms, selected)
    if (!z) return null
    const span = zoomSpan(z, zoom)
    if (clipTime < span.start - 1e-3 || clipTime > span.end + 1e-3) return null
    const pan = activeFocus(z, zoom, clipTime)
    const rect = rectOf(c)
    // Zoomed out, the point can be anywhere on the frame (the picture shrinks round it).
    const half = 0.5 / Math.max(1, resolveZoom(z, zoom).level) - (resolveZoom(z, zoom).level < 1 ? 0.5 : 0)
    const at = pan ?? z
    // Where the camera really aims (it never looks past the frame's edges), on the frame.
    const fx = clamp(rect.x + at.x * rect.w, half, 1 - half)
    const fy = clamp(rect.y + at.y * rect.h, half, 1 - half)
    return { clip: c, zoom: z, pan, rect, half, fx, fy }
  })()
  const dragAim = (e: React.PointerEvent) => {
    const a = aim
    const box = zoomRef.current?.parentElement?.getBoundingClientRect()
    if (!a || !box || e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const lv = resolveZoom(a.zoom, zoom).level
    const level = Math.max(1, lv)
    // Zoomed out, the picture (the main box, level wide) moves 1 - level of the frame as its
    // point crosses the frame, and follows the pointer.
    const gain = lv < 1 ? -lv / Math.max(0.05, 1 - lv) : 1 / level
    const { rect, half } = a
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      if (!moved) setAiming(true)
      moved = true
      const fx = clamp(a.fx - ((ev.clientX - x0) / box.width) * gain, half, 1 - half)
      const fy = clamp(a.fy - ((ev.clientY - y0) / box.height) * gain, half, 1 - half)
      const x = Math.round(clamp((fx - rect.x) / rect.w, 0, 1) * 1000) / 1000
      const y = Math.round(clamp((fy - rect.y) / rect.h, 0, 1) * 1000) / 1000
      setClipEdit(a.clip.id, (ed) => ({
        ...ed,
        zooms: ed.zooms.map((z) =>
          z.id !== a.zoom.id ? z : a.pan ? { ...z, pans: (z.pans ?? []).map((q) => (q.id === a.pan!.id ? { ...q, x, y } : q)) } : { ...z, x, y },
        ),
      }))
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      setAiming(false)
      // A click without a drag plays, as a click on the video always does.
      if (!moved) toggle()
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // ---- Layers ---------------------------------------------------------------------------
  // A layer shows a recording on top of the video. Layers are made by dragging a clip up on
  // the timeline, or by dropping a file on the overlay row (at the time it's dropped) or on
  // the video (at the playhead).
  const [addingLayer, setAddingLayer] = useState<string | null>(null)
  const [dropOn, setDropOn] = useState(false)

  const mediaAspect = (m: string) => {
    const v = infoOf(m).data.video
    return v.width / v.height
  }
  const layerMedia = (m: string): LayerMedia | null => {
    const data = mediaRef.current[m]
    if (!data) return null
    return {
      name: data.source.title || m,
      src: mediaSrc(m, data),
      duration: data.video.duration,
      image: data.source.kind === 'image',
      hasSound: !!data.video.hasAudio,
      aspect: data.video.width / data.video.height,
    }
  }

  // A new layer at project time `at` (left out: the playhead), in the bottom-right corner, as
  // long as its recording (an image: 4 seconds), ending by the end of the video. `track` is
  // the overlay row it was dropped on (left out: the lowest free one).
  const addLayer = async (m: string, at?: number, track = 0) => {
    if (!mediaRef.current[m] && !(await ensureMedia([m]))) {
      setNotice(`Couldn't read the recording "${m}".`)
      return
    }
    const data = infoOf(m).data
    const total = live.current.lay.total
    const want = data.source.kind === 'image' ? 4 : data.video.duration
    const len = Math.min(want, total)
    let start = Math.min(Math.max(at ?? nowT(), 0), Math.max(0, total - 0.5))
    if (start + len > total) start = Math.max(0, Math.min(start, total - Math.min(len, 2)))
    const end = Math.min(start + len, total)
    const preset: LayerLayout = 'pip-bottom-right'
    const b = layoutBoxes(preset, screenAspect, mediaAspect(m))!
    const l: Layer = {
      id: newId(),
      media: m,
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      offset: 0,
      rate: 1,
      box: b.box,
      fit: b.fit,
      radius: b.radius,
      shadow: b.shadow,
      opacity: 1,
      sound: { on: true, volume: 1 },
      layout: preset,
    }
    setLayers((ls) => [...ls, { ...l, track: freeTrack(ls, l.start, l.end, track) }])
    setMode('edit')
    setSelected({ kind: 'layer', id: l.id })
    if (Math.abs(nowT() - l.start) > 1e-3) seekProject(l.start)
  }
  // A file dropped on the overlay row (or the video) comes in as a recording, then becomes a layer.
  const addLayerFile = async (files: FileList | File[], at?: number, track?: number) => {
    if (addingLayer) return
    const { list } = pickMedia(files)
    if (!list.length) {
      setNotice(MEDIA_HINT)
      return
    }
    setAddingLayer(`Adding ${list[0].name}…`)
    const r = await importFile(list[0], true)
    setAddingLayer(null)
    if ('error' in r) {
      setNotice(r.error)
      return
    }
    await addLayer(r.name, at, track)
    if (list.length > 1) setNotice('Only the first file was put on top. Drop the others one at a time.')
  }
  const dropProps = {
    onDragOver: (e: React.DragEvent) => {
      if (![...e.dataTransfer.types].includes('Files')) return
      e.preventDefault()
      setDropOn(true)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropOn(false)
    },
    onDrop: (e: React.DragEvent) => {
      e.preventDefault()
      setDropOn(false)
      if (e.dataTransfer.files.length) void addLayerFile([...e.dataTransfer.files])
    },
  }

  const shadowCss = (s: number) => (s > 0 ? `0 ${s * 1.6}cqw ${s * 4}cqw rgba(0,0,0,${0.15 + s * 0.35})` : 'none')
  // While a box is dragged on the video: the grid, the margins and the lines it snapped to.
  const [guides, setGuides] = useState<Guides | null>(null)
  // Where the main video is at the playhead: a layer's mainBox while one moves it, else the
  // clip's own box (or the whole area). Changing it changes whichever that is.
  const mainBoxNow = (): { box: Box; layer?: string } => {
    const shown = drawOrder(doc.layers.filter((l) => mediaMap[l.media]))
    const mb = mainBoxAt(shown, time, lay.total)
    if (mb && mb.f > 0) return { box: mb.box, layer: mb.layer.id }
    return { box: clips[activeIdx]?.box ?? FULL }
  }
  // The pictures on the video at the playhead, to snap a dragged box to.
  const boxesNow = (except?: string | string[]): Box[] => {
    const out: Box[] = []
    const skip = new Set(Array.isArray(except) ? except : except ? [except] : [])
    const m = mainBoxNow().box
    if (!skip.has('main') && (m.w < 0.999 || m.h < 0.999)) out.push(fitInBox(m, screenAspect, screenAspect, 'fit'))
    for (const l of doc.layers) {
      const data = mediaMap[l.media]
      if (skip.has(l.id) || !data || !layerShowsNow(l)) continue
      out.push(fitInBox(l.box, screenAspect, data.video.width / data.video.height, l.fit))
    }
    return [...out, ...textBoxesNow(skip)]
  }
  // The text showing now, each as the box it draws (its own edges, a label's included), in the
  // recording area's fractions: what other things line up with.
  const textBoxesNow = (skip: Set<string>): Box[] => {
    const a = screenRef.current?.getBoundingClientRect()
    if (!a?.width || !a.height) return []
    const out: Box[] = []
    for (const [id, el] of textEls.current) {
      if (skip.has(id) || getComputedStyle(el).visibility !== 'visible') continue
      const r = el.getBoundingClientRect()
      out.push({ x: (r.left - a.left) / a.width, y: (r.top - a.top) / a.height, w: r.width / a.width, h: r.height / a.height })
    }
    return out
  }
  // Dragging text on the video: its box moves like a picture's, snapping its edges and middle to
  // the frame, the recording area and the other pictures and text (Option or ⌘ turns that off,
  // Esc puts it back). It can hang out past the frame's edge, but 24px of it always stay inside.
  // x and y are the anchor `align` sets (left edge, middle or right edge; the vertical middle).
  const dragTextOnVideo = (e: React.PointerEvent, o: TextOverlay, el: HTMLElement, onClick: () => void) => {
    const a = screenRef.current?.getBoundingClientRect()
    if (!a?.width || !a.height) return
    const r = el.getBoundingClientRect()
    const box = { x: (r.left - a.left) / a.width, y: (r.top - a.top) / a.height, w: r.width / a.width, h: r.height / a.height }
    const shift = o.align === 'left' ? 0 : o.align === 'right' ? box.w : box.w / 2
    // Other text and pictures picked with it (an After label and the image it labels) showing now
    // move by as much as this one does.
    const together = groupOnVideo > 1 && pickedOf(selected, 'text').includes(o.id)
    const texts0 = new Map(
      together ? doc.edit.overlays.filter((t) => t.id !== o.id && pickedOf(selected, 'text').includes(t.id) && time >= t.start && time < t.end).map((t) => [t.id, { x: t.x, y: t.y }]) : [],
    )
    const layers0 = new Map(together ? doc.layers.filter((l) => pickedOf(selected, 'layer').includes(l.id) && layerShowsNow(l)).map((l) => [l.id, l.box]) : [])
    dragBox(e, {
      box,
      mode: 'move',
      keep: 24,
      others: boxesNow([o.id, ...texts0.keys(), ...layers0.keys()]),
      area: screenBox,
      frame: layoutFrame.area,
      onGuides: setGuides,
      onStart: beginGesture,
      onEnd: endGesture,
      onClick,
      onChange: (b) => {
        const x = Math.round((b.x + shift) * 1e4) / 1e4
        const y = Math.round((b.y + b.h / 2) * 1e4) / 1e4
        if (!texts0.size && !layers0.size) return patchText(o.id, { x, y })
        const dx = x - o.x
        const dy = y - o.y
        setProject((ed) => ({
          ...ed,
          overlays: ed.overlays.map((t) => (t.id === o.id ? { ...t, x, y } : texts0.has(t.id) ? { ...t, x: texts0.get(t.id)!.x + dx, y: texts0.get(t.id)!.y + dy } : t)),
        }))
        if (layers0.size) setLayers((ls) => ls.map((l) => (layers0.has(l.id) ? { ...l, box: { ...layers0.get(l.id)!, x: layers0.get(l.id)!.x + dx, y: layers0.get(l.id)!.y + dy } } : l)))
      },
    })
  }
  // Several layers picked: each shows an outline on the video.
  const pickedLayers = pickedOf(selected, 'layer')
  const groupOnVideo = pickedLayers.length + pickedOf(selected, 'text').length
  const layerCardsEl = drawOrder(doc.layers).map((l) => {
    const data = mediaMap[l.media]
    if (!data) return null
    const r = fitInBox(l.box, screenAspect, data.video.width / data.video.height, l.fit)
    return (
      <div
        key={l.id}
        className={`layer-card ${groupOnVideo > 1 && pickedLayers.includes(l.id) ? 'picked' : ''}`}
        data-id={l.id}
        ref={(el) => {
          if (el) layerCards.current.set(l.id, el)
          else layerCards.current.delete(l.id)
        }}
        style={{
          left: `${r.x * 100}%`,
          top: `${r.y * 100}%`,
          width: `${r.w * 100}%`,
          height: `${r.h * 100}%`,
          borderRadius: `${l.radius}cqw`,
          boxShadow: shadowCss(l.shadow),
          ...(l.opacity < 1 ? { opacity: l.opacity } : {}),
        }}
        onPointerDown={exportMode || commenting ? undefined : (e) => pressOnVideo(e, 'layer', l.id)}
      >
        <video
          ref={(el) => {
            if (el) layerEls.current.set(l.id, el)
            else layerEls.current.delete(l.id)
          }}
          src={mediaSrc(l.media, data)}
          preload="auto"
          playsInline
          muted
        />
      </div>
    )
  })
  const screenBox = () => screenRef.current?.getBoundingClientRect()
  // A drag of a box on the video: anywhere in the output frame, one undo step.
  const startBoxDrag = (e: React.PointerEvent, o: Pick<BoxDrag, 'box' | 'mode' | 'others' | 'onChange'>) =>
    dragBox(e, { ...o, area: screenBox, frame: layoutFrame.area, onGuides: setGuides, onStart: beginGesture, onEnd: endGesture })
  const selLayer = selected?.kind === 'layer' ? doc.layers.find((l) => l.id === selected.id) : undefined
  // A selected blur or spotlight box: moved and resized on the video where the camera shows it.
  const selMask = selected?.kind === 'mask' ? (doc.edit.boxes ?? []).find((m) => m.id === selected.id) : undefined
  const selMaskBox = selMask ? maskSel(selMask) : null
  // The selected clip's tile, when that clip is what the video shows: its box can be moved and
  // resized on the video like a layer's.
  const selClipId = selected?.kind === 'clip' ? selected.id.split('#')[0] : null
  const mainNow = selClipId && clips[activeIdx]?.id === selClipId ? mainBoxNow() : null
  // The box being edited on the video, if any: the selected layer's, or the main video's.
  const boxSel: { box: Box; except: string; label: string; onChange: (b: Box) => void } | null =
    exportMode || playing || commenting
      ? null
      : selMaskBox
        ? selMaskBox
      : selLayer && mediaMap[selLayer.media] && layerShowsNow(selLayer)
        ? { box: selLayer.box, except: selLayer.id, label: layerMedia(selLayer.media)?.name ?? 'Overlay', onChange: (box) => patchLayer(selLayer.id, { box }) }
        : mainNow && selClipId
          ? {
              box: mainNow.box,
              except: 'main',
              label: 'The main video',
              onChange: (box) => (mainNow.layer ? patchLayer(mainNow.layer, { mainBox: box }) : patchClip(selClipId, { box })),
            }
          : null
  const dragSel = (mode: 'move' | Corner) => (e: React.PointerEvent) => {
    if (mode === 'move' && selLayer) return pressOnVideo(e, 'layer', selLayer.id)
    if (mode === 'move' && boxSel?.except === 'main') return pressOnVideo(e, 'clip')
    if (boxSel) startBoxDrag(e, { box: boxSel.box, mode, others: boxesNow(boxSel.except), onChange: boxSel.onChange })
  }
  // Pressing a picture on the video picks it, like clicking it on the timeline: the main video
  // picks the clip on screen, a layer picks that layer. Shift- or ⌘-click adds it to what's
  // picked (or takes it out). Dragging moves its box in the frame, and every other picked layer
  // on screen with it; a double-click opens its settings. (A clip and a layer can't be picked
  // together, as on the timeline.)
  const videoTap = useRef<{ id: string; at: number } | null>(null)
  const cardApi = useRef<((card: string) => void) | null>(null)
  const pressOnVideo = (e: React.PointerEvent, kind: 'clip' | 'layer', layerId?: string) => {
    if (e.button !== 0) return
    const ts = tilesOf(clips, lay)
    const tile = ts.find((t) => time < t.end - 1e-6) ?? ts[ts.length - 1]
    const id = kind === 'layer' ? layerId! : tile?.key
    if (!id) return
    if (e.shiftKey || e.metaKey) {
      e.preventDefault()
      e.stopPropagation()
      setSelected(kind === 'layer' ? togglePick(selected, 'layer', id) : toggleSel(selected, kind, id))
      return
    }
    pause()
    const group = kind === 'layer' ? pickedOf(selected, 'layer') : selIds(selected, kind)
    const together = group.length > 1 && group.includes(id) ? group : [id]
    // A layer picked together with text moves with it too.
    const withText = kind === 'layer' && group.includes(id) ? pickedOf(selected, 'text') : []
    const inGroup = together.length > 1 || withText.length > 0
    if (!inGroup) setSelected(kind === 'clip' ? { kind: 'clip', id } : { kind: 'layer', id })
    const onClick = () => {
      // A click on one of several picks just that one; two clicks open its settings.
      const now = Date.now()
      const prev = videoTap.current
      videoTap.current = { id, at: now }
      if (prev && prev.id === id && now - prev.at < 400) {
        videoTap.current = null
        setSelected(kind === 'clip' ? { kind: 'clip', id } : { kind: 'layer', id })
        cardApi.current?.(`${kind}:${id}`)
      } else if (inGroup) setSelected(kind === 'clip' ? { kind: 'clip', id } : { kind: 'layer', id })
    }
    if (kind === 'clip') {
      const main = mainBoxNow()
      const onChange = (box: Box) => (main.layer ? patchLayer(main.layer, { mainBox: box }) : patchClip(tile.clip.id, { box }))
      return dragBox(e, { box: main.box, mode: 'move', others: boxesNow('main'), area: screenBox, frame: layoutFrame.area, onGuides: setGuides, onStart: beginGesture, onEnd: endGesture, onChange, onClick })
    }
    const me = doc.layers.find((x) => x.id === id)
    if (!me) return
    // The other picked layers showing now move by as much as this one.
    const others0 = new Map(doc.layers.filter((x) => x.id !== id && together.includes(x.id) && layerShowsNow(x)).map((x) => [x.id, x.box]))
    const texts0 = new Map(doc.edit.overlays.filter((t) => withText.includes(t.id) && time >= t.start && time < t.end).map((t) => [t.id, { x: t.x, y: t.y }]))
    const onChange = (box: Box) => {
      const dx = box.x - me.box.x
      const dy = box.y - me.box.y
      if (texts0.size) setProject((ed) => ({ ...ed, overlays: ed.overlays.map((t) => (texts0.has(t.id) ? { ...t, x: texts0.get(t.id)!.x + dx, y: texts0.get(t.id)!.y + dy } : t)) }))
      setLayers((ls) => ls.map((x) => (x.id === id ? { ...x, box } : others0.has(x.id) ? { ...x, box: { ...others0.get(x.id)!, x: others0.get(x.id)!.x + dx, y: others0.get(x.id)!.y + dy } } : x)))
    }
    dragBox(e, {
      box: me.box,
      mode: 'move',
      others: boxesNow([id, ...others0.keys(), ...texts0.keys()]),
      area: screenBox,
      frame: layoutFrame.area,
      onGuides: setGuides,
      onStart: beginGesture,
      onEnd: endGesture,
      onChange,
      onClick,
    })
  }
  const boxMoverEl = boxSel && <BoxMover box={boxSel.box} label={boxSel.label} onPointerDown={dragSel('move')} />
  function layerShowsNow(l: Layer) {
    return layerShows(l, time, lay.total) || (Math.abs(time - lay.total) < 1e-3 && l.end >= lay.total && l.start < lay.total)
  }

  const active = clips[activeIdx] ?? clips[0]
  const ghostClip = ghostIdx !== null ? clips[ghostIdx] : undefined
  // The warmth filters the clips' colour and the look refer to.
  const warmths = warmthsInUse(clips.map((c) => c.color), look.grade, look.gradeStrength)
  const fillW = 96
  // A box that reaches out past the recording area into the frame's padding: the area stops
  // clipping what's on it (see .screen.spill). Projects without one draw exactly as before.
  const outside = (b?: Box | null) => !!b && (b.x < -1e-4 || b.y < -1e-4 || b.x + b.w > 1 + 1e-4 || b.y + b.h > 1 + 1e-4)
  const spill = doc.layers.some((l) => outside(l.box) || outside(l.mainBox)) || clips.some((c) => outside(c.box))

  const stageEl = (
    <div
      className={dropOn ? 'stage dropping' : 'stage'}
      style={{
        aspectRatio: layoutFrame.aspect,
        ...backgroundCss(look),
        // The editor sizes it through its wrapper (see stageWrapEl).
        width: '100%',
        ...(exportMode ? { width: '100vw', borderRadius: 0, boxShadow: 'none' } : {}),
      }}
      {...(exportMode ? {} : dropProps)}
    >
      {imageLayer(look) && <div className="bg-image" style={imageLayer(look)!} />}
      <div className={`screen${spill ? ' spill' : ''}${active.device ? ' device-on' : ''}`} ref={screenRef} style={layoutFrame.screen}>
        <div className="main-box" ref={mainRef}>
        <div className="zoom" ref={zoomRef}>
          <canvas ref={fillRef} className="fill" width={fillW} height={Math.max(1, Math.round(fillW / screenAspect))} style={{ display: 'none' }} />
          {active.device && <DeviceShadow device={active.device} areaAspect={screenAspect} aspect={aspectOf(active)} />}
          <div className="content" ref={contentRef} onPointerDown={exportMode || commenting ? undefined : (e) => pressOnVideo(e, 'clip')}>
            {Array.from({ length: POOL }, (_, k) => (
              <video
                key={k}
                ref={(el) => {
                  vids.current[k] = el
                }}
                preload="auto"
                playsInline
                muted
                style={{ visibility: 'hidden' }}
              />
            ))}
            {active.cover.enabled && <BrowserHeader cover={active.cover} />}
            <MaskLayer masks={doc.edit.boxes ?? []} aspect={aspectOf(active)} selectedId={selected?.kind === 'mask' ? selected.id : null} register={maskRef} onPress={exportMode || commenting ? undefined : pressMask} />
            <canvas ref={canvasRef} width={1600} height={900} />
          </div>
          {active.device && <DeviceBezel device={active.device} areaAspect={screenAspect} aspect={aspectOf(active)} />}
          {aim && (
            <div
              className={`aim ${aiming ? 'dragging' : ''}`}
              onPointerDown={dragAim}
              title={aim.pan ? 'Drag to choose where this pan goes' : 'Drag to move where the zoom looks'}
            >
              <span className="aim-cross" style={{ left: `${aim.fx * 100}%`, top: `${aim.fy * 100}%` }} />
            </div>
          )}
        </div>
        <div className="zoom ghost" ref={ghostZoomRef} style={{ visibility: 'hidden' }} aria-hidden>
          <canvas ref={ghostFillRef} className="fill" width={fillW} height={Math.max(1, Math.round(fillW / screenAspect))} style={{ display: 'none' }} />
          <div className="content" ref={ghostContentRef}>
            <video ref={ghostVidRef} preload="auto" playsInline muted />
            {ghostClip?.cover.enabled && <BrowserHeader cover={ghostClip.cover} />}
          </div>
          {ghostClip?.device && <DeviceBezel device={ghostClip.device} areaAspect={screenAspect} aspect={aspectOf(ghostClip)} />}
        </div>
        </div>
        {layerCardsEl}
        <canvas ref={grainRef} className="grain" style={GRAIN_STYLE} aria-hidden />
        {!exportMode && active.endScreen && <EndScreenGuides aspect={screenAspect} />}
        <div className="key-pill" ref={keyPillRef} aria-hidden />
        {!exportMode && (
          <div className="pins-box" ref={pinsBoxRef}>
          <div className="pins-zoom" ref={pinsZoomRef}>
            <div className={`pins ${commenting ? 'placing' : ''}`} onPointerDown={commenting && !draft ? placePin : undefined}>
              {comments
                .filter((c) => c.id === activeComment || Math.abs(c.t - time) < 0.75)
                .map((c) => (
                  <button
                    key={c.id}
                    ref={pinRef(c.id)}
                    className={`pin ${c.resolved ? 'done' : ''} ${c.id === activeComment ? 'on' : ''}`}
                    style={{ left: `${c.x * 100}%`, top: `${c.y * 100}%` }}
                    title={`${c.text} (drag to move)`}
                    onPointerDown={dragPin(
                      (x, y) => patchComment(c.id, { x, y }),
                      () => setActiveComment(c.id === activeComment ? null : c.id),
                    )}
                  >
                    {c.resolved ? <DoneGlyph /> : comments.indexOf(c) + 1}
                  </button>
                ))}
              {draft && (
                <div
                  className="pin draft"
                  ref={pinRef('draft')}
                  style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}
                  title="Drag to move"
                  aria-hidden
                  onPointerDown={dragPin((x, y) => setDraft((d) => (d ? { ...d, x, y } : d)))}
                />
              )}
              {draft && (
                <FloatingCard anchor={() => pinEls.current.get('draft')} deps={[draft.x, draft.y]}>
                  <div className="pin-form">
                    <textarea
                      autoFocus
                      onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
                      rows={3}
                      placeholder="e.g. Zoom in on the button here"
                      value={draft.text}
                      onChange={(e) => setDraft({ ...draft, text: e.target.value })}
                      onKeyDown={(e) => {
                        e.stopPropagation()
                        if (e.key === 'Enter' && !e.shiftKey) {
                          e.preventDefault()
                          saveDraft()
                        } else if (e.key === 'Escape') {
                          setDraft(null)
                          setCommenting(false)
                        }
                      }}
                    />
                    <div className="pin-actions">
                      <span className="muted small">at {fmt(draft.t)}</span>
                      <button
                        className="reset-btn"
                        onClick={() => {
                          setDraft(null)
                          setCommenting(false)
                        }}
                      >
                        Cancel
                      </button>
                      <button className="reset-btn primary" disabled={!draft.text.trim()} onClick={saveDraft}>
                        Add comment
                      </button>
                    </div>
                  </div>
                </FloatingCard>
              )}
              {!draft &&
                (() => {
                  const c = comments.find((x) => x.id === activeComment && Math.abs(x.t - time) < 0.75)
                  return (
                    c && (
                      <FloatingCard anchor={() => pinEls.current.get(c.id)} deps={[c.x, c.y, time]}>
                        <div className={`pin-note ${c.resolved ? 'done' : ''}`}>
                          <p>{c.text}</p>
                          {c.reply && <em>Agent: {c.reply}</em>}
                          {commentActions(c)}
                        </div>
                      </FloatingCard>
                    )
                  )
                })()}
            </div>
          </div>
          </div>
        )}
        {boxMoverEl}
      </div>
      {/* Text: over the recording area but not clipped by it, so it can go anywhere in the frame. */}
      <TextLayer
          place={{ left: layoutFrame.screen.left, top: layoutFrame.screen.top, width: layoutFrame.screen.width, height: layoutFrame.screen.height }}
          overlays={doc.edit.overlays}
          selectedId={selected?.kind === 'text' ? selected.id : null}
          picked={pickedOf(selected, 'text')}
          editingId={exportMode ? null : editingText}
          interactive={!exportMode && !commenting}
          register={textRef}
          onSelect={(id) => setSelected({ kind: 'text', id })}
          onToggle={(id) => setSelected(togglePick(selected, 'text', id))}
          onDrag={dragTextOnVideo}
          onEdit={setEditingText}
          onText={(id, text) => patchText(id, { text })}
        />
      <div className="fade-black" ref={blackRef} aria-hidden />
      {warmths.length > 0 && (
        <svg className="color-defs" width="0" height="0" aria-hidden>
          <defs>
            {warmths.map((w) => (
              <filter key={w} id={warmthId(w)} colorInterpolationFilters="sRGB">
                <feColorMatrix type="matrix" values={warmthMatrix(w)} />
              </filter>
            ))}
          </defs>
        </svg>
      )}
    </div>
  )

  // Is there room beside the video for the top bar's controls? The video keeps its size (the
  // width it can have, and no taller than its share of the window), so this is about the space
  // left either side of it: a wide 16:9 frame in a small window has none, and keeps the bar on top.
  const previewRef = useRef<HTMLDivElement>(null)
  const [viewH, setViewH] = useState(readView)
  // Edit and Style each start at the top of the area under the video.
  const workRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (workRef.current) workRef.current.scrollTop = 0
  }, [mode])
  // Where the play button, the tools and the timeline's little switches are drawn: under and beside
  // the video (the timeline box itself holds only the tracks).
  const [transportEl, setTransportEl] = useState<HTMLElement | null>(null)
  const [sideToolsEl, setSideToolsEl] = useState<HTMLElement | null>(null)
  const [stripToolsEl, setStripToolsEl] = useState<HTMLElement | null>(null)
  const [sideIconsEl, setSideIconsEl] = useState<HTMLElement | null>(null)
  const [stripIconsEl, setStripIconsEl] = useState<HTMLElement | null>(null)
  const [room, setRoom] = useState({ w: 0, vh: window.innerHeight })
  useEffect(() => {
    const el = previewRef.current
    if (!el) return
    const measure = () => setRoom((r) => (r.w === el.clientWidth && r.vh === window.innerHeight ? r : { w: el.clientWidth, vh: window.innerHeight }))
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    window.addEventListener('resize', measure)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', measure)
    }
  }, [])
  const stageW = colWidth(room.w, viewH * room.vh * layoutFrame.aspect)
  const sides = room.w > 0 && (room.w - stageW) / 2 - SIDE_GAP >= SIDE_MIN
  // The line under the video: drag it to make the video taller or shorter.
  const dragDivider = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const y0 = e.clientY
    const v0 = viewH
    // Past the height the width allows, the video can't grow, so the line stops there too.
    const most = Math.min(VIEW_MAX, room.w / layoutFrame.aspect / window.innerHeight)
    let v = v0
    const move = (ev: PointerEvent) => {
      v = clamp(v0 + (ev.clientY - y0) / window.innerHeight, VIEW_MIN, Math.max(VIEW_MIN, most))
      setViewH(v)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      try {
        localStorage.setItem(VIEW_KEY, String(Math.round(v * 1000) / 1000))
      } catch {
        // Private mode: it just isn't remembered.
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const resetDivider = () => {
    setViewH(VIEW_DEFAULT)
    try {
      localStorage.removeItem(VIEW_KEY)
    } catch {
      // Private mode.
    }
  }

  if (exportMode) return stageEl

  // The stage, with a layer over it for the selected box's outline and corner handles and the
  // grid while one is dragged. That layer isn't clipped by the stage, so a box pushed right
  // up to the frame's edge or corner keeps its handles whole.
  const fa = layoutFrame.area
  const stageWrapEl = (
    <div
      className="stage-wrap"
      onContextMenu={(e) => {
        if (typingIn(e.target) || (e.target as Element).closest('.pin-form, .layer-card')) return
        e.preventDefault()
        openMenu(e.clientX, e.clientY)
      }}
      // The video is capped by height (its share of the window), so the timeline keeps its room.
      style={{ width: 'var(--col-w)' }}
    >
      {stageEl}
      <div className="edit-plane">
        {guides && <BoxGrid frame={fa} guides={guides} />}
        {boxSel && (
          <div className="edit-area" style={{ left: `${fa.x * 100}%`, top: `${fa.y * 100}%`, width: `${fa.w * 100}%`, height: `${fa.h * 100}%` }}>
            <BoxHandles box={boxSel.box} onCorner={dragSel} />
          </div>
        )}
      </div>
    </div>
  )

  const multi = clips.length > 1
  // Some clip has another shape than the first (so how they fill the frame matters).
  const mixedShapes = clips.some((c) => {
    const v = infoOf(c.media).data.video
    return Math.abs(v.width / v.height / screenAspect - 1) > 0.01
  })
  const clipLabel = `Clip ${focusIdx + 1}`
  const clipMeta = (c: ClipState): ClipMeta => {
    const info = infoOf(c.media)
    return {
      name: info.data.source.title || c.media,
      src: mediaSrc(c.media, info.data),
      duration: info.data.video.duration,
      clicks: allClicksOf(c),
      needsFit: !rectOf(c).full,
      hasSound: !!info.data.video.hasAudio,
      tracks: recTracks(info.data).map((t) => t.source),
      keys: keysOf(info.data),
      image: info.data.source.kind === 'image',
      camera: info.data.source.kind === 'import' || info.data.source.kind === 'image',
    }
  }
  // Click sounds are one setting for the whole video in the Audio panel, saved on every clip that
  // has clicks (the file keeps one per clip, so older projects and the review tool read the same).
  const clickClips = clips.filter((c) => clicksOf(c).length > 0)
  const clicksSetting: ClicksSetting | null = (() => {
    if (!clickClips.length) return null
    const list = clickClips.map((c) => c.edit.clickSound)
    const lead = list.find((x) => x.on) ?? list[0]
    return {
      on: list.every((x) => x.on),
      onMixed: list.some((x) => x.on) && !list.every((x) => x.on),
      sound: lead.sound,
      soundMixed: list.some((x) => x.sound !== lead.sound),
      volume: lead.volume,
      volumeMixed: list.some((x) => Math.abs(x.volume - lead.volume) > 1e-6),
      sounds: [...new Set(list.map((x) => x.sound))],
    }
  })()
  const setClicks = (patch: Partial<ClickSound>) => {
    const ids = new Set(clickClips.map((c) => c.id))
    lastChangeAt.current = 0 // its own undo step
    setClips((cs) => cs.map((c) => (ids.has(c.id) ? { ...c, edit: { ...c.edit, clickSound: { ...c.edit.clickSound, ...patch } } } : c)))
  }

  // Play / pause: at the top of the timeline box in Edit, beside the scrubber in Style.
  const playBtn = (
    <button className="icon-btn" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
      {playing ? (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <rect x="6" y="5" width="4.2" height="14" rx="1.2" />
          <rect x="13.8" y="5" width="4.2" height="14" rx="1.2" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M8 5.6v12.8a1 1 0 0 0 1.5.86l10.4-6.4a1 1 0 0 0 0-1.72L9.5 4.74A1 1 0 0 0 8 5.6z" />
        </svg>
      )}
    </button>
  )

  // The project's name and Edit / Style, and the save and export controls: beside the video when
  // there's room either side of it (so the timeline gets the height of a top bar), otherwise in a
  // slim bar above it.
  const headLeft = (
    <>
      {title}
      <div className={`tabs mode-tabs${sides ? ' vertical' : ''}`} role="tablist" aria-label="Edit or style" aria-orientation={sides ? 'vertical' : undefined}>
        <button role="tab" aria-selected={mode === 'edit'} className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>
          Edit
        </button>
        <button role="tab" aria-selected={mode === 'style'} className={mode === 'style' ? 'on' : ''} onClick={() => setMode('style')}>
          Style
        </button>
      </div>
    </>
  )
  const headRight = (
    <div className="top-actions">
      <div className="controls-right">
        <Versions
          compact={sides}
          name={name}
          status={status}
          onStatus={setStatus}
          beforeSnapshot={saveNow}
          onRestore={async (n) => {
            // Writes the snapshot back as the current edit and loads it in place (a page
            // reload would jump back to the first project in the sidebar).
            const snap = await fetch(`/api/projects/${encodeURIComponent(name)}/versions/${n}`)
              .then((r) => (r.ok ? r.json() : null))
              .catch(() => null)
            // The review status stays as it is now: restoring "Before agent changes" would
            // otherwise bring back Changes requested and send the watcher straight back in.
            const res = snap?.spec ? await write(JSON.stringify({ ...snap.spec, status }), false, true).catch(() => null) : null
            const disk = res?.ok ? migrate(await fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)) : null
            if (!disk) {
              setNotice(`Couldn't restore v${n}. Try again.`)
              return false
            }
            await applyExternal(disk)
            setNotice(`Restored v${n}. Undo steps back to what you had.`)
            return true
          }}
        />
        {/* A quiet label: edits save by themselves a few seconds after you stop (⌘S saves now).
            Beside the video it's only a mark: a tick when saved, a dot while not yet. */}
        {sides ? (
          saveState === 'error' ? (
            <button className="side-icon quiet save-mark bad" onClick={() => void saveNow()} aria-label="Not saved. Retry" title="Couldn't save. Click to try again (⌘S)">
              <AlertGlyph />
            </button>
          ) : (
            <span
              className={`side-icon quiet save-mark ${saveState}`}
              role="status"
              aria-label={saveState === 'saving' ? 'Saving' : saveState === 'saved' ? 'Saved' : 'Unsaved'}
              title={saveState === 'saved' ? 'Saved' : saveState === 'saving' ? 'Saving…' : 'Unsaved. Changes save by themselves after a few quiet seconds, or now with ⌘S'}
            >
              {saveState === 'saved' ? <CheckGlyph /> : <span className="save-dot" aria-hidden />}
            </span>
          )
        ) : saveState === 'error' ? (
          <button className="save-label bad" onClick={() => void saveNow()} title="Couldn't save. Click to try again (⌘S)">
            Not saved · Retry
          </button>
        ) : (
          <span
            className={`save-label ${saveState}`}
            role="status"
            title={saveState === 'saved' ? 'All changes are saved' : 'Changes save by themselves after a few quiet seconds, or now with ⌘S'}
          >
            {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : 'Unsaved'}
          </span>
        )}
      </div>
      <div className="export-bar">
        {exp.state === 'running' && sides ? (
          <>
            <span className="muted small" title={exp.phase === 'audio' ? 'Adding audio' : `Exporting ${exp.name}`}>
              {exp.phase === 'audio' ? 'Audio' : exp.phase === 'gif' ? 'GIF' : `${exp.total ? Math.round(((exp.done ?? 0) / exp.total) * 100) : 0}%`}
            </span>
            <span className="progress">
              <span style={{ width: `${exp.total ? ((exp.done ?? 0) / exp.total) * 100 : 0}%` }} />
            </span>
            <button className="side-icon" onClick={() => fetch('/api/export', { method: 'DELETE' })} aria-label="Cancel export" title="Cancel export">
              <CrossGlyph />
            </button>
          </>
        ) : exp.state === 'running' ? (
          <>
            <span className="muted small">
              {exp.phase === 'audio'
                ? 'Adding audio…'
                : exp.phase === 'gif'
                ? 'Making the GIF…'
                : `${exp.name === name ? 'Exporting' : `Exporting ${exp.name}`} ${exp.total ? Math.round(((exp.done ?? 0) / exp.total) * 100) : 0}%`}
            </span>
            <span className="progress">
              <span style={{ width: `${exp.total ? ((exp.done ?? 0) / exp.total) * 100 : 0}%` }} />
            </span>
            <button className="btn" onClick={() => fetch('/api/export', { method: 'DELETE' })}>
              Cancel
            </button>
          </>
        ) : (
          <>
            {exp.state === 'done' && exp.file && sides && (
              <button
                className="side-icon"
                onClick={() => fetch(`/api/export/reveal?file=${encodeURIComponent(exp.file!)}`, { method: 'POST' })}
                aria-label="Show in Finder"
                title={exp.credits?.length ? `Show in Finder\nCredits saved next to it:\n${exp.credits.join('\n')}` : 'Show in Finder'}
              >
                <FolderGlyph />
              </button>
            )}
            {exp.state === 'done' && exp.file && sides && (
              <button className="side-icon" onClick={() => void copyExport(exp.file!)} aria-label="Copy to clipboard" title="Copy the file, to paste into Slack or Figma">
                <CopyGlyph />
              </button>
            )}
            {exp.state === 'done' && exp.file && !sides && (
              <>
                <button className="btn" onClick={() => fetch(`/api/export/reveal?file=${encodeURIComponent(exp.file!)}`, { method: 'POST' })}>
                  Show in Finder
                </button>
                <button className="btn" onClick={() => void copyExport(exp.file!)} title="Copy the file, to paste into Slack or Figma">
                  Copy
                </button>
                {exp.credits && exp.credits.length > 0 && (
                  <span className="muted small" title={exp.credits.join('\n')}>
                    Credits saved next to it
                  </span>
                )}
              </>
            )}
            {exp.state === 'error' &&
              (sides ? (
                <span className="side-icon quiet bad" role="img" aria-label={`Export failed: ${exp.error}`} title={`Export failed: ${exp.error}`}>
                  <AlertGlyph />
                </span>
              ) : (
                <span className="small bad">{exp.error}</span>
              ))}
            {exp.state === 'cancelled' && !sides && <span className="muted small">Export cancelled</span>}
            <span className="export-anchor">
              {sides ? (
                <button
                  className="side-icon primary export-btn"
                  onClick={() => setExportOpen((o) => !o)}
                  aria-haspopup="dialog"
                  aria-expanded={exportOpen}
                  aria-label="Export"
                  title="Export"
                >
                  <ExportGlyph />
                </button>
              ) : (
                <button className="btn primary export-btn" onClick={() => setExportOpen((o) => !o)} aria-haspopup="dialog" aria-expanded={exportOpen}>
                  Export
                </button>
              )}
              {exportOpen && (
                <div className="export-panel" role="dialog" aria-label="Export settings">
                  <div className="export-field">
                    <span className="export-label" id="export-format">
                      Format
                      {exportGif && <span className="muted"> · about {sizeLabel(gifEstimate(exportWidth, layoutFrame.aspect, lay.total))}</span>}
                    </span>
                    <div className="chips" role="group" aria-labelledby="export-format">
                      <button className={!exportGif ? 'on' : ''} aria-pressed={!exportGif} onClick={() => pickFormat(false)}>
                        MP4
                        <span className="chip-sub">video</span>
                      </button>
                      <button className={exportGif ? 'on' : ''} aria-pressed={exportGif} onClick={() => pickFormat(true)} title="Loops, no sound">
                        GIF
                        <span className="chip-sub">loops</span>
                      </button>
                    </div>
                  </div>
                  <div className="export-field">
                    <span className="export-label" id="export-size">
                      Size <span className="muted">({exportGif ? 'width' : 'longest side'})</span>
                    </span>
                    <div className={`chips ${exportGif ? '' : 'four'}`} role="group" aria-labelledby="export-size">
                      {(exportGif ? GIF_SIZES : EXPORT_SIZES).map((x) => (
                        <button key={x.width} className={exportWidth === x.width ? 'on' : ''} aria-pressed={exportWidth === x.width} onClick={() => setExportWidth(x.width)}>
                          {x.title}
                          <span className="chip-sub">{x.width}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                  {/* The rest, which rarely changes, folds away under More. */}
                  <div className={`export-more ${exportMore ? 'open' : ''}`}>
                    <button className="more-toggle" aria-expanded={exportMore} onClick={() => setExportMore((o) => !o)}>
                      <svg className="caret" viewBox="0 0 12 12" aria-hidden>
                        <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                      </svg>
                      More
                    </button>
                    {exportMore && (
                      <div className="export-more-body">
                        {!exportGif && (
                          <>
                            <div className="export-field">
                              <span className="export-label" id="export-fps">
                                Frame rate
                              </span>
                              <div className="chips four" role="group" aria-labelledby="export-fps">
                                <button className={exportFps === 'match' ? 'on' : ''} aria-pressed={exportFps === 'match'} onClick={() => setExportFps('match')} title="The clips' own frame rate">
                                  Match
                                  <span className="chip-sub">{sourceFps}</span>
                                </button>
                                {EXPORT_RATES.map((f) => (
                                  <button key={f} className={exportFps === f ? 'on' : ''} aria-pressed={exportFps === f} onClick={() => setExportFps(f)}>
                                    {f}
                                    <span className="chip-sub">fps</span>
                                  </button>
                                ))}
                              </div>
                            </div>
                            <div className="export-field" title="Brings the sound to YouTube's level (-14 LUFS). The preview plays your sound as it is.">
                              <Toggle on={doc.loudness !== false} onChange={(on) => setDocState((d) => ({ ...d, loudness: on ? undefined : false }))} label="Even out loudness" />
                            </div>
                            <div className="export-field" title="Softens fast zooms and cursor moves. Only frames that move fast are blurred, so the export stays quick.">
                              <Toggle on={motionBlur} onChange={setBlurChoice} label="Motion blur" />
                            </div>
                            {captions.exportField}
                          </>
                        )}
                        <button
                          className="reset-btn"
                          disabled={savingFrame}
                          title="The frame at the playhead as a PNG at this size, in outputs/ (for a thumbnail)"
                          onClick={() => {
                            setExportOpen(false)
                            void saveFramePng()
                          }}
                        >
                          Save frame as PNG
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    className="btn primary export-go"
                    onClick={() => {
                      setExportOpen(false)
                      void startExport()
                    }}
                  >
                    Export
                  </button>
                </div>
              )}
            </span>
          </>
        )}
      </div>
    </div>
  )

  return (
    <div
      className={`preview ${sides ? 'sides' : ''}`}
      ref={previewRef}
      style={{ '--col-w': `min(100%, ${viewH * 100 * layoutFrame.aspect}vh)` } as React.CSSProperties}
    >
      {!sides && (
        <div className="mode-bar">
          {headLeft}
          {headRight}
        </div>
      )}
      {conflict && (
        <div className="notice warn">
          <span>This video was changed outside the editor (revision {conflict.revision}) while you had unsaved changes here. Which version do you want?</span>
          <button className="reset-btn" onClick={() => void applyExternal(conflict)}>
            Load the new version
          </button>
          <button
            className="reset-btn"
            onClick={async () => {
              const body = bodyOf({ status, doc, zoom, look })
              const res = await write(body, false, true)
              if (res.ok) {
                lastSaved.current = body
                pending.current = null
                setSaveState('saved')
                setConflict(null)
              }
            }}
          >
            Keep mine
          </button>
        </div>
      )}
      {notice && !conflict && (
        <div className="notice">
          <span>{notice}</span>
          <button className="reset-btn" onClick={() => setNotice(null)}>
            OK
          </button>
        </div>
      )}
      <div className="stage-row">
        {sides && (
          <div className="side-col left">
            {headLeft}
            {mode === 'edit' && <div className="tools-host" ref={setSideToolsEl} />}
          </div>
        )}
        {stageWrapEl}
        {sides && (
          <div className="side-col right">
            {headRight}
            {mode === 'edit' && <div className="icons-host" ref={setSideIconsEl} />}
          </div>
        )}
      </div>
      {mode === 'edit' && (
        <div className="transport">
          <div className="transport-main" ref={setTransportEl} />
          {!sides && <div className="tools-host" ref={setStripToolsEl} />}
          {!sides && <div className="icons-host" ref={setStripIconsEl} />}
        </div>
      )}
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menuItems(menu.pin, menu.sel)} onClose={() => setMenu(null)} label="At the playhead" />}
      {toast && (
        <div className={`toast ${toast.actions?.length ? 'with-actions' : ''}`} role="status">
          {toast.msg}
          {toast.actions?.map((a) => (
            <button
              key={a.label}
              className="toast-act"
              onClick={() => {
                setToast(null)
                a.onPick()
              }}
            >
              {a.label}
            </button>
          ))}
        </div>
      )}

      <div
        className="view-divider"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Video height"
        aria-valuenow={Math.round(viewH * 100)}
        aria-valuemin={VIEW_MIN * 100}
        aria-valuemax={VIEW_MAX * 100}
        tabIndex={0}
        title="Drag to make the video bigger or smaller. Double-click resets."
        onPointerDown={dragDivider}
        onDoubleClick={resetDivider}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
          e.preventDefault()
          e.stopPropagation()
          const v = clamp(viewH + (e.key === 'ArrowDown' ? 0.05 : -0.05), VIEW_MIN, VIEW_MAX)
          setViewH(v)
          try {
            localStorage.setItem(VIEW_KEY, String(v))
          } catch {
            // Private mode.
          }
        }}
      />

      {/* The page scrolls as a whole (no inner scroll boxes, no scroll bars). */}
      <div className="work" ref={workRef}>
      {mode === 'edit' && (
        <>
          <ProjectTimeline
            undo={{ can: canUndo, run: undo }}
            hosts={{ transport: transportEl, tools: sides ? sideToolsEl : stripToolsEl, icons: sides ? sideIconsEl : stripIconsEl }}
            transport={
              <>
                {playBtn}
                <span className="ptl-clock" aria-label="Playhead">
                  {/* The playhead's time, not the shadow playhead's while you skim. */}
                  {fmt(hoverAt.current ? projectTimeOf(hoverAt.current.i, hoverAt.current.r) : time)}
                  <span> / {fmt(lay.total)}</span>
                </span>
                {rateBadge && (
                  <span className="ptl-rate" role="status">
                    {rateBadge}
                  </span>
                )}
                {(adding || addingLayer) && <span className="ptl-busy">{adding ?? addingLayer}</span>}
              </>
            }
            toolbar={
                <div className="tl-toolbar">
                  <button onClick={addZoom} title="Zoom in at the playhead">
                    Zoom
                  </button>
                  <button onClick={addSpeed} title="Speed up or slow down a stretch at the playhead">
                    Speed
                  </button>
                  <button onClick={() => addSound()} title="Put a sound effect at the playhead">
                    Sound
                  </button>
                  <button
                    ref={textBtn}
                    className={`text-btn ${textMenu ? 'on' : ''}`}
                    onClick={() => {
                      pause()
                      setTextMenu((o) => !o)
                    }}
                    aria-haspopup="menu"
                    aria-expanded={textMenu}
                    title="Put text or a ready-made title on the video at the playhead (T adds plain text)"
                  >
                    Text <kbd>T</kbd>
                  </button>
                  {textMenu && (
                    <FloatingCard anchor={() => textBtn.current ?? undefined} deps={[textMenu]}>
                      <div className="text-menu" role="menu" aria-label="Add text">
                        {TEXT_TEMPLATES.map((t) => (
                          <button key={t.id} role="menuitem" onClick={() => addText(t)}>
                            <span className={`tpl-icon tpl-${t.id}`} aria-hidden>
                              <span />
                              {t.id === 'lower-third' && <span />}
                            </span>
                            <span className="tpl-text">
                              <strong>{t.title}</strong>
                              <span className="muted small">{t.note}</span>
                            </span>
                            {t.id === 'plain' && <kbd>T</kbd>}
                          </button>
                        ))}
                        <button role="menuitem" disabled={makingEnd} onClick={() => void addEndScreen()}>
                          <span className="tpl-icon tpl-end" aria-hidden>
                            <span />
                          </span>
                          <span className="tpl-text">
                            <strong>End screen</strong>
                            <span className="muted small">A 15 s card to finish on</span>
                          </span>
                        </button>
                        <button role="menuitem" disabled={makingEnd} onClick={() => void addEndScreen(true)}>
                          <span className="tpl-icon tpl-end blurred" aria-hidden>
                            <span />
                          </span>
                          <span className="tpl-text">
                            <strong>End screen on last frame</strong>
                            <span className="muted small">The last frame, blurred</span>
                          </span>
                        </button>
                      </div>
                    </FloatingCard>
                  )}
                  <button onClick={splitAtPlayhead} title="Split the clip at the playhead into two clips (⌘B)">
                    Split <kbd>⌘B</kbd>
                  </button>
                  <button
                    className={commenting ? 'on' : ''}
                    aria-pressed={commenting}
                    onClick={toggleCommenting}
                    title={commenting ? 'Click a spot in the video to pin your comment. C or Esc stops.' : 'Pause and click a spot in the video to leave a comment (C)'}
                  >
                    Comment <kbd>C</kbd>
                  </button>
                  <button
                    ref={toolsBtn}
                    className={`tools-btn ${toolsMenu ? 'on' : ''}`}
                    onClick={() => {
                      pause()
                      setToolsMenu((o) => !o)
                    }}
                    aria-haspopup="menu"
                    aria-expanded={toolsMenu}
                    title="Remove pauses, speed up quiet parts, split at scene changes, captions"
                  >
                    Tools
                    <svg className="tools-caret" viewBox="0 0 10 6" aria-hidden>
                      <path d="M1 1l4 4 4-4" />
                    </svg>
                  </button>
                  {toolsMenu && (
                    <FloatingCard anchor={() => toolsBtn.current ?? undefined} deps={[toolsMenu]}>
                      <div className="text-menu tools-menu" role="menu" aria-label="Tools">
                        <div className="tools-pauses">
                          <button
                            role="menuitem"
                            disabled={findingPauses}
                            onClick={() => runTool(removePauses)}
                            title={`Cuts out the pauses in the talking that are ${lengthsLabel(pauseSet)} long, leaving ${+(pauseSet.pad * 2).toFixed(2)} s. Each becomes a cut you can drag back or put back. ⌘Z takes them all back.`}
                          >
                            <span className="tpl-text">
                              <strong>{findingPauses ? 'Finding pauses…' : 'Remove pauses'}</strong>
                              {toolScope && <span className="muted small">{toolScope}</span>}
                            </span>
                          </button>
                          <div className="chips mini" role="group" aria-label="Which pauses to remove">
                            {(['gentle', 'tight', 'custom'] as const).map((m) => (
                              <button
                                key={m}
                                className={pauseMode === m ? 'on' : ''}
                                aria-pressed={pauseMode === m}
                                onClick={() => choosePauseMode(m)}
                                title={
                                  m === 'gentle'
                                    ? 'Only short pauses, 0.5 to 1 s; leaves 0.2 s'
                                    : m === 'tight'
                                      ? 'Also longer gaps, 0.4 to 3 s; leaves 0.15 s'
                                      : 'Pauses between the lengths you set; leaves 0.2 s'
                                }
                              >
                                <span>
                                  {m === 'gentle' ? 'Gentle' : m === 'tight' ? 'Tight' : 'Custom'}
                                  {m !== 'custom' && <span className="chip-len"> · {lengthsLabel(PAUSE_MODES[m])}</span>}
                                </span>
                              </button>
                            ))}
                          </div>
                          {pauseMode === 'custom' && (
                            <div className="pause-custom">
                              <Slider
                                label="Shortest"
                                value={customPause.shortest}
                                min={CUSTOM_MIN}
                                max={customPause.longest - CUSTOM_STEP}
                                step={CUSTOM_STEP}
                                unit="s"
                                onChange={(v) => changeCustomPause({ shortest: v })}
                              />
                              <Slider
                                label="Longest"
                                value={customPause.longest}
                                min={customPause.shortest + CUSTOM_STEP}
                                max={CUSTOM_MAX}
                                step={CUSTOM_STEP}
                                unit="s"
                                onChange={(v) => changeCustomPause({ longest: v })}
                              />
                            </div>
                          )}
                        </div>
                        <button
                          role="menuitem"
                          disabled={findingQuiet}
                          onClick={() => runTool(speedUpQuiet)}
                          title="Plays the stretches with no clicks, cursor movement or talking at 4×. ⌘Z takes them all back."
                        >
                          <span className="tpl-text">
                            <strong>{findingQuiet ? 'Finding quiet parts…' : 'Speed up quiet parts'}</strong>
                            {toolScope && <span className="muted small">{toolScope}</span>}
                          </span>
                        </button>
                        <button
                          role="menuitem"
                          disabled={findingScenes}
                          onClick={() =>
                            runTool(() => {
                              const id = sceneTargetNow()
                              return id ? splitScenes(id) : showToast('Nothing to split in a still')
                            })
                          }
                          title="Splits the clip where the picture changes all at once (a cut, or where videos were joined into one file). ⌘Z undoes it."
                        >
                          <span className="tpl-text">
                            <strong>{findingScenes ? 'Finding scene changes…' : 'Split at scene changes'}</strong>
                            {doc.clips.length > 1 && <span className="muted small">{selected?.kind === 'clip' ? 'Selected clip' : 'Clip at the playhead'}</span>}
                          </span>
                        </button>
                        <button
                          role="menuitem"
                          disabled={captionTool.disabled}
                          onClick={() => runTool(captionTool.onPick)}
                          title="Turns what's said into captions on the Text lane. ⌘Z undoes it."
                        >
                          <span className="tpl-text">
                            <strong>{captionTool.label}</strong>
                            {toolScope && <span className="muted small">{toolScope}</span>}
                          </span>
                        </button>
                      </div>
                    </FloatingCard>
                  )}
                </div>
            }
            total={lay.total}
            time={time}
            playing={playing}
            clips={clips}
            lay={lay}
            meta={clipMeta}
            zoom={zoom}
            project={doc.edit}
            setProject={setProject}
            setClipEdit={setClipEdit}
            onNotice={showToast}
            cardApi={cardApi}
            deleteApi={deleteApi}
            patchClip={patchClip}
            commentMarks={openComments.map((c) => c.t)}
            markers={doc.markers}
            setMarkers={setMarkers}
            selected={selected}
            setSelected={setSelected}
            onSeek={seekProject}
            onSeekClip={seekClip}
            onFocusClip={setFocusId}
            onSplit={splitAtPlayhead}
            onDeleteTile={deleteTile}
            onMoveTile={moveTile}
            onDeleteTiles={deleteTiles}
            onMoveTiles={moveTiles}
            patchClips={patchClips}
            onTrimTile={trimTile}
            onTileToLayer={tileToLayer}
            onGesture={(on) => (on ? beginGesture() : endGesture())}
            onLayerToClip={layerToClip}
            onMenu={(x, y, t, sel) => openMenu(x, y, t, sel)}
            captions={captions}
            onHideClick={hideClick}
            onHideKey={hideShortcut}
            onAddFiles={(files, to) => void addFiles(files, to)}
            onAddLayerFiles={(files, at, track) => void addLayerFile(files, at, track)}
            hoverSave={hoverSave}
            raise={raise}
            hoverRestore={hoverRestore}
            hoverCommit={hoverCommit}
            library={library}
            onListen={(sound, volume) => engine.current!.preview(sound, volume)}
            layers={doc.layers}
            setLayers={setLayers}
            layerMedia={layerMedia}
            areaAspect={screenAspect}
            range={range}
            fps={sourceFps}
            onAutoColor={(id) => void autoColorClip(id)}
            autoColoring={autoColoring}
          />

          {/* Comments show once there's one, or while you're placing one (C). */}
          {(comments.length > 0 || commenting) && (
          <section className="panel comments">
            <div className="panel-head">
              <h3>
                Comments{openComments.length > 0 && ' '}
                {openComments.length > 0 && <span className="count">{openComments.length} open</span>}
              </h3>
              {openComments.length > 0 &&
                (agentBusy ? (
                  <span className="agent-busy" role="status">
                    <span className="status-dot" aria-hidden />
                    Agent working…
                  </span>
                ) : (
                  <button className="btn primary send-agent" onClick={sendToAgent} title="Hand every open comment to the review agent in one go">
                    Send to agent ({openComments.length})
                  </button>
                ))}
            </div>
            {agentBusy && (
              <p className="muted small waiting">
                The agent picks this up within a few seconds. If nothing happens, start it with <code>node scripts/watch-reviews.mjs</code>, or run <code>/apply-comments</code> in Claude Code.
              </p>
            )}
            {comments.length > 0 && (
              <ol className="comment-list">
                {comments.map((c, i) => (
                  <li key={c.id} className={`${c.resolved ? 'done' : ''} ${c.id === activeComment ? 'on' : ''}`}>
                    <span className="comment-n">{c.resolved ? <DoneGlyph /> : i + 1}</span>
                    <button
                      className="comment-time"
                      onClick={() => {
                        seekProject(c.t)
                        setActiveComment(c.id)
                      }}
                    >
                      {fmt(c.t)}
                    </button>
                    <div className="comment-body">
                      <p>{c.text}</p>
                      {c.reply && <p className="comment-reply">Agent: {c.reply}</p>}
                    </div>
                    {commentActions(c)}
                  </li>
                ))}
              </ol>
            )}
            {commenting && !draft && (
              <p className="comment-placing">
                <span>Now click the spot in the video you want changed.</span>
                <button className="reset-btn" onClick={() => setCommenting(false)}>
                  Cancel
                </button>
              </p>
            )}
          </section>
          )}

          <AudioPanel
            edit={doc.edit}
            setEdit={setProject}
            clicks={clicksSetting}
            setClicks={setClicks}
            library={library}
            refreshLibrary={refreshLibrary}
            engine={engine.current!}
            time={time}
            total={lay.total}
            onSelectMusic={(id) => {
              setMode('edit')
              setSelected({ kind: 'music', id })
            }}
            onPlaceSound={addSound}
          />

          <details className="panel fold">
            <summary>
              <h3>Auto zoom settings</h3>
            </summary>
            <div className="fold-body">
              <div className="row-actions">
                <Toggle on={zoom.enabled} onChange={(on) => set('enabled', on)} label={zoom.enabled ? 'Zooms on' : 'Zooms off'} />
                {focusClicks.length === 0 ? null : confirmRegen ? (
                  <span className="row-actions confirm-inline" onKeyDown={(e) => e.key === 'Escape' && setConfirmRegen(false)}>
                    <span className="muted small">Replace every zoom{multi ? ` in ${clipLabel.toLowerCase()}` : ''} with one at each click?</span>
                    <button
                      className="primary"
                      autoFocus
                      onClick={() => {
                        regenerate()
                        setConfirmRegen(false)
                      }}
                    >
                      Replace zooms
                    </button>
                    <button onClick={() => setConfirmRegen(false)}>Cancel</button>
                  </span>
                ) : (
                  <button onClick={() => setConfirmRegen(true)} title="Replaces all zooms with one at each click in the recording (Undo brings them back)">
                    Put a zoom on every click{multi ? ` (${clipLabel.toLowerCase()})` : ''}
                  </button>
                )}
                <button className="reset-btn" disabled={zoomIsDefault} onClick={() => setZoom({ ...DEFAULT_ZOOM })}>
                  Reset
                </button>
              </div>
              {/* Zooms ease with a spring (a project saved with another easing keeps it), and
                  follow cursor is set per zoom in its pop-up. */}
              <div className="fields" data-disabled={!zoom.enabled}>
                <Slider label="Zoom level" value={zoom.level} min={ZOOM_MIN} max={ZOOM_MAX} step={0.1} unit="×" onChange={(v) => set('level', v)} />
              </div>
              <details className="more" data-disabled={!zoom.enabled}>
                <summary>More</summary>
                <div className="fields">
                  <Slider label="Zoom in" value={zoom.easeIn} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeIn', v)} />
                  <Slider label="Hold after click" value={zoom.hold} min={0} max={3} step={0.1} unit="s" onChange={(v) => set('hold', v)} />
                  <Slider label="Zoom out" value={zoom.easeOut} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeOut', v)} />
                </div>
              </details>
              {focusInfo.realClicks.length === 0 && focusInfo.testClicks.length > 0 && (
                <label className="check inline" title="This recording has no clicks logged. Sample clicks let you try zooms.">
                  <input
                    type="checkbox"
                    checked={focus.useTest}
                    onChange={(e) => {
                      patchClip(focus.id, { useTest: e.target.checked })
                      regenerate(e.target.checked)
                    }}
                  />
                  Use 4 sample clicks
                </label>
              )}
            </div>
          </details>
        </>
      )}

      {mode === 'style' && (
        <>
          <div className="controls style-play">
            {playBtn}
            <input
              className="scrub"
              type="range"
              min={0}
              max={lay.total}
              step={0.01}
              value={Math.min(Math.max(time, 0), lay.total)}
              onChange={(e) => seekProject(Number(e.target.value))}
              aria-label="Move through the video"
              style={{ ['--pos' as string]: `${(time / Math.max(lay.total, 0.01)) * 100}%` }}
            />
          </div>
          <PresetRow applied={appliedPreset(presetState())} onApply={applyStylePreset}>
            <button
              className="reset-btn default-btn"
              aria-haspopup="menu"
              aria-expanded={!!defaultMenu}
              title="What new projects start with"
              onClick={(e) => {
                const r = e.currentTarget.getBoundingClientRect()
                setDefaultMenu((m) => (m ? null : { x: r.left, y: r.bottom + 6 }))
              }}
            >
              Default
              <svg className="tools-caret" viewBox="0 0 10 6" aria-hidden>
                <path d="M1 1l4 4 4-4" />
              </svg>
            </button>
            <button className="reset-btn" disabled={styleIsDefault} onClick={resetStyle} title="Shape, background, colour, fades, cursor and shortcuts back to how a new project starts">
              Reset all
            </button>
          </PresetRow>
          {defaultMenu && (
            <ContextMenu
              x={defaultMenu.x}
              y={defaultMenu.y}
              label="Default look"
              onClose={() => setDefaultMenu(null)}
              items={[
                { label: 'Save as default', onPick: () => void saveAsDefault() },
                { label: 'Reset default', disabled: !hasDefault, onPick: () => void resetDefault() },
              ]}
            />
          )}
          <section className="panel style-group">
            <div className="panel-head">
              <h3>Canvas</h3>
              <span className="muted small">The shape and backdrop behind your recording</span>
            </div>
            <div className="sub-head">
              <h4>Shape</h4>
              <span className="muted small">{look.ratio === 'auto' && multi ? 'Fits the first clip' : RATIOS.find((r) => r.id === look.ratio)?.note}</span>
            </div>
            <div className="tabs ratios">
              {RATIOS.map((r) => (
                <button key={r.id} className={look.ratio === r.id ? 'on' : ''} onClick={() => setL('ratio', r.id)}>
                  <span className={`ratio-icon r-${r.id.replace(':', 'x')}`} aria-hidden />
                  {r.label}
                </button>
              ))}
            </div>
            {mixedShapes && <FillChoice fill={look.fill ?? 'blur'} onFill={setFill} />}

            <div className="sub-head">
              <h4>Background</h4>
            </div>
            <div className="tabs">
              {(['gradient', 'solid', 'image'] as BackgroundKind[]).map((k) => (
                <button key={k} className={look.kind === k ? 'on' : ''} onClick={() => setL('kind', k)}>
                  {k[0].toUpperCase() + k.slice(1)}
                </button>
              ))}
            </div>
            {look.kind === 'gradient' && (
              <>
                <div className="bg-row">
                  <div className="swatches">
                    {GRADIENT_PRESETS.map((g) => (
                      <button
                        key={g.name}
                        title={g.name}
                        className="swatch"
                        style={{ background: `linear-gradient(${g.angle}deg, ${g.a}, ${g.b})` }}
                        onClick={() => setLook((l) => ({ ...l, colorA: g.a, colorB: g.b, angle: g.angle }))}
                      />
                    ))}
                  </div>
                  <ColorSwatch label="From" value={look.colorA} onChange={(v) => setL('colorA', v)} />
                  <ColorSwatch label="To" value={look.colorB} onChange={(v) => setL('colorB', v)} />
                </div>
                <div className="srows">
                  <Slider label="Angle" value={look.angle} min={0} max={360} step={5} unit="°" onChange={(v) => setL('angle', v)} />
                </div>
              </>
            )}
            {look.kind === 'solid' && (
              <div className="bg-row">
                <ColorSwatch label="Colour" value={look.solid} onChange={(v) => setL('solid', v)} showHex />
              </div>
            )}
            {look.kind === 'image' && (
              <>
                <div className="bg-row">
                  <button className="reset-btn image-pick" onClick={() => bgInput.current?.click()}>
                    {look.image && <span className="image-thumb" style={{ backgroundImage: `url(${look.image})` }} aria-hidden />}
                    {look.image ? 'Replace image' : 'Choose image'}
                  </button>
                  <input
                    ref={bgInput}
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) => {
                      pickImage(e.target.files?.[0])
                      e.target.value = '' // so picking the same file again still counts
                    }}
                  />
                </div>
                {look.image && (
                  <div className="srows">
                    <Slider label="Blur" value={look.blur} min={0} max={5} step={0.1} unit="" onChange={(v) => setL('blur', v)} />
                  </div>
                )}
              </>
            )}
          </section>

          <section className="panel style-group">
            <div className="panel-head">
              <h3>Recording window</h3>
              <span className="muted small">How your recording sits on the canvas</span>
            </div>
            <div className="srows">
              <Slider label="Padding" value={look.padding} min={0} max={15} step={0.5} unit="%" onChange={(v) => setL('padding', v)} />
              <Slider label="Rounded corners" value={look.radius} min={0} max={4} step={0.1} unit="" onChange={(v) => setL('radius', v)} />
              <Slider label="Shadow" value={look.shadow} min={0} max={1} step={0.1} unit="" onChange={(v) => setL('shadow', v)} />
            </div>
            <div className="sub-head">
              <h4>
                Frame{multi && ' '}
                {multi && <span className="count">{clipLabel}</span>}
              </h4>
              <button className="reset-btn" disabled={coverIsDefault && !focus.device} onClick={() => setClips((cs) => cs.map((c) => (c.id === focus.id ? { ...c, cover: defaultCover(focusInfo.data), device: undefined } : c)))}>
                Reset
              </button>
            </div>
            <div className="srows">
              <div className="field">
                <span>Type</span>
                <div className="tabs fit" role="group" aria-label="Frame around this clip">
                  {(['none', 'browser', 'iphone', 'ipad'] as const).map((k) => (
                    <button key={k} className={frameKind === k ? 'on' : ''} aria-pressed={frameKind === k} onClick={() => setFrame(k)}>
                      {{ none: 'None', browser: 'Browser', iphone: 'iPhone', ipad: 'iPad' }[k]}
                    </button>
                  ))}
                </div>
              </div>
              {focus.device && (
                <div className="field">
                  <span>Device colour</span>
                  <div className="tabs fit" role="group" aria-label="Device colour">
                    {(['dark', 'light'] as const).map((k) => (
                      <button key={k} className={focus.device!.color === k ? 'on' : ''} aria-pressed={focus.device!.color === k} onClick={() => setFrame(focus.device!.kind, k)}>
                        {k === 'dark' ? 'Dark' : 'Light'}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            {cover.enabled && (
              <div className="sub-group">
                <div className="sub-head">
                  <h4>Browser bar</h4>
                </div>
                <div className="srows">
                  <Slider label="Height" value={cover.height} min={4} max={30} step={0.5} unit="%" onChange={(v) => setC('height', v)} />
                  <label className="field">
                    <span>Tab title</span>
                    <input className="text" type="text" value={cover.label} placeholder="Site name" onChange={(e) => setC('label', e.target.value)} />
                  </label>
                  <label className="field">
                    <span>Address</span>
                    <input className="text" type="text" value={cover.url} placeholder="example.com" onChange={(e) => setC('url', e.target.value)} />
                  </label>
                  <div className="field">
                    <span>Style</span>
                    <div className="tabs fit" role="group" aria-label="Browser style">
                      {(['light', 'dark'] as const).map((k) => (
                        <button key={k} className={cover.theme === k ? 'on' : ''} aria-pressed={cover.theme === k} onClick={() => setC('theme', k)}>
                          {k === 'light' ? 'Light' : 'Dark'}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="field">
                    <span>Profile picture</span>
                    <div className="tabs fit">
                      {AVATAR_KINDS.map((k) => (
                        <button
                          key={k.id}
                          className={avatar.kind === k.id ? 'on' : ''}
                          onClick={() => {
                            if (k.id === 'image' && !avatar.image) avatarInput.current?.click()
                            else if (k.id === 'initial' && !avatar.letter.trim()) setAvatar({ kind: 'initial', letter: (cover.label.trim()[0] ?? 'A').toUpperCase() })
                            else setAvatar({ kind: k.id })
                          }}
                        >
                          {k.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {(avatar.kind === 'dot' || avatar.kind === 'initial') && (
                    <div className="field">
                      <span>Picture colour</span>
                      <ColorSwatch label="Colour" value={avatar.color} onChange={(v) => setAvatar({ color: v })} />
                    </div>
                  )}
                  {avatar.kind === 'initial' && (
                    <label className="field avatar-letter">
                      <span>Letter</span>
                      <input
                        className="text"
                        type="text"
                        maxLength={1}
                        value={avatar.letter}
                        onChange={(e) => setAvatar({ letter: e.target.value.toUpperCase() })}
                        aria-label="Letter on the profile picture"
                      />
                    </label>
                  )}
                  {avatar.kind === 'image' && avatar.image && (
                    <div className="field">
                      <span>Picture</span>
                      <button className="reset-btn avatar-pick" onClick={() => avatarInput.current?.click()} title="Use another image">
                        <span className="avatar-thumb" style={{ backgroundImage: `url(${avatar.image})` }} aria-hidden />
                        Replace image
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
            <input
              ref={avatarInput}
              type="file"
              accept="image/*"
              hidden
              onChange={(e) => {
                pickAvatar(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </section>

          <section className="panel style-group">
            <div className="panel-head">
              <h3>Colour and fades</h3>
              <span className="muted small">One look for the whole video</span>
            </div>
            <div className="chips look-chips" role="group" aria-label="Colour look for the whole video">
              {LOOKS.map((x) => (
                <button key={x.id} className={(look.grade ?? 'none') === x.id ? 'on' : ''} title={x.note} onClick={() => setLook((l) => {
                  const n = { ...l }
                  if (x.id === 'none') delete n.grade
                  else n.grade = x.id
                  return n
                })}>
                  <span className={`look-swatch look-${x.id}`} aria-hidden />
                  {x.title}
                </button>
              ))}
            </div>
            <LookExtras look={look} setLook={setLook} />
            <div className="sub-head">
              <h4>Fades</h4>
            </div>
            <div className="srows">
              <SwitchRow on={(doc.fades?.in ?? 0) > 0} onChange={(on) => setFades((f) => ({ ...f, in: on ? DEFAULT_FADE_SECONDS : 0 }))} label="Fade in from black" />
              <SwitchRow on={(doc.fades?.out ?? 0) > 0} onChange={(on) => setFades((f) => ({ ...f, out: on ? DEFAULT_FADE_SECONDS : 0 }))} label="Fade out to black" />
            </div>
          </section>

          {hasCursor && (
            <section className="panel style-group">
              <div className="panel-head">
                <h3>Cursor</h3>
                <span className="muted small">How the pointer moves and looks</span>
              </div>
              <div className="srows">
                <div className="field">
                  <span>Smoothing</span>
                  <div className="tabs fit" role="group" aria-label="Cursor smoothing">
                    {SMOOTHINGS.map((x) => (
                      <button key={x.id} className={cursor.smoothing === x.id ? 'on' : ''} aria-pressed={cursor.smoothing === x.id} onClick={() => setCursor({ ...cursor, smoothing: x.id })}>
                        {x.label}
                      </button>
                    ))}
                  </div>
                </div>
                <Slider label="Size" value={cursor.size} min={SIZE_MIN} max={SIZE_MAX} step={0.25} unit="×" onChange={(v) => setCursor({ ...cursor, size: v })} />
                <SwitchRow on={cursor.hideIdle} onChange={(on) => setCursor({ ...cursor, hideIdle: on })} label="Hide when still" />
                <SwitchRow on={cursor.press} onChange={(on) => setCursor({ ...cursor, press: on })} label="Press on click" />
              </div>
            </section>
          )}

          {hasKeys && (
            <section className="panel style-group">
              <div className="panel-head">
                <h3>Shortcuts</h3>
                <span className="muted small">Key presses shown on screen</span>
              </div>
              <div className="srows">
                <SwitchRow on={keySet.show} onChange={(on) => setKeys({ ...keySet, show: on })} label="Show shortcuts" />
                {keySet.show && <Slider label="Size" value={keySet.size} min={KEY_SIZE_MIN} max={KEY_SIZE_MAX} step={0.25} unit="×" onChange={(v) => setKeys({ ...keySet, size: v })} />}
              </div>
            </section>
          )}
        </>
      )}
      </div>
    </div>
  )
}

// A card shown next to a pin but drawn above everything, so the video's rounded,
// clipped frame can't cut it off. It sits below the pin, or above it when there's no room.
function FloatingCard({ anchor, deps, children }: { anchor: () => HTMLElement | undefined; deps: unknown[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const card = ref.current
      const el = anchor()
      if (!el || !card) return
      const a = el.getBoundingClientRect()
      const w = card.offsetWidth
      const h = card.offsetHeight
      const gap = 8
      const left = Math.min(Math.max(8, a.left), window.innerWidth - w - 8)
      const below = a.bottom + gap
      const top = below + h > window.innerHeight - 8 && a.top - gap - h > 8 ? a.top - gap - h : below
      setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }))
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const id = window.setInterval(place, 120) // follows the pin while the camera zooms
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      window.clearInterval(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return createPortal(
    <div ref={ref} className="floating-card" style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }} onPointerDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  )
}

// A done comment's mark, in place of its number.
function DoneGlyph() {
  return (
    <svg viewBox="0 0 12 12" width="12" height="12" aria-label="Done" role="img" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2.75 6.25 5 8.5l4.25-5" />
    </svg>
  )
}
