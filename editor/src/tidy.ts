// A project file is plain JSON, so people and AI helpers write in it by hand. This makes one with a slip in it safe
// to open: a missing or unreadable time gets a sensible one, an entry that can't mean anything is left out. A file
// the editor saved itself comes back exactly as it was. (scripts/review.mjs still reports the slips.)
type Raw = Record<string, unknown>

const objects = (v: unknown): Raw[] => (Array.isArray(v) ? v.filter((o): o is Raw => !!o && typeof o === 'object' && !Array.isArray(o)) : [])
// A number, or one written as text ("2.5"). Anything else: undefined.
const number = (v: unknown): number | undefined => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : v
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}
// Every entry gets an id of its own.
function named(list: Raw[], prefix: string): Raw[] {
  const seen = new Set<string>()
  return list.map((o, i) => {
    let id = typeof o.id === 'string' && o.id ? o.id : `${prefix}${i + 1}`
    while (seen.has(id)) id += '-2'
    seen.add(id)
    return id === o.id ? o : { ...o, id }
  })
}
const TEXT_SECONDS = 2

const text = (o: Raw): Raw => {
  const start = number(o.start) ?? number(o.t) ?? 0
  return { ...o, start, end: number(o.end) ?? start + TEXT_SECONDS }
}
const span = (o: Raw): Raw | null => {
  const start = number(o.start), end = number(o.end)
  return start === undefined || end === undefined ? null : { ...o, start, end }
}
const speed = (o: Raw): Raw | null => {
  const s = span(o), rate = number(o.rate)
  return s && rate !== undefined && rate > 0 ? { ...s, rate } : null
}
const zoom = (o: Raw): Raw | null => {
  const t = number(o.t)
  return t === undefined ? null : { ...o, t, x: number(o.x) ?? 0.5, y: number(o.y) ?? 0.5 }
}
const kept = (list: unknown, f: (o: Raw) => Raw | null, prefix: string) => named(objects(list).map(f).filter((o): o is Raw => !!o), prefix)

function clipEdit(e: Raw): Raw {
  const out = { ...e }
  if ('trim' in e) {
    const t = (e.trim ?? {}) as Raw, start = number(t.start), end = number(t.end)
    if (start === undefined || end === undefined || end <= start) delete out.trim
    else out.trim = { ...t, start, end }
  }
  if ('splits' in e) out.splits = Array.isArray(e.splits) ? e.splits.map(number).filter((n) => n !== undefined) : []
  if ('cuts' in e) out.cuts = objects(e.cuts).map(span).filter(Boolean)
  if ('speeds' in e) out.speeds = objects(e.speeds).map(speed).filter(Boolean)
  if ('zooms' in e) out.zooms = kept(e.zooms, zoom, 'zoom')
  return out
}

export function tidyProject<T extends object>(project: T): T {
  const p = project as Raw
  const e = (p.edit ?? {}) as Raw
  return {
    ...p,
    clips: objects(p.clips).map((c) => (c.edit && typeof c.edit === 'object' ? { ...c, edit: clipEdit(c.edit as Raw) } : c)),
    edit: {
      ...e,
      overlays: kept(e.overlays, text, 'text'),
      sounds: kept(e.sounds, (o) => (typeof o.sound === 'string' ? { ...o, t: number(o.t) ?? 0, volume: number(o.volume) ?? 1 } : null), 'sound'),
    },
    comments: kept(p.comments, (o) => ({ ...o, t: number(o.t) ?? 0 }), 'comment'),
  } as T
}
