import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { IN_APP } from './inApp'

// "How it works": a small card that opens just above the link at the bottom of the sidebar (or
// the ? on the folded rail). Everything it says is checked against README.md, scripts/ and the
// keyboard code (Preview.tsx, ProjectTimeline.tsx), so keep it in step when those change.

// Run in Terminal, in the Demo Studio folder. Up front, the two you need; the rest under More.
const GET_GOING: [string, string][] = [
  ['Set up once', './scripts/setup.sh'],
  ['Record your screen', './bin/demo-recorder'],
]
const EXTRA: [string, string][] = [
  ['Open the editor', 'npm --prefix editor run dev'],
  ['Let Claude apply comments', 'node scripts/watch-reviews.mjs'],
  ['If it asks for permission, once', './bin/demo-recorder doctor --fix'],
  ['No watcher? In Claude Code', '/apply-comments'],
]
// In the Mac app the menu bar does these.
const APP_GET_GOING: [string, string][] = [
  ['Record your screen', 'Record menu'],
  ['Stop recording', '⌃⌘R'],
]
const APP_EXTRA: [string, string][] = [
  ['Let Claude apply comments', 'Claude menu'],
  ['Find your files', 'File menu'],
]
const SHORTCUTS: [string, string][] = [
  ['Space', 'Play'],
  ['J K L', 'Back, stop, forward (again: 2× 4×)'],
  ['K + J/L', 'One frame'],
  ['← →', 'Frame (⇧ 1 s)'],
  [', .', 'Nudge a frame (⇧ 10)'],
  ['I O', 'Range in, out'],
  ['E', 'Pick what’s here (again: next)'],
  ['X', 'Range: the clip'],
  ['⌥X', 'Clear range'],
  ['⌥[ ⌥]', 'Trim to playhead'],
  ['⌥F', 'Freeze frame'],
  ['S N', 'Skimming, snapping'],
  ['⌘B', 'Split'],
  ['⌥⌘B', 'Detach audio'],
  ['⌃= ⌃−', 'Volume ±1 dB'],
  ['⌘Z ⇧⌘Z', 'Undo, redo'],
  ['⌘X ⌘C ⌘V', 'Cut, copy, paste'],
  ['⌘D', 'Duplicate'],
  ['⌘A', 'Pick every clip'],
  ['⌘S', 'Save'],
  ['T', 'Text'],
  ['C', 'Comment'],
  ['M', 'Marker'],
  ['P', 'Pan in a zoom'],
  ['⌫', 'Delete (or the range)'],
  ['⇧ click', 'Pick several'],
  ['Right-click', 'Swap shot, audio transition'],
  ['Esc', 'Cancel'],
  ['+ − 0', 'Timeline zoom'],
]
const FILES: [string, string][] = [
  ['recordings/', 'your recordings and imports'],
  ['projects/', 'your edits'],
  ['outputs/', 'exported videos'],
  ['audio/', 'music and sounds you added'],
]

// A command you click to copy. Where the browser won't allow that, the command is selected
// instead, ready for ⌘C.
export function Cmd({ cmd }: { cmd: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'select'>('idle')
  const timer = useRef<number | undefined>(undefined)
  const code = useRef<HTMLElement>(null)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const show = (s: 'copied' | 'select') => {
    setState(s)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setState('idle'), s === 'copied' ? 1400 : 2400)
  }
  return (
    <button
      type="button"
      className={`help-cmd ${state === 'copied' ? 'done' : ''}`}
      title="Copy"
      aria-label={`Copy ${cmd}`}
      onClick={() => {
        const fallback = () => {
          if (code.current) getSelection()?.selectAllChildren(code.current)
          show('select')
        }
        if (!navigator.clipboard) return fallback()
        navigator.clipboard.writeText(cmd).then(() => show('copied'), fallback)
      }}
    >
      <code ref={code}>{cmd}</code>
      <span className="help-copy" aria-live="polite">
        {state === 'copied' ? 'Copied' : state === 'select' ? 'Press ⌘C' : <CopyGlyph />}
      </span>
    </button>
  )
}

