import { useEffect, useRef, useState } from 'react'
import { importFile, MEDIA_ACCEPT, MEDIA_HINT, pickMedia } from './importing'
import { HelpGlyph, HelpPopover } from './HelpPopover'
import { Preview } from './Preview'
import { Tooltips } from './Tooltip'
import { fetchDefaultLook } from './defaultLook'
import { migrateProject, type EventsFile, type ProjectFile } from './types'
import './App.css'

interface Loaded {
  saved: ProjectFile | null
  media: Record<string, EventsFile>
}

// A project and every recording its clips use. A project with no saved file yet (a fresh
// recording) and a version 1 or 2 file both edit the one recording with the project's name.
async function loadProject(name: string): Promise<Loaded> {
  // The default look a new project starts with (read once).
  const [raw] = await Promise.all([fetch(`/api/projects/${encodeURIComponent(name)}`).then((r) => (r.ok ? r.json() : null)), fetchDefaultLook()])
  const v3 = raw && raw.version === 3 && Array.isArray(raw.clips)
  const names: string[] = v3 ? [...new Set<string>(raw.clips.map((c: { media: string }) => c.media))] : [name]
  if (!names.length) throw new Error('it has no clips')
  // Layers can show any recording; one that's gone is left out rather than failing the project.
  // Layers and detached clip audio can use any recording; one that's gone is left out.
  const extra = [...(v3 && Array.isArray(raw.layers) ? raw.layers : []), ...(v3 && Array.isArray(raw.edit?.audio) ? raw.edit.audio : [])]
  const layerNames: string[] = [...new Set<string>(extra.map((l: { media?: unknown }) => l?.media).filter((m: unknown): m is string => typeof m === 'string'))]
  const media: Record<string, EventsFile> = {}
  await Promise.all(
    names.map(async (m) => {
      const r = await fetch(`/recordings/${encodeURIComponent(m)}/events.json`)
      if (!r.ok) throw new Error(`its clip "${m}" is missing from recordings/`)
      media[m] = await r.json()
    }),
  )
  await Promise.all(
    layerNames
      .filter((m) => !media[m])
      .map(async (m) => {
        const r = await fetch(`/recordings/${encodeURIComponent(m)}/events.json`).catch(() => null)
        if (r?.ok) media[m] = await r.json()
      }),
  )
  return { saved: raw ? migrateProject(raw, name, media[name]?.video.duration) : null, media }
}

// "?export=<project>" is what headless Chrome loads to render frames for the MP4.
function ExportView({ name }: { name: string }) {
  const [state, setState] = useState<Loaded | null>(null)
  useEffect(() => {
    void loadProject(name).then(setState)
  }, [name])
  return state ? <Preview name={name} media={state.media} saved={state.saved} exportMode /> : null
}

const SIDEBAR_KEY = 'demo-studio:sidebar'

// The sidebar's fold button: a panel with its left column, as in most Mac apps.
function SidebarIcon() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden>
      <rect x="2.75" y="4.25" width="14.5" height="11.5" rx="2.5" />
      <path d="M7.75 4.5v11" />
    </svg>
  )
}

interface ProjectEntry {
  name: string
  clips: number
}

export default function App() {
  const exportName = new URLSearchParams(window.location.search).get('export')
  if (exportName) return <ExportView name={exportName} />
  return (
    <>
      <Studio />
      <Tooltips />
    </>
  )
}

