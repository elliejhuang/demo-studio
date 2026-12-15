import { useEffect, useRef } from 'react'
import { overlayCss, type TextOverlay } from './overlay'

// The text overlays drawn over the recording area. Which ones show, and how faded they
// are, is set frame by frame by the preview's paint loop through `register`, so the
// preview and the MP4 export show exactly the same thing.
//
// In the editor: press and drag an overlay to move it, click it to select it (its pop-up
// opens under the Text lane), double-click it to type over its text.
export function TextLayer(props: {
  overlays: TextOverlay[]
  selectedId: string | null
  editingId: string | null
  interactive: boolean
  register: (id: string) => (el: HTMLElement | null) => void
  onSelect: (id: string) => void
  onMove: (id: string, x: number, y: number) => void
  onEdit: (id: string | null) => void
  onText: (id: string, text: string) => void
}) {
  const layerRef = useRef<HTMLDivElement>(null)
  const lastTap = useRef<{ id: string; at: number } | null>(null)

  const press = (o: TextOverlay) => (e: React.PointerEvent) => {
    if (props.editingId === o.id) return // clicks inside the text being typed place the caret
    e.preventDefault()
    e.stopPropagation()
    props.onSelect(o.id)
    const box = layerRef.current?.getBoundingClientRect()
    if (!box) return
    const x0 = e.clientX
    const y0 = e.clientY
    let moved = false
    const near = (v: number) => (Math.abs(v - 0.5) < 0.012 ? 0.5 : v) // a light pull to the middle
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return
      moved = true
      const x = Math.min(1, Math.max(0, o.x + (ev.clientX - x0) / box.width))
      const y = Math.min(1, Math.max(0, o.y + (ev.clientY - y0) / box.height))
      props.onMove(o.id, Math.round(near(x) * 1000) / 1000, Math.round(near(y) * 1000) / 1000)
    }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (moved) return
      const now = Date.now()
      const prev = lastTap.current
      if (prev && prev.id === o.id && now - prev.at < 400) {
        lastTap.current = null
        props.onEdit(o.id)
      } else lastTap.current = { id: o.id, at: now }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <div className={`ov-layer ${props.interactive ? '' : 'passive'}`} ref={layerRef}>
      {props.overlays.map((o) =>
        props.editingId === o.id ? (
          <InlineText
            key={`${o.id}-editing`}
            o={o}
            register={props.register(o.id)}
            onDone={(text) => {
              if (text !== null && text.trim() && text !== o.text) props.onText(o.id, text)
              props.onEdit(null)
            }}
          />
        ) : (
          <div
            key={o.id}
            ref={props.register(o.id)}
            data-id={o.id}
            className={`ov ${props.selectedId === o.id ? 'on' : ''}`}
            style={overlayCss(o)}
            title={props.interactive ? 'Drag to move. Double-click to change the text.' : undefined}
            onPointerDown={props.interactive ? press(o) : undefined}
          >
            {o.template === 'lower-third' && o.text.includes('\n') ? (
              <>
                {o.text.slice(0, o.text.indexOf('\n'))}
                <span className="ov-sub">{o.text.slice(o.text.indexOf('\n') + 1)}</span>
              </>
            ) : (
              o.text
            )}
          </div>
        ),
      )}
    </div>
  )
}

// Typing straight onto the video. Enter keeps it, Shift+Enter starts a new line,
// Escape puts the old text back. Clicking anywhere else keeps it too.
function InlineText({ o, register, onDone }: { o: TextOverlay; register: (el: HTMLElement | null) => void; onDone: (text: string | null) => void }) {
  const ref = useRef<HTMLDivElement | null>(null)
  const done = useRef(false)
  const finish = (text: string | null) => {
    if (done.current) return
    done.current = true
    onDone(text)
  }
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.focus()
    const range = document.createRange()
    range.selectNodeContents(el)
    const sel = window.getSelection()
    sel?.removeAllRanges()
    sel?.addRange(range)
  }, [])
  return (
    <div
      ref={(el) => {
        ref.current = el
        register(el)
      }}
      data-id={o.id}
      className="ov on editing"
      // Shown straight away: hidden elements can't take the keyboard focus.
      style={{ ...overlayCss(o), visibility: 'visible', opacity: 1 }}
      contentEditable="plaintext-only"
      suppressContentEditableWarning
      spellCheck={false}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={(e) => finish(e.currentTarget.innerText.replace(/\n$/, ''))}
      onKeyDown={(e) => {
        // Keys typed here are text, not shortcuts (Space, Delete, T, C, ⌘Z...).
        e.stopPropagation()
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault()
          e.currentTarget.blur()
        } else if (e.key === 'Escape') {
          e.preventDefault()
          finish(null)
        }
      }}
    >
      {o.text}
    </div>
  )
}