// `from` is the button that opened it: the card sits just above it, left edges lined up, and
// grows out of that corner. It stays on screen, scrolling inside itself if the window is short.
export function HelpPopover({ from, onClose }: { from: DOMRect; onClose: () => void }) {
  const ref = useRef<HTMLElement>(null)
  const [leaving, setLeaving] = useState(false)
  const close = () => {
    if (leaving) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose()
    setLeaving(true)
    window.setTimeout(onClose, 120)
  }
  const closeRef = useRef(close)
  closeRef.current = close
  const m = 8
  const [place, setPlace] = useState<React.CSSProperties>({ left: from.left, bottom: window.innerHeight - from.top + m, maxHeight: from.top - 2 * m })
  useLayoutEffect(() => {
    const w = ref.current?.offsetWidth ?? 340
    setPlace({ left: Math.max(m, Math.min(from.left, window.innerWidth - w - m)), bottom: window.innerHeight - from.top + m, maxHeight: Math.max(160, from.top - 2 * m) })
  }, [from])
  // The button that opened it, noted before the card takes the focus (an effect here can run twice, and would then note the card).
  const [back] = useState(() => document.activeElement as HTMLElement | null)
  useEffect(() => {
    ref.current?.focus({ preventScroll: true })
    // Esc closes the card and nothing else (it doesn't also clear the timeline's selection).
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      closeRef.current()
    }
    // A press outside closes it; the button that opened it toggles it itself.
    const down = (e: PointerEvent) => {
      const t = e.target as Element
      if (!ref.current?.contains(t) && !t.closest?.('.help-link, .help-btn')) closeRef.current()
    }
    const gone = () => closeRef.current()
    window.addEventListener('keydown', key, true)
    document.addEventListener('pointerdown', down, true)
    window.addEventListener('resize', gone)
    return () => {
      window.removeEventListener('keydown', key, true)
      document.removeEventListener('pointerdown', down, true)
      window.removeEventListener('resize', gone)
      if (document.activeElement === document.body || ref.current?.contains(document.activeElement)) back?.focus?.()
    }
  }, [back])
  return (
    <section ref={ref} className={`help-pop ${leaving ? 'leaving' : ''}`} style={place} role="dialog" aria-label="How it works" tabIndex={-1}>
      <header>
        <h2>How it works</h2>
        <button type="button" className="help-close" onClick={close} aria-label="Close">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
            <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
          </svg>
        </button>
      </header>

      <p className="help-loop">Record or import → edit → Export.</p>

      <h3>Get going</h3>
      <p className="help-muted">{IN_APP ? 'In the menu bar at the top:' : 'In Terminal, in the Demo Studio folder:'}</p>
      <ol className="help-steps">
        {(IN_APP ? APP_GET_GOING : GET_GOING).map(([what, cmd]) => (
          <li key={cmd}>
            <span>{what}</span>
            {IN_APP ? <span className="help-muted">{cmd}</span> : <Cmd cmd={cmd} />}
          </li>
        ))}
      </ol>

      <details className="help-more">
        <summary>
          More
          <Chevron />
        </summary>
        <ul className="help-extra">
          {(IN_APP ? APP_EXTRA : EXTRA).map(([what, cmd]) => (
            <li key={cmd}>
              <span>{what}</span>
              {IN_APP ? <span className="help-muted">{cmd}</span> : <Cmd cmd={cmd} />}
            </li>
          ))}
        </ul>
        <ul className="help-files">
          {FILES.map(([k, v]) => (
            <li key={k}>
              <code>{k}</code> {v}
            </li>
          ))}
        </ul>
      </details>
      <details className="help-more">
        <summary>
          Shortcuts
          <Chevron />
        </summary>
        <dl className="help-keys">
          {SHORTCUTS.map(([k, v]) => (
            <div key={k}>
              <dt>
                <kbd>{k}</kbd>
              </dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </details>
    </section>
  )
}

function CopyGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinejoin="round">
      <rect x="5.5" y="5.5" width="8" height="8" rx="1.75" />
      <path d="M10.5 3.5v-.25A1.75 1.75 0 0 0 8.75 1.5h-5.5A1.75 1.75 0 0 0 1.5 3.25v5.5a1.75 1.75 0 0 0 1.75 1.75h.25" />
    </svg>
  )
}

function Chevron() {
  return (
    <svg className="help-chev" viewBox="0 0 16 16" width="12" height="12" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 3.5 10.5 8 6 12.5" />
    </svg>
  )
}

export function HelpGlyph() {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="8" cy="8" r="6" />
      <path d="M6.25 6.25a1.75 1.75 0 1 1 2.5 1.6c-.5.25-.75.6-.75 1.15v.25" />
      <path d="M8 11.25h.01" />
    </svg>
  )
}
