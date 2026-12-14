import { useEffect, useState } from 'react'
import { Preview } from './Preview'
import type { EventsFile, ProjectFile } from './types'
import './App.css'

export default function App() {
  const [names, setNames] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [data, setData] = useState<EventsFile | null>(null)
  // undefined while loading, null when this recording has nothing saved yet
  const [saved, setSaved] = useState<ProjectFile | null | undefined>(undefined)
  const [resetCount, setResetCount] = useState(0)
  const [error, setError] = useState<string | null>(null)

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
              <button className="pick" onClick={() => setSelected(n)}>
                {n}
              </button>
              <button className="del" title="Move to Trash" aria-label={`Delete ${n}`} onClick={() => remove(n)}>
                ×
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <main>
        {error && <p className="error">{error}</p>}
        {data && selected && saved !== undefined && (
          <>
            <header>
              <strong>{data.source.app ?? data.source.kind}</strong>
              {data.source.title && <span> · {data.source.title}</span>}
              <span className="muted">
                {' '}
                · {data.video.width}×{data.video.height} · {data.video.duration.toFixed(1)}s ·{' '}
                {data.stats.clicks} clicks · {data.stats.cursorSamples} cursor samples
              </span>
            </header>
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
