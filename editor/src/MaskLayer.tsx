import { memo, useId, useRef } from 'react'
import { shapePath, type CutShape } from './blurShapes'
import { blurLook, boxAt, maskOpacity, MASK_TITLES, type MaskBox } from './masks'

// Blur and spotlight boxes, drawn inside the clip's picture (so the zoom camera moves them with
// it; see masks.ts). Shown and hidden by the paint loop (paintMasks), like text, so the export's
// frames get them exactly. A blur is the picture under it, blurred (backdrop-filter, on `.mask-glass`),
// with a soft edge just outside the box (mask-image), so the whole box stays fully blurred; it
// moves between its keys in the paint loop. A spotlight is a clear box with the rest of the
// picture dimmed around it.
// Drawn again only when something it's given changes: a long vlog has hundreds of boxes, twice over (the dissolve's still).
export const MaskLayer = memo(function MaskLayer(props: {
  masks: MaskBox[]
  aspect: number // the picture's width / height, so a spotlight's corners stay round
  selectedId: string | null
  register: (id: string) => (el: HTMLElement | null) => void
  onPress?: (m: MaskBox, e: React.PointerEvent) => void
}) {
  const layer = useId()
  return (
    <>
      {props.masks.map((m) => (
        <div
          key={m.id}
          ref={props.register(m.id)}
          className={`mask ${m.kind}${props.selectedId === m.id ? ' on' : ''}`}
          style={{ visibility: 'hidden', display: 'none', ...(m.kind === 'blur' ? place(m) : { inset: 0 }) }}
        >
          {m.kind === 'spotlight' && <SpotDim m={m} aspect={props.aspect} />}
          {m.kind === 'blur' && <div className="mask-glass" />}
          {m.kind === 'blur' && isCut(m.shape) && (
            <svg className="mask-cut" width="0" height="0" aria-hidden>
              <mask id={`${layer}${m.id}`} maskContentUnits="objectBoundingBox" x="0" y="0" width="1" height="1">
                <g />
              </mask>
            </svg>
          )}
          <div
            className="mask-hit"
            style={m.kind === 'blur' ? { inset: 0 } : place(m)}
            title={props.onPress ? `${MASK_TITLES[m.kind]}. Drag to move it; pick it to resize.${m.keys?.length ? ' It has keys: moving it changes the key at the playhead.' : ''}` : undefined}
            onPointerDown={props.onPress ? (e) => props.onPress!(m, e) : undefined}
          />
        </div>
      ))}
    </>
  )
})

const isCut = (shape: MaskBox['shape']): shape is CutShape => shape !== undefined && shape !== 'rect' && shape !== 'ellipse'

