import { useMemo } from 'react'
import { weightCss, type TextOverlay } from './overlay'

const NAMES: Record<number, string> = { 100: 'Ultra light', 200: 'Thin', 300: 'Light', 400: 'Regular', 500: 'Medium', 600: 'Semibold', 700: 'Bold', 800: 'Heavy', 900: 'Black' }
// Several weights that draw the same face go by the first of these among them.
const FIRST = [400, 700, 300, 500, 600, 800, 200, 100, 900]

// How much ink a weight of a font puts down: two weights with the same amount are the same face.
function inkOf(font: string | undefined) {
  const c = document.createElement('canvas')
  c.width = 420
  c.height = 56
  const g = c.getContext('2d', { willReadFrequently: true })!
  return (weight: number) => {
    g.clearRect(0, 0, c.width, c.height)
    g.font = `${weight} 40px ${font ? `"${font}", ` : ''}system-ui, sans-serif`
    g.fillText('Hamburg 12am', 4, 42)
    const d = g.getImageData(0, 0, c.width, c.height).data
    let ink = 0
    for (let i = 3; i < d.length; i += 4) ink += d[i]
    return ink
  }
}

// The weights a font really has, lightest first, and which of them `weight` (a CSS weight) draws as.
function facesOf(font: string | undefined, weight: number) {
  const ink = inkOf(font)
  const faces = new Map<number, number[]>()
  for (const w of [100, 200, 300, 400, 500, 600, 700, 800, 900]) faces.set(ink(w), [...(faces.get(ink(w)) ?? []), w])
  const steps = [...faces.values()].map((ws) => FIRST.find((w) => ws.includes(w))!).sort((a, b) => a - b)
  const own = faces.get(ink(weight))
  const now = own ? FIRST.find((w) => own.includes(w))! : steps.reduce((a, b) => (Math.abs(b - weight) < Math.abs(a - weight) ? b : a))
  return { steps, at: steps.indexOf(now) }
}

// How bold the text is: a slider that stops only at the weights its font has, so each step shows.
export function WeightField(props: { font?: string; weight: TextOverlay['weight']; onChange: (weight: number) => void }) {
  const css = weightCss(props.weight)
  const { steps, at } = useMemo(() => facesOf(props.font, css), [props.font, css])
  const name = NAMES[steps[at]]
  const last = steps.length - 1
  return (
    <label className="weight-field">
      <span>Boldness</span>
      <input
        type="range"
        className="range"
        aria-label="Boldness"
        aria-valuetext={name}
        min={0}
        max={last}
        step={1}
        value={at}
        disabled={!last}
        style={{ ['--p' as string]: `${(at / (last || 1)) * 100}%` }}
        onChange={(e) => props.onChange(steps[Number(e.target.value)])}
      />
      <output>{name}</output>
    </label>
  )
}
