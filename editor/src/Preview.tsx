import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { BrowserHeader, type Cover } from './Chrome'
import { AudioEngine, audioPlan, type AudioPlan, type LibraryItem, type SoundCue } from './audio'
import { AudioPanel } from './AudioPanel'
import { addSplit, emptyEdit, fmt, frameTimes, inSection, outputTime, rateAt, type EditState, type SpeedSection } from './edit'
import {
  DEFAULT_LOOK,
  GRADIENT_PRESETS,
  backgroundCss,
  imageLayer,
  frameLayout,
  RATIOS,
  type BackgroundKind,
  type LookSettings,
} from './look'
import { Timeline, type Sel } from './Timeline'
import { normalizeOverlay, overlayOpacity, type TextOverlay } from './overlay'
import { TextLayer } from './TextLayer'
import { migrateProject, type EventsFile, type ProjectFile, type ReviewComment, type ReviewStatus, type StudioEvent } from './types'
import { Versions } from './Versions'
import { Slider, Toggle } from './ui'
import {
  DEFAULT_ZOOM,
  cameraAt,
  cameraTransform,
  newId,
  zoomsFromClicks,
  type ClickPoint,
  type EasingName,
  type ZoomSettings,
} from './zoom'

const RIPPLE_SECONDS = 0.6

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
    // Lets the sidebar save pending edits before it renames the recording.
    __studioSave?: () => Promise<boolean>
    __studio?: {
      ready: Promise<void>
      aspect: number
      frameTimes: (fps: number) => number[]
      renderAt: (t: number) => Promise<void>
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
  phase?: 'audio'
  credits?: string[]
}


// Examples shown under Comments. Each one is something the review agent can really do.
const COMMENT_IDEAS: { title: string; examples: string[] }[] = [
  {
    title: 'Zoom',
    examples: ['Zoom in on this button when I click it', 'This zoom is too much, make it gentler', 'Hold the zoom a bit longer here', 'Remove the zoom on this click'],
  },
  {
    title: 'Pacing',
    examples: ['Speed this part up', 'Slow this down so people can follow', 'Cut the pause here', 'Trim the start, it begins too early'],
  },
  {
    title: 'Text',
    examples: ['Add a label here saying "Upload your photo"', 'Make this caption bigger', 'Fade the title out sooner'],
  },
  {
    title: 'Sound',
    examples: ['Add soft background music', 'The music is too loud', 'Add a whoosh here', 'Turn on click sounds'],
  },
  {
    title: 'Look',
    examples: ['Make the background darker', 'More padding around the screen', 'Hide my bookmarks bar', 'Make this 9:16 for a story'],
  },
]