function Studio() {
  const [projects, setProjects] = useState<ProjectEntry[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  // undefined while loading
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined)
  // Which project `loaded` belongs to, so a new pick never renders with the last one's edit.
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [renaming, setRenaming] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [renameError, setRenameError] = useState<string | null>(null)
  const [confirming, setConfirming] = useState<string | null>(null)
  // The right-click menu on a project in the sidebar.
  const [menu, setMenu] = useState<{ name: string; x: number; y: number } | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [titleEditing, setTitleEditing] = useState(false)
  const [titleDraft, setTitleDraft] = useState('')
  const [importing, setImporting] = useState<string | null>(null)
  const [dropping, setDropping] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  // The project list folds away to a slim rail, so the editor gets the room. Remembered.
  // The "How it works" card, and the button it opened from (it sits just above it).
  const [help, setHelp] = useState<DOMRect | null>(null)
  const toggleHelp = (e: React.MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setHelp((h) => (h ? null : r))
  }
  const [sideOpen, setSideOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== 'closed'
    } catch {
      return true
    }
  })
  const toggleSide = () =>
    setSideOpen((o) => {
      try {
        localStorage.setItem(SIDEBAR_KEY, o ? 'closed' : 'open')
      } catch {
        /* private mode: it just isn't remembered */
      }
      return !o
    })

  const refresh = () =>
    fetch('/api/projects')
      .then((r) => r.json())
      .then((list: ProjectEntry[]) => {
        setProjects(list)
        return list
      })

  // Brings video and image files in. One file becomes a project of its own; several (up to
  // 50) become one project with a clip for each, in file-name order.
  const importVideos = async (files: FileList | File[]) => {
    const { list, skipped } = pickMedia(files)
    if (!list.length) {
      setRenameError(MEDIA_HINT)
      return
    }
    setRenameError(null)
    const made: string[] = []
    const errors: string[] = []
    for (let k = 0; k < list.length; k++) {
      setImporting(list.length > 1 ? `${k + 1} of ${list.length}` : list[k].name)
      const r = await importFile(list[k], list.length > 1)
      if ('error' in r) errors.push(r.error)
      else made.push(r.name)
    }
    let open: string | null = made[0] ?? null
    if (made.length > 1) {
      const res = await fetch('/api/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: `${made[0]} and ${made.length - 1} more`, clips: made }),
      }).catch(() => null)
      const body = res ? ((await res.json().catch(() => null)) as { name?: string; error?: string } | null) : null
      if (body?.name) open = body.name
      else errors.push(`The clips were imported, but the project couldn't be made: ${body?.error ?? 'is the editor still running?'}`)
    }
    if (skipped) errors.push(`Only the first 50 files were imported (${skipped} left out).`)
    setImporting(null)
    if (errors.length) setRenameError(errors.join(' '))
    await refresh().catch(() => null)
    if (open) {
      if (selected && (await window.__studioSave?.()) === false) return
      setSelected(open)
    }
  }

  // A file dropped anywhere that doesn't take files (the header, a card, the panel beside the
  // video) would make the browser leave the editor to show it. Those drops do nothing instead.
  useEffect(() => {
    const files = (e: DragEvent) => !!e.dataTransfer && [...e.dataTransfer.types].includes('Files')
    const over = (e: DragEvent) => {
      if (!files(e) || e.defaultPrevented) return
      e.preventDefault()
      e.dataTransfer!.dropEffect = 'none'
    }
    const drop = (e: DragEvent) => {
      if (files(e)) e.preventDefault()
    }
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    return () => {
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
    }
  }, [])

  // The menu closes on Escape, a click anywhere else, scrolling or leaving the window.
  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector('button')?.focus()
    const close = () => setMenu(null)
    const down = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    document.addEventListener('scroll', close, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      document.removeEventListener('scroll', close, true)
    }
  }, [menu])

  useEffect(() => {
    refresh()
      .then((list) => {
        if (list.length) setSelected(list[0].name)
      })
      .catch((e) => setError(String(e)))
  }, [])

  const remove = async (name: string) => {
    setConfirming(null)
    const res = await fetch(`/api/projects/${encodeURIComponent(name)}/trash`, { method: 'POST' }).catch(() => null)
    if (!res || !res.ok) {
      setRenameError(`Couldn't delete "${name}". ${((await res?.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Try again.'}`)
      return
    }
    setRenameError(null)
    const list = await refresh().catch(() => projects.filter((p) => p.name !== name))
    if (selected === name) {
      setSelected(list[0]?.name ?? null)
      if (!list.length) setLoaded(undefined)
    }
  }

  const rename = async (from: string, raw: string) => {
    const to = raw.trim()
    if (!to || to === from) {
      setRenaming(null)
      setRenameError(null)
      return
    }
    // Pending edits go to disk under the old name first, so they move with it.
    if (from === selected && (await window.__studioSave?.()) === false) {
      setRenameError("Your edits couldn't be saved, so the project wasn't renamed. Save them first.")
      return
    }
    const res = await fetch(`/api/projects/${encodeURIComponent(from)}`, {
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
    await refresh().catch(() => null)
    if (selected === from) setSelected(to)
  }

  useEffect(() => {
    if (!selected) return
    setLoaded(undefined)
    setError(null)
    // A slow load for a project you've already clicked away from must not land on the
    // next one: its edit would then be saved under the wrong name.
    let stale = false
    loadProject(selected)
      .then((l) => {
        if (stale) return
        setLoaded(l)
        setLoadedFor(selected)
      })
      .catch((e) => !stale && setError(`Couldn't open "${selected}": ${e instanceof Error ? e.message : String(e)}`))
    return () => {
      stale = true
    }
  }, [selected])

  return (
    <div className={`app ${sideOpen ? '' : 'side-closed'}`}>
      {!sideOpen && (
        <div className="side-rail">
          <button className="side-toggle" onClick={toggleSide} aria-label="Show the project list" aria-expanded={false} title="Show projects">
            <SidebarIcon />
          </button>
          <button className="side-toggle help-btn" onClick={toggleHelp} aria-label="How it works" aria-haspopup="dialog" aria-expanded={!!help} title="How it works">
            <HelpGlyph />
          </button>
        </div>
      )}
      <aside
        className={dropping ? 'dropping' : ''}
        hidden={!sideOpen}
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
        <div className="side-head">
          <h1>Demo Studio</h1>
          <button className="side-toggle" onClick={toggleSide} aria-label="Hide the project list" aria-expanded title="Hide projects">
            <SidebarIcon />
          </button>
        </div>
        <button
          className="import-btn"
          disabled={!!importing}
          onClick={() => fileInput.current?.click()}
          title="Bring in videos, or images as 10-second stills you can zoom and trim. Pick several (up to 50) to make one project with a clip for each. You can also drop files here."
        >
          {importing ? `Importing ${importing}…` : 'Import media'}
        </button>
        <h2>Projects</h2>
        <input
          ref={fileInput}
          type="file"
          accept={MEDIA_ACCEPT}
          multiple
          hidden
          onChange={(e) => {
            if (e.target.files?.length) void importVideos(e.target.files)
            e.target.value = ''
          }}
        />
        {projects.length === 0 && <p className="muted">No projects yet. Make a recording with the recorder, or import videos or images.</p>}
        <ul>
          {projects.map(({ name: n, clips }) => (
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
                    <button className="danger" autoFocus onClick={() => void remove(n)}>
                      Delete
                    </button>
                    <button onClick={() => setConfirming(null)}>Cancel</button>
                  </div>
                ) : (
                  <>
                    <button
                      className="pick"
                      title="Double-click to rename. Right-click for more."
                      aria-haspopup="menu"
                      onClick={() => setSelected(n)}
                      onDoubleClick={() => {
                        setDraft(n)
                        setRenaming(n)
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault()
                        // From the keyboard (Shift-F10, the menu key) there's no pointer, so it opens under the row.
                        const r = e.currentTarget.getBoundingClientRect()
                        const kb = e.clientX === 0 && e.clientY === 0
                        setMenu({ name: n, x: kb ? r.left + 12 : e.clientX, y: kb ? r.bottom : e.clientY })
                      }}
                    >
                      {n}
                      {clips > 1 && <span className="clip-count">{clips} clips</span>}
                    </button>
                  </>
                )
              )}
            </li>
          ))}
        </ul>
        {renameError && <p className="side-error">{renameError}</p>}
        <div className="side-foot">
          <button className="help-link" onClick={toggleHelp} aria-haspopup="dialog" aria-expanded={!!help}>
            <HelpGlyph />
            How it works
          </button>
        </div>
        {menu && (
          <div
            ref={menuRef}
            className="ctx-menu"
            role="menu"
            aria-label={menu.name}
            style={{ left: Math.min(menu.x, window.innerWidth - 168), top: Math.min(menu.y, window.innerHeight - 92) }}
            onKeyDown={(e) => {
              if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
              e.preventDefault()
              const items = [...(menuRef.current?.querySelectorAll('button') ?? [])]
              const at = items.indexOf(document.activeElement as HTMLButtonElement)
              items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
            }}
          >
            <button
              role="menuitem"
              onClick={() => {
                setDraft(menu.name)
                setRenaming(menu.name)
                setMenu(null)
              }}
            >
              Rename
            </button>
            <button
              role="menuitem"
              className="danger"
              onClick={() => {
                setConfirming(menu.name)
                setMenu(null)
              }}
            >
              Delete…
            </button>
          </div>
        )}
      </aside>
      {help && <HelpPopover from={help} onClose={() => setHelp(null)} />}
      <main>
        {error && <p className="error">{error}</p>}
        {loaded && selected && loadedFor === selected && (
          <>
            <Preview
              key={selected}
              name={selected}
              media={loaded.media}
              saved={loaded.saved}
              onProjectsChanged={() => void refresh().catch(() => null)}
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
                    aria-label="Project name"
                  />
                ) : (
                  <button
                    className="title-btn"
                    title={`${selected}. Click to rename`}
                    onClick={() => {
                      setTitleDraft(selected)
                      setTitleEditing(true)
                    }}
                  >
                    <NameParts name={selected} />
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

// A project's name as the title shows it. A long name is cut in the middle, not at the end, so
// a last part in brackets ("Demo (v2)", "… (to post)") always shows.
function NameParts({ name }: { name: string }) {
  const m = name.match(/^(.*\S)(\s+\([^()]*\))$/)
  if (!m) return <span className="t-head">{name}</span>
  return (
    <>
      <span className="t-head">{m[1]}</span>
      <span className="t-tail">{m[2].trim()}</span>
    </>
  )
}
