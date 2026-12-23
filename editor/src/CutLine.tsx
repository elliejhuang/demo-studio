// Over the video while choosing how much of its top to hide: the part that goes is shaded, and the line
// at its edge drags (or moves with the arrow keys). The whole recording shows meanwhile, so nothing jumps.
import { useEffect, useRef } from 'react'
import './cutline.css'

export function CutLine({ cut, videoH, onChange, onDone }: { cut: number; videoH: number; onChange: (px: number) => void; onDone: () => void }) {
  const box = useRef<HTMLDivElement>(null)
  const line = useRef<HTMLDivElement>(null)
  useEffect(() => line.current?.focus({ preventScroll: true }), []) // once: the arrow keys work straight away
  const max = Math.floor(videoH * 0.6)
  const set = (px: number) => onChange(Math.max(0, Math.min(max, Math.round(px))))
  const at = `${(cut / videoH) * 100}%`
  return (
    <div className="cut-layer" ref={box} onPointerDown={(e) => e.stopPropagation()}>
      <div className="cut-shade" style={{ height: at }} />
      <div
        className="cut-line"
        style={{ top: at }}
        role="slider"
        tabIndex={0}
        ref={line}
        aria-label="Bottom of the old browser header"
        aria-orientation="vertical"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={cut}
        onPointerDown={(e) => {
          e.stopPropagation()
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          const r = box.current?.getBoundingClientRect()
          if (r && e.currentTarget.hasPointerCapture(e.pointerId)) set(((e.clientY - r.top) / r.height) * videoH)
        }}
        onKeyDown={(e) => {
          const by = { ArrowUp: -1, ArrowDown: 1 }[e.key]
          if (by) set(cut + by * (e.shiftKey ? 10 : 1))
          else if (e.key === 'Enter' || e.key === 'Escape') onDone()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <span>Drag to the bottom of the old header</span>
      </div>
    </div>
  )
}
