import { useEffect, useRef, useState } from 'react'
import { typingIn } from './keys'
import { STATUS_LABEL, type ReviewStatus, type VersionInfo } from './types'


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

// The review status, quietly. Copy for Claude (in Comments) sets Changes requested and the agent sets In review; this is where
// you mark a video Approved.
export function StatusMenu({ status, onStatus }: { status: ReviewStatus; onStatus: (s: ReviewStatus) => void }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLSpanElement>(null)
  const pick = (s: ReviewStatus) => {
    onStatus(s)
    setOpen(false)
  }
  useEffect(() => {
    if (!open) return
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    // Before anything else hears it: Esc shuts only the menu. (A box being typed in goes first.)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !typingIn(e.target) && (e.preventDefault(), setOpen(false))
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', esc, true)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', esc, true)
    }
  }, [open])
  return (
    <span className="status-quiet" ref={root}>
      <button className={`status-btn ${status}`} onClick={() => setOpen((o) => !o)} aria-haspopup="menu" aria-expanded={open} title="Review status">
        {STATUS_LABEL[status]}
      </button>
      {open && (
        <div className="status-pop" role="menu" aria-label="Review status" title="Copy for Claude, in Comments, sets Changes requested, and the review agent sets In review when it's done.">
          {status !== 'approved' ? (
            <button role="menuitem" onClick={() => pick('approved')}>
              Mark approved
            </button>
          ) : (
            <button role="menuitem" onClick={() => pick('in_review')}>
              Not approved yet
            </button>
          )}
          {status !== 'draft' && (
            <button role="menuitem" onClick={() => pick('draft')}>
              Back to draft
            </button>
          )}
        </div>
      )}
    </span>
  )
}

// A small version history: save a named snapshot, or go back to one (some are kept by themselves: server/autoVersions.ts).
export function VersionList({ name, beforeSnapshot, onRestore, onDone }: { name: string; beforeSnapshot: () => Promise<boolean>; onRestore: (n: number) => Promise<boolean>; onDone: () => void }) {
  const [list, setList] = useState<VersionInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
  // Naming a new version and confirming a restore happen inline, not in system dialogs.
  const [naming, setNaming] = useState<string | null>(null)
  const [confirmN, setConfirmN] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const base = `/api/projects/${encodeURIComponent(name)}/versions`

  const load = () =>
    fetch(base)
      .then((r) => (r.ok ? r.json() : []))
      .then(setList)
      .catch(() => setList([]))
  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name])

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
      if (await onRestore(n)) onDone()
      else setError(`Couldn't restore v${n}. Try again.`)
    } finally {
      setBusy(false)
      setConfirmN(null)
    }
  }

  return (
    <div className="version-list">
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
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return
              e.preventDefault() // only the name, not the panel
              setNaming(null)
            }}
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
                <b>
                  v{v.n}
                  {v.label && !v.auto ? ` ${v.label}` : ''}
                </b>
                <span className="muted" title={v.auto ? v.label : undefined}>
                  {ago(v.createdAt)}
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
  )
}
