// Small Style-tab controls for vlogs: the one-click presets, the look's strength and grain,
// and how clips of another shape fill the frame. The state lives in Preview; see presets.ts.
import type { ReactNode } from 'react'
import type { LookSettings } from './look'
import { PRESETS, type PresetId } from './presets'
import type { ClipFit } from './types'
import { Slider, SwitchRow } from './ui'
import { strengthOf } from './vlog'

// The presets, with the look's own actions (Default, Reset all) at the right of the row.
export function PresetRow(props: { applied: PresetId | null; onApply: (id: PresetId) => void; children?: ReactNode }) {
  return (
    <section className="panel preset-panel">
      <div className="chips preset-chips" role="group" aria-label="Style presets">
        {PRESETS.map((x) => (
          <button key={x.id} className={props.applied === x.id ? 'on' : ''} title={x.note} onClick={() => props.onApply(x.id)}>
            {x.title}
          </button>
        ))}
      </div>
      {props.children && <div className="row-actions preset-actions">{props.children}</div>}
    </section>
  )
}

// Under the look chips: how strong the look is, and film grain.
export function LookExtras(props: { look: LookSettings; setLook: (f: (l: LookSettings) => LookSettings) => void }) {
  const { look } = props
  const graded = !!look.grade && look.grade !== 'none'
  return (
    <div className="srows look-extras">
      {graded && (
        <Slider
          label="Strength"
          value={strengthOf(look.gradeStrength)}
          min={0}
          max={100}
          step={5}
          unit="%"
          onChange={(v) =>
            props.setLook((l) => {
              const n = { ...l }
              if (Math.round(v) >= 100) delete n.gradeStrength
              else n.gradeStrength = Math.max(0, Math.round(v))
              return n
            })
          }
        />
      )}
      <SwitchRow
        on={!!look.grain}
        label="Film grain"
        onChange={(on) =>
          props.setLook((l) => {
            const n = { ...l }
            if (on) n.grain = true
            else delete n.grain
            return n
          })
        }
      />
    </div>
  )
}

const FILLS: { id: ClipFit; title: string; note: string }[] = [
  { id: 'bars', title: 'Black bars', note: 'The whole clip, on black' },
  { id: 'blur', title: 'Blur', note: 'On a blurred copy of itself' },
  { id: 'crop', title: 'Crop', note: 'Fills the frame, cutting off the edges' },
]

// How clips of another shape than the frame fill it (a clip can still pick its own).
export function FillChoice(props: { fill: ClipFit; onFill: (f: ClipFit) => void }) {
  return (
    <div className="row-actions fill-row">
      <span className="muted small">Other shapes</span>
      <div className="chips" role="group" aria-label="How clips of another shape fill the frame">
        {FILLS.map((x) => (
          <button key={x.id} className={props.fill === x.id ? 'on' : ''} title={x.note} onClick={() => props.onFill(x.id)}>
            {x.title}
          </button>
        ))}
      </div>
    </div>
  )
}
