import { useEffect, useRef, useState } from 'react'
import { Preview } from './Preview'
import { migrateProject, type EventsFile, type ProjectFile } from './types'
import './App.css'

// "?export=<recording>" is what headless Chrome loads to render frames for the MP4.
function ExportView({ name }: { name: string }) {
  const [state, setState] = useState<{ data: EventsFile; saved: ProjectFile | null } | null>(null)
  useEffect(() => {
    const n = encodeURIComponent(name)
    Promise.all([
      fetch(`/recordings/${n}/events.json`).then((r) => r.json()),
      fetch(`/api/projects/${n}`).then((r) => (r.ok ? r.json().then(migrateProject) : null)),
    ]).then(([data, saved]) => setState({ data, saved }))
  }, [name])
  return state ? <Preview name={name} data={state.data} saved={state.saved} exportMode /> : null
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
  // Which recording data and saved belong to, so a new pick never renders with the last one's edit.
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  const [titleEditing, setTitleEditing] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [importing, setImporting] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  // Brings video and image files in as new recordings (an image becomes a still clip). The server converts anything the browser
  // can't play smoothly, so a long file can take a little while.
  const importVideos = async (files: FileList | File[]) => {
    const list = [...files].filter((f) => f.type.startsWith('video/') || f.type.startsWith('image/') || /\.(mp4|mov|m4v|webm|mkv|avi|png|jpe?g|heic|heif|webp|tiff?|bmp)$/i.test(f.name))
    if (!list.length) {
      setRenameError('Drop a video (mp4, mov, m4v, webm, mkv, avi) or an image (png, jpg, heic, webp, tiff, bmp).')
      return
    }
    setRenameError(null)
    let last: string | null = null
    for (const f of list) {
      setImporting(f.name)
      const res = await fetch(`/api/recordings/import?name=${encodeURIComponent(f.name)}`, { method: 'POST', body: f }).catch(() => null)
      const body = res ? ((await res.json().catch(() => null)) as { name?: string; error?: string } | null) : null
      if (!res || !res.ok || !body?.name) {
        setRenameError(`Couldn't import "${f.name}". ${body?.error ?? 'Is the editor still running?'}`)
        continue
      }
      last = body.name
      setNames((ns) => [...ns.filter((n) => n !== body.name), body.name!].sort().reverse())
    }
    setImporting(null)
    if (last) {
      if (selected && (await window.__studioSave?.()) === false) return
      setSelected(last)
    }
  }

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
    setConfirming(null)
    const res = await fetch(`/api/recordings/${encodeURIComponent(name)}`, { method: 'DELETE' }).catch(() => null)
    if (!res || !res.ok) {
      setRenameError(`Couldn't delete "${name}". Try again.`)
      return
    }
    setRenameError(null)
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
    if (from === selected && (await window.__studioSave?.()) === false) {
      setRenameError("Your edits couldn't be saved, so the recording wasn't renamed. Save them first.")
      return
    }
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

  useEffect(() => {
    if (!selected) return
    setData(null)
    setSaved(undefined)
    setError(null)
    const name = encodeURIComponent(selected)
    // A slow load for a recording you've already clicked away from must not land on the
    // next one: its edit would then be saved under the wrong name.
    let stale = false
    Promise.all([
      fetch(`/recordings/${name}/events.json`).then((r) => r.json()),
      fetch(`/api/projects/${name}`).then((r) => (r.ok ? r.json().then(migrateProject) : null)),
    ])
      .then(([events, project]) => {
        if (stale) return
        setData(events)
        setSaved(project)
        setLoadedFor(selected)
      })
      .catch((e) => !stale && setError(`Couldn't open "${selected}": ${e instanceof Error ? e.message : String(e)}`))
    return () => {
      stale = true
    }
  }, [selected])

  return (
    <div className="app">
      <aside
        className={dropping ? 'dropping' : ''}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes('Files')) return
          e.preventDefault()
          setDropping(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false)
        }}
        onDrop={(e) => {
          e.preventDefault()
          setDropping(false)
          if (e.dataTransfer.files.length && !importing) void importVideos(e.dataTransfer.files)
        }}
      >
        <h1>Demo Studio</h1>
        <h2>Recordings</h2>
        <button className="import-btn" disabled={!!importing} onClick={() => fileInput.current?.click()} title="Bring in a video, or an image as a 10-second still you can zoom and trim. You can also drop files here.">
          {importing ? `Importing ${importing}…` : '+ Import video or image'}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept="video/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.heic,.heif"
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void importVideos(e.target.files)
            e.target.value = ''
          }}
        />
        {names.length === 0 && <p className="muted">No recordings yet. Make one with the recorder, or import a video or image.</p>}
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
                confirming === n ? (
                  <div className="confirm-row" onKeyDown={(e) => e.key === 'Escape' && setConfirming(null)}>
                    <span>Move to Trash?</span>
                    <button className="danger" autoFocus onClick={() => void remove(n)}>
                      Delete
                    </button>
                    <button onClick={() => setConfirming(null)}>Cancel</button>
                  </div>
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
                    <button className="del" title="Move to Trash" aria-label={`Delete ${n}`} onClick={() => setConfirming(n)}>
                      ×
                    </button>
                  </>
                )
              )}
            </li>
          ))}
        </ul>
        {renameError && <p className="side-error">{renameError}</p>}
      </aside>
      <main>
        {error && <p className="error">{error}</p>}
        {data && selected && loadedFor === selected && saved !== undefined && (
          <>
            <Preview
              key={selected}
              name={selected}
              data={data}
              saved={saved}
              title={
                titleEditing ? (
                  <input
                    className="title-input"
                    autoFocus
                    value={titleDraft}
                    onChange={(e) => setTitleDraft(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onBlur={() => setTitleEditing(false)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void rename(selected, titleDraft).then(() => setTitleEditing(false))
                      if (e.key === 'Escape') setTitleEditing(false)
                    }}
                    aria-label="Recording name"
                  />
                ) : (
                  <button
                    className="title-btn"
                    title="Click to rename"
                    onClick={() => {
                      setTitleDraft(selected)
                      setTitleEditing(true)
                    }}
                  >
                    {selected}
                  </button>
                )
              }
            />
          </>
        )}
      </main>
    </div>
  )
}
