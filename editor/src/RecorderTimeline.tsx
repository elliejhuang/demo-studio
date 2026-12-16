// The timeline's side of a recorder take's extras (recorder.ts): the Mic and Computer sound rows
// in a clip's settings card, the marks for its shortcuts on its tile, and a shortcut's pop-up
// (take it out, or bring it back), like clicks.
import type { ClipState } from './clipOps'
import { fmt, inSection, type VideoSound } from './edit'
import { isHiddenKey, keyId, TRACK_LABEL, trackSound, type KeyPress, type TrackSource } from './recorder'
import { useReveal } from './Timeline'
import { Slider, Toggle } from './ui'

// One row per sound file the take has: on or off, and its volume.
export function TakeSoundRows(props: { clip: ClipState; tracks: TrackSource[]; onChange: (s: TrackSource, v: VideoSound) => void }) {
  return (
    <>
      {props.tracks.map((s) => {
        const v = trackSound(props.clip.edit, s)
        return (
          <div className="pop-sound take-sound" key={s}>
            <Toggle on={v.on} onChange={(on) => props.onChange(s, { ...v, on })} label={v.on ? TRACK_LABEL[s] : `${TRACK_LABEL[s]} off`} />
            <div data-disabled={!v.on}>
              <Slider label="Volume" value={Math.round(v.volume * 100)} min={0} max={100} step={10} unit="%" onChange={(x) => props.onChange(s, { ...v, volume: Math.round(x) / 100 })} />
            </div>
          </div>
        )
      })}
    </>
  )
}

// The shortcuts on one tile (recording time a to b of its clip): a small mark each, at the top.
export function KeyTicks(props: {
  clip: ClipState
  keys: KeyPress[]
  a: number
  b: number
  x: (t: number) => number // % across the tile
  at: (t: number) => number // project time
  selectedId: string | null
  onPick: (id: string, t: number) => void
}) {
  const shown = props.keys.filter((k) => k.t >= props.a && k.t < props.b && !inSection(props.clip.edit.cuts, k.t))
  return (
    <>
      {shown.map((k) => {
        const id = keyId(props.clip.id, k.t)
        const hidden = isHiddenKey(props.clip.edit, k.t)
        return (
          <span
            key={id}
            className={`tl-tick key ${hidden ? 'hidden' : ''} ${props.selectedId === id ? 'on' : ''}`}
            style={{ left: `${props.x(k.t)}%` }}
            title={hidden ? `${k.label} at ${fmt(props.at(k.t))}, taken out. Click to bring it back.` : `${k.label} at ${fmt(props.at(k.t))}. Select it and press Delete to take it off the video.`}
            onPointerDown={(e) => {
              e.stopPropagation()
              props.onPick(id, k.t)
            }}
          />
        )
      })}
    </>
  )
}

// A shortcut's pop-up.
export function KeyPopover(props: { label: string; at: number; hidden: boolean; style: React.CSSProperties; onHide: (hide: boolean) => void }) {
  const ref = useReveal()
  return (
    <div className="tl-pop click-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>
          {props.label} at {fmt(props.at)}
        </strong>
        <span className="muted small">{props.hidden ? 'Taken out' : 'Shown'}</span>
      </div>
      <div className="pop-actions">
        <button onClick={() => props.onHide(!props.hidden)}>{props.hidden ? 'Bring it back' : 'Take out this shortcut'}</button>
      </div>
      <p className="muted small pop-hint">A shortcut taken out shows no pill on the video. Delete does the same.</p>
    </div>
  )
}
