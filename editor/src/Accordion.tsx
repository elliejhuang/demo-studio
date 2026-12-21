// An accordion for the left column: header buttons stay put, one body is open under its header and
// scrolls inside the column. Reset (when a section has one) is one small text button, bottom-right.
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

// A scrolling box that fades its bottom edge while there is more below, so nothing looks cut off without a cue.
export function ScrollFade({ className, children }: { className: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [more, setMore] = useState(false)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const check = () => setMore(el.scrollHeight - el.scrollTop - el.clientHeight > 2)
    check()
    el.addEventListener('scroll', check)
    const ro = new ResizeObserver(check)
    ro.observe(el)
    for (const c of Array.from(el.children)) ro.observe(c)
    const mo = new MutationObserver(check)
    mo.observe(el, { childList: true, subtree: true })
    return () => {
      el.removeEventListener('scroll', check)
      ro.disconnect()
      mo.disconnect()
    }
  }, [])
  return (
    <div ref={ref} className={`${className}${more ? ' more' : ''}`}>
      {children}
    </div>
  )
}

export function AccSection(p: { title: string; open: boolean; onToggle: (head: HTMLElement) => void; onReset?: () => void; resetDisabled?: boolean; resetTitle?: string; resetLabel?: string; children: ReactNode }) {
  const id = useId()
  return (
    <section className={`acc${p.open ? ' open' : ''}`}>
      <button type="button" id={`${id}-h`} className="acc-head" aria-expanded={p.open} aria-controls={`${id}-b`} onClick={(e) => p.onToggle(e.currentTarget)}>
        {p.title}
        <svg className="acc-caret" viewBox="0 0 10 6" aria-hidden>
          <path d="M1 1l4 4 4-4" />
        </svg>
      </button>
      {p.open && (
        <div className="acc-body" id={`${id}-b`} role="region" aria-labelledby={`${id}-h`}>
          <ScrollFade className="acc-scroll">{p.children}</ScrollFade>
          {p.onReset && (
            <div className="acc-foot">
              <button type="button" className="text-reset" aria-label={p.resetLabel} disabled={p.resetDisabled} title={p.resetTitle} onClick={p.onReset}>
                Reset
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
