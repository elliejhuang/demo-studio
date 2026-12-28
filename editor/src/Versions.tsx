import { useEffect, useRef, useState } from 'react'
import { STATUS_LABEL, type ReviewStatus, type VersionInfo } from './types'
import { HistoryGlyph } from './ui'


function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
}

// " · 13:10 · 208 clips"
function sizeText(v: VersionInfo) {
  const s = Math.round(v.seconds ?? 0)
  return `${s ? ` · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : ''}${v.clips ? ` · ${v.clips} clip${v.clips === 1 ? '' : 's'}` : ''}`
}

// Review status picker plus a small version history: save a named snapshot, or go back to one (some are kept by themselves: server/autoVersions.ts).
export function Versions({
  name,
  status,
  onStatus,
  beforeSnapshot,
  onRestore,
  compact = false,
}: {
  name: string
  status: ReviewStatus
  onStatus: (s: ReviewStatus) => void
  beforeSnapshot: () => Promise<boolean>
  onRestore: (n: number) => Promise<boolean>
  // In the slim column beside the video: the status is just its dot, Versions just a clock.
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<VersionInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
  // Naming a new version and confirming a restore happen inline, not in system dialogs.
  const [naming, setNaming] = useState<string | null>(null)
  const [confirmN, setConfirmN] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLSpanElement>(null)
  const [statusOpen, setStatusOpen] = useState(false)
  const statusRoot = useRef<HTMLSpanElement>(null)
  const pick = (s: ReviewStatus) => {
    onStatus(s)
    setStatusOpen(false)
  }
  useEffect(() => {
    if (!statusOpen) return
    const away = (e: PointerEvent) => {
      if (!statusRoot.current?.contains(e.target as Node)) setStatusOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setStatusOpen(false)
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', esc)
    }
  }, [statusOpen])
  const base = `/api/projects/${encodeURIComponent(name)}/versions`

  const load = () =>
    fetch(base)
      .then((r) => (r.ok ? r.json() : []))
      .then(setList)
      .catch(() => setList([]))

  useEffect(() => {
    setList(null)
    setOpen(false)
  }, [name])
  useEffect(() => {
    if (open) return
    setNaming(null)
    setConfirmN(null)
    setError(null)
  }, [open])

  useEffect(() => {
    if (!open) return
    void load()
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if ((e.target as HTMLElement).tagName === 'INPUT') return // the name field handles its own Escape
      setOpen(false)
    }
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', esc)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, name])

  const snapshot = async (label: string) => {
    setBusy(true)
    setError(null)
    try {
      if (!(await beforeSnapshot())) {
        setError("Your edits couldn't be saved, so no version was made.")
        return
      }
      const res = await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label: label.trim() }) }).catch(() => null)
      if (!res?.ok) {
        setError("Couldn't save the version. Try again.")
        return
      }
      setNaming(null)
      await load()
    } finally {
      setBusy(false)
    }
  }

  const restore = async (n: number) => {
    setBusy(true)
    setError(null)
    try {
      if (await onRestore(n)) setOpen(false)
      else setError(`Couldn't restore v${n}. Try again.`)
    } finally {
      setBusy(false)
      setConfirmN(null)
    }
  }

  return (
    <span className="versions" ref={root}>
      {/* The review status, quietly. Copy for Claude (in Comments) sets Changes requested and the
          agent sets In review; this is where you mark a video Approved. */}
      <span className="status-quiet" ref={statusRoot}>
        <button
          className={`status-btn ${status}${compact ? ' side-icon quiet' : ''}`}
          onClick={() => setStatusOpen((o) => !o)}
          aria-haspopup="menu"
          aria-expanded={statusOpen}
          aria-label={compact ? `Review status: ${STATUS_LABEL[status]}` : undefined}
          title={compact ? `Review status: ${STATUS_LABEL[status]}` : 'Review status'}
        >
          <span className="status-dot" aria-hidden />
          {!compact && STATUS_LABEL[status]}
        </button>
        {statusOpen && (
          <div className="status-pop" role="menu" aria-label="Review status">
            {status !== 'approved' ? (
              <button role="menuitem" className="btn primary" onClick={() => pick('approved')}>
                Mark approved
              </button>
            ) : (
              <button role="menuitem" className="btn" onClick={() => pick('in_review')}>
                Not approved yet
              </button>
            )}
            <p className="muted small">A new comment sets Changes requested by itself, and the review agent sets In review when it's done.</p>
            {status !== 'draft' && (
              <button role="menuitem" className="link-btn" onClick={() => pick('draft')}>
                Back to draft
              </button>
            )}
          </div>
        )}
      </span>
      {compact ? (
        <button className="side-icon" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-label="Versions" title="Versions">
          <HistoryGlyph />
        </button>
      ) : (
        <button className="btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          Versions
        </button>
      )}
      {open && (
        <div className="versions-pop" role="dialog" aria-label="Version history">
          {naming === null ? (
            <button className="btn primary" disabled={busy} onClick={() => setNaming('')}>
              Save version
            </button>
          ) : (
            <form
              className="v-name"
              onSubmit={(e) => {
                e.preventDefault()
                void snapshot(naming)
              }}
            >
              <input
                className="text"
                autoFocus
                value={naming}
                maxLength={120}
                placeholder="Name this version (optional)"
                aria-label="Version name"
                onChange={(e) => setNaming(e.target.value)}
                onKeyDown={(e) => e.key === 'Escape' && setNaming(null)}
              />
              <button className="btn primary" type="submit" disabled={busy}>
                Save
              </button>
              <button className="btn" type="button" onClick={() => setNaming(null)}>
                Cancel
              </button>
            </form>
          )}
          {error && <p className="small bad">{error}</p>}
          {list === null ? (
            <p className="muted small">Loading…</p>
          ) : list.length === 0 ? (
            <p className="muted small">No versions yet. One is kept by itself when you start editing, and every 10 minutes after that.</p>
          ) : (
            <ul>
              {list.map((v) => (
                <li key={v.n}>
                  <span className="v-main">
                    <b>v{v.n}</b> {v.label || <i>Untitled</i>}
                    <span className="muted small">
                      {' '}
                      · {ago(v.createdAt)}
                      {sizeText(v)}
                      {v.status && !v.auto ? ` · ${STATUS_LABEL[v.status]}` : ''}
                    </span>
                  </span>
                  {confirmN === v.n ? (
                    <span className="v-confirm">
                      <button className="btn primary" autoFocus disabled={busy} onClick={() => void restore(v.n)} title="Your current edit is replaced. Undo brings it back.">
                        Replace current
                      </button>
                      <button className="btn" onClick={() => setConfirmN(null)}>
                        Cancel
                      </button>
                    </span>
                  ) : (
                    <button className="btn" disabled={busy} onClick={() => setConfirmN(v.n)}>
                      Restore
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </span>
  )
}
