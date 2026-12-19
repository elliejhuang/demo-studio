import { useEffect, useRef, type CSSProperties } from 'react'
import { overlayCss, type TextOverlay } from './overlay'

// The text overlays drawn over the recording area. Which ones show, and how faded they
// are, is set frame by frame by the preview's paint loop through `register`, so the
// preview and the MP4 export show exactly the same thing.
//
// In the editor: press and drag an overlay to move it, click it to select it (its pop-up
// opens under the Text lane), double-click it to type over its text.
//
// The layer sits exactly over the recording area (`place`), so x and y keep meaning fractions of
// it, but it doesn't clip: text can go anywhere in the frame, out into the padding around the
// recording too. Dragging is the editor's (`onDrag`): it snaps the text's own box to the frame,
// the recording area and the other pictures and text, and keeps a little of it inside the frame.
export function TextLayer(props: {
  place?: CSSProperties
  overlays: TextOverlay[]
  selectedId: string | null
  picked?: string[] // every text picked, with or without pictures (the group moves together)
  editingId: string | null
  interactive: boolean
  register: (id: string) => (el: HTMLElement | null) => void
  onSelect: (id: string) => void
  onToggle?: (id: string) => void
  onDrag: (e: React.PointerEvent, o: TextOverlay, el: HTMLElement, onClick: () => void) => void
  onEdit: (id: string | null) => void
  onText: (id: string, text: string) => void
}) {
  const layerRef = useRef<HTMLDivElement>(null)
  const lastTap = useRef<{ id: string; at: number } | null>(null)

  const press = (o: TextOverlay) => (e: React.PointerEvent) => {
    if (props.editingId === o.id) return // clicks inside the text being typed place the caret
    if (e.button !== 0) return
    // Shift or ⌘ adds it to what's picked (or takes it out); it doesn't start a drag.
    if ((e.shiftKey || e.metaKey) && props.onToggle) {
      e.preventDefault()
      e.stopPropagation()
      props.onToggle(o.id)
      return
    }
    // Pressing one of several picked keeps the group (so it all moves together); a plain click
    // with no move then picks just this one.
    const inGroup = (props.picked?.length ?? 0) > 1 && props.picked!.includes(o.id)
    if (!inGroup) props.onSelect(o.id)
    // A press that doesn't move: a second one soon after on the same text types over it.
    const tap = () => {
      if (inGroup) props.onSelect(o.id)
      const now = Date.now()
      const prev = lastTap.current
      if (prev && prev.id === o.id && now - prev.at < 400) {
        lastTap.current = null
        props.onEdit(o.id)
      } else lastTap.current = { id: o.id, at: now }
    }
    props.onDrag(e, o, e.currentTarget as HTMLElement, tap)
  }

  return (
    <div className={`ov-layer ${props.interactive ? '' : 'passive'}`} ref={layerRef} style={props.place}>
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
            className={`ov ${props.selectedId === o.id || props.picked?.includes(o.id) ? 'on' : ''}`}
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
    el.focus({ preventScroll: true })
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
