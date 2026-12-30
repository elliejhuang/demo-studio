// The tool columns: headed groups of named rows, each with an icon and, at its right, what it's set to now or its key.
// A row that opens settings is lit while they're open. Pressing one keeps what's selected (.keeps-sel): Split, Delete and
// the like act on it.
import type { ReactNode } from 'react'
import { GlassIcon, type IconName } from './glassIcons'

export interface Tool {
  id: string
  icon: IconName
  label: string
  title?: string
  value?: string // what it's set to
  keys?: string
  on?: boolean // its settings are open, or what it made is selected
  opens?: boolean // it opens settings (rather than doing something at once)
  disabled?: boolean
  onPick: (row: HTMLElement) => void
}

export function ToolGroup(p: { title: string; tools: Tool[]; two?: boolean; children?: ReactNode }) {
  return (
    <section className={`g-group${p.two ? ' two' : ''}`} aria-label={p.title}>
      <h2>{p.title}</h2>
      <div className="g-rows">
        {p.tools.map((t) => (
          <button
            key={t.id}
            type="button"
            className={`g-tool keeps-sel${t.on ? ' on' : ''}`}
            data-tool={t.id}
            aria-label={t.value ? `${t.label}: ${t.value}` : t.label}
            aria-haspopup={t.opens ? 'dialog' : undefined}
            aria-expanded={t.opens ? !!t.on : undefined}
            disabled={t.disabled}
            title={t.title}
            onClick={(e) => t.onPick(e.currentTarget)}
          >
            <GlassIcon n={t.icon} />
            <span className="g-label">{t.label}</span>
            {t.value && <span className="g-value">{t.value}</span>}
            {t.keys && <kbd>{t.keys}</kbd>}
          </button>
        ))}
      </div>
      {p.children}
    </section>
  )
}
