import { useEffect, useMemo, useRef, useState } from 'react'
import { BrowserHeader, type Cover } from './Chrome'
import { emptyEdit, fmt, inSection, outputTime, rateAt, type EditState, type SpeedSection } from './edit'
import {
  DEFAULT_LOOK,
  GRADIENT_PRESETS,
  backgroundCss,
  frameAspect,
  screenStyle,
  type BackgroundKind,
  type LookSettings,
} from './look'
import { Timeline, type Sel } from './Timeline'
import type { EventsFile, ProjectFile, StudioEvent } from './types'
import { Slider } from './ui'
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

type SaveState = 'saved' | 'saving' | 'error'

export function Preview({
  name,
  data,
  saved,
  onReset,
}: {
  name: string
  data: EventsFile
  saved: ProjectFile | null
  onReset: () => void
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

  const [cover, setCover] = useState<Cover>(() => {
    const title = data.source.title ?? ''
    return {
      enabled: /chrome|safari|firefox|arc|edge|brave|browser/i.test(data.source.app ?? ''),
      height: 13,
      theme: 'light',
      label: title,
      url: title ? `${title.toLowerCase().replace(/[^a-z0-9]+/g, '')}.com` : '',
      ...saved?.cover,
    }
  })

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
  const clicks = useTest ? testClicks : realClicks

  // Every click that could carry a zoom. Zooms you delete stay here as dotted
  // placeholders so they can be added back.
  const candidates = useMemo(() => zoomsFromClicks(clicks), [clicks])

  const [edit, setEditState] = useState<EditState>(() => {
    const fresh = emptyEdit(duration, candidates)
    if (!saved) return fresh
    const e = { ...fresh, ...saved.edit }
    return { ...e, trim: { start: Math.max(0, e.trim.start), end: Math.min(duration, e.trim.end) } }
  })
  const setEdit = (f: (e: EditState) => EditState) => setEditState(f)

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

  const write = (body: string, keepalive = false) =>
    fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body, keepalive })

  useEffect(() => {
    const body = JSON.stringify({ version: 1, edit, zoom, look, cover, useTest } satisfies ProjectFile)
    if (lastSaved.current === null) {
      lastSaved.current = body
      return
    }
    if (body === lastSaved.current) return
    pending.current = body
    setSaveState('saving')
    window.clearTimeout(saveTimer.current)
    saveTimer.current = window.setTimeout(() => {
      write(body)
        .then((res) => {
          if (res.ok) {
            lastSaved.current = body
            if (pending.current === body) pending.current = null
          }
          setSaveState(res.ok ? 'saved' : 'error')
        })
        .catch(() => setSaveState('error'))
    }, 500)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edit, zoom, look, cover, useTest])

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

  const live = useRef({ clicks, edit, zoom })
  live.current = { clicks, edit, zoom }

  useEffect(() => {
    let raf = 0
    const draw = () => {
      const video = videoRef.current
      const canvas = canvasRef.current
      const stage = zoomRef.current
      if (video && canvas && stage) {
        const { clicks, edit, zoom } = live.current
        const t = video.currentTime
        setTime(t)

        if (!video.paused) {
          if (t >= edit.trim.end - 0.03) {
            video.pause()
          } else if (t < edit.trim.start) {
            video.currentTime = edit.trim.start
          } else {
            const cut = inSection(edit.cuts, t)
            if (cut) {
              if (cut.end >= edit.trim.end) video.pause()
              else if (Math.abs(video.currentTime - cut.end) > 0.01) video.currentTime = cut.end
            }
            const rate = rateAt(edit, t)
            if (video.playbackRate !== rate) video.playbackRate = rate
          }
        }

        stage.style.transform = cameraTransform(cameraAt(edit.zooms, t, zoom))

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
      raf = requestAnimationFrame(draw)
    }
    raf = requestAnimationFrame(draw)
    return () => cancelAnimationFrame(raf)
  }, [pointer])

  const seek = (t: number) => {
    const v = videoRef.current
    if (!v) return
    v.currentTime = Math.min(Math.max(t, 0), duration)
    setTime(v.currentTime)
  }

  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      const { trim, cuts } = live.current.edit
      let t = v.currentTime
      if (t >= trim.end - 0.05 || t < trim.start) t = trim.start
      const cut = inSection(cuts, t)
      if (cut) t = cut.end >= trim.end ? trim.start : cut.end
      v.currentTime = t
      v.play().catch(() => setPlaying(false))
    } else {
      v.pause()
    }
  }

  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return
      e.preventDefault()
      toggleRef.current()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const addZoom = () => {
    const p = cursorAt(pointer, time)
    const inside = p && p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1
    const z = { id: newId(), t: time, x: inside ? p.x : 0.5, y: inside ? p.y : 0.5 }
    setEdit((e) => ({ ...e, zooms: [...e.zooms, z] }))
    setSelected({ kind: 'zoom', id: z.id })
  }

  const addSpeed = () => {
    const { trim } = edit
    let start = Math.min(Math.max(time, trim.start), trim.end - 0.5)
    const end = Math.min(start + 2, trim.end)
    start = Math.max(trim.start, Math.min(start, end - 0.5))
    const sp: SpeedSection = { id: newId(), start, end, rate: 2 }
    setEdit((e) => ({ ...e, speeds: [...e.speeds, sp] }))
    setSelected({ kind: 'speed', id: sp.id })
  }

  const setL = <K extends keyof LookSettings>(key: K, value: LookSettings[K]) =>
    setLook((l) => ({ ...l, [key]: value }))

  const setC = <K extends keyof Cover>(key: K, value: Cover[K]) => setCover((c) => ({ ...c, [key]: value }))

  const pickImage = (file: File | undefined) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => setLook((l) => ({ ...l, kind: 'image', image: String(reader.result) }))
    reader.readAsDataURL(file)
  }

  const set = <K extends keyof ZoomSettings>(key: K, value: ZoomSettings[K]) =>
    setZoom((z) => ({ ...z, [key]: value }))

  const finalLength = outputTime(edit)
  const finalNow = outputTime(edit, time)

  return (
    <div className="preview">
      <div className="mode-bar">
        <div className="tabs">
          <button className={mode === 'edit' ? 'on' : ''} onClick={() => setMode('edit')}>
            Edit
          </button>
          <button className={mode === 'style' ? 'on' : ''} onClick={() => setMode('style')}>
            Style
          </button>
        </div>
        <span className="muted small">
          {mode === 'edit' ? 'Timeline, zooms, trim and speed' : 'Background, frame, browser header and auto zoom defaults'}
        </span>
        <span className="save-status">
          <span className={`muted small ${saveState === 'error' ? 'bad' : ''}`}>
            {saveState === 'saved' ? 'All changes saved' : saveState === 'saving' ? 'Saving…' : "Couldn't save"}
          </span>
          <button
            className="link-btn"
            onClick={() => {
              if (window.confirm('Reset every edit on this video back to the start?')) onReset()
            }}
          >
            Reset edits
          </button>
        </span>
      </div>
      <div
        className="stage"
        style={{ aspectRatio: frameAspect(width, height, look.padding), ...backgroundCss(look) }}
      >
        <div className="screen" style={screenStyle(look)}>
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
              preload="auto"
              playsInline
            />
            {cover.enabled && <BrowserHeader cover={cover} />}
            <canvas ref={canvasRef} width={1600} height={Math.round((1600 * height) / width)} />
          </div>
        </div>
      </div>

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
        <span className="clock wide">
          Final {fmt(finalNow)} / {fmt(finalLength)}
          <span className="muted"> · recording {fmt(time)}</span>
        </span>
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
            onAddZoom={addZoom}
            onAddSpeed={addSpeed}
          />

        </>
      )}

      {mode === 'style' && (
        <>
      <section className="panel">
        <div className="panel-head">
          <h3>Background and frame</h3>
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
              <input type="file" accept="image/*" onChange={(e) => pickImage(e.target.files?.[0])} />
            </label>
            {!look.image && <span className="muted small">Choose an image to use as the background.</span>}
          </div>
        )}
        <div className="fields">
          <Slider label="Padding" value={look.padding} min={0} max={15} step={0.5} unit="%" onChange={(v) => setL('padding', v)} />
          <Slider label="Rounded corners" value={look.radius} min={0} max={4} step={0.1} unit="" onChange={(v) => setL('radius', v)} />
          <Slider label="Shadow" value={look.shadow} min={0} max={1} step={0.1} unit="" onChange={(v) => setL('shadow', v)} />
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Browser header</h3>
          <label className="check">
            <input type="checkbox" checked={cover.enabled} onChange={(e) => setC('enabled', e.target.checked)} />
            On
          </label>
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
            <select value={cover.theme} onChange={(e) => setC('theme', e.target.value as Cover['theme'])}>
              <option value="light">Light</option>
              <option value="dark">Dark</option>
            </select>
          </label>
        </div>
      </section>

      <section className="panel">
        <div className="panel-head">
          <h3>Auto zoom defaults</h3>
          <div className="row-actions">
            <button onClick={() => regenerate()}>Regenerate from clicks</button>
            <label className="check">
              <input type="checkbox" checked={zoom.enabled} onChange={(e) => set('enabled', e.target.checked)} />
              On
            </label>
          </div>
        </div>
        <div className="fields" data-disabled={!zoom.enabled}>
          <Slider label="Zoom level" value={zoom.level} min={1.2} max={3} step={0.1} unit="×" onChange={(v) => set('level', v)} />
          <Slider label="Zoom in" value={zoom.easeIn} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeIn', v)} />
          <Slider label="Hold after click" value={zoom.hold} min={0} max={3} step={0.1} unit="s" onChange={(v) => set('hold', v)} />
          <Slider label="Zoom out" value={zoom.easeOut} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeOut', v)} />
          <label className="field">
            <span>Easing</span>
            <select value={zoom.easing} onChange={(e) => set('easing', e.target.value as EasingName)}>
              <option value="smooth">Smooth</option>
              <option value="snappy">Snappy</option>
              <option value="linear">Linear</option>
            </select>
          </label>
        </div>
        <p className="muted small">
          These apply to every zoom you haven't edited individually. {realClicks.length} logged click
          {realClicks.length === 1 ? '' : 's'} in this take.
          {testClicks.length > 0 && (
            <label className="check inline">
              <input
                type="checkbox"
                checked={useTest}
                onChange={(e) => {
                  setUseTest(e.target.checked)
                  regenerate(e.target.checked)
                }}
              />
              Use test clicks (4 made-up clicks on the cursor path, for trying the zoom)
            </label>
          )}
        </p>
      </section>
        </>
      )}
    </div>
  )
}
