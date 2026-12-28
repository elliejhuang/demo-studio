import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { fmt } from './edit'
import { Slider, Toggle } from './ui'
import { MIN_GLIDE, resolveZoom, ZOOM_MAX, ZOOM_MIN, type PanPoint, type Zoom, type ZoomSettings } from './zoom'

// What is selected on the timeline: a clip's tile (id: clip id # piece), a zoom, a pan inside
// one or a speed section (these three say which clip they belong to), a click (id: clip id |
// milliseconds), a sound effect, the music, a text block, a marker, a layer, or a join between
// two tiles (id: the key of the tile after it). Clips and layers can be picked several at a time
// (Shift- or ⌘-click): `ids` lists them all, `id` is the one pressed last.
export type Sel = {
  kind: 'zoom' | 'pan' | 'speed' | 'click' | 'key' | 'sound' | 'music' | 'text' | 'clip' | 'marker' | 'layer' | 'join' | 'mask' | 'audio' | 'many'
  id: string
  clip?: string
  ids?: string[]
  // kind 'many': things of different kinds picked together (see groupSel.ts).
  items?: Sel[]
  // Picked on the video together with `ids`, of the other kind (an After label and the picture it
  // labels): text and layers can be moved as one group on the canvas.
  mix?: { kind: 'text' | 'layer'; ids: string[] }
}

// Every clip tile key (or layer id) a selection holds.
export const selIds = (sel: Sel | null, kind: 'clip' | 'layer'): string[] => (sel?.kind === kind ? (sel.ids?.length ? sel.ids : [sel.id]) : [])

// Everything of one kind that is picked on the video: the selection's own ids, plus the ones picked
// with it from the other kind.
export const pickedOf = (sel: Sel | null, kind: 'text' | 'layer'): string[] => [
  ...(sel?.kind === 'many' ? (sel.items ?? []).filter((x) => x.kind === kind).map((x) => x.id) : []),
  ...(sel?.kind === kind ? (sel.ids?.length ? sel.ids : [sel.id]) : []),
  ...(sel?.mix?.kind === kind ? sel.mix.ids : []),
]

// Shift- or ⌘-click on a picture or text on the video: adds it to what's picked, or takes it out,
// whatever mix of text and pictures that makes.
export function togglePick(sel: Sel | null, kind: 'text' | 'layer', id: string): Sel | null {
  const other = kind === 'text' ? 'layer' : 'text'
  const mine = pickedOf(sel, kind)
  const theirs = pickedOf(sel, other)
  const nowMine = mine.includes(id) ? mine.filter((x) => x !== id) : [...mine, id]
  const adding = !mine.includes(id)
  const primaryKind = nowMine.length && (adding || !theirs.length) ? kind : other
  const prim = primaryKind === kind ? nowMine : theirs
  const sec = primaryKind === kind ? theirs : nowMine
  if (!prim.length) return null
  const secKind = primaryKind === 'text' ? 'layer' : 'text'
  return {
    kind: primaryKind,
    id: primaryKind === kind && adding ? id : prim[prim.length - 1],
    ...(prim.length > 1 ? { ids: prim } : {}),
    ...(sec.length ? { mix: { kind: secKind as 'text' | 'layer', ids: sec } } : {}),
  }
}

// Shift- or ⌘-click on a clip or a layer: adds it to what's picked, or takes it out if it's in.
export function toggleSel(sel: Sel | null, kind: 'clip' | 'layer', id: string): Sel | null {
  const cur = selIds(sel, kind)
  const ids = cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]
  if (!ids.length) return null
  const primary = ids.includes(id) ? id : ids[ids.length - 1]
  return ids.length > 1 ? { kind, id: primary, ids } : { kind, id: primary }
}

// The zoom a selection belongs to: the zoom itself, or the one holding the selected pan.
// `clipId` is the clip whose zooms these are (a selection names its clip).
export function zoomOfSel(zooms: Zoom[], sel: Sel | null, clipId?: string): Zoom | undefined {
  if (sel?.clip && clipId && sel.clip !== clipId) return undefined
  if (sel?.kind === 'zoom') return zooms.find((z) => z.id === sel.id)
  if (sel?.kind === 'pan') return zooms.find((z) => z.pans?.some((q) => q.id === sel.id))
  return undefined
}

export const MIN_TOTAL = 0.2 // a zoom can drop any of its three parts, but never be shorter than this

