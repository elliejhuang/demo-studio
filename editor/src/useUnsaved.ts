// A save that failed tries again, and a change that never reached the disk is brought back (unsaved.ts).
import { useEffect, useRef, type RefObject } from 'react'
import { dropUnsaved, takeUnsaved } from './unsaved'

const AGAIN = 5000 // ms

export function useUnsaved(o: {
  name: string
  stamp: RefObject<string> // the file on disk
  saved: RefObject<string | null> // what's in it
  failed: boolean
  retry: () => void
  restore: (body: string) => void
  off?: boolean
}) {
  const now = useRef(o)
  now.current = o
  useEffect(() => {
    if (!o.failed) return
    const id = window.setTimeout(() => now.current.retry(), AGAIN)
    return () => window.clearTimeout(id)
  }, [o.failed])
  useEffect(() => {
    const { name, stamp, saved, restore, off } = now.current
    if (off) return
    const body = takeUnsaved(name, stamp.current, saved.current)
    if (body && body !== saved.current) restore(body)
    else dropUnsaved(name)
  }, [])
}
