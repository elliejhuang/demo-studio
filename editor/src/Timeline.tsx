import { useRef } from 'react'
import { fmt } from './edit'
import { Slider, Toggle } from './ui'
import { MIN_GLIDE, resolveZoom, ZOOM_MAX, ZOOM_MIN, type PanPoint, type Zoom, type ZoomSettings } from './zoom'

// What is selected on the timeline: a clip's tile (id: clip id # piece), a zoom, a pan inside
// one or a speed section (these three say which clip they belong to), a click (id: clip id |
// milliseconds), a sound effect, the music, a text block, a marker, a layer, or a join between
// two tiles (id: the key of the tile after it). Clips and layers can be picked several at a time
// (Shift- or ⌘-click): `ids` lists them all, `id` is the one pressed last.
export type Sel = {
  kind: 'zoom' | 'pan' | 'speed' | 'click' | 'key' | 'sound' | 'music' | 'text' | 'clip' | 'marker' | 'layer' | 'join' | 'mask' | 'audio'
  id: string
  clip?: string
  ids?: string[]
  // Picked on the video together with `ids`, of the other kind (an After label and the picture it
  // labels): text and layers can be moved as one group on the canvas.
  mix?: { kind: 'text' | 'layer'; ids: string[] }
}

// Every clip tile key (or layer id) a selection holds.
export const selIds = (sel: Sel | null, kind: 'clip' | 'layer'): string[] => (sel?.kind === kind ? (sel.ids?.length ? sel.ids : [sel.id]) : [])

// Everything of one kind that is picked on the video: the selection's own ids, plus the ones picked
// with it from the other kind.
export const pickedOf = (sel: Sel | null, kind: 'text' | 'layer'): string[] => [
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

// The ref every pop-up hangs on. It used to scroll the pop-up into view once it had appeared, which
// moved the viewport under the user whenever they picked something; the view is never moved for them now.
export function useReveal() {
  return useRef<HTMLDivElement>(null)
}

const PART_DEFAULTS = { easeIn: 0.6, hold: 1, easeOut: 0.7 }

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
}) {
  const { zoom, pan, defaults, onChange, onParts } = props
  const pans = [...(zoom.pans ?? [])].sort((a, b) => a.t - b.t)
  const r = resolveZoom(zoom, defaults)
  const edited = zoom.level !== undefined || zoom.easeIn !== undefined || zoom.hold !== undefined || zoom.easeOut !== undefined
  const ref = useReveal()
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Zoom at {fmt(props.at ?? zoom.t)}</strong>
        {edited && (
          <span className="pop-actions">
            <button onClick={() => onChange({ level: undefined, easeIn: undefined, hold: undefined, easeOut: undefined })}>
              Reset timing
            </button>
          </span>
        )}
      </div>
      <div className="pop-parts">
        <span className="muted small">Parts</span>
        {(
          [
            ['easeIn', 'Zoom in'],
            ['hold', 'Hold'],
            ['easeOut', 'Zoom out'],
          ] as const
        ).map(([k, label]) => {
          const on = r[k] > 0.001
          const total = r.easeIn + r.hold + r.easeOut
          const lastOne = on && total - r[k] < MIN_TOTAL
          return (
            <button
              key={k}
              className={on ? 'on' : ''}
              disabled={lastOne}
              title={lastOne ? 'A zoom needs at least one part' : on ? `Remove the ${label.toLowerCase()} part` : `Add a ${label.toLowerCase()} part`}
              onClick={() => onParts({ [k]: on ? 0 : (defaults[k] || PART_DEFAULTS[k]) })}
            >
              {label}
            </button>
          )
        })}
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

const SPEED_CHIPS = [0.25, 0.5, 2, 4, 8]

export const TIME_LAPSE_RATE = 8

// `mute`: the clip's own sound is off in this section (a time-lapse). Time-lapse sets 8× and
// mutes it; the Sound switch turns it back on.
export function SpeedPopover(props: { rate: number; mute?: boolean; style: React.CSSProperties; onChange: (rate: number) => void; onMute?: (mute: boolean) => void }) {
  const ref = useReveal()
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

