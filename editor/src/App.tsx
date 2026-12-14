import { useEffect, useState } from 'react'
import { Preview } from './Preview'
import type { EventsFile, ProjectFile } from './types'
import './App.css'

// "?export=<recording>" is what headless Chrome loads to render frames for the MP4.
function ExportView({ name }: { name: string }) {
  const [state, setState] = useState<{ data: EventsFile; saved: ProjectFile | null } | null>(null)
  useEffect(() => {
    const n = encodeURIComponent(name)
    Promise.all([
      fetch(`/recordings/${n}/events.json`).then((r) => r.json()),
      fetch(`/api/projects/${n}`).then((r) => (r.ok ? (r.json() as Promise<ProjectFile>) : null)),
    ]).then(([data, saved]) => setState({ data, saved }))
  }, [name])
  return state ? <Preview name={name} data={state.data} saved={state.saved} onReset={() => {}} exportMode /> : null
}

export default function App() {
  const exportName = new URLSearchParams(window.location.search).get('export')
  if (exportName) return <ExportView name={exportName} />
  return <Studio />
}

function Studio() {
  const [names, setNames] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [data, setData] = useState<EventsFile | null>(null)
  // undefined while loading, null when this recording has nothing saved yet
  const [saved, setSaved] = useState<ProjectFile | null | undefined>(undefined)
  const [resetCount, setResetCount] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/api/recordings')
      .then((r) => r.json())
      .then((list: string[]) => {
        setNames(list)
        if (list.length) setSelected(list[0])
      })
      .catch((e) => setError(String(e)))
  }, [])

  const remove = async (name: string) => {
    if (!window.confirm(`Move "${name}" to the Trash?\n\nThe video and its click log go with it.`)) return
    const res = await fetch(`/api/recordings/${encodeURIComponent(name)}`, { method: 'DELETE' })
    if (!res.ok) {
      setError(`Couldn't delete ${name}`)
      return
    }
    void fetch(`/api/projects/${encodeURIComponent(name)}`, { method: 'DELETE' })
    const rest = names.filter((n) => n !== name)
    setNames(rest)
    if (selected === name) {
      setSelected(rest[0] ?? null)
      if (!rest.length) setData(null)
    }
  }

  const rename = async (from: string, raw: string) => {
    const to = raw.trim()
    if (!to || to === from) {
      setRenaming(null)
      setRenameError(null)
      return
    }
    // Pending edits go to disk under the old name first, so they move with the folder.
    if (from === selected) await window.__studioSave?.()
    const res = await fetch(`/api/recordings/${encodeURIComponent(from)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to }),
    })
    if (!res.ok) {
      setRenameError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't rename")
      return
    }
    setRenaming(null)
    setRenameError(null)
    setNames((list) => list.map((n) => (n === from ? to : n)).sort().reverse())
    if (selected === from) setSelected(to)
  }

  const resetEdits = async (name: string) => {
    await fetch(`/api/projects/${encodeURIComponent(name)}`, { method: 'DELETE' })
    setSaved(null)
    setResetCount((n) => n + 1)
  }

  useEffect(() => {
    if (!selected) return
    setData(null)
    setSaved(undefined)
    const name = encodeURIComponent(selected)
    Promise.all([
      fetch(`/recordings/${name}/events.json`).then((r) => r.json()),
      fetch(`/api/projects/${name}`).then((r) => (r.ok ? (r.json() as Promise<ProjectFile>) : null)),
    ])
      .then(([events, project]) => {
        setData(events)
        setSaved(project)
      })
      .catch((e) => setError(String(e)))
  }, [selected])

  return (
    <div className="app">
      <aside>
        <h1>Demo Studio</h1>
        <h2>Recordings</h2>
        {names.length === 0 && <p className="muted">No recordings yet. Make one with the recorder.</p>}
        <ul>
          {names.map((n) => (
            <li key={n} className={n === selected ? 'active' : ''}>
              {renaming === n ? (
                <input
                  className="name-input"
                  autoFocus
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onBlur={() => {
                    setRenaming(null)
                    setRenameError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void rename(n, draft)
                    if (e.key === 'Escape') {
                      setRenaming(null)
                      setRenameError(null)
                    }
                  }}
                  aria-label={`Rename ${n}`}
                />
              ) : (
                <>
                  <button
                    className="pick"
                    onClick={() => setSelected(n)}
                    onDoubleClick={() => {
                      setDraft(n)
                      setRenaming(n)
                    }}
                  >
                    {n}
                  </button>
                  <button
                    className="rename"
                    title="Rename"
                    aria-label={`Rename ${n}`}
                    onClick={() => {
                      setDraft(n)
                      setRenaming(n)
                    }}
                  >
                    ✎
                  </button>
                  <button className="del" title="Move to Trash" aria-label={`Delete ${n}`} onClick={() => remove(n)}>
                    ×
                  </button>
                </>
              )}
            </li>
          ))}
        </ul>
        {renameError && <p className="side-error">{renameError}</p>}
      </aside>
      <main>
        {error && <p className="error">{error}</p>}
        {data && selected && saved !== undefined && (
          <>
            <Preview
              key={`${selected}-${resetCount}`}
              name={selected}
              data={data}
              saved={saved}
              onReset={() => resetEdits(selected)}
            />
          </>
        )}
      </main>
    </div>
  )
}
