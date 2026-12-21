import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'

// One styled tooltip for the whole editor, in place of the browser's own. Anything with a
// `title` gets it: while the pointer is over it (or it has keyboard focus) its title moves into
// `data-tip`, so the browser's tooltip never shows, and goes back when it leaves. The label shows
// just above the pointer (above a small control), after a short wait, or at once when moving
// straight from one tooltip to the next. It flips below when there's no room above, stays on
// screen, and hides on a press, a scroll, Esc or the window losing focus. Not mounted in the
// export renderer (`?export=`), so frames stay exactly as they were.

const DELAY = 400 // ms before the first tooltip shows
const WARM = 300 // ms after one hides that the next shows at once
const GAP = 8 // px between the tooltip and the pointer or control
const EDGE = 6 // px kept from the window's edges
const SMALL = 48 // px: controls up to this tall get the tooltip above them, not over them

export function Tooltips() {
  const tipRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const tip = tipRef.current
    if (!tip) return
    let cur: HTMLElement | null = null // the element whose title is taken
    let shown = false
    let timer: number | undefined
    let hiddenAt = 0
    let pressed: HTMLElement | null = null // pressed while shown: no tooltip again until left
    let at: { x: number; y: number } | null = null // the pointer, or null for keyboard focus
    // Where the pointer was pressed, until it moves: what appears under it after that (a menu closing, a
    // pop-up opening) is not something it moved onto, so it gets no tooltip.
    let still: { x: number; y: number } | null = null
    // Which aria-label we added (an element named only by its title keeps that name).
    const named = new WeakSet<HTMLElement>()

    const take = (el: HTMLElement) => {
      const text = el.getAttribute('title')
      if (text === null) return
      el.removeAttribute('title')
      el.dataset.tip = text
      const hasName = el.hasAttribute('aria-label') || el.hasAttribute('aria-labelledby') || (el.textContent ?? '').trim() !== ''
      if (!hasName || named.has(el)) {
        el.setAttribute('aria-label', text)
        named.add(el)
      }
    }
    const give = (el: HTMLElement) => {
      const text = el.dataset.tip
      if (text === undefined) return
      delete el.dataset.tip
      if (!el.hasAttribute('title')) el.setAttribute('title', text)
      if (el.getAttribute('aria-describedby') === tip.id) el.removeAttribute('aria-describedby')
    }

    const place = () => {
      if (!cur) return
      const r = cur.getBoundingClientRect()
      const w = tip.offsetWidth
      const h = tip.offsetHeight
      const vw = window.innerWidth
      const vh = window.innerHeight
      const small = !at || r.height <= SMALL
      const x = at ? at.x : r.left + r.width / 2
      // Above the control (or the pointer, on a big one); below it when that's off the top.
      let top = (small ? r.top : at!.y) - GAP - h
      let below = false
      if (top < EDGE) {
        top = (small ? r.bottom : at!.y + 16) + GAP
        below = true
      }
      top = Math.min(Math.max(EDGE, top), vh - h - EDGE)
      const left = Math.min(Math.max(EDGE, x - w / 2), vw - w - EDGE)
      tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`
      tip.dataset.side = below ? 'below' : 'above'
    }

    const show = () => {
      if (!cur) return
      tip.textContent = cur.dataset.tip ?? ''
      if (!tip.textContent) return
      tip.hidden = false
      place()
      cur.setAttribute('aria-describedby', tip.id)
      // Restart the fade: off for a frame, then on.
      tip.classList.remove('in')
      void tip.offsetWidth
      tip.classList.add('in')
      shown = true
    }
    const hide = () => {
      window.clearTimeout(timer)
      if (shown) hiddenAt = performance.now()
      shown = false
      tip.classList.remove('in')
      tip.hidden = true
      if (cur?.getAttribute('aria-describedby') === tip.id) cur.removeAttribute('aria-describedby')
    }
    const leave = () => {
      hide()
      if (cur) give(cur)
      cur = null
    }
    const enter = (el: HTMLElement, point: { x: number; y: number } | null) => {
      const warm = shown || performance.now() - hiddenAt < WARM
      hide()
      if (cur && cur !== el) give(cur)
      cur = el
      at = point
      take(el)
      if (pressed === el) return
      if (warm) show()
      else timer = window.setTimeout(show, DELAY)
    }
    const owner = (t: EventTarget | null) => {
      if (!(t instanceof Element)) return null
      const el = t.closest<HTMLElement>('[title], [data-tip]')
      return el && !el.closest('.no-tip') ? el : null
    }

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const el = owner(e.target)
      if (el === cur) return
      if (still && Math.hypot(e.clientX - still.x, e.clientY - still.y) < 4) return leave()
      if (pressed && pressed !== el) pressed = null
      if (el) enter(el, { x: e.clientX, y: e.clientY })
      else leave()
    }
    // While waiting to show, follow the pointer, so the tooltip appears where it is now.
    const onMove = (e: PointerEvent) => {
      if (still && Math.hypot(e.clientX - still.x, e.clientY - still.y) >= 4) still = null
      if (cur && !shown && at) at = { x: e.clientX, y: e.clientY }
    }
    const onOut = (e: PointerEvent) => {
      // Out of the window altogether.
      if (!e.relatedTarget && cur && at) leave()
    }
    const onDown = (e: PointerEvent) => {
      const el = owner(e.target)
      pressed = el
      still = { x: e.clientX, y: e.clientY }
      hide()
      hiddenAt = 0 // the next tooltip waits again
    }
    const onFocus = (e: FocusEvent) => {
      const t = e.target as Element
      // Only keyboard focus (the pointer already has its own).
      if (!(t instanceof HTMLElement) || !t.matches(':focus-visible')) return
      const el = owner(t)
      if (el && el !== cur) enter(el, null)
    }
    const onBlur = (e: FocusEvent) => {
      if (cur && !at && (e.target as Node).contains(cur)) leave()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && shown) hide()
    }
    // A title changed while it's taken (a switch's tooltip after pressing it): take the new one.
    const watch = new MutationObserver((list) => {
      for (const m of list) {
        const el = m.target as HTMLElement
        if (el !== cur || !el.hasAttribute('title')) continue
        take(el)
        if (shown) {
          tip.textContent = el.dataset.tip ?? ''
          place()
        }
      }
    })
    watch.observe(document.body, { attributes: true, attributeFilter: ['title'], subtree: true })
    // The control went away under the pointer (a pop-up closed, say).
    const gone = window.setInterval(() => {
      if (cur && !cur.isConnected) leave()
    }, 250)

    const away = () => hide()
    document.addEventListener('pointerover', onOver, true)
    document.addEventListener('pointermove', onMove, { capture: true, passive: true })
    document.addEventListener('pointerout', onOut, true)
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('focusin', onFocus, true)
    document.addEventListener('focusout', onBlur, true)
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('scroll', away, { capture: true, passive: true })
    document.addEventListener('wheel', away, { capture: true, passive: true })
    window.addEventListener('blur', leave)
    return () => {
      leave()
      watch.disconnect()
      window.clearInterval(gone)
      document.removeEventListener('pointerover', onOver, true)
      document.removeEventListener('pointermove', onMove, true)
      document.removeEventListener('pointerout', onOut, true)
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('focusin', onFocus, true)
      document.removeEventListener('focusout', onBlur, true)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('scroll', away, true)
      document.removeEventListener('wheel', away, true)
      window.removeEventListener('blur', leave)
    }
  }, [])
  return createPortal(<div ref={tipRef} id="ds-tooltip" className="ds-tooltip" role="tooltip" hidden />, document.body)
}
