// Small pieces the Style sections share: a segmented choice, a number box with a one-letter prefix,
// a small icon toggle, and a pop-over that opens under its button without being clipped by the scrolling column.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { GlassIcon, type IconName } from './glassIcons'

// The heading of what's selected, in the floating panel: its icon, its name, and how long it is.
export const PopHead = (p: { icon: IconName; title: ReactNode; value?: ReactNode; hint?: string; onReset?: () => void }) => (
  <div className="pop-head" title={p.hint}>
    <GlassIcon n={p.icon} />
    <strong>{p.title}</strong>
    {p.value && <span className="muted">{p.value}</span>}
    {p.onReset && (
      <button type="button" className="glass-reset" onClick={p.onReset}>
        Reset
      </button>
    )}
  </div>
)

export function Seg<T extends string>(p: { value: T; options: readonly { id: T; label: string; icon?: string }[]; onPick: (id: T) => void; label: string }) {
  return (
    <div className="tabs seg" role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button key={o.id} className={p.value === o.id ? 'on' : ''} aria-pressed={p.value === o.id} onClick={() => p.onPick(o.id)}>
          {o.icon && <span className={`ratio-icon ${o.icon}`} aria-hidden />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

// A labelled row for sliders and switches: the label, then the control right after it.
export const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="field row">
    <span>{label}</span>
    {children}
  </div>
)

// What is typed stays as typed ("-", "", or a number still too small) and only a number in range is used;
// leaving the box or Enter brings it into range. A change from anywhere else replaces the typing.
// A small number box; its name is beside it, and in full for screen readers.
export function NumField(p: { label: string; value: number; min?: number; max?: number; onChange: (v: number) => void }) {
  const [typed, setTyped] = useState<{ text: string; of: number } | null>(null)
  const min = p.min ?? -Infinity
  const max = p.max ?? Infinity
  return (
    <label className="numbox pre" title={p.label}>
      <input
        type="number"
        aria-label={p.label}
        value={typed && typed.of === p.value ? typed.text : String(p.value)}
        min={p.min}
        max={p.max}
        step={1}
        onChange={(e) => {
          const v = Math.round(e.target.valueAsNumber)
          const ok = Number.isFinite(v) && v >= min && v <= max
          setTyped({ text: e.target.value, of: ok ? v : p.value })
          if (ok && v !== p.value) p.onChange(v)
        }}
        onBlur={(e) => {
          const v = Math.min(max, Math.max(min, Math.round(e.target.valueAsNumber)))
          setTyped(null)
          if (Number.isFinite(v) && v !== p.value) p.onChange(v)
        }}
        onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
      />
    </label>
  )
}

// A small panel under (or above) its button. Fixed, so the column's scrolling can't clip it; closes on Esc or a press outside.
export function Popover(p: { anchor: HTMLElement | null; label: string; onClose: () => void; children: ReactNode; width?: number }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const width = p.width ?? 264
  useLayoutEffect(() => {
    if (!p.anchor) return
    const a = p.anchor.getBoundingClientRect()
    const col = p.anchor.closest('.glass-panel')?.getBoundingClientRect()
    const left = Math.max((col?.left ?? 8) + 8, Math.min(a.left, (col?.right ?? window.innerWidth) - width - 8))
    const h = ref.current?.offsetHeight ?? 0
    const below = a.bottom + 6
    setPos({ left, top: below + h > window.innerHeight - 8 ? Math.max(8, a.top - 6 - h) : below })
  }, [p.anchor, width])
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node
      if (!ref.current?.contains(t) && !p.anchor?.contains(t)) p.onClose()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      p.onClose()
      p.anchor?.focus()
    }
    window.addEventListener('pointerdown', down)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', down)
      window.removeEventListener('keydown', key, true)
    }
  }, [p.anchor, p.onClose])
  // In the page itself: the glass panel's blur would hold it, and cut it off at the panel's edge.
  return createPortal(
    <div ref={ref} className="style-pop keeps-sel" role="dialog" aria-label={p.label} style={{ width, left: pos?.left ?? -9999, top: pos?.top ?? 0 }}>
      {p.children}
    </div>,
    document.body,
  )
}
