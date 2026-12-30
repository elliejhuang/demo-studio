// Opens a project where it was left (place.ts). Returns the timeline's view, which the timeline keeps up to date.
import { useEffect, useRef, type RefObject } from 'react'
import { firstView, keepPlace, placeOf, type View } from './place'

export function usePlace(o: { name: string; total: number; at: () => number; seek: (T: number) => void; off?: boolean }): RefObject<View | null> {
  const now = useRef(o)
  now.current = o
  const was = useRef(o.off ? null : placeOf(o.name, o.total)).current
  const view = useRef<View | null>(was ? was.view : o.off ? null : firstView(o.total))
  useEffect(() => {
    const { name, off } = now.current
    if (off) return
    if (was) now.current.seek(was.at)
    const keep = () => keepPlace(name, { at: now.current.at(), view: view.current })
    window.addEventListener('pagehide', keep)
    return () => {
      window.removeEventListener('pagehide', keep)
      keep()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return view
}
