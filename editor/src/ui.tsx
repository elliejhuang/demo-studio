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
  return (
    <label className="field">
      <span>
        {props.label}{' '}
        <em>
          {props.value.toFixed(props.step < 0.1 ? 2 : 1)}
          {props.unit}
        </em>
      </span>
      <input
        type="range"
        min={props.min}
        max={props.max}
        step={props.step}
        value={props.value}
        onChange={(e) => props.onChange(Number(e.target.value))}
      />
      {props.note && <small className="muted">{props.note}</small>}
    </label>
  )
}

export function NumField(props: { label: string; value: number; step?: number; onChange: (v: number) => void }) {
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        className="num"
        type="number"
        step={props.step ?? 0.1}
        value={Number(props.value.toFixed(2))}
        onChange={(e) => {
          const v = Number(e.target.value)
          if (Number.isFinite(v)) props.onChange(v)
        }}
      />
    </label>
  )
}
