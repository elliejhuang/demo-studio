// Folders in the sidebar's project list: a named group that opens and closes. A project is in one
// folder or none. Saved in projects/.folders.json, by project name (a rename moves the name along).
export interface Folder {
  id: string
  name: string
  projects: string[]
}

export const MAX_FOLDER_NAME = 60

// Whatever was saved or sent, as folders that hold together: names filled in and trimmed, ids once
// each, and no project in two folders (the first one keeps it).
export function cleanFolders(raw: unknown): Folder[] {
  const list = Array.isArray(raw) ? raw : []
  const ids = new Set<string>()
  const placed = new Set<string>()
  const out: Folder[] = []
  for (const f of list as Partial<Folder>[]) {
    if (!f || typeof f !== 'object' || typeof f.id !== 'string' || !f.id || ids.has(f.id)) continue
    ids.add(f.id)
    const projects: string[] = []
    for (const p of Array.isArray(f.projects) ? f.projects : []) {
      if (typeof p !== 'string' || !p || placed.has(p)) continue
      placed.add(p)
      projects.push(p)
    }
    out.push({ id: f.id, name: (typeof f.name === 'string' ? f.name.trim().slice(0, MAX_FOLDER_NAME) : '') || 'Folder', projects })
  }
  return out
}

// "New folder", or "New folder 2" when that's taken.
export function freeName(folders: Folder[], base = 'New folder'): string {
  const taken = new Set(folders.map((f) => f.name.toLowerCase()))
  let name = base
  for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base} ${i}`
  return name
}

// Puts a project in a folder, or in none (null). It leaves the one it was in.
export const moveProject = (folders: Folder[], project: string, to: string | null): Folder[] =>
  folders.map((f) => {
    const rest = f.projects.filter((p) => p !== project)
    return f.id === to ? { ...f, projects: [...rest, project] } : { ...f, projects: rest }
  })

export const folderOf = (folders: Folder[], project: string): Folder | undefined => folders.find((f) => f.projects.includes(project))

export const renameInFolders = (folders: Folder[], from: string, to: string): Folder[] => folders.map((f) => ({ ...f, projects: f.projects.map((p) => (p === from ? to : p)) }))

// What the sidebar shows: folders, each with its projects in the list's own order (last edited first), then the
// projects in no folder. The folder you last worked in comes first; empty ones are last, by name. A saved name with
// no project any more is left out.
export function groupProjects<P extends { name: string }>(projects: P[], folders: Folder[]): { groups: { folder: Folder; items: P[] }[]; loose: P[] } {
  const groups = [...folders]
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
    .map((folder) => ({ folder, items: projects.filter((p) => folder.projects.includes(p.name)) }))
  const at = (g: { items: P[] }) => (g.items.length ? projects.indexOf(g.items[0]) : Infinity)
  groups.sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)))
  const placed = new Set(folders.flatMap((f) => f.projects))
  return { groups, loose: projects.filter((p) => !placed.has(p.name)) }
}
