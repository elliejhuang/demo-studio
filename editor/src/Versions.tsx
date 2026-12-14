import { useEffect, useRef, useState } from 'react'
import { STATUS_LABEL, type ReviewStatus, type VersionInfo } from './types'

const STATUSES = Object.keys(STATUS_LABEL) as ReviewStatus[]

function ago(iso: string) {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

// Review status picker plus a small version history: save a named snapshot, or go back to one.
export function Versions({
  name,
  status,
  onStatus,
  beforeSnapshot,
  onRestore,
}: {
  name: string
  status: ReviewStatus
  onStatus: (s: ReviewStatus) => void
  beforeSnapshot: () => Promise<boolean>
  onRestore: (n: number) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<VersionInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
  // Naming a new version and confirming a restore happen inline, not in system dialogs.
  const [naming, setNaming] = useState<string | null>(null)
  const [confirmN, setConfirmN] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const root = useRef<HTMLSpanElement>(null)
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
      <select className={`status-pick ${status}`} value={status} onChange={(e) => onStatus(e.target.value as ReviewStatus)} aria-label="Review status" title="Review status">
        {STATUSES.map((s) => (
          <option key={s} value={s}>
            {STATUS_LABEL[s]}
          </option>
        ))}
      </select>
      <button className="btn" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        Versions
      </button>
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
            <p className="muted small">No versions yet. Save one to mark a point you can come back to.</p>
          ) : (
            <ul>
              {list.map((v) => (
                <li key={v.n}>
                  <span className="v-main">
                    <b>v{v.n}</b> {v.label || <i>Untitled</i>}
                    <span className="muted small">
                      {' '}
                      · {ago(v.createdAt)}
                      {v.status ? ` · ${STATUS_LABEL[v.status]}` : ''}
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
