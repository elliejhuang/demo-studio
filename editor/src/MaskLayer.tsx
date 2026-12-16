import { maskOpacity, MASK_TITLES, type MaskBox } from './masks'

// Blur and spotlight boxes, drawn inside the clip's picture (so the zoom camera moves them with
// it; see masks.ts). Shown and hidden by the paint loop (paintMasks), like text, so the export's
// frames get them exactly. A blur is the picture under it, blurred (backdrop-filter); a spotlight
// is a clear box with the rest of the picture dimmed around it.
export function MaskLayer(props: {
  masks: MaskBox[]
  aspect: number // the picture's width / height, so a spotlight's corners stay round
  selectedId: string | null
  register: (id: string) => (el: HTMLElement | null) => void
  onPress?: (m: MaskBox, e: React.PointerEvent) => void
}) {
  return (
    <>
      {props.masks.map((m) => (
        <div
          key={m.id}
          ref={props.register(m.id)}
          className={`mask ${m.kind}${props.selectedId === m.id ? ' on' : ''}`}
          style={{ visibility: 'hidden', ...(m.kind === 'blur' ? place(m) : { inset: 0 }) }}
        >
          {m.kind === 'spotlight' && <SpotDim m={m} aspect={props.aspect} />}
          <div
            className="mask-hit"
            style={m.kind === 'blur' ? { inset: 0 } : place(m)}
            title={props.onPress ? `${MASK_TITLES[m.kind]}. Drag to move it; pick it to resize.` : undefined}
            onPointerDown={props.onPress ? (e) => props.onPress!(m, e) : undefined}
          />
        </div>
      ))}
    </>
  )
}

const place = (m: MaskBox) => ({ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%` })

// A spotlight's dimming: the picture and well past it (twice its size each way, for a clip
// smaller than the frame), with the box cut out with round corners. Drawn in the picture's
// fractions, so the corners' radius is set apart across and down.
const SPOT_RADIUS = 0.012 // of the picture's width
function SpotDim({ m, aspect }: { m: MaskBox; aspect: number }) {
  const rx = Math.min(SPOT_RADIUS, m.w / 2)
  const ry = Math.min(SPOT_RADIUS * aspect, m.h / 2)
  const { x, y, w, h } = m
  const hole = `M${x + rx},${y}H${x + w - rx}A${rx},${ry} 0 0 1 ${x + w},${y + ry}V${y + h - ry}A${rx},${ry} 0 0 1 ${x + w - rx},${y + h}H${x + rx}A${rx},${ry} 0 0 1 ${x},${y + h - ry}V${y + ry}A${rx},${ry} 0 0 1 ${x + rx},${y}Z`
  return (
    <svg className="spot-dim" viewBox="-2 -2 5 5" preserveAspectRatio="none" aria-hidden>
      <path d={`M-2,-2H3V3H-2Z${hole}`} fillRule="evenodd" />
    </svg>
  )
}

// Shows the boxes on at project time T. The selected one shows while paused even outside its
// time (only in the editor), so you can see what you're placing.
export function paintMasks(els: Map<string, HTMLElement>, masks: MaskBox[], T: number, keep?: string | null) {
  for (const m of masks) {
    const el = els.get(m.id)
    if (!el) continue
    let a = maskOpacity(m, T)
    if (keep === m.id && a === 0) a = 0.6
    const s = a > 0.001 ? String(Math.round(a * 1000) / 1000) : '0'
    if (el.style.opacity !== s) el.style.opacity = s
    const v = a > 0.001 ? 'visible' : 'hidden'
    if (el.style.visibility !== v) el.style.visibility = v
  }
}