// The ref every pop-up hangs on. It never moves the page under the user. Given the pop-up's style, it also keeps
// the pop-up on screen: one that would run past the bottom of the window opens upward, above its own lane, when
// there is room there (so the lane you are working in stays reachable); otherwise it slides until it is about 10px
// inside the window, so every field can be reached.
export function useReveal(style?: React.CSSProperties) {
  const ref = useRef<HTMLDivElement>(null)
  const [, again] = useState(0)
  useEffect(() => {
    // Placed again once the video and timeline have settled into the window's new size.
    let raf = 0
    const resized = () => {
      cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => (raf = requestAnimationFrame(() => again((n) => n + 1))))
    }
    window.addEventListener('resize', resized)
    return () => {
      window.removeEventListener('resize', resized)
      cancelAnimationFrame(raf)
    }
  }, [])
  useLayoutEffect(() => {
    const el = ref.current
    const down = Number(style?.top)
    const host = el?.offsetParent
    if (!el || !host || !Number.isFinite(down)) return
    // A pop-up stays inside the timeline (.ptl): never over the Edit column or the video above it.
    const hr = host.getBoundingClientRect()
    const box = (host.closest('.ptl') ?? host).getBoundingClientRect()
    let lo = Math.max(box.top, 10) // 10, not 8: a fractional height still lands inside the window
    const hi = Math.min(box.bottom, window.innerHeight - 10)
    el.style.maxHeight = el.style.overflowY = ''
    let h = el.offsetHeight
    // In a short window the timeline can be shorter than the pop-up. Then it may rise over the buttons above the
    // timeline, up to just under the video, so nobody scrolls the video away to reach a field. Still too tall: it scrolls.
    const video = document.querySelector('.stage-wrap')?.getBoundingClientRect()
    if (h > hi - lo && video && video.bottom + 8 < lo) {
      lo = Math.max(video.bottom + 8, Math.min(lo, hi - h))
      if (h > hi - lo && hi - lo >= 160) {
        h = hi - lo
        el.style.maxHeight = `${h}px`
        el.style.overflowY = 'auto'
      }
    }
    const w = el.offsetWidth
    const top = hr.top + down
    let shift = 0
    if (top + h > hi) {
      // Over the lane it hangs from if that fits, so it never covers its own block; else as low as fits.
      const lane = [...host.querySelectorAll('.tl-lane, .ptl-clips')].map((e) => e.getBoundingClientRect()).find((r) => Math.abs(r.bottom + 8 - top) < 3)
      shift = lane && lane.top - 8 - h >= lo && lane.top - 8 <= hi ? lane.top - 8 - h - top : Math.max(hi - h, lo) - top
    } else if (top < lo) shift = lo - top
    el.style.top = `${down + shift}px`
    // Sideways: inside the timeline's edges, and clear of the selected block when it would cover it.
    const left = el.offsetLeft
    const fit = (x: number) => Math.min(Math.max(x, box.left), Math.max(box.left, box.right - w))
    let x = fit(hr.left + left)
    const y0 = top + shift
    const blk = [...host.querySelectorAll('.tl-block.on')].map((b) => b.getBoundingClientRect()).find((r) => r.bottom > y0 && r.top < y0 + h && r.right > x && r.left < x + w)
    if (blk) {
      if (blk.right + 8 + w <= box.right) x = blk.right + 8
      else if (blk.left - 8 - w >= box.left) x = blk.left - 8 - w
    }
    if (Math.abs(x - hr.left - left) > 0.5) el.style.left = `${x - hr.left}px`
  })
  return ref
}


export function ZoomPopover(props: {
  zoom: Zoom
  at?: number // where it is in the finished video (project time)
  pan?: PanPoint
  defaults: ZoomSettings
  style: React.CSSProperties
  onChange: (patch: Partial<Zoom>) => void
  onParts: (patch: Partial<Zoom>) => void
  canPan: boolean
  onAddPan: () => void
  onPickPan: (p: PanPoint | null) => void
  onPan: (id: string, patch: Partial<PanPoint>) => void
  onRemovePan: () => void
  onRemove?: () => void
}) {
  const { zoom, pan, defaults, onChange, onParts } = props
  const pans = [...(zoom.pans ?? [])].sort((a, b) => a.t - b.t)
  const r = resolveZoom(zoom, defaults)
  const edited = zoom.level !== undefined || zoom.easeIn !== undefined || zoom.hold !== undefined || zoom.easeOut !== undefined
  const ref = useReveal(props.style)
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Zoom at {fmt(props.at ?? zoom.t)}</strong>
        <span className="pop-actions">
          {edited && <button onClick={() => onChange({ level: undefined, easeIn: undefined, hold: undefined, easeOut: undefined })}>Reset</button>}
          {props.onRemove && (
            <button title="Remove this zoom (Delete)" onClick={props.onRemove}>
              Remove
            </button>
          )}
        </span>
      </div>
      {/* Exact seconds for each part: type them, or use ↑ ↓ (0.1s). 0 leaves a part out. */}
      <div className="pop-times">
        {(
          [
            ['easeIn', 'Zoom in'],
            ['hold', 'Hold'],
            ['easeOut', 'Zoom out'],
          ] as const
        ).map(([k, label]) => (
          <TimeField
            key={k}
            label={label}
            value={r[k]}
            onCommit={(v) => {
              const rest = r.easeIn + r.hold + r.easeOut - r[k]
              onParts({ [k]: Math.max(v, rest < MIN_TOTAL ? MIN_TOTAL - rest : 0) })
            }}
          />
        ))}
      </div>
      <div className="pop-parts pop-pans">
        <span className="muted small">Pans</span>
        {pans.length > 0 && (
          <button className={!pan ? 'on' : ''} title="The zoom's own focus, before any pan" onClick={() => props.onPickPan(null)}>
            Start
          </button>
        )}
        {pans.map((q, i) => (
          <button key={q.id} className={pan?.id === q.id ? 'on' : ''} title={`Pan ${i + 1}, at ${fmt(q.t)}`} onClick={() => props.onPickPan(q)}>
            {i + 1}
          </button>
        ))}
        <button
          className="add"
          disabled={!props.canPan}
          title={props.canPan ? 'Pan to another spot at the playhead, at the same zoom (P)' : 'Put the playhead in the zoom’s hold to add a pan there'}
          onClick={props.onAddPan}
        >
          Pan <kbd>P</kbd>
        </button>
      </div>
      {pan ? (
        <div className="pop-fields">
          <Slider label="Pan time" value={pan.glide ?? Math.max(MIN_GLIDE, r.easeIn)} min={0} max={5} step={0.1} unit="s" onChange={(v) => props.onPan(pan.id, { glide: v })} />
          <div className="pop-actions">
            <button onClick={props.onRemovePan}>Remove pan</button>
          </div>
        </div>
      ) : (
        <div className="pop-fields">
          <Slider label="Zoom level" value={r.level} min={ZOOM_MIN} max={ZOOM_MAX} step={0.1} unit="×" onChange={(v) => onChange({ level: v })} />
          <Toggle on={r.follow} onChange={(on) => onChange({ follow: on })} label="Follow cursor" />
        </div>
      )}
    </div>
  )
}

