import { useCallback, useEffect, useRef, useState } from 'react'
import { FirstRun } from './FirstRun'
import { importFile, MEDIA_ACCEPT, MEDIA_HINT, pickMedia } from './importing'
import { GlassIcon } from './glassIcons'
import { BOTH_SIDES } from './glassPlace'
import { HelpPopover } from './HelpPopover'
import { Preview } from './Preview'
import { ProjectList } from './ProjectList'
import type { ProjectEntry } from './ProjectThumb'
import { Tooltips } from './Tooltip'
import { readEvents } from './cover'
import { fetchDefaultLook } from './defaultLook'
import { ProjectGuard } from './ProjectGuard'
import { useAway, useNarrow } from './useNarrow'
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
      const d = await readEvents(m)
      if (!d) throw new Error(`its clip "${m}" is missing from recordings/`)
      media[m] = d
    }),
  )
  await Promise.all(
    layerNames
      .filter((m) => !media[m])
      .map(async (m) => {
        const d = await readEvents(m).catch(() => null)
        if (d) media[m] = d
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
  // The list has arrived: until then nothing says there are no projects.
  const [listed, setListed] = useState(false)
  const [selected, setSelected] = useState<string | null>(null)
  // undefined while loading
  const [loaded, setLoaded] = useState<Loaded | undefined>(undefined)
  // Which project `loaded` belongs to, so a new pick never renders with the last one's edit.
  const [loadedFor, setLoadedFor] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [renameError, setRenameError] = useState<string | null>(null)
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
  const [folderHost, setFolderHost] = useState<HTMLElement | null>(null) // where the list puts New folder
  const [sideOpen, setSideOpen] = useState(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== 'closed'
    } catch {
      return true
    }
  })
  // In a narrow window the list starts folded and opens over the video, whatever you chose for a wide one.
  const narrow = useNarrow()
  const [peek, setPeek] = useState(false)
  if (!narrow && peek) setPeek(false)
  const folded = narrow && projects.length > 0
  const listOpen = folded ? peek : sideOpen
  useAway(folded && peek, useCallback(() => setPeek(false), []))
  const toggleSide = () =>
    folded ? setPeek((o) => !o) : setSideOpen((o) => {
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
        setListed(true)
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

  useEffect(() => {
    refresh()
      .then((list) => {
        // A link can name the project (?project=Name); otherwise the one last edited opens.
        const asked = new URLSearchParams(window.location.search).get('project')
        if (list.length) setSelected((list.find((p) => p.name === asked) ?? list[0]).name)
      })
      .catch((e) => setError(String(e)))
  }, [])

  // The address follows the open project, so a refresh comes back to it and the address can be
  // kept as a link to it.
  useEffect(() => {
    if (!selected) return
    const url = new URL(window.location.href)
    if (url.searchParams.get('project') === selected) return
    url.searchParams.set('project', selected)
    window.history.replaceState(window.history.state, '', url)
  }, [selected])

  const remove = async (name: string) => {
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

  // Whether it now has the name (or there was nothing to change).
  const rename = async (from: string, raw: string): Promise<boolean> => {
    const to = raw.trim()
    if (!to || to === from) {
      setRenameError(null)
      return true
    }
    // Pending edits go to disk under the old name first, so they move with it.
    if (from === selected && (await window.__studioSave?.()) === false) {
      setRenameError("Your edits couldn't be saved, so the project wasn't renamed. Save them first.")
      return false
    }
    const res = await fetch(`/api/projects/${encodeURIComponent(from)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to }),
    })
    if (!res.ok) {
      setRenameError(((await res.json().catch(() => null)) as { error?: string } | null)?.error ?? "Couldn't rename")
      return false
    }
    setRenameError(null)
    await refresh().catch(() => null)
    if (selected === from) setSelected(to)
    return true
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

  // The one button that opens and closes the projects, in the same spot either way: at the top of the list, or of the tools.
  const projectsButton = (
    <button className={`btn side-toggle${listOpen ? ' on' : ''}`} onClick={toggleSide} aria-label={listOpen ? 'Hide the project list' : 'Show the project list'} aria-expanded={listOpen} title={listOpen ? 'Hide projects' : 'Show projects'}>
      <GlassIcon n="side" />
      Projects
    </button>
  )
  const helpButton = (
    <button type="button" className="g-icon-btn help-btn" onClick={toggleHelp} aria-label="How it works" aria-haspopup="dialog" aria-expanded={!!help} title="How it works">
      <GlassIcon n="help" />
    </button>
  )
  const open = !!loaded && !!selected && loadedFor === selected
  return (
    <div className={`app ${listOpen && !folded ? '' : 'side-closed'}${folded && listOpen ? ' side-over' : ''}`}>
      <aside
        className={`projects${dropping ? ' dropping' : ''}`}
        aria-label="Projects"
        hidden={!listOpen}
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
        <div className="side-head">{projectsButton}</div>
        <div className="side-tools">
          <button
            className="btn import-btn"
            disabled={!!importing}
            onClick={() => fileInput.current?.click()}
            title="Bring in videos, or images as 10-second stills you can zoom and trim. Pick several (up to 50) to make one project with a clip for each. You can also drop files here."
          >
            <GlassIcon n="import" />
            {importing ? 'Importing…' : 'Import'}
          </button>
          <span className="new-folder-host" ref={setFolderHost} />
        </div>
        {importing && <p className="side-note" role="status">{importing}</p>}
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
        <ProjectList folderHost={folderHost} projects={projects} selected={selected} onSelect={(n) => (setSelected(n), setPeek(false))} onRename={rename} onRemove={(n) => void remove(n)} onError={setRenameError} />
        {renameError && <p className="side-error">{renameError}</p>}
      </aside>
      {help && <HelpPopover from={help} onClose={() => setHelp(null)} />}
      <main>
        {/* Until a project is open there's no left column for these to sit in. */}
        {!open && (
          <div className="g-bare">
            {(!listOpen || folded) && projectsButton}
            {helpButton}
          </div>
        )}
        {error && <p className="error">{error}</p>}
        {listed && !projects.length && <FirstRun importing={importing} onPick={() => fileInput.current?.click()} onFiles={(f) => void importVideos(f)} />}
        {loaded && selected && loadedFor === selected && (
          <>
            <ProjectGuard key={selected} name={selected}>
              <Preview
                name={selected}
                media={loaded.media}
                saved={loaded.saved}
                projectsButton={!listOpen || folded ? projectsButton : undefined}
                helpButton={helpButton}
                listOpen={listOpen && !folded}
                onDockOpen={() => window.innerWidth < BOTH_SIDES && setSideOpen(false)}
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
                        if (e.key === 'Escape') {
                          e.preventDefault() // only the name: an open panel stays
                          setTitleEditing(false)
                        }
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
            </ProjectGuard>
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
