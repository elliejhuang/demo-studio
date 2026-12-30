// Where you left a project: the playhead and how far the timeline was zoomed in, so a long one opens there again.
// A short one always opens at the start with everything in view: it fits on the screen.
// Kept in the browser, never in the project file.
export interface View { vs: number; len: number } // the stretch of the timeline on screen, seconds
export interface Place { at: number; view: View | null }

const key = (name: string) => `studio-place:${name}`
const LONG = 120 // seconds
// What a long one shows of its timeline the first time: enough to read. The strip over it has the rest.
export const firstView = (total: number): View | null => (total < LONG ? null : { vs: 0, len: 40 })
const END = 0.5 // seconds: left at the very end, it opens at the start

export function keepPlace(name: string, p: Place) {
  try {
    if (p.at < 0.05 && !p.view) localStorage.removeItem(key(name))
    else localStorage.setItem(key(name), JSON.stringify(p))
  } catch {
    // No room, or storage is off: it opens at the start.
  }
}

// null when there's nothing to go back to. The project may have got shorter since.
export function placeOf(name: string, total: number): Place | null {
  if (total < LONG) return null
  try {
    const p = JSON.parse(localStorage.getItem(key(name)) ?? 'null') as Partial<Place> | null
    if (!p || !Number.isFinite(p.at) || !(p.at! >= 0)) return null
    const at = p.at! > total - END ? 0 : p.at!
    const v = p.view
    const ok = at > 0 && !!v && v.len > 0 && v.len < total && v.vs >= 0 && v.vs + v.len <= total + END && at >= v.vs && at <= v.vs + v.len
    return at > 0 ? { at, view: ok ? { vs: v.vs, len: v.len } : null } : null
  } catch {
    return null
  }
}