// A length in seconds you can type: Enter or leaving the field sets it, Esc puts it back, ↑ ↓
// step 0.1s (Shift: 1s). Shows the real value again if a change couldn't be made (it would run
// into the next zoom, say).
function TimeField(props: { label: string; value: number; onCommit: (v: number) => void }) {
  const [text, setText] = useState<string | null>(null)
  const shown = text ?? props.value.toFixed(1)
  const commit = (raw: string) => {
    setText(null)
    const v = Number.parseFloat(raw.replace(',', '.'))
    if (Number.isFinite(v) && v >= 0 && Math.abs(v - props.value) > 1e-4) props.onCommit(Math.round(Math.min(v, 30) * 100) / 100)
  }
  return (
    <label className="pop-time">
      <span className="muted small">{props.label}</span>
      <span className="pop-time-box">
        <input
          inputMode="decimal"
          aria-label={`${props.label}, seconds`}
          value={shown}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => setText(e.currentTarget.value)}
          onBlur={(e) => commit(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur()
            else if (e.key === 'Escape') {
              e.stopPropagation()
              setText(null)
              e.currentTarget.blur()
            } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault()
              const step = (e.shiftKey ? 1 : 0.1) * (e.key === 'ArrowUp' ? 1 : -1)
              setText(null)
              props.onCommit(Math.max(0, Math.round((props.value + step) * 100) / 100))
            }
          }}
        />
        <span className="muted small">s</span>
      </span>
    </label>
  )
}

const SPEED_CHIPS = [0.25, 0.5, 2, 4, 8]

export const TIME_LAPSE_RATE = 8

// `mute`: the clip's own sound is off in this section (a time-lapse). Time-lapse sets 8× and
// mutes it; the Sound switch turns it back on.
export function SpeedPopover(props: { rate: number; mute?: boolean; style: React.CSSProperties; onChange: (rate: number) => void; onMute?: (mute: boolean) => void }) {
  const ref = useReveal(props.style)
  const lapse = props.rate === TIME_LAPSE_RATE && !!props.mute
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Speed</strong>
        <span className="muted small">{props.rate < 1 ? 'Slower' : props.rate > 1 ? 'Faster' : 'Normal'}</span>
      </div>
      <Slider label="Speed" value={props.rate} min={0.25} max={8} step={0.1} unit="×" onChange={props.onChange} />
      <div className="chips speed-chips">
        {SPEED_CHIPS.map((x) => (
          <button key={x} className={props.rate === x ? 'on' : ''} onClick={() => props.onChange(x)}>
            {x}×
          </button>
        ))}
        {props.onMute && (
          <button
            className={lapse ? 'on' : ''}
            title={`${TIME_LAPSE_RATE}× with its sound muted`}
            onClick={() => {
              props.onChange(TIME_LAPSE_RATE)
              props.onMute!(true)
            }}
          >
            Time-lapse
          </button>
        )}
      </div>
      {props.mute && props.onMute && <Toggle on={false} onChange={() => props.onMute!(false)} label="Sound (muted here)" />}
    </div>
  )
}

export const round3 = (v: number) => Math.round(v * 1000) / 1000
// A zoom with no pans left drops the list, so it saves as it did before pans existed.
export const dropEmpty = (pans: PanPoint[]) => (pans.length ? pans : undefined)

