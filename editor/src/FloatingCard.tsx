import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// A card shown next to a pin but drawn above everything, so the video's rounded,
// clipped frame can't cut it off. It sits below the pin, or above it when there's no room.
export function FloatingCard({ anchor, deps, children }: { anchor: () => HTMLElement | undefined; deps: unknown[]; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const place = () => {
      const card = ref.current
      const el = anchor()
      if (!el || !card) return
      const a = el.getBoundingClientRect()
      const w = card.offsetWidth
      const h = card.offsetHeight
      const gap = 8
      const left = Math.min(Math.max(8, a.left), window.innerWidth - w - 8)
      const below = a.bottom + gap
      const best = below + h > window.innerHeight - 8 && a.top - gap - h > 8 ? a.top - gap - h : below
      const top = a.bottom < window.innerHeight ? Math.max(8, Math.min(best, window.innerHeight - h - 8)) : best // no room either side: over the button, but all on screen
      setPos((p) => (p && p.left === left && p.top === top ? p : { left, top }))
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    const id = window.setInterval(place, 120) // follows the pin while the camera zooms
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
      window.clearInterval(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return createPortal(
    <div ref={ref} className="floating-card" style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: 0 }} onPointerDown={(e) => e.stopPropagation()}>
      {children}
    </div>,
    document.body,
  )
}
