import { useEffect, useState } from 'react'

const decimalsFor = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : 2)

// A number you can step with − / + (or the arrow keys) or type exactly, like 1.1.
// Typed values aren't snapped to the step; they're only kept between min and max.
export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  onChange: (v: number) => void
  note?: string
}) {
  const { min, max, step, unit } = props
  const dp = decimalsFor(step)
  const shown = props.value.toFixed(dp)
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft(null), [props.value])

  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const tidy = (v: number) => Number(clamp(v).toFixed(Math.max(dp, 2)))
  const nudge = (dir: 1 | -1) => props.onChange(tidy(Math.round((props.value + dir * step) / step) * step))
  const commit = () => {
    if (draft === null) return
    const v = Number(draft.replace(/[^0-9.\-]/g, ''))
    if (draft.trim() !== '' && Number.isFinite(v)) props.onChange(tidy(v))
    setDraft(null)
  }

  return (
    <div className="field">
      <span>{props.label}</span>
      <div className="stepper">
        <button type="button" aria-label={`Less ${props.label.toLowerCase()}`} disabled={props.value <= min + 1e-9} onClick={() => nudge(-1)}>
          <StepGlyph plus={false} />
        </button>
        <label>
          <input
            type="text"
            inputMode="decimal"
            aria-label={props.label}
            value={draft ?? shown}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
              else if (e.key === 'Escape') {
                setDraft(null)
                ;(e.target as HTMLInputElement).blur()
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                e.stopPropagation()
                setDraft(null)
                nudge(e.key === 'ArrowUp' ? 1 : -1)
              }
            }}
          />
          {unit && <span className="unit">{unit}</span>}
        </label>
        <button type="button" aria-label={`More ${props.label.toLowerCase()}`} disabled={props.value >= max - 1e-9} onClick={() => nudge(1)}>
          <StepGlyph plus />
        </button>
      </div>
      {props.note && <small className="muted">{props.note}</small>}
    </div>
  )
}

// Drawn rather than typed: the − and + characters sit on the font's maths axis, a pixel or so
// below the middle of the button.
function StepGlyph({ plus }: { plus: boolean }) {
  return (
    <svg className="step-glyph" viewBox="0 0 10 10" aria-hidden>
      <path d={plus ? 'M1.5 5h7M5 1.5v7' : 'M1.5 5h7'} />
    </svg>
  )
}

// A colour you pick: a swatch of the colour on a flat grey button, which opens the system
// colour picker. The real <input type="color"> lies invisibly on top, so it gets the click
// and the keyboard focus, and the picker opens where the button is.
export function ColorSwatch(props: { value: string; onChange: (v: string) => void; label: string; showHex?: boolean }) {
  return (
    <label className="color-swatch" title={`${props.label}: ${props.value.toUpperCase()}`}>
      <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} aria-label={props.label} />
      <span className="chip" style={{ background: props.value }} aria-hidden />
      <span className="color-label">{props.label}</span>
      {props.showHex && <span className="hex">{props.value.replace('#', '').toUpperCase()}</span>}
    </label>
  )
}

// An on / off switch.
export function Toggle(props: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={props.on} className={`toggle ${props.on ? 'on' : ''}`} onClick={() => props.onChange(!props.on)}>
      <span className="knob" aria-hidden />
      <span>{props.label}</span>
    </button>
  )
}
