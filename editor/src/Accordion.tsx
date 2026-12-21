// An accordion for the left column: header buttons stay put, one body is open under its header and
// scrolls inside the column. Reset (when a section has one) is one small text button, bottom-right.
import { useId, type ReactNode } from 'react'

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
          {p.children}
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
