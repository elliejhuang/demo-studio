import { useEffect } from 'react'
import { LAYOUTS } from './sequence.js'
import { typingIn } from './keys'
import type { FrameArea } from './look'
import type { Box, LayerLayout } from './types'

// Layers on the video: the one-click layouts, and moving or resizing a box (a layer's, or the
// main video's) by dragging it on the video, anywhere in the frame, with snapping.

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
export type Corner = 'tl' | 'tr' | 'bl' | 'br'
// The lines a box being dragged has snapped to (fractions of the recording area), shown as guides.
export type Guides = { x: number | null; y: number | null }

// The grid shown while a box is dragged covers the whole frame: square-ish cells, 8 rows high.
// The margin matches the layouts' (4% of the height).
export const GRID_ROWS = 8
export const gridCols = (aspect: number) => Math.max(2, Math.round(GRID_ROWS * aspect))
const MARGIN = 0.04
const ACQUIRE = 5 // px on screen: an edge this close to a line snaps onto it
const RELEASE = 7 // px: and stays on it until the pointer pulls it this far away
const CENTRE = 10 // px: the middle of a box finds the middle of the frame from further out
const CENTRE_RELEASE = 13
const MIN_PX = 24 // the smallest a box gets, on screen

// Boxes are fractions of the recording area, but they can go anywhere in the output frame,
// padding included: these are the frame's edges in the area's fractions (past 0 and 1).
export const frameEdges = (f: FrameArea) => ({ x0: -f.x / f.w, x1: (1 - f.x) / f.w, y0: -f.y / f.h, y1: (1 - f.y) / f.h })

// Where edges like to land, in the area's fractions: the frame's edges and centre lines, the
// recording area's edges, and the edges and centres of the other things on the video (pictures
// and text). Moving a box also
// lands on the frame's margins (where the layouts put a corner picture). Resizing snaps to
// nothing else, so every size in between can be reached.
function snapLines(f: FrameArea, others: Box[], margins: boolean) {
  const ax = (fx: number) => (fx - f.x) / f.w
  const ay = (fy: number) => (fy - f.y) / f.h
  const mfx = MARGIN / f.aspect // the frame's margin, as a fraction of its width
  const xs = [0, 0.5, 1, ...(margins ? [mfx, 1 - mfx] : [])].map(ax)
  const ys = [0, 0.5, 1, ...(margins ? [MARGIN, 1 - MARGIN] : [])].map(ay)
  xs.push(0, 1)
  ys.push(0, 1)
  for (const o of others) {
    xs.push(o.x, o.x + o.w / 2, o.x + o.w)
    ys.push(o.y, o.y + o.h / 2, o.y + o.h)
  }
  const e = frameEdges(f)
  return { xs: xs.filter((v) => v >= e.x0 - 1e-6 && v <= e.x1 + 1e-6), ys: ys.filter((v) => v >= e.y0 - 1e-6 && v <= e.y1 + 1e-6) }
}

// Which line an edge is held on: the line, and which of the edges offered sits on it.
type Lock = { t: number; k: number } | null

// Snaps one axis: which line (if any) one of `edges` should sit on. `edges` are where the box's
// edges would be without snapping, `px` the screen pixels in one unit. An edge held on a line
// stays there until the pointer pulls it RELEASE px away; otherwise the nearest edge within
// ACQUIRE px of a line jumps onto it. So two lines close together can't make the box flick
// between them.
// `centre` is the middle of the frame: a box's middle (the second of three edges) is caught there
// from CENTRE px, and wins over any other line in reach.
function snapAxis(edges: number[], lines: number[], px: number, lock: Lock, centre?: number): { lock: Lock } {
  const onCentre = (t: number, k: number) => centre !== undefined && edges.length === 3 && k === 1 && Math.abs(t - centre) < 1e-9
  if (lock && lock.k < edges.length && Math.abs(lock.t - edges[lock.k]) * px <= (onCentre(lock.t, lock.k) ? CENTRE_RELEASE : RELEASE)) return { lock }
  if (centre !== undefined && edges.length === 3 && Math.abs(centre - edges[1]) * px <= CENTRE) return { lock: { t: centre, k: 1 } }
  let best: Lock = null
  let bd = Infinity
  edges.forEach((v, k) => {
    for (const t of lines) {
      const d = Math.abs(t - v) * px
      if (d <= ACQUIRE && d < bd) {
        bd = d
        best = { t, k }
      }
    }
  })
  return { lock: best }
}

