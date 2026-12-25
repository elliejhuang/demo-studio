// Find a word in the transcript: a box that takes the title's place in the header. Command-F or the magnifier opens it;
// typing picks the first match from where you were, Enter and the arrows go on, and Cut or Delete works as ever.
import { useEffect, useMemo, useRef, useState } from 'react'
import { findWords, indexWords, stepTo } from './findWords'

export interface FindProps {
  items: { text: string }[]
  lo: number // the picked words, -1 for none
  hi: number
  now: number // the word at the playhead, -1 for none
  go: (from: number, to: number) => void // pick them, show them, and take the video there
  clear: () => void
  words: () => HTMLElement | null // where the keyboard goes when the box closes
}

export function useFind(p: FindProps) {
  const [text, setText] = useState<string | null>(null) // null: closed
  const open = text !== null
  const input = useRef<HTMLInputElement>(null)
  const from = useRef(0) // the word typing searches on from
  const index = useMemo(() => (open ? indexWords(p.items) : null), [open, p.items])
  const found = useMemo(() => (index && text ? findWords(index, text) : []), [index, text])
  const at = found.findIndex((f) => f.from === p.lo && f.to === p.hi)

  const focus = () => {
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }
  const start = () => {
    if (open) return focus()
    from.current = Math.max(0, p.lo >= 0 ? p.lo : p.now)
    setText('')
  }
  const close = () => {
    setText(null)
    p.words()?.focus({ preventScroll: true })
  }
  const step = (dir: 1 | -1) => {
    const f = found[stepTo(found, dir, p.lo, p.hi)]
    if (!f) return
    from.current = f.from
    p.go(f.from, f.to)
  }
  const type = (next: string) => {
    setText(next)
    const list = index ? findWords(index, next) : []
    const f = list[stepTo(list, 1, from.current - 1, from.current - 1)]
    if (f) p.go(f.from, f.to)
    else p.clear()
  }
  useEffect(() => {
    if (open) input.current?.focus({ preventScroll: true })
  }, [open])

  const some = p.items.length > 0
  const startRef = useRef(start)
  startRef.current = start
  useEffect(() => {
    if (!some) return
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'f') return
      e.preventDefault()
      e.stopImmediatePropagation()
      startRef.current()
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [some])

  const button = some && (
    <button type="button" className="tr-find-open" aria-label="Find a word" title="Find a word (⌘F)" onClick={start}>
      <svg viewBox="0 0 12 12" aria-hidden>
        <circle cx="5" cy="5" r="3.5" />
        <path d="M7.6 7.6L11 11" />
      </svg>
    </button>
  )
  const says = !text?.trim() ? '' : !found.length ? 'No match' : at >= 0 ? `${at + 1} of ${found.length}` : `${found.length} found`
  const bar = open && (
    <div className="tr-find" role="search">
      <input
        ref={input}
        aria-label="Find a word"
        placeholder="Find a word"
        value={text}
        spellCheck={false}
        autoComplete="off"
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) step(e.shiftKey ? -1 : 1)
          else if (e.key === 'Escape') close()
          else return
          e.preventDefault()
          e.stopPropagation()
        }}
      />
      <span className="tr-find-count" role="status">
        {says}
      </span>
      {([-1, 1] as const).map((d) => (
        <button key={d} type="button" disabled={!found.length} aria-label={d < 0 ? 'Previous match' : 'Next match'} title={d < 0 ? 'Previous match (⇧↩)' : 'Next match (↩)'} onClick={() => step(d)}>
          <svg viewBox="0 0 10 6" aria-hidden>
            <path d={d < 0 ? 'M1 5l4-4 4 4' : 'M1 1l4 4 4-4'} />
          </svg>
        </button>
      ))}
    </div>
  )
  return { open, close, focus, button, bar }
}
