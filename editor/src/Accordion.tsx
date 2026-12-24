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

// A settings page that takes the whole column under the Edit / Style switch: a back arrow and the title, then the page.
// `aside` sits at the right of its title; `foot` takes Reset's place under the scrolling part; `head` takes the title's (its back button closes it); `onEsc` is Esc, when it isn't just back.
export function Drill(p: { title: string; onBack: () => void; onEsc?: () => void; onReset?: () => void; resetDisabled?: boolean; aside?: ReactNode; head?: ReactNode; onHeadBack?: () => void; foot?: ReactNode; children: ReactNode }) {
  const onEsc = p.onEsc ?? p.onBack
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !(e.target as Element | null)?.closest?.('.audio-search')) onEsc()
    }
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [onEsc])
  return (
    <div className="col-body drill">
      <div className="drill-head">
        <button type="button" className="drill-back" aria-label={p.head ? 'Close' : 'Back to tools'} title={p.head ? 'Close (Esc)' : 'Back to tools (Esc)'} onClick={p.head ? p.onHeadBack : p.onBack}>
          <svg viewBox="0 0 10 10" aria-hidden>
            <path d="M6.5 1.5L3 5l3.5 3.5" />
          </svg>
        </button>
        {p.head || (
          <>
            <h3>{p.title}</h3>
            {p.aside}
          </>
        )}
      </div>
      <div className="acc-body drill-body">
        <ScrollFade className="acc-scroll">{p.children}</ScrollFade>
        {p.foot}
        {p.onReset && (
          <div className="acc-foot">
            <button type="button" className="text-reset" disabled={p.resetDisabled} onClick={p.onReset}>
              Reset
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

// The settings arrows on the Zoom and Sound rows of the tool list (laid over the rows by CSS).
const Arrow = () => (
  <svg viewBox="0 0 6 10" aria-hidden>
    <path d="M1 1l4 4-4 4" />
  </svg>
)
export const ToolMores = (p: { onZoom: () => void; onSound: () => void }) => (
  <>
    <button className="tool-more mz" aria-label="Auto zoom settings" title="Auto zoom settings" onClick={p.onZoom}>
      <Arrow />
    </button>
    <button className="tool-more ms" aria-label="Audio settings: music and sounds" title="Audio settings: music and sounds" onClick={p.onSound}>
      <Arrow />
    </button>
  </>
)
