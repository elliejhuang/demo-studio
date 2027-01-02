import { useEffect, useRef } from 'react'

/** Space plays and pauses, wherever the focus is, except in a text box or on a button reached with Tab. */
export function useSpacePlays(toggle: () => void) {
  const toggleRef = useRef(toggle)
  toggleRef.current = toggle
  useEffect(() => {
    // A button you tabbed to still presses with Space. One you clicked with the mouse keeps
    // focus too, but there Space should play, not press "Zoom" again.
    // The same goes for a button that got the focus before this opened, like the project's own
    // in the sidebar: only one reached with Tab, the mouse untouched since, is pressed by Space.
    let clicked: Element | null = null
    let tabbed = false
    const onPointer = (e: PointerEvent) => {
      tabbed = false
      if (e.type === 'pointerdown') clicked = (e.target as Element).closest?.('button') ?? null
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        clicked = null
        tabbed = true
      }
      if (e.code !== 'Space') return
      const el = e.target as HTMLElement
      const tag = el.tagName
      const slider = el instanceof HTMLInputElement && el.type === 'range' // Space does nothing on one, so it plays
      if ((tag === 'INPUT' && !slider) || tag === 'SELECT' || tag === 'TEXTAREA' || el.isContentEditable) return
      if (tag === 'BUTTON' && el !== clicked && tabbed) return
      if (tag === 'BUTTON') clicked = el
      e.preventDefault()
      toggleRef.current()
    }
    // The button would still click on key-up, so that is held back too.
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space' && (e.target as HTMLElement).tagName === 'BUTTON' && e.target === clicked) e.preventDefault()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('pointermove', onPointer, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('keyup', onKeyUp)
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('pointermove', onPointer, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('keyup', onKeyUp)
    }
  }, [])
}
