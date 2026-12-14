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
  beforeSnapshot: () => Promise<void>
  onRestore: (n: number) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [list, setList] = useState<VersionInfo[] | null>(null)
  const [busy, setBusy] = useState(false)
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
    if (!open) return
    void load()
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('pointerdown', away)
    window.addEventListener('keydown', esc)
    return () => {
      window.removeEventListener('pointerdown', away)
      window.removeEventListener('keydown', esc)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, name])

  const snapshot = async () => {
    const label = window.prompt('Name this version (optional)', '')
    if (label === null) return
    setBusy(true)
    try {
      await beforeSnapshot()
      await fetch(base, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ label }) })
      await load()
    } finally {
      setBusy(false)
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
          <button className="btn primary" disabled={busy} onClick={() => void snapshot()}>
            Save version
          </button>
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
                  <button
                    className="btn"
                    disabled={busy}
                    onClick={async () => {
                      if (!window.confirm(`Go back to v${v.n}? Your current edits are replaced (save a version first to keep them).`)) return
                      setBusy(true)
                      try {
                        await onRestore(v.n)
                      } finally {
                        setBusy(false)
                      }
                    }}
                  >
                    Restore
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </span>
  )
}
