import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const decimalsFor = (step: number) => (step >= 1 ? 0 : step >= 0.1 && Math.abs(step * 10 - Math.round(step * 10)) < 1e-9 ? 1 : 2)

// A number you set by dragging the track or typing it (arrow keys step it). Typed values aren't
// snapped to the step; they're only kept between min and max. `mixed`: several things with
// different values; the box shows a dash and typing a number sets them all.
export function Slider(props: {
  label: string
  value: number
  min: number
  max: number
  step: number
  unit: string
  onChange: (v: number) => void
  mixed?: boolean
}) {
  const { min, max, step, unit } = props
  const dp = decimalsFor(step)
  const shown = props.mixed ? '–' : props.value.toFixed(dp)
  const [draft, setDraft] = useState<string | null>(null)
  const dropped = useRef(false) // Esc: leaving the box doesn't keep what was typed
  useEffect(() => setDraft(null), [props.value, props.mixed])

  const clamp = (v: number) => Math.min(max, Math.max(min, v))
  const tidy = (v: number) => Number(clamp(v).toFixed(Math.max(dp, 2)))
  const nudge = (dir: 1 | -1) => props.onChange(tidy(Math.round((props.value + dir * step) / step) * step))
  const commit = () => {
    if (draft === null || dropped.current) return setDraft(null)
    const v = Number(draft.replace(/[^0-9.\-]/g, ''))
    if (draft.trim() !== '' && Number.isFinite(v)) props.onChange(tidy(v))
    setDraft(null)
  }
  const drop = (box: HTMLInputElement) => {
    dropped.current = true
    box.blur()
    dropped.current = false
  }

  return (
    <div className="field row">
      <span>{props.label}</span>
      <div className="ctl">
        <input
          type="range"
          className="range"
          aria-label={`${props.label} slider`}
          min={min}
          max={max}
          step={step}
          value={clamp(props.value)}
          style={{ ['--p' as string]: `${((clamp(props.value) - min) / (max - min || 1)) * 100 || 0}%` }}
          onChange={(e) => props.onChange(tidy(Number(e.target.value)))}
        />
        <label className="numbox">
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
                // With a number half typed, Esc is for that; the panel's own comes next time.
                if (draft !== null) e.preventDefault()
                drop(e.target as HTMLInputElement)
              } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                e.preventDefault()
                e.stopPropagation()
                setDraft(null)
                nudge(e.key === 'ArrowUp' ? 1 : -1)
              } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
                // ⌘Z in a number box is the editor's Undo (see Preview), not the box's own.
                drop(e.target as HTMLInputElement)
              }
            }}
          />
          {unit && <span className="unit">{/^[a-z]/.test(unit) ? ` ${unit}` : unit}</span>}
        </label>
      </div>
    </div>
  )
}

// A colour you pick: a swatch of the colour on a flat grey button, which opens the system
// colour picker. The real <input type="color"> lies invisibly on top, so it gets the click
// and the keyboard focus, and the picker opens where the button is.
// `bare`: just the colour square (the picker itself) and, with showHex, its code; no label text (the name stays for screen readers).
export function ColorSwatch(props: { value: string; onChange: (v: string) => void; label: string; showHex?: boolean; bare?: boolean }) {
  if (props.bare)
    return (
      <label className="color-swatch bare" title={`${props.label}: ${props.value.toUpperCase()}`}>
        <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} aria-label={props.label} />
        {props.showHex && <span className="hex">{props.value.toUpperCase()}</span>}
      </label>
    )
  return (
    <label className="color-swatch" title={`${props.label}: ${props.value.toUpperCase()}`}>
      <input type="color" value={props.value} onChange={(e) => props.onChange(e.target.value)} aria-label={props.label} />
      <span className="chip" style={{ background: props.value }} aria-hidden />
      <span className="color-label">{props.label}</span>
      {props.showHex && <span className="hex">{props.value.replace('#', '').toUpperCase()}</span>}
    </label>
  )
}

// An on / off switch. `hideLabel` keeps the label for screen readers only (the row it sits in
// already says what it is). `mixed`: some of several things are on and some off; the knob sits
// in the middle, and a press turns them all on.
export function Toggle(props: { on: boolean; onChange: (on: boolean) => void; label: string; hideLabel?: boolean; mixed?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.mixed ? 'mixed' : props.on}
      aria-label={props.hideLabel ? props.label : undefined}
      title={props.hideLabel ? props.label : undefined}
      className={`toggle ${props.on && !props.mixed ? 'on' : ''} ${props.mixed ? 'mixed' : ''}`}
      onClick={() => props.onChange(props.mixed ? true : !props.on)}
    >
      <span className="knob" aria-hidden />
      {!props.hideLabel && <span>{props.label}</span>}
    </button>
  )
}