export function Preview({
  name,
  data,
  saved,
  title,
  exportMode = false,
}: {
  name: string
  data: EventsFile
  saved: ProjectFile | null
  title?: ReactNode
  exportMode?: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const zoomRef = useRef<HTMLDivElement>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [zoom, setZoom] = useState<ZoomSettings>({ ...DEFAULT_ZOOM, ...saved?.zoom })
  const [look, setLook] = useState<LookSettings>({ ...DEFAULT_LOOK, ...saved?.look })
  const [selected, setSelected] = useState<Sel | null>(null)
  const [mode, setMode] = useState<Mode>('edit')
  const { width, height, duration } = data.video
  const hasSound = !!data.video.hasAudio

  const defaultCover = (): Cover => {
    const title = data.source.title ?? ''
    return {
      enabled: /chrome|safari|firefox|arc|edge|brave|browser/i.test(data.source.app ?? ''),
      height: 13,
      theme: 'light',
      label: title,
      url: title ? `${title.toLowerCase().replace(/[^a-z0-9]+/g, '')}.com` : '',
    }
  }
  const [cover, setCover] = useState<Cover>(() => ({ ...defaultCover(), ...saved?.cover }))

  const pointer = useMemo(
    () =>
      data.events.filter(
        (e): e is PointerEvent_ => e.type === 'move' || e.type === 'down' || e.type === 'up',
      ),
    [data],
  )

  const realClicks = useMemo<ClickPoint[]>(
    () => pointer.filter((e) => e.type === 'down').map((e) => ({ t: e.t, x: e.x, y: e.y })),
    [pointer],
  )

  // Takes with no logged clicks can still be used to try the zoom: pick a few
  // moments where the cursor is over the recorded area.
  const testClicks = useMemo<ClickPoint[]>(() => {
    const inside = pointer.filter(
      (e) => e.type === 'move' && e.x >= 0 && e.x <= 1 && e.y >= 0 && e.y <= 1,
    )
    if (inside.length < 8) return []
    return [0.15, 0.4, 0.55, 0.8].map((f) => {
      const p = inside[Math.floor(inside.length * f)]
      return { t: p.t, x: p.x, y: p.y }
    })
  }, [pointer])

  const [useTest, setUseTest] = useState(saved ? saved.useTest : realClicks.length === 0)
  const [status, setStatus] = useState<ReviewStatus>(saved?.status ?? 'draft')
  const clicks = useTest ? testClicks : realClicks

  // Every click that could carry a zoom. Zooms you delete stay here as dotted
  // placeholders so they can be added back.
  const candidates = useMemo(() => zoomsFromClicks(clicks), [clicks])

  const loadEdit = (from: ProjectFile | null): EditState => {
    const fresh = emptyEdit(duration, candidates)
    if (!from) return fresh
    const e = { ...fresh, ...from.edit }
    // Files from before text overlays have none; hand-written ones may leave style out.
    e.overlays = Array.isArray(e.overlays) ? e.overlays.map(normalizeOverlay) : []
    return { ...e, trim: { start: Math.max(0, e.trim.start), end: Math.min(duration, e.trim.end) } }
  }
  const [edit, setEditState] = useState<EditState>(() => loadEdit(saved))
  const [comments, setComments] = useState<ReviewComment[]>(saved?.comments ?? [])
  const setEdit = (f: (e: EditState) => EditState) => setEditState(f)

  // Undo. Each pause between changes starts a new step, so a whole drag undoes in one go.
  type Snap = { edit: EditState; zoom: ZoomSettings; look: LookSettings; cover: Cover }
  const undoStack = useRef<Snap[]>([])
  const [canUndo, setCanUndo] = useState(false)
  const lastSnap = useRef<Snap>({ edit, zoom, look, cover })
  const lastChangeAt = useRef(0)
  const restoring = useRef(false)
  useEffect(() => {
    const prev = lastSnap.current
    if (prev.edit === edit && prev.zoom === zoom && prev.look === look && prev.cover === cover) return
    lastSnap.current = { edit, zoom, look, cover }
    if (restoring.current) {
      restoring.current = false
      return
    }
    const now = Date.now()
    if (now - lastChangeAt.current > 700) {
      undoStack.current = [...undoStack.current.slice(-49), prev]
      setCanUndo(true)
    }
    lastChangeAt.current = now
  }, [edit, zoom, look, cover])
  const undo = () => {
    const snap = undoStack.current.pop()
    if (!snap) return
    restoring.current = true
    lastChangeAt.current = 0
    setEditState(snap.edit)
    setZoom(snap.zoom)
    setLook(snap.look)
    setCover(snap.cover)
    setSelected(null)
    setCanUndo(undoStack.current.length > 0)
  }
  const undoRef = useRef(undo)
  undoRef.current = undo

  // Pinned comments: pause, click a spot in the video, type a note.
  const [commenting, setCommenting] = useState(false)
  const [draft, setDraft] = useState<{ t: number; x: number; y: number; text: string } | null>(null)
  const [activeComment, setActiveComment] = useState<string | null>(null)
  const openComments = comments.filter((c) => !c.resolved)
  const startCommenting = () => {
    videoRef.current?.pause()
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
    const { trim } = live.current.edit
    const now = videoRef.current?.currentTime ?? time
    setDraft({ t: Math.min(trim.end, Math.max(trim.start, now)), x, y, text: '' })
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
  const patchComment = (id: string, patch: Partial<ReviewComment>) =>
    setComments((cs) => cs.map((c) => (c.id === id ? { ...c, ...patch } : c)))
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
  const startCommentingRef = useRef(startCommenting)
  startCommentingRef.current = startCommenting
  const sendToAgent = () => {
    setStatus('changes_requested')
    window.setTimeout(() => void saveNowRef.current(), 0)
  }

  const [confirmRegen, setConfirmRegen] = useState(false)
  const regenerate = (fromTest = useTest) => {
    setEditState((e) => ({ ...e, zooms: zoomsFromClicks(fromTest ? testClicks : realClicks) }))
    setSelected(null)
  }

  // Auto-save: every change is written to projects/<recording>.json shortly after.
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const lastSaved = useRef<string | null>(null)
  const pending = useRef<string | null>(null)
  const saveTimer = useRef<number | undefined>(undefined)
  const url = `/api/projects/${encodeURIComponent(name)}`

  // The revision this editor's state is based on. Saves send it, so a save never
  // silently overwrites changes the review agent made in the meantime.
  const knownRev = useRef<number>(saved?.revision ?? 0)
  const [conflict, setConflict] = useState<ProjectFile | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const bodyOf = (s: { status: ReviewStatus; edit: EditState; zoom: ZoomSettings; look: LookSettings; cover: Cover; useTest: boolean; comments: ReviewComment[] }) =>
    JSON.stringify({ version: 2, status: s.status, edit: s.edit, zoom: s.zoom, look: s.look, cover: s.cover, useTest: s.useTest, comments: s.comments } satisfies ProjectFile)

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
        const disk = migrateProject(await res.json().catch(() => null))
        if (disk) setConflict(disk)
      }
      return res
    } finally {
      inFlight.current--
    }
  }

  // Loads a spec someone else saved (usually the review agent) into the editor.
  const applyExternal = (f: ProjectFile) => {
    const next = {
      status: f.status,
      edit: loadEdit(f),
      zoom: { ...DEFAULT_ZOOM, ...f.zoom },
      look: { ...DEFAULT_LOOK, ...f.look },
      cover: { ...defaultCover(), ...f.cover },
      useTest: f.useTest ?? useTest,
      comments: f.comments ?? [],
    }
    window.clearTimeout(saveTimer.current)
    lastSaved.current = bodyOf(next)
    pending.current = null
    knownRev.current = f.revision ?? knownRev.current
    setStatus(next.status)
    setEditState(next.edit)
    setZoom(next.zoom)
    setLook(next.look)
    setCover(next.cover)
    setUseTest(next.useTest)
    setComments(next.comments)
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
      const f = migrateProject(raw)
      if (stop || inFlight.current > 0 || !f || typeof f.revision !== 'number' || f.revision <= knownRev.current) return
      if (pending.current === null) {
        applyExternalRef.current(f)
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

  // Writes unsaved edits to disk. A recording that was never saved gets its file written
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
    const body = bodyOf({ status, edit, zoom, look, cover, useTest, comments })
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
    // While there's a conflict, nothing saves until you choose which version to keep.
    if (!conflict) saveTimer.current = window.setTimeout(() => void saveNowRef.current(), 4000)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, zoom, look, cover, useTest, status, comments, conflict])

  // Don't lose the last change if the page is closed or you switch recordings.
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

  // Text overlays: the one being typed into on the video, if any.
  const [editingText, setEditingText] = useState<string | null>(null)
  const textEls = useRef(new Map<string, HTMLElement>())
  const textRef = (id: string) => (el: HTMLElement | null) => {
    if (el) textEls.current.set(id, el)
    else textEls.current.delete(id)
  }

  const live = useRef({ clicks, edit, zoom, selected, playing, editingText })
  live.current = { clicks, edit, zoom, selected, playing, editingText }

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
  const plan = useMemo(() => audioPlan(edit, clicks.map((c) => c.t), hasSound), [edit, clicks, hasSound])

  // The video's own sound plays straight from the video element in the preview.
  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = !hasSound || !edit.videoSound.on
    v.volume = Math.max(0, Math.min(1, edit.videoSound.volume))
  }, [hasSound, edit.videoSound])
  useEffect(() => {
    const eng = engine.current!
    const v = videoRef.current
    if (exportMode || !v) return
    if (!playing) {
      eng.stop()
      return
    }
    const start = () => void eng.start(plan, outputTime(live.current.edit, v.currentTime))
    start()
    // Jumps over cuts keep the music going; a jump anywhere else starts it from there.
    const onSeeked = () => {
      const want = eng.position()
      if (want === null || Math.abs(want - outputTime(live.current.edit, v.currentTime)) > 0.25) start()
    }
    v.addEventListener('seeked', onSeeked)
    return () => {
      v.removeEventListener('seeked', onSeeked)
      eng.stop()
    }
  }, [playing, plan, exportMode])

  // Draws the camera and the cursor layer for recording time t.
  const paint = (t: number) => {
    const canvas = canvasRef.current
    const stage = zoomRef.current
    if (!canvas || !stage) return
    const { clicks, edit, zoom, selected, playing, editingText } = live.current
    stage.style.transform = cameraTransform(cameraAt(edit.zooms, t, zoom, edit.trim.end))

    // Text overlays show between their start and end and fade at the edges. The one you
    // are working on shows fully while paused, so you can see what you're changing.
    for (const o of edit.overlays) {
      const el = textEls.current.get(o.id)
      if (!el) continue
      let a = overlayOpacity(edit, o, t)
      if (o.id === editingText || (!playing && selected?.kind === 'text' && selected.id === o.id && t >= o.start && t < o.end)) a = 1
      el.style.opacity = String(a)
      el.style.visibility = a > 0.001 ? 'visible' : 'hidden'
    }

    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    for (const c of clicks) {
      const age = t - c.t
      if (age >= 0 && age < RIPPLE_SECONDS) {
        const k = age / RIPPLE_SECONDS
        ctx.beginPath()
        ctx.arc(c.x * canvas.width, c.y * canvas.height, 20 + k * 60, 0, Math.PI * 2)
        ctx.strokeStyle = `rgba(255,255,255,${0.9 * (1 - k)})`
        ctx.lineWidth = 6
        ctx.stroke()
      }
    }
    const p = cursorAt(pointer, t)
    if (p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1) {
      ctx.save()
      ctx.translate(p.x * canvas.width, p.y * canvas.height)
      ctx.scale(canvas.width / 1600, canvas.width / 1600)
      ctx.shadowColor = 'rgba(0,0,0,0.4)'
      ctx.shadowBlur = 8
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.lineTo(0, 30)
      ctx.lineTo(7, 24)
      ctx.lineTo(13, 37)
      ctx.lineTo(19, 34)
      ctx.lineTo(13, 22)
      ctx.lineTo(22, 22)
      ctx.closePath()
      ctx.fillStyle = '#111'
      ctx.fill()
      ctx.lineWidth = 2.5
      ctx.strokeStyle = '#fff'
      ctx.stroke()
      ctx.restore()
    }
  }
  const paintRef = useRef(paint)
  paintRef.current = paint

  useEffect(() => {
    if (exportMode) return
    let raf = 0
    const draw = () => {
      const video = videoRef.current
      const canvas = canvasRef.current
      const stage = zoomRef.current
      if (video && canvas && stage) {
        const { edit } = live.current
        const t = video.currentTime
        setTime(t)

        if (!video.paused) {
          // Seeks land on frame boundaries, so every range check needs a little slack:
          // without it a seek to trim.start can land a hair before it and re-seek forever.
          if (t >= edit.trim.end - 0.03) {
            video.pause()
          } else if (t < edit.trim.start - EDGE) {
            video.currentTime = edit.trim.start
          } else {
            const cut = inSection(edit.cuts, t)
            if (cut && cut.end - t > EDGE) {
              if (cut.end >= edit.trim.end) video.pause()
              else video.currentTime = cut.end
            }
            const rate = rateAt(edit, t)
            if (video.playbackRate !== rate) video.playbackRate = rate
          }
        }

        paintRef.current(t)
      }
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointer, exportMode])

  useEffect(() => {
    if (!exportMode) return
    const video = videoRef.current!
    const ready = new Promise<void>((resolve) => {
      const done = () => video.readyState >= 2 && resolve()
      video.addEventListener('loadeddata', done)
      video.addEventListener('canplay', done)
      done()
    })
    window.__studio = {
      ready,
      aspect: layout.aspect,
      frameTimes: (fps) => frameTimes(live.current.edit, fps),
      audioPlan: () => audioPlan(live.current.edit, live.current.clicks.map((c) => c.t), hasSound),
      renderAt: async (t) => {
        if (Math.abs(video.currentTime - t) > 1e-4) {
          await new Promise<void>((resolve) => {
            video.addEventListener('seeked', () => resolve(), { once: true })
            video.currentTime = t
          })
        }
        paintRef.current(t)
        await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      },
    }
    return () => {
      delete window.__studio
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exportMode])

  // The playhead stays inside the trim: footage trimmed or deleted off either end is gone.
  // `free` is for dragging the trim handles themselves.
  const seek = (t: number, free = false) => {
    const v = videoRef.current
    if (!v) return
    const { trim } = live.current.edit
    v.currentTime = free ? Math.min(Math.max(t, 0), duration) : Math.min(Math.max(t, trim.start), trim.end)
    setTime(v.currentTime)
  }

  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      const { trim, cuts } = live.current.edit
      let t = v.currentTime
      if (t >= trim.end - 0.05 || t < trim.start - EDGE) t = trim.start
      const cut = inSection(cuts, t)
      if (cut && cut.end - t > EDGE) t = cut.end >= trim.end ? trim.start : cut.end
      v.currentTime = t
      v.play().catch(() => setPlaying(false))
    } else {
      v.pause()
    }
  }

  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    // A button you tabbed to still presses with Space. One you clicked with the mouse keeps
    // focus too, but there Space should play, not press "+ Zoom" again.
    let clicked: Element | null = null
    const onPointer = (e: PointerEvent) => {
      clicked = (e.target as Element).closest?.('button') ?? null
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') clicked = null
      if (e.code !== 'Space') return
      const el = e.target as HTMLElement
      const tag = el.tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return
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

  useEffect(() => {
    window.__studioSave = () => saveNowRef.current()
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
        e.preventDefault()
        void saveNowRef.current()
      }
      const tag = (e.target as HTMLElement).tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
      if (!typing && !(e.target as HTMLElement).isContentEditable && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 't') {
        e.preventDefault()
        addTextRef.current()
        return
      }
      if (!typing && !e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'c') {
        e.preventDefault()
        startCommentingRef.current()
        return
      }
      if (e.key === 'Escape' && !typing) {
        setCommenting(false)
        setDraft(null)
      }
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault()
        undoRef.current()
      }
    }
    window.addEventListener('keydown', onKey)
    return () => {
      delete window.__studioSave
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  const addZoom = () => {
    const p = cursorAt(pointer, time)
    const inside = p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
    const z = { id: newId(), t: time, x: inside ? p.x : 0.5, y: inside ? p.y : 0.5 }
    setEdit((e) => ({ ...e, zooms: [...e.zooms, z] }))
    setSelected({ kind: 'zoom', id: z.id })
  }

  const cutAtPlayhead = () => setEdit((e) => addSplit(e, videoRef.current?.currentTime ?? time, duration))

  const addSpeed = () => {
    const { trim, speeds } = edit
    let start = Math.min(Math.max(time, trim.start), trim.end - 0.5)
    // Speed sections never stack: on one already, open it instead of adding a second on top.
    const under = speeds.find((s) => start >= s.start - 0.01 && start < s.end)
    if (under) {
      setSelected({ kind: 'speed', id: under.id })
      return
    }
    const next = Math.min(...speeds.filter((s) => s.start > start).map((s) => s.start), Infinity)
    const end = Math.min(start + 2, trim.end, next)
    if (end - start < 0.3) {
      const nextSpeed = speeds.find((s) => s.start === next)
      if (nextSpeed) setSelected({ kind: 'speed', id: nextSpeed.id })
      return
    }
    const prevEnd = Math.max(...speeds.filter((s) => s.end <= start + 0.01).map((s) => s.end), trim.start)
    start = Math.max(prevEnd, Math.min(start, end - 0.5))
    const sp: SpeedSection = { id: newId(), start, end, rate: 2 }
    setEdit((e) => ({ ...e, speeds: [...e.speeds, sp] }))
    setSelected({ kind: 'speed', id: sp.id })
  }

  const addSound = () => {
    const { trim } = edit
    let t = Math.min(Math.max(videoRef.current?.currentTime ?? time, trim.start), trim.end - 0.05)
    const cut = inSection(edit.cuts, t)
    if (cut) t = Math.min(cut.end, trim.end - 0.05)
    const cue: SoundCue = { id: newId(), t, sound: 'builtin/pop', volume: 0.8 }
    setEdit((e) => ({ ...e, sounds: [...e.sounds, cue] }))
    setSelected({ kind: 'sound', id: cue.id })
    engine.current!.preview(cue.sound, cue.volume)
  }

  // + Text: a 2-second label in the middle of the frame at the playhead, ready to type into.
  const addText = () => {
    const v = videoRef.current
    v?.pause()
    const { trim, cuts } = live.current.edit
    let start = Math.min(Math.max(v?.currentTime ?? time, trim.start), Math.max(trim.start, trim.end - 0.5))
    const cut = inSection(cuts, start)
    if (cut) start = Math.min(cut.end, Math.max(trim.start, trim.end - 0.5))
    const end = Math.min(start + 2, trim.end)
    const o: TextOverlay = normalizeOverlay({ id: newId(), start, end, text: 'Your text', x: 0.5, y: 0.5 })
    setEdit((e) => ({ ...e, overlays: [...e.overlays, o] }))
    setMode('edit') // T works from the Style tab too; the Text lane is in Edit
    setSelected({ kind: 'text', id: o.id })
    setEditingText(o.id)
    if (v && Math.abs(v.currentTime - start) > 1e-3) seek(start)
  }
  const addTextRef = useRef(addText)
  addTextRef.current = addText
  const patchText = (id: string, patch: Partial<TextOverlay>) =>
    setEdit((e) => ({ ...e, overlays: e.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o)) }))

  const setL = <K extends keyof LookSettings>(key: K, value: LookSettings[K]) =>
    setLook((l) => ({ ...l, [key]: value }))

  const setC = <K extends keyof Cover>(key: K, value: Cover[K]) => setCover((c) => ({ ...c, [key]: value }))

  // Each style section can go back to its defaults on its own.
  const SHAPE_KEYS = ['ratio'] as const
  const BACKGROUND_KEYS = ['kind', 'colorA', 'colorB', 'angle', 'solid', 'image', 'blur', 'padding', 'radius', 'shadow'] as const
  const lookIsDefault = (keys: readonly (keyof LookSettings)[]) => keys.every((k) => look[k] === DEFAULT_LOOK[k])
  const resetLook = (keys: readonly (keyof LookSettings)[]) =>
    setLook((l) => {
      const next = { ...l }
      for (const k of keys) (next as Record<string, unknown>)[k] = DEFAULT_LOOK[k]
      return next
    })
  const coverIsDefault = JSON.stringify(cover) === JSON.stringify(defaultCover())
  const zoomIsDefault = JSON.stringify(zoom) === JSON.stringify(DEFAULT_ZOOM)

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

  const set = <K extends keyof ZoomSettings>(key: K, value: ZoomSettings[K]) =>
    setZoom((z) => ({ ...z, [key]: value }))

  // MP4 export runs on the dev server; this just starts it and follows progress.
  const [exp, setExp] = useState<ExportState>({ state: 'idle' })
  const [exportWidth, setExportWidth] = useState(1920)
  // Asks the server once on open (an export may already be running), then follows a running
  // one. Only polling while running keeps a message set here, like a failed save, on screen.
  const [expChecked, setExpChecked] = useState(false)
  useEffect(() => {
    if (exportMode || (expChecked && exp.state !== 'running')) return
    let stop = false
    const tick = async () => {
      try {
        const r = (await fetch('/api/export').then((x) => x.json())) as ExportState
        if (!stop) setExp(r)
      } catch {
        /* server restarting */
      } finally {
        if (!stop) setExpChecked(true)
      }
    }
    void tick()
    if (exp.state !== 'running') {
      return () => {
        stop = true
      }
    }
    const id = window.setInterval(tick, 600)
    return () => {
      stop = true
      window.clearInterval(id)
    }
  }, [exp.state, exportMode, expChecked])

  const startExport = async () => {
    // The server renders what's on disk, so every edit has to be saved first. If the save
    // is refused (the video changed outside the editor) the conflict banner asks which to keep.
    if (!(await saveNow())) {
      setExp({ state: 'error', name, error: "Your edits aren't saved yet, so the export didn't start. Save, then export." })
      return
    }
    // The size menu is the longest side, so portrait shapes come out e.g. 1080×1920.
    const outWidth = layout.aspect >= 1 ? exportWidth : Math.round((exportWidth * layout.aspect) / 2) * 2
    try {
      const res = await fetch(`/api/export?name=${encodeURIComponent(name)}&width=${outWidth}&fps=30`, { method: 'POST' })
      if (res.ok) setExp({ state: 'running', name, done: 0, total: 0 })
      else setExp({ state: 'error', name, error: ((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not start the export.' })
    } catch {
      setExp({ state: 'error', name, error: 'Could not reach the editor server to start the export.' })
    }
  }

  const layout = frameLayout(look, width, height)

  const stageEl = (
    <div
      className="stage"
      style={{
        aspectRatio: layout.aspect,
        ...backgroundCss(look),
        // Tall frames (a 9:16 shape, or a portrait video imported from a phone) would run
        // off the screen, so cap them by height.
        width: `min(100%, ${70 * layout.aspect}vh)`,
        alignSelf: 'center',
        ...(exportMode ? { width: '100vw', borderRadius: 0, boxShadow: 'none' } : {}),
      }}
    >
      {imageLayer(look) && <div className="bg-image" style={imageLayer(look)!} />}
      <div className="screen" style={layout.screen}>
        <div className="zoom" ref={zoomRef}>
          <video
            ref={videoRef}
            src={`/recordings/${name}/${data.video.file}`}
            onPlay={() => setPlaying(true)}
            onPause={() => {
              setPlaying(false)
              if (videoRef.current) videoRef.current.playbackRate = 1
            }}
            onClick={toggle}
            onLoadedMetadata={(e) => {
              // Open on the first kept frame, not on footage the trim has cut off.
              const { trim } = live.current.edit
              const v = e.currentTarget
              if (!exportMode && (v.currentTime < trim.start - EDGE || v.currentTime > trim.end)) {
                v.currentTime = trim.start
                setTime(trim.start)
              }
            }}
            preload="auto"
            playsInline
          />
          {cover.enabled && <BrowserHeader cover={cover} />}
          <canvas ref={canvasRef} width={1600} height={Math.round((1600 * height) / width)} />
          {!exportMode && (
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
                    {comments.indexOf(c) + 1}
                  </button>
                ))}
              {draft && (
                <div
                  className="pin draft"
                  ref={pinRef('draft')}
                  style={{ left: `${draft.x * 100}%`, top: `${draft.y * 100}%` }}
                  title="Drag to move"
                  onPointerDown={dragPin((x, y) => setDraft((d) => (d ? { ...d, x, y } : d)))}
                >
                  +
                </div>
              )}
              {draft && (
                <FloatingCard anchor={() => pinEls.current.get('draft')} deps={[draft.x, draft.y]}>
                  <div className="pin-form">
                    <textarea
                      autoFocus
                      rows={3}
                      placeholder="What should change here?"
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
                      <button className="reset-btn" onClick={() => { setDraft(null); setCommenting(false) }}>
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
                        <div className="pin-note">
                          {c.text}
                          {c.reply && <em>Agent: {c.reply}</em>}
                        </div>
                      </FloatingCard>
                    )
                  )
                })()}
            </div>
          )}
        </div>
        <TextLayer
          overlays={edit.overlays}
          selectedId={selected?.kind === 'text' ? selected.id : null}
          editingId={exportMode ? null : editingText}
          interactive={!exportMode && !commenting}
          register={textRef}
          onSelect={(id) => setSelected({ kind: 'text', id })}
          onMove={(id, x, y) => patchText(id, { x, y })}
          onEdit={setEditingText}
          onText={(id, text) => patchText(id, { text })}
        />
      </div>
    </div>
  )

  if (exportMode) return stageEl

  return (
    <div className="preview">
      <div className="mode-bar">
        {title}
        <div className="top-actions">
          <div className="export-bar">
            {exp.state === 'running' ? (
              <>
                <span className="muted small">
                  {exp.phase === 'audio'
                    ? 'Adding audio…'
                    : `${exp.name === name ? 'Exporting' : `Exporting ${exp.name}`} ${exp.total ? Math.round(((exp.done ?? 0) / exp.total) * 100) : 0}%`}
                </span>
                <span className="progress">
                  <span style={{ width: `${exp.total ? ((exp.done ?? 0) / exp.total) * 100 : 0}%` }} />
                </span>
                <button className="btn" onClick={() => fetch('/api/export', { method: 'DELETE' })}>Cancel</button>
              </>
            ) : (
              <>
                {exp.state === 'done' && exp.file && (
                  <>
                    <button className="btn" onClick={() => fetch(`/api/export/reveal?file=${encodeURIComponent(exp.file!)}`, { method: 'POST' })}>
                      Show in Finder
                    </button>
                    <a className="btn" href={`/outputs/${encodeURIComponent(exp.file)}`} target="_blank" rel="noreferrer">
                      Open
                    </a>
                    {exp.credits && exp.credits.length > 0 && (
                      <span className="muted small" title={exp.credits.join('\n')}>
                        Credits saved next to it
                      </span>
                    )}
                  </>
                )}
                {exp.state === 'error' && <span className="small bad">{exp.error}</span>}
                {exp.state === 'cancelled' && <span className="muted small">Export cancelled</span>}
                <select className="btn" value={exportWidth} onChange={(e) => setExportWidth(Number(e.target.value))} aria-label="Export size (longest side)" title="Longest side">
                  <option value={1920}>Standard · 1920 px</option>
                  <option value={2560}>Large · 2560 px</option>
                  <option value={3840}>4K · 3840 px</option>
                </select>
                <button className="btn primary" onClick={() => void startExport()}>
                  Export MP4
                </button>
              </>
            )}
          </div>

        </div>
      </div>
      {conflict && (
        <div className="notice warn">
          <span>
            This video was changed outside the editor (revision {conflict.revision}) while you had unsaved changes here. Which version do you want?
          </span>
          <button className="reset-btn" onClick={() => applyExternal(conflict)}>
            Load the new version
          </button>
          <button
            className="reset-btn"
            onClick={async () => {
              const body = bodyOf({ status, edit, zoom, look, cover, useTest, comments })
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
      {stageEl}

      <div className="controls">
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
        <div className="tabs">
          <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>
            Edit
          </button>
          <button className={mode === 'style' ? 'on' : ''} onClick={() => setMode('style')}>
            Style
          </button>
        </div>

        {mode === 'edit' && (
          <div className="tl-toolbar">
            <button onClick={addZoom}>+ Zoom</button>
            <button onClick={addSpeed}>+ Speed</button>
            <button onClick={addSound} title="Put a sound effect at the playhead">+ Sound</button>
            <button onClick={addText} title="Put text on the video at the playhead (T)">
              + Text <kbd>T</kbd>
            </button>
            <button onClick={cutAtPlayhead} title="Cut the video at the playhead (⌘B)">
              Cut <kbd>⌘B</kbd>
            </button>
            <button
              className={commenting ? 'on' : ''}
              onClick={() => (commenting ? (setCommenting(false), setDraft(null)) : startCommenting())}
              title="Pause and click a spot in the video to leave a comment (C)"
            >
              {commenting ? 'Click the video…' : 'Comment'} <kbd>C</kbd>
            </button>
          </div>
        )}
        <div className="controls-right">
          <Versions
            name={name}
            status={status}
            onStatus={setStatus}
            beforeSnapshot={saveNow}
            onRestore={async (n) => {
              // Writes the snapshot back as the current edit and loads it in place (a page
              // reload would jump back to the first recording in the sidebar).
              const snap = await fetch(`/api/projects/${encodeURIComponent(name)}/versions/${n}`)
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
              // The review status stays as it is now: restoring "Before agent changes" would
              // otherwise bring back Changes requested and send the watcher straight back in.
              const res = snap?.spec ? await write(JSON.stringify({ ...snap.spec, status }), false, true).catch(() => null) : null
              const disk = res?.ok ? migrateProject(await fetch(url).then((r) => (r.ok ? r.json() : null)).catch(() => null)) : null
              if (!disk) {
                setNotice(`Couldn't restore v${n}. Try again.`)
                return false
              }
              applyExternal(disk)
              setNotice(`Restored v${n}. Undo steps back to what you had.`)
              return true
            }}
          />
          <button className="btn" disabled={!canUndo} onClick={undo} title="Undo the last change (⌘Z)">
            Undo
          </button>
          <button
            className={`btn primary${saveState === 'error' ? ' save-error' : ''}`}
            disabled={saveState === 'saved' || saveState === 'saving'}
            onClick={() => void saveNow()}
            title={saveState === 'error' ? "Couldn't save. Click to retry (⌘S)" : 'Save (⌘S)'}
          >
            Save
          </button>
        </div>
      </div>

      {mode === 'edit' && (
        <>
          <Timeline
            src={`/recordings/${name}/${data.video.file}`}
            duration={duration}
            time={time}
            getTime={() => videoRef.current?.currentTime ?? time}
            edit={edit}
            setEdit={setEdit}
            defaults={zoom}
            clicks={clicks.map((c) => c.t)}
            selected={selected}
            setSelected={setSelected}
            onSeek={seek}
            candidates={candidates}
            onRestoreZoom={(z) => {
              setEdit((e) => ({ ...e, zooms: [...e.zooms, z] }))
              setSelected({ kind: 'zoom', id: z.id })
            }}
            playing={playing}
            markers={openComments.map((c) => c.t)}
            library={library}
            onListen={(sound, volume) => engine.current!.preview(sound, volume)}
          />

          <section className="panel comments">
            <div className="panel-head">
              <h3>
                Comments
                {openComments.length > 0 && <span className="count">{openComments.length} open</span>}
              </h3>
              <div className="row-actions">
                <button onClick={startCommenting}>+ Comment</button>
                {openComments.length > 0 && status !== 'changes_requested' && (
                  <button className="primary" onClick={sendToAgent} title="Sets the status to Changes requested so the review agent applies your open comments">
                    Send {openComments.length} to the agent
                  </button>
                )}
              </div>
            </div>
            {status === 'changes_requested' && openComments.length > 0 && (
              <p className="muted small waiting">
                Waiting for the review agent. If it isn't running, start it with <code>node scripts/watch-reviews.mjs</code>, or run <code>/apply-comments</code> in Claude Code.
              </p>
            )}
            {comments.length === 0 ? (
              <p className="muted small">Pause the video, press Comment, and click the spot you want changed. The review agent can then make the change for you.</p>
            ) : (
              <ol className="comment-list">
                {comments.map((c, i) => (
                  <li key={c.id} className={`${c.resolved ? 'done' : ''} ${c.id === activeComment ? 'on' : ''}`}>
                    <span className="comment-n">{i + 1}</span>
                    <button
                      className="comment-time"
                      onClick={() => {
                        seek(c.t, true)
                        setActiveComment(c.id)
                      }}
                    >
                      {fmt(c.t)}
                    </button>
                    <div className="comment-body">
                      <p>{c.text}</p>
                      {c.reply && <p className="comment-reply">Agent: {c.reply}</p>}
                    </div>
                    <div className="comment-actions">
                      <button className="reset-btn" onClick={() => patchComment(c.id, c.resolved ? { resolved: false } : { resolved: true, resolvedAt: new Date().toISOString() })}>
                        {c.resolved ? 'Reopen' : 'Resolve'}
                      </button>
                      <button className="reset-btn" aria-label="Delete comment" onClick={() => setComments((cs) => cs.filter((x) => x.id !== c.id))}>
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ol>
            )}
            <details className="ideas">
              <summary>What can I ask for?</summary>
              <div className="ideas-grid">
                {COMMENT_IDEAS.map((g) => (
                  <div key={g.title}>
                    <h4>{g.title}</h4>
                    <ul>
                      {g.examples.map((e) => (
                        <li key={e}>{e}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              <p className="muted small">The agent works from where you pinned the comment, so say what you want and it picks the timing. It tells you when something is outside what the editor can do.</p>
            </details>
          </section>

          <AudioPanel
            edit={edit}
            setEdit={setEdit}
            library={library}
            refreshLibrary={refreshLibrary}
            engine={engine.current!}
            hasClicks={clicks.length > 0}
            hasSound={hasSound}
            onSelectMusic={() => setSelected({ kind: 'music', id: 'music' })}
          />

      <details className="panel fold">
        <summary>
          <h3>Auto zoom settings</h3>
          <span className="muted small">How new zooms look, and zooms at every click</span>
        </summary>
        <div className="fold-body">
          <div className="row-actions">
            <Toggle on={zoom.enabled} onChange={(on) => set('enabled', on)} label={zoom.enabled ? 'Zooms on' : 'Zooms off'} />
            {clicks.length === 0 ? null : confirmRegen ? (
              <span className="row-actions confirm-inline" onKeyDown={(e) => e.key === 'Escape' && setConfirmRegen(false)}>
                <span className="muted small">Replace every zoom with one at each click?</span>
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
                Put a zoom on every click
              </button>
            )}
            <button className="reset-btn" disabled={zoomIsDefault} onClick={() => setZoom({ ...DEFAULT_ZOOM })}>
              Reset
            </button>
          </div>
          <div className="fields" data-disabled={!zoom.enabled}>
            <Slider label="Zoom level" value={zoom.level} min={1.2} max={3} step={0.1} unit="×" onChange={(v) => set('level', v)} />
            <Slider label="Zoom in" value={zoom.easeIn} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeIn', v)} />
            <Slider label="Hold after click" value={zoom.hold} min={0} max={3} step={0.1} unit="s" onChange={(v) => set('hold', v)} />
            <Slider label="Zoom out" value={zoom.easeOut} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeOut', v)} />
            <label className="field">
              <span>Easing</span>
              <select className="select" value={zoom.easing} onChange={(e) => set('easing', e.target.value as EasingName)}>
                <option value="smooth">Smooth</option>
                <option value="snappy">Snappy</option>
                <option value="linear">Linear</option>
              </select>
            </label>
          </div>
          <p className="muted small">These apply to every zoom you haven't changed by hand.</p>
          {realClicks.length === 0 && testClicks.length > 0 && (
            <label className="check inline">
              <input
                type="checkbox"
                checked={useTest}
                onChange={(e) => {
                  setUseTest(e.target.checked)
                  regenerate(e.target.checked)
                }}
              />
              This recording has no clicks logged. Use 4 sample clicks so you can try zooms.
            </label>
          )}
        </div>
      </details>
        </>
      )}

      {mode === 'style' && (
        <>
      <input
        className="scrub"
        type="range"
        min={edit.trim.start}
        max={edit.trim.end}
        step={0.01}
        value={Math.min(Math.max(time, edit.trim.start), edit.trim.end)}
        onChange={(e) => seek(Number(e.target.value))}
        aria-label="Move through the video"
        style={{ ['--pos' as string]: `${((time - edit.trim.start) / Math.max(edit.trim.end - edit.trim.start, 0.01)) * 100}%` }}
      />
      <section className="panel">
        <div className="panel-head">
          <h3>Shape</h3>
          <div className="row-actions">
            <span className="muted small">{RATIOS.find((r) => r.id === look.ratio)?.note}</span>
            <button className="reset-btn" disabled={lookIsDefault(SHAPE_KEYS)} onClick={() => resetLook(SHAPE_KEYS)}>
              Reset
            </button>
          </div>
        </div>
        <div className="tabs ratios">
          {RATIOS.map((r) => (
            <button key={r.id} className={look.ratio === r.id ? 'on' : ''} onClick={() => setL('ratio', r.id)}>
              <span className={`ratio-icon r-${r.id.replace(':', 'x')}`} aria-hidden />
              {r.label}
            </button>
          ))}
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Background and frame</h3>
          <button className="reset-btn" disabled={lookIsDefault(BACKGROUND_KEYS)} onClick={() => resetLook(BACKGROUND_KEYS)}>
            Reset
          </button>
        </div>
        <div className="tabs">
          {(['gradient', 'solid', 'image'] as BackgroundKind[]).map((k) => (
            <button key={k} className={look.kind === k ? 'on' : ''} onClick={() => setL('kind', k)}>
              {k[0].toUpperCase() + k.slice(1)}
            </button>
          ))}
        </div>
        {look.kind === 'gradient' && (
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
            <label className="color">
              <input type="color" value={look.colorA} onChange={(e) => setL('colorA', e.target.value)} />
              From
            </label>
            <label className="color">
              <input type="color" value={look.colorB} onChange={(e) => setL('colorB', e.target.value)} />
              To
            </label>
            <div className="angle">
              <Slider label="Angle" value={look.angle} min={0} max={360} step={5} unit="°" onChange={(v) => setL('angle', v)} />
            </div>
          </div>
        )}
        {look.kind === 'solid' && (
          <div className="bg-row">
            <label className="color">
              <input type="color" value={look.solid} onChange={(e) => setL('solid', e.target.value)} />
              Color
            </label>
          </div>
        )}
        {look.kind === 'image' && (
          <div className="bg-row">
            <label className="file">
              <input
                type="file"
                accept="image/*"
                onChange={(e) => {
                  pickImage(e.target.files?.[0])
                  e.target.value = '' // so picking the same file again still counts
                }}
              />
            </label>
            <span className="muted small bg-note">
              {look.image ? 'Using your image. Choose another to replace it.' : 'Choose an image to use as the background.'}
            </span>
          </div>
        )}
        <div className="fields">
          {look.kind === 'image' && look.image && (
            <Slider label="Blur" value={look.blur} min={0} max={5} step={0.1} unit="" onChange={(v) => setL('blur', v)} />
          )}
          <Slider label="Padding" value={look.padding} min={0} max={15} step={0.5} unit="%" onChange={(v) => setL('padding', v)} />
          <Slider label="Rounded corners" value={look.radius} min={0} max={4} step={0.1} unit="" onChange={(v) => setL('radius', v)} />
          <Slider label="Shadow" value={look.shadow} min={0} max={1} step={0.1} unit="" onChange={(v) => setL('shadow', v)} />
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Browser header</h3>
          <div className="row-actions">
            <Toggle on={cover.enabled} onChange={(on) => setC('enabled', on)} label={cover.enabled ? 'On' : 'Off'} />
            <button className="reset-btn" disabled={coverIsDefault} onClick={() => setCover(defaultCover())}>
              Reset
            </button>
          </div>
        </div>
        <div className="fields" data-disabled={!cover.enabled}>
          <Slider label="Height" value={cover.height} min={4} max={30} step={0.5} unit="%" onChange={(v) => setC('height', v)} note="Raise until your real tabs and bookmarks are fully covered." />
          <label className="field">
            <span>Tab title</span>
            <input className="text" type="text" value={cover.label} placeholder="Site name" onChange={(e) => setC('label', e.target.value)} />
          </label>
          <label className="field">
            <span>Address</span>
            <input className="text" type="text" value={cover.url} placeholder="example.com" onChange={(e) => setC('url', e.target.value)} />
          </label>
          <label className="field">
            <span>Style</span>
            <select className="select" value={cover.theme} onChange={(e) => setC('theme', e.target.value as Cover['theme'])}>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </div>
      </section>

        </>
      )}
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
    <div
      ref={ref}
      className="floating-card"
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      {children}
    </div>,
    document.body,
  )
}
