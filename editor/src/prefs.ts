// Switches remembered on this Mac (not part of the project): skimming (S) and snapping (N),
// like iMovie and Final Cut. Read anywhere with prefOn(); components re-render with usePref().
import { useSyncExternalStore } from 'react'

export type Pref = 'skimming' | 'snapping'
const KEY: Record<Pref, string> = { skimming: 'demo-studio:skimming', snapping: 'demo-studio:snapping' }

const read = (p: Pref) => {
  try {
    return localStorage.getItem(KEY[p]) !== 'off'
  } catch {
    return true
  }
}
const state: Record<Pref, boolean> = { skimming: read('skimming'), snapping: read('snapping') }
const listeners = new Set<() => void>()

export const prefOn = (p: Pref) => state[p]

export function setPref(p: Pref, on: boolean) {
  state[p] = on
  try {
    if (on) localStorage.removeItem(KEY[p])
    else localStorage.setItem(KEY[p], 'off')
  } catch {
    // Private mode: it just isn't remembered.
  }
  for (const f of listeners) f()
}
export const togglePref = (p: Pref) => setPref(p, !state[p])

const subscribe = (f: () => void) => {
  listeners.add(f)
  return () => listeners.delete(f)
}
export const usePref = (p: Pref) => useSyncExternalStore(subscribe, () => state[p])
