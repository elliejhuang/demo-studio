import { useRef } from 'react'
import { CrossGlyph } from './ui'

interface Run {
  done?: number
  total?: number
  phase?: 'audio' | 'gif'
}

// How long is left, from the speed since this page first saw the export running. Nothing until
// there's enough of it to go on.
export function timeLeft(first: { at: number; done: number }, now: number, done: number, total: number): string | null {
  const secs = (now - first.at) / 1000
  const made = done - first.done
  if (secs < 15 || made < Math.max(30, total * 0.01)) return null
  const left = ((total - done) / made) * secs
  return left < 50 ? 'under a minute left' : `about ${Math.round(left / 60)} min left`
}

// The export under way, in Export's own slot beside the video: how far it is, in a ring. Pointing
// at it (or reaching it with Tab) shows the cross that cancels.
export function ExportRun({ exp }: { exp: Run }) {
  const first = useRef({ at: Date.now(), done: exp.done ?? 0 })
  const share = exp.phase ? 1 : exp.total ? (exp.done ?? 0) / exp.total : 0
  const pct = exp.phase ? 99 : Math.min(99, Math.round(share * 100))
  const left = exp.phase || !exp.total ? null : timeLeft(first.current, Date.now(), exp.done ?? 0, exp.total)
  const what = exp.phase === 'audio' ? 'Adding audio' : exp.phase === 'gif' ? 'Making the GIF' : `Exporting ${pct}%${left ? `, ${left}` : ''}`
  return (
    <button className="side-icon export-run" onClick={() => fetch('/api/export', { method: 'DELETE' })} aria-label="Cancel export" title={`${what}. Click to cancel`}>
      <svg className="export-ring" viewBox="0 0 32 32" aria-hidden>
        <circle cx="16" cy="16" r="14.5" pathLength={100} strokeDasharray={100} strokeDashoffset={100 - share * 100} />
      </svg>
      <span className="export-pct" aria-hidden>
        {pct}%
      </span>
      <span className="export-cross">
        <CrossGlyph />
      </span>
    </button>
  )
}
