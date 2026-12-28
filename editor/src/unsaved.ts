// Changes the disk doesn't have yet, kept in the browser when the page closes or a save fails. A
// closing page can only send about 60 KB for sure, and a long project is bigger than that.
// It goes with the very file it was made on (`stamp`: its revision and when it was saved). If the file
// is another one by now, the change got there, or something newer did, and the file wins. Unless what the
// file has now is the save that was still being written then (`over`): the change came right after it.
export const stampOf = (f: { revision?: number; updatedAt?: string | null } | null) => `${f?.revision ?? 0} ${f?.updatedAt ?? ''}`

const key = (name: string) => `studio-unsaved:${name}`

export function keepUnsaved(name: string, stamp: string, body: string, over?: string) {
  try {
    localStorage.setItem(key(name), JSON.stringify({ stamp, body, over }))
  } catch {
    // No room, or storage is off: nothing more to do.
  }
}

export function dropUnsaved(name: string) {
  try {
    localStorage.removeItem(key(name))
  } catch {
    // Storage is off.
  }
}

// The kept change, when it was made on this very file (`file`: what's in it); otherwise it's out of date and goes.
export function takeUnsaved(name: string, stamp: string, file?: string | null): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(key(name)) ?? 'null') as { stamp?: string; body?: string; over?: string } | null
    if (v && (v.stamp === stamp || (!!v.over && v.over === file)) && typeof v.body === 'string') return v.body
    if (v) dropUnsaved(name)
  } catch {
    dropUnsaved(name)
  }
  return null
}