// A settings row with an on / off switch: the switch, then its label, left
// aligned, and the whole row is the button.
export function SwitchRow(props: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button type="button" role="switch" aria-checked={props.on} className={`toggle switch-row row ${props.on ? 'on' : ''}`} onClick={() => props.onChange(!props.on)}>
      <span className="knob" aria-hidden />
      <span>{props.label}</span>
    </button>
  )
}

// A menu at the pointer (right-click): a white card of actions, each with its shortcut on the
// right. It stays on screen near the window's edges, and closes on Esc, a press outside it, a
// scroll or the window losing focus.
export interface MenuItem {
  label: string
  keys?: string
  onPick: () => void
  disabled?: boolean
  sep?: boolean // a thin line above it, starting a new group
  // A row of small choices after the label (Speed: 0.5× 1× 2×): each picks on its own.
  chips?: { label: string; on?: boolean; onPick: () => void }[]
}
export function ContextMenu(props: { x: number; y: number; items: MenuItem[]; onClose: () => void; label?: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ left: props.x, top: props.y })
  const close = useRef(props.onClose)
  close.current = props.onClose
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const m = 8
    const w = el.offsetWidth
    const h = el.offsetHeight
    // Past the right or bottom edge it opens to the left of / above the pointer instead.
    const left = props.x + w + m > window.innerWidth ? Math.max(m, props.x - w) : props.x
    const top = props.y + h + m > window.innerHeight ? Math.max(m, props.y - h) : props.y
    setAt({ left, top })
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [props.x, props.y])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close.current()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        close.current()
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        const list = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
        const i = list.indexOf(document.activeElement as HTMLButtonElement)
        list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus()
      }
    }
    const gone = () => close.current()
    document.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    window.addEventListener('scroll', gone, true)
    window.addEventListener('resize', gone)
    window.addEventListener('blur', gone)
    return () => {
      document.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('scroll', gone, true)
      window.removeEventListener('resize', gone)
      window.removeEventListener('blur', gone)
    }
  }, [])
  return createPortal(
    <div className="ctx-menu" role="menu" aria-label={props.label} ref={ref} style={at} onContextMenu={(e) => e.preventDefault()}>
      {props.items.map((it, n) => [
        it.sep && n > 0 && <hr key={`${it.label}-sep`} className="ctx-sep" aria-hidden />,
        it.chips ? (
          <div key={it.label} className="ctx-chips" role="group" aria-label={it.label}>
            <span>{it.label}</span>
            {it.chips.map((c) => (
              <button
                key={c.label}
                type="button"
                role="menuitemradio"
                aria-checked={!!c.on}
                className={c.on ? 'on' : ''}
                disabled={it.disabled}
                onClick={() => {
                  close.current()
                  c.onPick()
                }}
              >
                {c.label}
              </button>
            ))}
          </div>
        ) : (
        <button
          key={it.label}
          type="button"
          role="menuitem"
          disabled={it.disabled}
          onClick={() => {
            close.current()
            it.onPick()
          }}
        >
          <span>{it.label}</span>
          {it.keys && <kbd>{it.keys}</kbd>}
        </button>
        ),
      ])}
    </div>,
    document.body,
  )
}

// Thin-stroke 16px icons for the slim columns beside the video, drawn on whole pixels like the
// timeline's sun and moon.
function Glyph(props: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
      {props.children}
    </svg>
  )
}
export const ExportGlyph = () => (
  <Glyph>
    <path d="M8 10.25V2.75M5.25 5.5 8 2.75l2.75 2.75" />
    <path d="M3.25 8.75v3.5a1 1 0 0 0 1 1h7.5a1 1 0 0 0 1-1v-3.5" />
  </Glyph>
)
export const UndoGlyph = () => (
  <Glyph>
    <path d="M5.75 3.5 3 6.25 5.75 9" />
    <path d="M3.25 6.25h5.5a3.75 3.75 0 0 1 0 7.5H6.5" />
  </Glyph>
)
export const HistoryGlyph = () => (
  <Glyph>
    <path d="M2.85 9.25A5.25 5.25 0 1 0 4.3 4.3L2.75 5.85" />
    <path d="M2.75 3v2.85H5.6" />
    <path d="M8 5.25V8l1.75 1.25" />
  </Glyph>
)
export const CheckGlyph = () => (
  <Glyph>
    <path d="M3.75 8.25 6.5 11l5.75-6" />
  </Glyph>
)
export const FolderGlyph = () => (
  <Glyph>
    <path d="M2.25 4.5a1 1 0 0 1 1-1h3l1.5 1.5h5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9.5a1 1 0 0 1-1-1z" />
  </Glyph>
)
export const CopyGlyph = () => (
  <Glyph>
    <rect x="5.5" y="5.5" width="7.5" height="8" rx="1.25" />
    <path d="M10.5 3.5V3a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5" />
  </Glyph>
)
export const CrossGlyph = () => (
  <Glyph>
    <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
  </Glyph>
)
export const AlertGlyph = () => (
  <Glyph>
    <circle cx="8" cy="8" r="5.75" />
    <path d="M8 5v3.5M8 11h.01" />
  </Glyph>
)
