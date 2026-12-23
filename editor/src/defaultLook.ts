// Save as default: the Style tab's look, kept in projects/.default-look.json, that every new
// project starts with (a fresh recording, an import, a project made from several files).
// A project counts as new until it's first saved with a `look`; saved projects never change
// when the default does.
import type { Avatar, Cover } from './Chrome'
import { DEFAULT_CURSOR, cursorSettingsOf } from './cursor'
import { normalizeDevice, type DeviceFrame } from './device'
import { DEFAULT_LOOK, type LookSettings } from './look'

export interface DefaultLook {
  look: Partial<LookSettings>
  // The browser header's style (whether it's on is still worked out per recording).
  cover?: { theme?: Cover['theme']; height?: number; avatar?: Partial<Avatar> }
  device?: DeviceFrame | null
}

// What gets saved from the current project.
// A bar at its automatic height (from the video's width) is passed without one, so it stays automatic.
export function defaultFrom(look: LookSettings, cover: Omit<Cover, 'height'> & { height?: number }, device: DeviceFrame | undefined): DefaultLook {
  return {
    look,
    cover: { theme: cover.theme, ...(cover.height !== undefined ? { height: cover.height } : {}), ...(cover.avatar ? { avatar: cover.avatar } : {}) },
    device: device ?? null,
  }
}

// A new project's look: the saved default over the built-in one. Fields the default leaves out
// get the built-in values (a new project's cursor included).
export function newProjectLook(d: DefaultLook | null | undefined): LookSettings {
  if (!d || !d.look || typeof d.look !== 'object') return { ...DEFAULT_LOOK }
  const look = { ...DEFAULT_LOOK, ...d.look }
  return { ...look, cursor: cursorSettingsOf({ ...DEFAULT_CURSOR, ...d.look.cursor }) }
}

// A new project's clip: the header style, and the device frame when it suits the recording.
// A device goes only on a recording that isn't of a browser, and an iPhone only on a tall one.
export function newClipFrame(d: DefaultLook | null | undefined, rec: { browser: boolean; aspect: number }): { cover: Partial<Cover>; device?: DeviceFrame } {
  const c = d?.cover
  const cover: Partial<Cover> = {}
  if (c?.theme === 'light' || c?.theme === 'dark') cover.theme = c.theme
  if (typeof c?.height === 'number' && c.height >= 4 && c.height <= 30) cover.height = c.height
  if (c?.avatar && typeof c.avatar === 'object') cover.avatar = c.avatar
  const device = normalizeDevice(d?.device)
  const fits = device && !rec.browser && (device.kind === 'ipad' || rec.aspect < 1)
  return fits ? { cover, device } : { cover }
}

// The saved default, read once when the editor loads a project (null: none saved).
let current: DefaultLook | null = null
let loaded: Promise<DefaultLook | null> | null = null
export function fetchDefaultLook(): Promise<DefaultLook | null> {
  loaded ??= fetch('/api/default-look')
    .then((r) => (r.ok ? (r.json() as Promise<DefaultLook | null>) : null))
    .catch(() => null)
    .then((d) => (current = d && typeof d === 'object' ? d : null))
  return loaded
}
export const savedDefault = () => current

export async function saveDefaultLook(d: DefaultLook | null): Promise<boolean> {
  const res = await fetch('/api/default-look', d ? { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) } : { method: 'DELETE' }).catch(() => null)
  if (!res?.ok) return false
  current = d
  loaded = Promise.resolve(d)
  return true
}
