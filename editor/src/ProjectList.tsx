// The sidebar's project list: each project with a small picture of it, and folders that open and
// close like a drop-down. A project goes into a folder by dragging it there or from its right-click menu.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cleanFolders, folderOf, freeName, groupProjects, moveProject, type Folder } from './folders'
import { GlassIcon } from './glassIcons'
import { Thumb, type ProjectEntry } from './ProjectThumb'
import './projectlist.css'

const DRAG = 'application/x-demo-studio-project'
const CLOSED_KEY = 'demo-studio:closed-folders'

function readClosed(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(CLOSED_KEY) ?? '[]')
    return Array.isArray(v) ? v : []
  } catch {
    return []
  }
}

type Menu = { kind: 'project' | 'folder'; id: string; x: number; y: number }

interface Props {
  folderHost: HTMLElement | null // where New folder is drawn, beside Import
  projects: ProjectEntry[]
  selected: string | null
  onSelect: (name: string) => void
  onRename: (from: string, to: string) => Promise<boolean> // false: it wasn't renamed, keep the box open
  onRemove: (name: string) => void
  onError: (message: string | null) => void
}

export function ProjectList({ folderHost, projects, selected, onSelect, onRename, onRemove, onError }: Props) {
  const [folders, setFolders] = useState<Folder[]>([])
  const [ready, setReady] = useState(false)
  const [failed, setFailed] = useState(false) // the list still shows, without folders
  const [closed, setClosed] = useState<string[]>(readClosed)
  const [renaming, setRenaming] = useState<{ kind: Menu['kind']; id: string } | null>(null)
  const [draft, setDraft] = useState('')
  const [confirming, setConfirming] = useState<string | null>(null)
  const [menu, setMenu] = useState<Menu | null>(null)
  const [over, setOver] = useState<string | null>(null) // the folder a dragged project is over ('' = out of folders)
  const [dragging, setDragging] = useState<string | null>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  // Read again whenever the list is, so a rename or delete (which the server applies to the folders) shows.
  const load = () =>
    fetch('/api/project-folders')
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('folders'))))
      .then((v) => {
        setFolders(cleanFolders(v))
        setReady(true)
      })
  const saving = useRef<Promise<unknown>>(Promise.resolve())
  useEffect(() => {
    void saving.current.then(load).catch(() => setFailed(true))
  }, [projects])

  // Saved one after another, so a quick second change can't be overtaken by the first.
  const save = (next: Folder[]) => {
    setFolders(next)
    onError(null)
    saving.current = saving.current.then(async () => {
      const res = await fetch('/api/project-folders', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) }).catch(() => null)
      if (res?.ok) return
      onError("Couldn't save the folders. Is the editor still running?")
      await load().catch(() => null)
    })
  }
  const setOpen = (id: string, open: boolean) =>
    setClosed((c) => {
      const next = open ? c.filter((x) => x !== id) : [...c.filter((x) => x !== id), id]
      try {
        localStorage.setItem(CLOSED_KEY, JSON.stringify(next))
      } catch {
        /* private mode: it just isn't remembered */
      }
      return next
    })
  const startRename = (kind: Menu['kind'], id: string, name: string) => {
    setDraft(name)
    setRenaming({ kind, id })
  }
  const addFolder = (project?: string) => {
    const f: Folder = { id: crypto.randomUUID(), name: freeName(folders), projects: [] }
    const next = [...folders, f]
    save(project ? moveProject(next, project, f.id) : next)
    startRename('folder', f.id, f.name)
  }
  const move = (project: string, to: string | null) => {
    if ((folderOf(folders, project)?.id ?? null) === to) return
    save(moveProject(folders, project, to))
    if (to) setOpen(to, true)
  }
  const stopRename = () => {
    setRenaming(null)
    onError(null)
  }

  // The menu closes on Escape, a click anywhere else, scrolling or leaving the window.
  useEffect(() => {
    if (!menu) return
    menuRef.current?.querySelector('button')?.focus({ preventScroll: true })
    const close = () => setMenu(null)
    const down = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) close()
    }
    const scroll = (e: Event) => {
      if (!menuRef.current?.contains(e.target as Node)) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        close()
      }
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true) // before an open panel's own
    window.addEventListener('blur', close)
    window.addEventListener('resize', close)
    document.addEventListener('scroll', scroll, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('blur', close)
      window.removeEventListener('resize', close)
      document.removeEventListener('scroll', scroll, true)
    }
  }, [menu])
  const openMenu = (kind: Menu['kind'], id: string) => (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault()
    // From the keyboard (Shift-F10, the menu key) there's no pointer, so it opens under the row.
    const r = e.currentTarget.getBoundingClientRect()
    const kb = e.clientX === 0 && e.clientY === 0
    setMenu({ kind, id, x: kb ? r.left + 12 : e.clientX, y: kb ? r.bottom : e.clientY })
  }

  // Where a dragged project can land: a folder (its id), or out of every folder ('').
  const target = (id: string) => ({
    onDragOver: (e: React.DragEvent) => {
      if (!e.dataTransfer.types.includes(DRAG)) return
      e.preventDefault()
      e.stopPropagation()
      e.dataTransfer.dropEffect = 'move' as const
      if (over !== id) setOver(id)
    },
    onDragLeave: (e: React.DragEvent) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === id ? null : o))
    },
    onDrop: (e: React.DragEvent) => {
      const name = e.dataTransfer.getData(DRAG)
      if (!name) return
      e.preventDefault()
      e.stopPropagation()
      setOver(null)
      setDragging(null)
      move(name, id || null)
    },
  })

  const { groups, loose } = groupProjects(projects, folders)

  const row = (p: ProjectEntry) => {
    const n = p.name
    return (
      <li key={n} className={`${n === selected ? 'active' : ''}${dragging === n ? ' dragging' : ''}`}>
        {renaming?.kind === 'project' && renaming.id === n ? (
          <input
            className="name-input"
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            onBlur={stopRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void onRename(n, draft).then((ok) => ok && setRenaming(null))
              if (e.key === 'Escape') {
                e.preventDefault() // only the name: an open panel stays
                stopRename()
              }
            }}
            aria-label={`Rename ${n}`}
          />
        ) : confirming === n ? (
          <div className="confirm-row" onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), setConfirming(null))}>
            <button onClick={() => setConfirming(null)}>Cancel</button>
            <button
              className="danger"
              autoFocus
              onClick={() => {
                setConfirming(null)
                onRemove(n)
              }}
            >
              Delete
            </button>
          </div>
        ) : (
          <button
            className="pick"
            title={`${n}${p.clips > 1 ? ` (${p.clips} clips)` : ''}. Double-click to rename. Right-click for more. Drag into a folder.`}
            aria-haspopup="menu"
            aria-current={n === selected ? 'true' : undefined}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData(DRAG, n)
              e.dataTransfer.effectAllowed = 'move'
              setDragging(n)
            }}
            onDragEnd={() => {
              setDragging(null)
              setOver(null)
            }}
            onClick={() => onSelect(n)}
            onDoubleClick={() => startRename('project', n, n)}
            onContextMenu={openMenu('project', n)}
          >
            <Thumb p={p} />
            <span className="pick-name">{n}</span>
          </button>
        )}
      </li>
    )
  }

  const inFolder = menu?.kind === 'project' ? folderOf(folders, menu.id) : undefined
  const others = [...folders].filter((f) => f.id !== inFolder?.id).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
  const item = (label: string, run: () => void, danger = false) => (
    <button
      key={label}
      role="menuitem"
      className={danger ? 'danger' : undefined}
      onClick={() => {
        setMenu(null)
        run()
      }}
    >
      <span>{label}</span>
    </button>
  )
  const menuH = menu?.kind === 'project' ? Math.min(360, 112 + (others.length + (inFolder ? 1 : 0)) * 30) : 72

  return (
    <>
      {folderHost &&
        createPortal(
          <button className="btn new-folder" disabled={!ready} onClick={() => addFolder()} aria-label="New folder">
            <GlassIcon n="plus" />
            New folder
          </button>,
          folderHost,
        )}
      {projects.length === 0 && <p className="muted">Your projects will show up here.</p>}
      <ul className={over === '' && dragging && folderOf(folders, dragging) ? 'drop-out' : undefined} {...target('')}>
        {/* Nothing until the folders are in, so the rows don't jump when they land. */}
        {groups.map(({ folder: f, items }) => {
          const open = !closed.includes(f.id)
          const holds = !open && items.some((p) => p.name === selected)
          return (
            <li key={f.id} className={`folder${over === f.id ? ' drop-in' : ''}`} {...target(f.id)}>
              {renaming?.kind === 'folder' && renaming.id === f.id ? (
                <input
                  className="name-input"
                  autoFocus
                  maxLength={60}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  // Clicking away keeps what was typed; Escape doesn't.
                  onBlur={() => {
                    if (draft.trim() && draft.trim() !== f.name) save(folders.map((x) => (x.id === f.id ? { ...x, name: draft.trim() } : x)))
                    setRenaming(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') {
                      e.preventDefault()
                      setRenaming(null)
                    }
                  }}
                  aria-label={`Rename folder ${f.name}`}
                />
              ) : (
                <button
                  className={`folder-head${holds ? ' holds' : ''}`}
                  aria-expanded={open}
                  title={`${f.name}. Double-click to rename. Right-click for more.`}
                  onClick={() => setOpen(f.id, !open)}
                  onDoubleClick={() => startRename('folder', f.id, f.name)}
                  onContextMenu={openMenu('folder', f.id)}
                >
                  <svg viewBox="0 0 16 16" className="folder-chev" aria-hidden>
                    <path d="M6 4l4 4-4 4" />
                  </svg>
                  <span className="folder-name">{f.name}</span>
                  <span className="folder-count">{items.length}</span>
                </button>
              )}
              {open && <ul aria-label={f.name}>{items.length ? items.map(row) : <li className="folder-empty">Drag projects here</li>}</ul>}
            </li>
          )
        })}
        {(ready || failed) && loose.map(row)}
      </ul>
      {menu && (
        <div
          ref={menuRef}
          className="ctx-menu project-menu"
          role="menu"
          aria-label={menu.kind === 'project' ? menu.id : (folders.find((f) => f.id === menu.id)?.name ?? 'Folder')}
          style={{ left: Math.min(menu.x, window.innerWidth - 232), top: Math.max(8, Math.min(menu.y, window.innerHeight - menuH - 8)) }}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            const items = [...(menuRef.current?.querySelectorAll('button') ?? [])]
            const at = items.indexOf(document.activeElement as HTMLButtonElement)
            items[(at + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus()
          }}
        >
          {menu.kind === 'project' ? (
            <>
              {item('Rename', () => startRename('project', menu.id, menu.id))}
              <hr className="ctx-sep" />
              {others.map((f) => (
                <button
                  key={f.id}
                  role="menuitem"
                  onClick={() => {
                    setMenu(null)
                    move(menu.id, f.id)
                  }}
                >
                  <span>Move to {f.name}</span>
                </button>
              ))}
              {ready && item('Move to new folder', () => addFolder(menu.id))}
              {inFolder && item(`Take out of ${inFolder.name}`, () => move(menu.id, null))}
              <hr className="ctx-sep" />
              {item('Delete…', () => setConfirming(menu.id), true)}
            </>
          ) : (
            <>
              {item('Rename', () => startRename('folder', menu.id, folders.find((f) => f.id === menu.id)?.name ?? ''))}
              {item('Ungroup', () => save(folders.filter((f) => f.id !== menu.id)))}
            </>
          )}
        </div>
      )}
    </>
  )
}
