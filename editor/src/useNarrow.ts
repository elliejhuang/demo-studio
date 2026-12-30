// A window too narrow for the project list beside the editor.
import { useEffect, useSyncExternalStore } from 'react'

const QUERY = '(width < 900px)'
const watch = (on: () => void) => {
  const m = window.matchMedia(QUERY)
  m.addEventListener('change', on)
  return () => m.removeEventListener('change', on)
}
export const useNarrow = () => useSyncExternalStore(watch, () => window.matchMedia(QUERY).matches)

// The list open over the video: a click anywhere else, or Escape, puts it away.
export function useAway(open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const down = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest?.('aside.projects, .side-toggle, [role=dialog], [role=menu]')) close()
    }
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as Element | null)?.closest?.('input, [role=dialog], [role=menu]')) return
      e.stopPropagation()
      close()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [open, close])
}
