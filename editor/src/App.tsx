import { useEffect, useState } from 'react'
import { Preview } from './Preview'
import type { EventsFile } from './types'
import './App.css'

export default function App() {
  const [names, setNames] = useState<string[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [data, setData] = useState<EventsFile | null>(null)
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

  useEffect(() => {
    if (!selected) return
    setData(null)
    fetch(`/recordings/${selected}/events.json`)
      .then((r) => r.json())
      .then(setData)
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
            <li key={n}>
              <button className={n === selected ? 'active' : ''} onClick={() => setSelected(n)}>
                {n}
              </button>
            </li>
          ))}
        </ul>
      </aside>
      <main>
        {error && <p className="error">{error}</p>}
        {data && selected && (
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
            <Preview key={selected} name={selected} data={data} />
          </>
        )}
      </main>
    </div>
  )
}
