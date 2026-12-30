// Small Style-tab controls for vlogs: the one-click presets, the look's strength and grain,
// and how clips of another shape fill the frame. The state lives in Preview; see presets.ts.
import type { LookSettings } from './look'
import type { ClipFit } from './types'
import { Slider } from './ui'
import { strengthOf } from './vlog'

// Under the look chips: how strong the look is (film grain is a button in the Look section).
export function LookExtras(props: { look: LookSettings; setLook: (f: (l: LookSettings) => LookSettings) => void }) {
  const { look } = props
  const graded = !!look.grade && look.grade !== 'none'
  return graded ? (
      <div className="srows look-extras">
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
      </div>
    ) : null
}

const FILLS: { id: ClipFit; title: string; note: string }[] = [
  { id: 'bars', title: 'Black bars', note: 'The whole clip, on black' },
  { id: 'blur', title: 'Blur', note: 'On a blurred copy of itself' },
  { id: 'crop', title: 'Crop', note: 'Fills the frame, cutting off the edges' },
]

// How clips of another shape than the frame fill it (a clip can still pick its own).
export function FillChoice(props: { fill: ClipFit; onFill: (f: ClipFit) => void }) {
  return (
    <div className="fill-row">
      <p className="g-row">Clips of another shape</p>
      <div className="chips" role="group" aria-label="How clips of another shape fill the frame" title="How clips of another shape fill the frame">
        {FILLS.map((x) => (
          <button key={x.id} className={props.fill === x.id ? 'on' : ''} title={x.note} onClick={() => props.onFill(x.id)}>
            {x.title}
          </button>
        ))}
      </div>
    </div>
  )
}
