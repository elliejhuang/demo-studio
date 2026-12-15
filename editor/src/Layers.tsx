import { useEffect, useState } from 'react'
import { LAYOUTS } from './sequence.js'
import type { Box, LayerLayout } from './types'

// Layers on the video: the one-click layouts, and moving or resizing a layer's box by
// dragging it on the video (with snapping to the frame's edges and centre lines).

export const LAYOUT_TITLES: Record<LayerLayout, string> = {
  'pip-top-left': 'Picture in picture, top left',
  'pip-top-right': 'Picture in picture, top right',
  'pip-bottom-left': 'Picture in picture, bottom left',
  'pip-bottom-right': 'Picture in picture, bottom right',
  'side-right': 'Side by side, this on the right',
  'side-left': 'Side by side, this on the left',
  below: 'Top and bottom, this below',
  above: 'Top and bottom, this on top',
  full: 'Full frame, over the video',
}
export const LAYOUT_LIST = LAYOUTS as readonly LayerLayout[]

// A small drawing of a layout: the frame, the main video (grey) and the layer (purple).
export function LayoutIcon({ name }: { name: LayerLayout }) {
  const W = 22
  const H = 14
  const main = { x: 0, y: 0, w: W, h: H }
  let layer = { x: 0, y: 0, w: W, h: H }
  let m = main
  if (name.startsWith('pip-')) {
    layer = { x: name.endsWith('left') ? 2 : W - 9, y: name.includes('top') ? 2 : H - 7, w: 7, h: 5 }
  } else if (name === 'side-right' || name === 'side-left') {
    const r = name === 'side-right'
    m = { x: r ? 1.5 : 12, y: 3, w: 8.5, h: 8 }
    layer = { x: r ? 12 : 1.5, y: 3, w: 8.5, h: 8 }
  } else if (name === 'below' || name === 'above') {
    const b = name === 'below'
    m = { x: 6, y: b ? 1 : 7.5, w: 10, h: 5.5 }
    layer = { x: 6, y: b ? 7.5 : 1, w: 10, h: 5.5 }
  }
  const split = m !== main
  return (
    <svg className="layout-icon" viewBox={`-1 -1 ${W + 2} ${H + 2}`} width={W + 2} height={H + 2} aria-hidden>
      <rect x={0} y={0} width={W} height={H} rx={2} fill={split ? 'none' : '#b9b9c2'} stroke="#9a9aa4" strokeWidth={split ? 1 : 0} strokeDasharray={split ? '2 1.5' : undefined} />
      {split && <rect x={m.x} y={m.y} width={m.w} height={m.h} rx={1.2} fill="#b9b9c2" />}
      <rect x={layer.x} y={layer.y} width={layer.w} height={layer.h} rx={1.2} fill="currentColor" />
    </svg>
  )
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
const r4 = (v: number) => Math.round(v * 10000) / 10000
const MIN = 0.05
export type Corner = 'tl' | 'tr' | 'bl' | 'br'
export type Guides = { x: number | null; y: number | null }

// Where the edges like to land: the frame's edges, its centre lines, and the layouts' margin.
function snapTargets(areaAspect: number) {
  const mx = 0.04 / areaAspect
  const my = 0.04
  return { xs: [0, mx, 0.5, 1 - mx, 1], ys: [0, my, 0.5, 1 - my, 1] }
}

// The nearest target to any of `values` within `tol`, as the shift that lands it there.
function nearest(values: number[], targets: number[], tol: number): { shift: number; at: number } | null {
  let best: { shift: number; at: number } | null = null
  for (const v of values)
    for (const t of targets) {
      const d = t - v
      if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.shift))) best = { shift: d, at: t }
    }
  return best
}

