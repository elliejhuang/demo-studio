import { useEffect, useRef, useState } from 'react'
import type { EventsFile, StudioEvent } from './types'

const RIPPLE_SECONDS = 0.6

type PointerEvent_ = Extract<StudioEvent, { type: 'move' | 'down' | 'up' | 'scroll' }>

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

export function Preview({ name, data }: { name: string; data: EventsFile }) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [time, setTime] = useState(0)
  const [playing, setPlaying] = useState(false)
  const { width, height, duration } = data.video

  useEffect(() => {
    const pointer = data.events.filter(
      (e): e is PointerEvent_ => e.type === 'move' || e.type === 'down' || e.type === 'up',
    )
    const clicks = data.events.filter((e) => e.type === 'down')
    let raf = 0
    const draw = () => {
      const video = videoRef.current
      const canvas = canvasRef.current
      if (video && canvas) {
        const t = video.currentTime
        setTime(t)
        const ctx = canvas.getContext('2d')!
        ctx.clearRect(0, 0, canvas.width, canvas.height)
        for (const c of clicks) {
          const age = t - c.t
          if (age >= 0 && age < RIPPLE_SECONDS && 'x' in c) {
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
          const cx = p.x * canvas.width
          const cy = p.y * canvas.height
          ctx.save()
          ctx.translate(cx, cy)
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
  }, [data])

  const toggle = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) void v.play()
    else v.pause()
  }

  const clickTimes = data.events.filter((e) => e.type === 'down').map((e) => e.t)

  return (
    <div className="preview">
      <div className="stage" style={{ aspectRatio: `${width} / ${height}` }}>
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
      <div className="controls">
        <button onClick={toggle}>{playing ? 'Pause' : 'Play'}</button>
        <div className="scrub">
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
          {clickTimes.map((t, i) => (
            <span key={i} className="tick" style={{ left: `${(t / duration) * 100}%` }} />
          ))}
        </div>
        <span className="clock">
          {time.toFixed(2)} / {duration.toFixed(2)}s
        </span>
      </div>
    </div>
  )
}
