// The browser header a clip starts with, and how much of the recording's top it hides.
import type { Cover } from './Chrome'
import type { ClipState } from './clipOps'
import type { EventsFile } from './types'
import { BAR_OF_WIDTH, barPctOf } from './frameRect'

export const autoBarPct = (v: { width: number; height: number }) => barPctOf(Math.round(v.width * BAR_OF_WIDTH), v.height)
export const guessCut = (v: { width: number; height: number }) => Math.round(Math.min(v.width * BAR_OF_WIDTH, v.height * 0.3))

const isBrowser = (d: EventsFile) => /chrome|safari|firefox|arc|edge|brave|browser/i.test(d.source.app ?? '')
// A browser window recorded here: its own header is swapped for the clean one.
export const wantsHeader = (d: EventsFile) => d.source.kind === 'window' && isBrowser(d)

// `header` is on the recordings that were looked at (readEvents). null: no clear edge, so the clean
// header stays off rather than sitting on top of the real one.
export function defaultCover(d: EventsFile): Cover {
  const made = d.source.kind === 'import' || d.source.kind === 'image' // its title is a file name
  const title = made ? '' : (d.source.title ?? '')
  return {
    enabled: isBrowser(d) && d.header !== null,
    height: autoBarPct(d.video),
    theme: 'light',
    label: title,
    url: title ? `${title.toLowerCase().replace(/[^a-z0-9]+/g, '')}.com` : '',
    ...(d.header ? { cut: d.header } : {}),
  }
}

// A saved clip's header. One saved before `cut` existed gets the automatic one, unless its bar was
// placed by hand (Y): then it stays exactly as it was.
export function coverOf(d: EventsFile, fresh: Partial<Cover> | undefined, saved: Partial<Cover> | undefined): Cover {
  const c: Cover = { ...defaultCover(d), ...fresh, ...saved }
  if (saved && saved.cut === undefined && saved.y !== undefined) delete c.cut
  return c
}

export const sameCover = (a: Cover, b: Cover) => {
  const all = (c: Cover) => JSON.stringify([c.enabled, c.height, c.theme, c.label, c.url, c.avatar ?? null, c.cut ?? 0, c.y ?? 0])
  return all(a) === all(b)
}

// Hides `cut` px on this clip and on the others from the same recording (their header is as tall), but
// not on those whose bar was placed by hand. 0 is kept, so the automatic value doesn't come back.
export const withCut = (clips: ClipState[], id: string, cut: number): ClipState[] => {
  const media = clips.find((c) => c.id === id)?.media
  return clips.map((c) => {
    if (c.id !== id && (c.media !== media || c.cover.y)) return c
    const { y, ...rest } = c.cover
    // Y was the old way to cover a header, so hiding the top takes its place.
    return { ...c, cover: { ...rest, ...(y && !(cut > 0 && y < 0) ? { y } : {}), cut } }
  })
}

// A recording's events, with where the real browser's header ends when the clean one takes its place.
export async function readEvents(name: string): Promise<EventsFile | null> {
  const r = await fetch(`/recordings/${encodeURIComponent(name)}/events.json`).catch(() => null)
  if (!r?.ok) return null
  const got = (await r.json()) as EventsFile
  // A file from another tool may leave these out.
  const d: EventsFile = { ...got, source: got.source ?? { kind: 'import' }, stats: got.stats ?? { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 }, events: Array.isArray(got.events) ? got.events : [] }
  return wantsHeader(d) ? { ...d, header: await findHeader(name) } : d
}
export const findHeader = (name: string): Promise<number | null> =>
  fetch(`/api/recordings/${encodeURIComponent(name)}/header`)
    .then((r) => (r.ok ? r.json() : null))
    .then((v: { px?: number | null } | null) => v?.px ?? null)
    .catch(() => null)
