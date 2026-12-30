// The one floating settings panel: over the video, beside whatever opened it (a tool in a column, or something on the
// timeline), clear of the columns and, where it can be, of the thing it changes. It's placed when it opens and when its size
// or the window's changes, never while you work in it, so it doesn't move under the pointer.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { place, type Rect } from './glassPlace'
import { GlassIcon, type IconName } from './glassIcons'

// What is being changed on the video, so the panel can keep off it. (A blur or spotlight's own box: a spotlight's layer is the
// whole picture.)
const ON_VIDEO = '.ov.on, .edit-area .box-handles, .mask.on .mask-hit, .aim-cross, .pin.on'
const rectOf = (el: Element | null | undefined): Rect | null => {
  const r = el?.getBoundingClientRect()
  return r && r.width + r.height > 0 ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null
}

// Whether the last thing pressed was a key, so a click on the timeline never sends the keyboard into the panel.
let byKey = false
window.addEventListener('keydown', () => (byKey = true), true)
const pressed = (e: PointerEvent) => {
  byKey = false
  // The timeline keeps the keyboard where it was when you press it, which left a ring on the last tool used.
  const at = document.activeElement
  if (at instanceof HTMLElement && at.matches('[data-tool]') && !at.contains(e.target as Node)) at.blur()
}
window.addEventListener('pointerdown', pressed, true)

export function GlassPanel(p: {
  id: string // a new one is placed afresh
  label: string
  icon?: IconName
  title?: string // left out: what's inside brings its own heading
  anchor: () => Element | null | undefined
  onClose: () => void
  onReset?: () => void
  resetDisabled?: boolean
  resetTitle?: string
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState<{ left: number; top: number; max: number } | null>(null)
  const { anchor, onClose } = p
  const latest = useRef({ anchor, onClose })
  latest.current = { anchor, onClose }
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    let first = true
    const put = () => {
      const video = rectOf(document.querySelector('.stage-block'))
      if (!video) return
      const body = el.querySelector<HTMLElement>('.glass-body')
      const natural = el.offsetHeight - (body?.clientHeight ?? 0) + (body?.scrollHeight ?? 0)
      const things = first ? [...document.querySelectorAll(ON_VIDEO)].map(rectOf).filter((r): r is Rect => !!r) : []
      const next = place({ video, anchor: rectOf(latest.current.anchor()), width: el.offsetWidth, height: natural, window: { w: window.innerWidth, h: window.innerHeight }, avoid: things })
      setAt((o) => {
        // Only its height changed (a section opened): it stays where it is, as long as it all fits.
        const n = !first && o ? { ...next, left: o.left, top: Math.min(o.top, next.lowest) } : next
        first = false
        return o && o.left === n.left && o.top === n.top && o.max === n.max ? o : { left: n.left, top: n.top, max: n.max }
      })
    }
    put()
    const again = () => ((first = true), put())
    // Something just added is hidden until the paint loop's next turn, so it has no size to keep off yet: placed again once it
    // does, while the panel is still fading in.
    let tries = 0
    let soon = 0
    const settle = () => {
      const things = [...document.querySelectorAll(ON_VIDEO)]
      if (things.length && !things.some(rectOf) && tries++ < 6) soon = requestAnimationFrame(settle)
      else if (tries) again()
    }
    settle()
    const ro = new ResizeObserver(put)
    const inner = el.querySelector('.glass-body > *')
    if (inner) ro.observe(inner)
    const stage = document.querySelector('.stage-block')
    let seen = false
    const so = new ResizeObserver(() => (seen ? again() : (seen = true)))
    if (stage) so.observe(stage)
    window.addEventListener('resize', again)
    return () => {
      cancelAnimationFrame(soon)
      ro.disconnect()
      so.disconnect()
      window.removeEventListener('resize', again)
    }
  }, [p.id])
  // Opened from a tool with the keyboard, the keyboard goes in (and closePanel brings it back).
  useEffect(() => {
    const el = ref.current
    if (!el || !byKey || !document.activeElement?.matches('[data-tool]:focus-visible')) return
    const id = requestAnimationFrame(() => !el.contains(document.activeElement) && el.querySelector<HTMLElement>('.glass-body :is(button, input, select, textarea):not(:disabled)')?.focus({ preventScroll: true }))
    return () => cancelAnimationFrame(id)
  }, [p.id])
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return
      e.preventDefault() // one thing at a time: a transcript open beside it stays
      latest.current.onClose()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  // Shift picks more than one thing on the video. While it's down (and not for a capital letter), the panel gets out of the way.
  const [shift, setShift] = useState(false)
  useEffect(() => {
    const down = (e: KeyboardEvent) => e.key === 'Shift' && !document.activeElement?.matches('input, textarea, [contenteditable]') && setShift(true)
    const up = (e: KeyboardEvent) => e.key === 'Shift' && setShift(false)
    const away = () => setShift(false)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    window.addEventListener('blur', away)
    return () => {
      window.removeEventListener('keydown', down)
      window.removeEventListener('keyup', up)
      window.removeEventListener('blur', away)
    }
  }, [])
  return createPortal(
    <div
      key={p.id}
      ref={ref}
      className={`glass-panel keeps-sel ${shift ? 'see-through' : ''} ${p.className ?? ''}`}
      data-panel={p.id.split(':')[0]}
      role="dialog"
      aria-label={p.label}
      style={at ? { left: at.left, top: at.top, maxHeight: at.max } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      {p.title && (
        <div className="glass-head">
          {p.icon && <GlassIcon n={p.icon} />}
          <strong>{p.title}</strong>
          {p.onReset && (
            <button type="button" className="glass-reset" disabled={p.resetDisabled} title={p.resetTitle} onClick={p.onReset}>
              Reset
            </button>
          )}
        </div>
      )}
      <button type="button" className="glass-close" aria-label="Close" title="Close (Esc)" onClick={p.onClose}>
        <GlassIcon n="close" />
      </button>
      <div className={`glass-body${p.title ? '' : ' own-head'}`}>
        <div>{p.children}</div>
      </div>
    </div>,
    document.body,
  )
}