const CURSORS: Record<'move' | Corner, string> = { move: 'move', tl: 'nwse-resize', br: 'nwse-resize', tr: 'nesw-resize', bl: 'nesw-resize' }

export type BoxDrag = {
  box: Box
  mode: 'move' | Corner
  area: () => DOMRect | undefined // the recording area on screen
  frame: FrameArea // where the recording area sits in the output frame
  others: Box[] // the other pictures and text on the video, to snap to
  // Text: it may hang out past the frame's edge, as long as this many pixels of it stay inside.
  keep?: number
  onChange: (b: Box) => void
  onGuides: (g: Guides | null) => void
  onStart?: () => void // the drag has begun moving the box (so it undoes in one step)
  onEnd?: () => void // let go, after its last change
  onClick?: () => void // a press that didn't move
}

// Drags a box on the video (a layer, or the main video). 'move' slides it; a corner resizes it
// from the opposite corner, keeping its shape unless Shift is held. The box can go anywhere in
// the output frame. Edges snap (within a few pixels) to the frame's edges and centre lines and
// the other pictures' edges, and when moving to the margins too (Option or ⌘ turns that off;
// Escape puts the box back). onGuides gets the
// snapped lines while dragging (an empty pair means "dragging, nothing snapped", for the
// grid) and null at the end.
//
// Every position is worked out afresh from where the drag started and where the pointer is
// now, at most once a frame, so nothing builds up or lags; the pointer is captured, so the
// drag carries on outside the video and the window.
export function dragBox(e: React.PointerEvent, o: BoxDrag) {
  const r0 = o.area()
  if (!r0 || e.button !== 0) return
  e.preventDefault()
  e.stopPropagation()
  const el = e.currentTarget as Element
  const id = e.pointerId
  try {
    el.setPointerCapture(id)
  } catch {
    /* the window listeners still follow it */
  }
  const x0 = e.clientX
  const y0 = e.clientY
  const b0 = o.box
  const W = Math.max(r0.width, 1) // screen pixels in one unit of the area, fixed for the drag
  const H = Math.max(r0.height, 1)
  const E = frameEdges(o.frame)
  const { xs, ys } = snapLines(o.frame, o.others, o.mode === 'move')
  const midX = (0.5 - o.frame.x) / o.frame.w // the middle of the frame, in the area's fractions
  const midY = (0.5 - o.frame.y) / o.frame.h
  const minW = Math.min(Math.max(0.02, MIN_PX / W), b0.w)
  const minH = Math.min(Math.max(0.02, MIN_PX / H), b0.h)
  let lockX: Lock = null
  let lockY: Lock = null
  let lockR: { axis: 'x' | 'y'; t: number } | null = null
  let last = { x: x0, y: y0, shift: e.shiftKey, alt: e.altKey || e.metaKey }
  let moved = false
  let raf = 0
  let sent = ''

  const compute = () => {
    const dx = (last.x - x0) / W
    const dy = (last.y - y0) / H
    // Always on here: N turns off the timeline's snapping only. Option or ⌘ skips it.
    const snapOn = !last.alt
    const g: Guides = { x: null, y: null }
    let b: Box
    if (o.mode === 'move') {
      const kx = o.keep ? Math.min(b0.w, o.keep / W) : 0
      const ky = o.keep ? Math.min(b0.h, o.keep / H) : 0
      const minX = o.keep ? E.x0 - b0.w + kx : E.x0
      const minY = o.keep ? E.y0 - b0.h + ky : E.y0
      const maxX = o.keep ? E.x1 - kx : Math.max(E.x0, E.x1 - b0.w)
      const maxY = o.keep ? E.y1 - ky : Math.max(E.y0, E.y1 - b0.h)
      let x = clamp(b0.x + dx, minX, maxX)
      let y = clamp(b0.y + dy, minY, maxY)
      if (snapOn) {
        const sx = snapAxis([x, x + b0.w / 2, x + b0.w], xs, W, lockX, midX)
        const sy = snapAxis([y, y + b0.h / 2, y + b0.h], ys, H, lockY, midY)
        lockX = sx.lock
        lockY = sy.lock
        // Placed straight from the line, so a held box can't wobble by a rounding.
        if (lockX) x = clamp(lockX.t - [0, b0.w / 2, b0.w][lockX.k], minX, maxX)
        if (lockY) y = clamp(lockY.t - [0, b0.h / 2, b0.h][lockY.k], minY, maxY)
        if (lockX && Math.abs([x, x + b0.w / 2, x + b0.w][lockX.k] - lockX.t) < 1e-6) g.x = lockX.t
        if (lockY && Math.abs([y, y + b0.h / 2, y + b0.h][lockY.k] - lockY.t) < 1e-6) g.y = lockY.t
      } else {
        lockX = lockY = null
      }
      b = { ...b0, x, y }
    } else {
      // The opposite corner holds still; the dragged one follows the pointer.
      const left = o.mode === 'tl' || o.mode === 'bl'
      const top = o.mode === 'tl' || o.mode === 'tr'
      const sx = left ? -1 : 1
      const sy = top ? -1 : 1
      const ax = left ? b0.x + b0.w : b0.x
      const ay = top ? b0.y + b0.h : b0.y
      const roomW = Math.max(minW, left ? ax - E.x0 : E.x1 - ax)
      const roomH = Math.max(minH, top ? ay - E.y0 : E.y1 - ay)
      // The size the pointer asks for.
      const pw = b0.w + sx * dx
      const ph = b0.h + sy * dy
      let w: number
      let h: number
      if (last.shift) {
        // Any shape: each side follows the pointer on its own.
        w = clamp(pw, minW, roomW)
        h = clamp(ph, minH, roomH)
        if (snapOn) {
          const s1 = snapAxis([ax + sx * w], xs, W, lockX)
          lockX = s1.lock
          const w2 = s1.lock ? sx * (s1.lock.t - ax) : w
          if (s1.lock && w2 >= minW - 1e-9 && w2 <= roomW + 1e-9) {
            w = w2
            g.x = s1.lock.t
          }
          const s2 = snapAxis([ay + sy * h], ys, H, lockY)
          lockY = s2.lock
          const h2 = s2.lock ? sy * (s2.lock.t - ay) : h
          if (s2.lock && h2 >= minH - 1e-9 && h2 <= roomH + 1e-9) {
            h = h2
            g.y = s2.lock.t
          }
        } else {
          lockX = lockY = null
        }
        lockR = null
      } else {
        // Its own shape: the scale is how far the pointer has gone along the box's diagonal
        // (on screen), so it grows smoothly whichever way the pointer drifts.
        const DW = b0.w * W
        const DH = b0.h * H
        const sMin = Math.max(minW / b0.w, minH / b0.h)
        const sMax = Math.max(sMin, Math.min(roomW / b0.w, roomH / b0.h))
        let s = clamp((pw * W * DW + ph * H * DH) / (DW * DW + DH * DH), sMin, sMax)
        if (snapOn) {
          // The dragged corner's two sides against the lines: the nearer one sets the size.
          const ex = ax + sx * b0.w * s
          const ey = ay + sy * b0.h * s
          const scaleFor = (axis: 'x' | 'y', t: number) => (axis === 'x' ? (sx * (t - ax)) / b0.w : (sy * (t - ay)) / b0.h)
          let pick: { axis: 'x' | 'y'; t: number } | null = null
          if (lockR && Math.abs(lockR.t - (lockR.axis === 'x' ? ex : ey)) * (lockR.axis === 'x' ? W : H) <= RELEASE) pick = lockR
          if (!pick) {
            let bd = Infinity
            for (const t of xs) {
              const d = Math.abs(t - ex) * W
              if (d <= ACQUIRE && d < bd) (bd = d), (pick = { axis: 'x', t })
            }
            for (const t of ys) {
              const d = Math.abs(t - ey) * H
              if (d <= ACQUIRE && d < bd) (bd = d), (pick = { axis: 'y', t })
            }
          }
          const ps = pick ? scaleFor(pick.axis, pick.t) : NaN
          if (pick && ps >= sMin - 1e-9 && ps <= sMax + 1e-9) {
            s = ps
            lockR = pick
            g[pick.axis] = pick.t
          } else lockR = null
        } else lockR = null
        w = b0.w * s
        h = b0.h * s
      }
      b = { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h }
    }
    o.onGuides(g)
    const out = { x: r4(b.x), y: r4(b.y), w: r4(b.w), h: r4(b.h) }
    const key = `${out.x},${out.y},${out.w},${out.h}`
    if (key !== sent) {
      sent = key
      o.onChange(out)
    }
  }
  const schedule = () => {
    if (!raf)
      raf = requestAnimationFrame(() => {
        raf = 0
        compute()
      })
  }
  const begin = () => {
    moved = true
    o.onStart?.()
    document.body.classList.add('box-dragging')
    document.body.style.setProperty('--drag-cursor', CURSORS[o.mode])
  }
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return
    last = { x: ev.clientX, y: ev.clientY, shift: ev.shiftKey, alt: ev.altKey || ev.metaKey }
    if (!moved) {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      begin()
    }
    schedule()
  }
  const finish = (cancel: boolean) => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
    window.removeEventListener('pointercancel', up)
    window.removeEventListener('keydown', key, true)
    window.removeEventListener('keyup', key, true)
    try {
      if (el.hasPointerCapture?.(id)) el.releasePointerCapture(id)
    } catch {
      /* already gone */
    }
    if (raf) cancelAnimationFrame(raf)
    raf = 0
    if (moved) {
      if (cancel) o.onChange(b0)
      else compute() // lands exactly where the pointer let go
    }
    o.onGuides(null)
    document.body.classList.remove('box-dragging')
    document.body.style.removeProperty('--drag-cursor')
    if (moved) o.onEnd?.()
    else if (!cancel) o.onClick?.()
  }
  const up = (ev: PointerEvent) => {
    if (ev.pointerId === id) finish(ev.type === 'pointercancel')
  }
  // Shift and Option work mid-drag, without moving the pointer; Escape puts the box back.
  const key = (ev: KeyboardEvent) => {
    if (ev.key === 'Escape' && ev.type === 'keydown') {
      ev.preventDefault()
      ev.stopPropagation()
      return finish(true)
    }
    if (ev.key !== 'Shift' && ev.key !== 'Alt' && ev.key !== 'Meta') return
    last = { ...last, shift: ev.shiftKey, alt: ev.altKey || ev.metaKey }
    if (moved) schedule()
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
  window.addEventListener('pointercancel', up)
  window.addEventListener('keydown', key, true)
  window.addEventListener('keyup', key, true)
}

