// Versions the editor keeps by itself, so a save that goes wrong can be undone from the Versions menu:
// the project as it was before the first edit in a while, then again every 10 minutes of editing.
// They sit with the ones saved by hand (projects/<name>.versions/v<N>.json) and are marked `auto`.
import fs from 'node:fs'
import path from 'node:path'
import { layout } from '../src/sequence.js'

const EVERY = 10 * 60e3 // ms
const NEWEST = 20 // always kept
const DAYS = 14 // and the last one of each of these days
export const AUTO_LABEL = 'Saved by itself'

// What tells one version from the next in the menu: how long it is and how many clips it has.
export function sizeOf(spec: unknown): { clips?: number; seconds?: number } {
  try {
    const clips = (spec as { clips?: Parameters<typeof layout>[0] }).clips
    if (!Array.isArray(clips)) return {}
    // A clip nobody has edited yet has no length of its own in the file.
    return clips.every((c) => c.edit?.trim) ? { clips: clips.length, seconds: layout(clips).total } : { clips: clips.length }
  } catch {
    return {}
  }
}

export interface AutoVersion { n: number; at: number } // at: when it was made, ms

// The ones that can go: not among the newest, and not the last of a recent day.
export function outdated(list: AutoVersion[], now: number): number[] {
  const newestFirst = [...list].sort((a, b) => b.at - a.at)
  const days = new Set<string>()
  return newestFirst.flatMap((v, i) => {
    const day = new Date(v.at).toDateString()
    const last = !days.has(day)
    days.add(day)
    return i < NEWEST || (last && now - v.at < DAYS * 86400e3) ? [] : [v.n]
  })
}

const numbers = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir).flatMap((f) => f.match(/^v(\d+)\.json$/)?.[1] ?? []).map(Number) : [])

// Whether a version was kept by itself, and when: read from the file once, and again if the file is another one
// (a project renamed to a name used before brings its own versions with it).
const seen = new Map<string, { stamp: string; at: number | null }>()
function autoAt(file: string): number | null {
  try {
    const st = fs.statSync(file)
    const stamp = `${st.ino} ${st.mtimeMs} ${st.size}`
    const had = seen.get(file)
    if (had?.stamp === stamp) return had.at
    const v = JSON.parse(fs.readFileSync(file, 'utf8')) as { auto?: boolean; createdAt?: string }
    const at = v.auto === true ? Date.parse(v.createdAt ?? '') || 0 : null
    seen.set(file, { stamp, at })
    return at
  } catch {
    return null // can't be read: not ours to touch
  }
}

// Called with the file as it is on disk, right before something different is written over it. `always`: a restore, or
// "Keep mine" over someone else's change, puts a whole other project there, so what was there is kept however soon.
// Whatever goes wrong here, the save itself goes on.
export function keepBefore(projects: string, name: string, onDisk: unknown, now = Date.now(), always = false) {
  try {
    const dir = path.join(projects, `${name}.versions`)
    const all = numbers(dir)
    const list = all.flatMap((n) => {
      const at = autoAt(path.join(dir, `v${n}.json`))
      return at === null ? [] : [{ n, at }]
    })
    const last = Math.max(0, ...list.map((v) => v.at))
    if (!always && now - last < EVERY) return
    fs.mkdirSync(dir, { recursive: true })
    const n = Math.max(0, ...all) + 1
    fs.writeFileSync(path.join(dir, `v${n}.json`), JSON.stringify({ n, label: AUTO_LABEL, auto: true, createdAt: new Date(now).toISOString(), spec: onDisk }))
    list.push({ n, at: now })
    for (const old of outdated(list, now)) {
      const file = path.join(dir, `v${old}.json`)
      seen.delete(file) // looked at once more before it goes
      if (autoAt(file) !== null) fs.rmSync(file, { force: true })
      seen.delete(file)
    }
  } catch (e) {
    console.error('Could not keep a version of', name, e)
  }
}