// Drags a layer's box on the video. `area` is the recording area's rectangle on screen.
// 'move' slides the box; a corner resizes it from the opposite corner, keeping its shape
// unless Shift is held. Edges snap to the frame's edges and centre lines (Alt turns that off).
// A press that doesn't move calls onClick.
export function dragBox(
  e: React.PointerEvent,
  box: Box,
  mode: 'move' | Corner,
  area: () => DOMRect | undefined,
  areaAspect: number,
  onChange: (b: Box) => void,
  onGuides: (g: Guides | null) => void,
  onClick?: () => void,
) {
  const r0 = area()
  if (!r0 || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  const x0 = e.clientX
  const y0 = e.clientY
  const { xs, ys } = snapTargets(areaAspect)
  let moved = false
  const move = (ev: PointerEvent) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
    moved = true
    const r = area() ?? r0
    const dx = (ev.clientX - x0) / r.width
    const dy = (ev.clientY - y0) / r.height
    const tolX = 8 / r.width
    const tolY = 8 / r.height
    const snapOn = !ev.altKey
    let b: Box
    const g: Guides = { x: null, y: null }
    if (mode === 'move') {
      let x = clamp(box.x + dx, 0, 1 - box.w)
      let y = clamp(box.y + dy, 0, 1 - box.h)
      if (snapOn) {
        const sx = nearest([x, x + box.w / 2, x + box.w], xs, tolX)
        const sy = nearest([y, y + box.h / 2, y + box.h], ys, tolY)
        if (sx) {
          x = clamp(x + sx.shift, 0, 1 - box.w)
          g.x = sx.at
        }
        if (sy) {
          y = clamp(y + sy.shift, 0, 1 - box.h)
          g.y = sy.at
        }
      }
      b = { ...box, x, y }
    } else {
      // The corner held still, and where the dragged one is now.
      const left = mode === 'tl' || mode === 'bl'
      const top = mode === 'tl' || mode === 'tr'
      const ax = left ? box.x + box.w : box.x
      const ay = top ? box.y + box.h : box.y
      let px = clamp((left ? box.x : box.x + box.w) + dx, 0, 1)
      let py = clamp((top ? box.y : box.y + box.h) + dy, 0, 1)
      if (snapOn) {
        const sx = nearest([px], xs, tolX)
        const sy = nearest([py], ys, tolY)
        if (sx) {
          px += sx.shift
          g.x = sx.at
        }
        if (sy) {
          py += sy.shift
          g.y = sy.at
        }
      }
      let w = Math.max(MIN, left ? ax - px : px - ax)
      let h = Math.max(MIN, top ? ay - py : py - ay)
      if (!ev.shiftKey) {
        // Keep the shape: the side that moved more sets the size (a snapped side wins).
        const ratio = box.w / box.h
        const byW = g.x !== null && g.y === null ? true : g.y !== null && g.x === null ? false : w / ratio >= h
        if (byW) {
          h = w / ratio
          g.y = null
        } else {
          w = h * ratio
          g.x = null
        }
        // Keep it inside the frame without changing its shape.
        const maxW = left ? ax : 1 - ax
        const maxH = top ? ay : 1 - ay
        const k = Math.min(1, maxW / w, maxH / h)
        w *= k
        h *= k
      }
      b = { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h }
    }
    onGuides(g.x === null && g.y === null ? null : g)
    onChange({ x: r4(b.x), y: r4(b.y), w: r4(b.w), h: r4(b.h) })
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    onGuides(null)
    if (!moved) onClick?.()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
}

// The selected layer's box on the video: drag inside to move it, a corner to resize it.
export function LayerHandles(props: {
  box: Box
  area: () => DOMRect | undefined
  areaAspect: number
  onChange: (b: Box) => void
  onClick: () => void
}) {
  const [guides, setGuides] = useState<Guides | null>(null)
  const { box } = props
  const start = (mode: 'move' | Corner) => (e: React.PointerEvent) => dragBox(e, box, mode, props.area, props.areaAspect, props.onChange, setGuides, mode === 'move' ? props.onClick : undefined)
  return (
    <>
      <div
        className="layer-handles"
        style={{ left: `${box.x * 100}%`, top: `${box.y * 100}%`, width: `${box.w * 100}%`, height: `${box.h * 100}%` }}
        onPointerDown={start('move')}
        title="Drag to move. Drag a corner to resize (hold Shift to change its shape, Alt to stop snapping)."
      >
        {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
          <span key={c} className={`layer-handle ${c}`} onPointerDown={start(c)} />
        ))}
      </div>
      {guides?.x != null && <span className="layer-guide v" style={{ left: `${guides.x * 100}%` }} />}
      {guides?.y != null && <span className="layer-guide h" style={{ top: `${guides.y * 100}%` }} />}
    </>
  )
}

// Closes a pop-up on a press anywhere outside the elements matching `inside`, or on Escape.
export function useDismiss(open: boolean, inside: string, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(inside)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [open, inside, close])
}
