import { useEffect, useMemo, useRef, useState } from 'react'
import type { EventsFile, StudioEvent } from './types'
import {
  DEFAULT_ZOOM,
  buildSegments,
  cameraAt,
  cameraTransform,
  type ClickPoint,
  type EasingName,
  type ZoomSettings,
} from './zoom'

const RIPPLE_SECONDS = 0.6

type PointerEvent_ = Extract<StudioEvent, { type: 'move' | 'down' | 'up' }>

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

function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  onChange: (v: number) => void
}) {
  return (
    <label className="field">
      <span>
        {props.label} <em>{props.value.toFixed(1)}{props.unit}</em>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
    </label>
  )
}

export function Preview({ name, data }: { name: string; data: EventsFile }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const zoomRef = useRef<HTMLDivElement>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [zoom, setZoom] = useState<ZoomSettings>(DEFAULT_ZOOM)
  const { width, height, duration } = data.video

  const pointer = useMemo(
    () =>
      data.events.filter(
        (e): e is PointerEvent_ => e.type === 'move' || e.type === 'down' || e.type === 'up',
      ),
    [data],
  )

  const realClicks = useMemo<ClickPoint[]>(
    () =>
      pointer.filter((e) => e.type === 'down').map((e) => ({ t: e.t, x: e.x, y: e.y })),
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

  const [useTest, setUseTest] = useState(realClicks.length === 0)
  const clicks = useTest ? testClicks : realClicks

  const segments = useMemo(() => buildSegments(clicks, zoom), [clicks, zoom])

  const live = useRef({ clicks, segments, zoom })
  live.current = { clicks, segments, zoom }

  useEffect(() => {
    let raf = 0
    const draw = () => {
      const video = videoRef.current
      const canvas = canvasRef.current
      const stage = zoomRef.current
      if (video && canvas && stage) {
        const { clicks, segments, zoom } = live.current
        const t = video.currentTime
        setTime(t)
        const cam = cameraAt(segments, t, zoom)
        stage.style.transform = cameraTransform(cam)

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

  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) void v.play()
    else v.pause()
  }

  const set = <K extends keyof ZoomSettings>(key: K, value: ZoomSettings[K]) =>
    setZoom((z) => ({ ...z, [key]: value }))

  return (
    <div className="preview">
      <div className="stage" style={{ aspectRatio: `${width} / ${height}` }}>
        <div className="zoom" ref={zoomRef}>
          <video
            ref={videoRef}
            src={`/recordings/${name}/${data.video.file}`}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onClick={toggle}
            preload="auto"
            playsInline
          />
          <canvas ref={canvasRef} width={1600} height={Math.round((1600 * height) / width)} />
        </div>
      </div>
      <div className="controls">
        <button onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
        <div className="scrub">
          {zoom.enabled &&
            segments.map((g, i) => (
              <span
                key={i}
                className="seg"
                style={{
                  left: `${(g.start / duration) * 100}%`,
                  width: `${((Math.min(g.end, duration) - g.start) / duration) * 100}%`,
                }}
              />
            ))}
          <input
            type="range"
            min={0}
            max={duration}
            step={0.01}
            value={time}
            onChange={(e) => {
              if (videoRef.current) videoRef.current.currentTime = Number(e.target.value)
            }}
          />
          {clicks.map((c, i) => (
            <span key={i} className="tick" style={{ left: `${(c.t / duration) * 100}%` }} />
          ))}
        </div>
        <span className="clock">
          {time.toFixed(2)} / {duration.toFixed(2)}s
        </span>
      </div>

      <section className="panel">
        <div className="panel-head">
          <h3>Auto zoom</h3>
          <label className="check">
            <input
              type="checkbox"
              checked={zoom.enabled}
              onChange={(e) => set('enabled', e.target.checked)}
            />
            On
          </label>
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
          {realClicks.length} logged click{realClicks.length === 1 ? '' : 's'} in this take.
          {testClicks.length > 0 && (
            <label className="check inline">
              <input type="checkbox" checked={useTest} onChange={(e) => setUseTest(e.target.checked)} />
              Use test clicks (4 made-up clicks on the cursor path, for trying the zoom)
            </label>
          )}
        </p>
      </section>
    </div>
  )
}
