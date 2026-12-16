import { maskOpacity, MASK_TITLES, type MaskBox } from './masks'

// Blur and spotlight boxes, drawn inside the clip's picture (so the zoom camera moves them with
// it; see masks.ts). Shown and hidden by the paint loop (paintMasks), like text, so the export's
// frames get them exactly. A blur is the picture under it, blurred (backdrop-filter); a spotlight
// is a clear box with the rest of the picture dimmed around it by its shadow.
export function MaskLayer(props: {
  masks: MaskBox[]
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
          style={{ left: `${m.x * 100}%`, top: `${m.y * 100}%`, width: `${m.w * 100}%`, height: `${m.h * 100}%`, visibility: 'hidden' }}
          title={props.onPress ? `${MASK_TITLES[m.kind]}. Drag to move it; pick it to resize.` : undefined}
          onPointerDown={props.onPress ? (e) => props.onPress!(m, e) : undefined}
        />
      ))}
    </>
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
