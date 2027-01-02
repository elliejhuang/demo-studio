// Under the Export button: how far the export is, and what to do with the file once it's made.
import { useRef } from 'react'
import { timeLeft } from './timeLeft'

export interface ExportState {
  state: 'idle' | 'running' | 'done' | 'error' | 'cancelled'
  phase?: 'audio' | 'gif'
  name?: string
  done?: number
  total?: number
  file?: string
  error?: string
  credits?: string[]
}

export function ExportStatus({ exp, name, onCopy }: { exp: ExportState; name: string; onCopy: (file: string) => void }) {
  const first = useRef<{ at: number; done: number } | null>(null)
  if (exp.state !== 'running') first.current = null
  else first.current ??= { at: Date.now(), done: exp.done ?? 0 }
  if (exp.state === 'running') {
    const share = exp.phase ? 1 : exp.total ? (exp.done ?? 0) / exp.total : 0
    const left = exp.phase || !exp.total || !first.current ? null : timeLeft(first.current, Date.now(), exp.done ?? 0, exp.total)
    return (
      <div className="export-status export-run">
        <span className="progress">
          <span style={{ width: `${share * 100}%` }} />
        </span>
        <div className="g-row">
          {exp.phase ? (
            <span>{exp.phase === 'audio' ? 'Adding audio…' : 'Making the GIF…'}</span>
          ) : (
            <span className="export-what" title={exp.name}>
              <span>{exp.name === name || !exp.name ? 'Exporting' : `Exporting ${exp.name}`}</span> {Math.min(99, Math.round(share * 100))}%
            </span>
          )}
          <button className="g-link" aria-label="Cancel export" onClick={() => fetch('/api/export', { method: 'DELETE' })}>
            Cancel
          </button>
        </div>
        {left && <p className="g-row muted">{left[0].toUpperCase() + left.slice(1)}</p>}
      </div>
    )
  }
  // The server knows one export, the last one. Once it's over, it only says something about its own project.
  if (exp.name && exp.name !== name) return null
  if (exp.state === 'done' && exp.file)
    return (
      <div className="export-status export-done" title={exp.credits?.length ? exp.credits.join('\n') : undefined}>
        <div className="g-pair">
          <button className="btn" onClick={() => fetch(`/api/export/reveal?file=${encodeURIComponent(exp.file!)}`, { method: 'POST' })}>
            Show in Finder
          </button>
          <button className="btn" onClick={() => onCopy(exp.file!)} title="Copy the file, to paste into Slack or Figma">
            Copy
          </button>
        </div>
        {!!exp.credits?.length && <p className="g-row muted">Music credits saved next to it</p>}
      </div>
    )
  if (exp.state === 'error')
    return (
      <p className="export-status bad" role="alert">
        Export failed: {exp.error}
      </p>
    )
  if (exp.state === 'cancelled') return <p className="export-status muted">Export cancelled</p>
  return null
}