const place = (b: Box) => ({ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` })

// Where a selected box is pressed to move it. It sits on the video at the box's place, under
// the text (so text on top of it can still be picked) and over the other pictures.
export function BoxMover(props: { box: Box; onPointerDown: (e: React.PointerEvent) => void; label?: string }) {
  return (
    <div
      className="box-mover"
      style={place(props.box)}
      onPointerDown={props.onPointerDown}
      title={`${props.label ? `${props.label}. ` : ''}Drag to move it anywhere in the frame. Drag a corner to resize (Shift changes its shape, Option or ⌘ stops snapping).`}
    />
  )
}

// The selected box's outline and corner handles. They're drawn in a layer over the stage (not
// in it), so neither the frame's rounded corners nor its edges ever cut a handle off.
// Lives in a container the size and place of the recording area.
export function BoxHandles(props: { box: Box; onCorner: (c: Corner) => (e: React.PointerEvent) => void }) {
  return (
    <div className="box-outline" style={place(props.box)}>
      {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
        <span key={c} className={`box-handle ${c}`} onPointerDown={props.onCorner(c)} title="Drag to resize (Shift changes its shape, Option or ⌘ stops snapping)" />
      ))}
    </div>
  )
}

// The grid, the margins and the lines a dragged box snapped to, over the whole frame (with the
// recording area's outline when the frame has room around it).
// `thin`: the safe-area guides are showing, so only the line a snap is holding is drawn, not the whole grid.
export function BoxGrid({ frame, guides, thin }: { frame: FrameArea; guides: Guides; thin?: boolean }) {
  const cols = gridCols(frame.aspect)
  const mx = MARGIN / frame.aspect
  const padded = frame.x > 0.002 || frame.y > 0.002
  return (
    <div className="box-grid" aria-hidden>
      {!thin && Array.from({ length: cols - 1 }, (_, k) => (
        <span key={`c${k}`} className={`grid-line v ${(k + 1) * 2 === cols ? 'mid' : ''}`} style={{ left: `${((k + 1) / cols) * 100}%` }} />
      ))}
      {!thin && Array.from({ length: GRID_ROWS - 1 }, (_, k) => (
        <span key={`r${k}`} className={`grid-line h ${(k + 1) * 2 === GRID_ROWS ? 'mid' : ''}`} style={{ top: `${((k + 1) / GRID_ROWS) * 100}%` }} />
      ))}
      {!thin && <span className="grid-margin" style={{ left: `${mx * 100}%`, right: `${mx * 100}%`, top: `${MARGIN * 100}%`, bottom: `${MARGIN * 100}%` }} />}
      {padded && <span className="grid-area" style={{ left: `${frame.x * 100}%`, top: `${frame.y * 100}%`, width: `${frame.w * 100}%`, height: `${frame.h * 100}%` }} />}
      {guides.x != null && <span className="layer-guide v" style={{ left: `${(frame.x + guides.x * frame.w) * 100}%` }} />}
      {guides.y != null && <span className="layer-guide h" style={{ top: `${(frame.y + guides.y * frame.h) * 100}%` }} />}
    </div>
  )
}

// Closes a pop-up on a press anywhere outside the elements matching `inside`, or on Escape.
export function useDismiss(open: boolean, inside: string, close: () => void) {
  useEffect(() => {
    if (!open) return
    // Opened with the keyboard: go into the menu, move through it with the up and down arrows, and Esc goes back to its button.
    const opener = document.activeElement as HTMLElement | null
    const menu = () => document.querySelector(inside.split(',')[0])
    const items = () => [...(menu()?.querySelectorAll<HTMLElement>('button:not(:disabled), input') ?? [])]
    const raf = opener?.matches('button:focus-visible') ? requestAnimationFrame(() => items()[0]?.focus()) : 0
    const onDown = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.(inside)) close()
    }
    const onKey = (e: KeyboardEvent) => {
      const within = menu()?.contains(document.activeElement)
      // A box you're typing in has its own Esc (leave the name, clear the search); the panel's comes after it.
      if (e.key === 'Escape' && (e.defaultPrevented || (within && typingIn(e.target)))) return
      if (e.key === 'Escape') {
        // Only the pop-up: a panel or a selection behind it stays as it was.
        e.preventDefault()
        e.stopPropagation()
        close()
        if (within) opener?.focus()
      } else if (within && (e.key === 'ArrowDown' || e.key === 'ArrowUp') && document.activeElement?.tagName !== 'INPUT') {
        const all = items()
        const i = all.indexOf(document.activeElement as HTMLElement)
        all[(i + (e.key === 'ArrowDown' ? 1 : -1) + all.length) % all.length]?.focus()
        e.preventDefault()
        e.stopPropagation()
      }
    }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('pointerdown', onDown)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open, inside, close])
}