// A cut-out shape's mask: solid over the shape, then rings around it fading to nothing over the
// soft edge `f` (the box is 1 tall and `aspect` wide). Written only when it changes.
const RINGS = 12
const cutDrawn = new WeakMap<Element, string>()
function drawCut(g: Element, shape: CutShape, aspect: number, f: number) {
  const key = `${shape} ${aspect.toFixed(4)} ${f.toFixed(4)}`
  if (cutDrawn.get(g) === key) return
  cutDrawn.set(g, key)
  const d = shapePath(shape, aspect)
  let rings = ''
  for (let i = 1; i < RINGS; i++) {
    const t = i / RINGS
    const c = Math.round(255 * t * t * (3 - 2 * t))
    rings += `<path d="${d}" fill="none" stroke="rgb(${c},${c},${c})" stroke-width="${(2 * f * (1 - t)).toFixed(5)}" stroke-linejoin="round"/>`
  }
  g.setAttribute('transform', `scale(${1 / (aspect + 2 * f)} ${1 / (1 + 2 * f)}) translate(${f} ${f})`)
  g.innerHTML = `${rings}<path d="${d}" fill="#fff"/>`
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
// time (only in the editor), so you can see what you're placing. `pic` is the clip's picture:
// its width in the zoom layer's cqw and its width / height, which turn a blur's strength and soft
// edge (fractions of the box's shorter side) into lengths.
export function paintMasks(els: Map<string, HTMLElement>, masks: MaskBox[], T: number, keep?: string | null, pic?: { cqw: number; aspect: number }) {
  for (const m of masks) {
    const el = els.get(m.id)
    if (!el) continue
    let a = maskOpacity(m, T)
    if (keep === m.id && a === 0) a = 0.6
    const s = a > 0.001 ? String(Math.round(a * 1000) / 1000) : '0'
    const v = a > 0.001 ? 'visible' : 'hidden'
    if (el.style.visibility !== v) {
      el.style.visibility = v
      // Out of the page altogether while hidden: a long vlog has hundreds of blurs, and each one only made invisible still
      // took part in every layout and every frame put together.
      el.style.display = v === 'hidden' ? 'none' : ''
    }
    if (m.kind !== 'blur') {
      if (el.style.opacity !== s) el.style.opacity = s
      continue
    }
    if (v === 'hidden') continue
    // A blur's opacity goes on the glass itself: opacity on a parent would cut the glass off
    // from the picture behind it.
    const glass = el.firstElementChild as HTMLElement | null
    if (!glass) continue
    if (glass.style.opacity !== s) glass.style.opacity = s
    const b = boxAt(m, T)
    setStyle(el, 'left', pct(b.x))
    setStyle(el, 'top', pct(b.y))
    setStyle(el, 'width', pct(b.w))
    setStyle(el, 'height', pct(b.h))
    if (!pic) continue
    const boxAspect = (b.w * pic.aspect) / b.h
    const look = blurLook(m, boxAspect)
    const hc = (b.h / pic.aspect) * pic.cqw // the box's height in cqw
    const f = look.feather * hc
    const out = `${-f.toFixed(3)}cqw`
    setStyle(glass, 'inset', out)
    const blur = `blur(${(look.radius * hc).toFixed(3)}cqw)`
    setStyle(glass, 'backdropFilter', blur)
    setStyle(glass, 'webkitBackdropFilter', blur)
    // The soft edge: solid over the box, fading to nothing over `f` outside it.
    const fl = `${f.toFixed(3)}cqw`
    const cut = isCut(look.shape) ? el.querySelector('mask') : null
    if (cut && isCut(look.shape)) drawCut(cut.firstElementChild!, look.shape, boxAspect, look.feather)
    const mask = cut
      ? `url("#${cut.id}")`
      : look.shape === 'ellipse'
        ? `radial-gradient(closest-side, #000 ${(look.stop * 100).toFixed(2)}%, rgba(0,0,0,0.5) ${((look.stop + (1 - look.stop) * 0.5) * 100).toFixed(2)}%, transparent 100%)`
        : `linear-gradient(to right, transparent, #000 ${fl}, #000 calc(100% - ${fl}), transparent), linear-gradient(to bottom, transparent, #000 ${fl}, #000 calc(100% - ${fl}), transparent)`
    setStyle(glass, 'maskImage', mask)
    setStyle(glass, 'webkitMaskImage', mask)
  }
}

const pct = (v: number) => `${(v * 100).toFixed(4)}%`
// The last value set on each element, so a frame that changes nothing writes nothing (the browser
// reads some values back in its own spelling). The box's place is compared on the element itself,
// as a re-render puts it back at x, y, w, h.
const lastSet = new WeakMap<HTMLElement, Record<string, string>>()
function setStyle(el: HTMLElement, k: string, v: string) {
  const st = el.style as unknown as Record<string, string>
  const geo = k === 'left' || k === 'top' || k === 'width' || k === 'height'
  let seen = lastSet.get(el)
  if (!seen) lastSet.set(el, (seen = {}))
  if (geo ? st[k] === v || st[k] === seen[k + ':css'] && seen[k] === v : seen[k] === v) return
  st[k] = v
  seen[k] = v
  if (geo) seen[k + ':css'] = st[k]
}

// The boxes' elements by id, for the paint loop, and the ref callback that fills it.
export function useMaskEls() {
  const els = useRef(new Map<string, HTMLElement>())
  // One callback for each box, kept: a new one each time would take every box out of the list and put it back on every redraw.
  const kept = useRef(new Map<string, (el: HTMLElement | null) => void>())
  const register = useRef((id: string) => {
    let f = kept.current.get(id)
    if (!f) {
      f = (el) => void (el ? els.current.set(id, el) : els.current.delete(id))
      kept.current.set(id, f)
    }
    return f
  }).current
  return [els, register] as const
}

// The Blur item in the Text menu: an oval blur at the playhead, in the middle of the picture.
export function BlurMenuItem({ onPick }: { onPick: () => void }) {
  return (
    <button role="menuitem" onClick={onPick}>
      <span className="tpl-icon tpl-blur" aria-hidden>
        <span />
      </span>
      <span className="tpl-text">
        <strong>Blur</strong>
        <span className="muted small">Hide a face or a label</span>
      </span>
    </button>
  )
}
