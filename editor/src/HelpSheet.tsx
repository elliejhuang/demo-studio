import { useEffect, useRef, useState } from 'react'

// "How it works": a short side sheet from the bottom of the sidebar. Everything it says is
// checked against README.md, scripts/ and the keyboard code (Preview.tsx, ProjectTimeline.tsx),
// so keep it in step when those change. The content is plain data, easy to edit.

interface Command {
  note: string
  cmd: string
}
const START: Command[] = [
  { note: 'Set up once: checks what you need, builds the recorder, installs and starts the editor', cmd: './scripts/setup.sh' },
  { note: 'Start the editor, then open the address it prints', cmd: 'npm --prefix editor run dev' },
  { note: 'The review watcher, in a second terminal', cmd: 'node scripts/watch-reviews.mjs' },
  { note: 'Recorder permissions, once (then quit Terminal with ⌘Q and reopen it)', cmd: './bin/demo-recorder doctor --fix' },
  { note: 'Record: pick a window, press Enter to stop', cmd: './bin/demo-recorder' },
]
const STEPS = [
  'Record, or press Import media (or drop files on the sidebar).',
  'Pick it under Projects.',
  'Edit: trim and split clips on the timeline, add Zoom, Speed, Sound, Text.',
  'Style: the shape, background and frame.',
  'Comment (C) on anything you want the agent to change.',
  'Export MP4. It lands in outputs/.',
]
const SHORTCUTS: [string, string][] = [
  ['Space', 'Play / pause'],
  ['← →', 'One frame (Shift: one second)'],
  ['⌘B', 'Split at the playhead'],
  ['⌘Z', 'Undo'],
  ['⌘S', 'Save now'],
  ['T', 'Add text'],
  ['C', 'Comment'],
  ['M', 'Marker'],
  ['P', 'Pan, inside a zoom'],
  ['Delete', 'Remove what’s selected'],
  ['Shift-click', 'Select several clips or layers'],
  ['Esc', 'Close, clear the selection, cancel a drag'],
  ['+  −  0', 'Zoom the timeline in, out, fit'],
]
const FILES: [string, string][] = [
  ['recordings/', 'One folder per recording or import'],
  ['projects/', 'Your edits, one JSON file per project'],
  ['outputs/', 'Exported MP4s'],
  ['audio/', 'Music and sounds you’ve added'],
]

// Copies the command. Where the browser won't allow it, the command is selected instead, ready for ⌘C.
function Copy({ cmd }: { cmd: string }) {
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
    <div className="help-cmd">
      <code ref={code}>{cmd}</code>
      <button
        type="button"
        className={state === 'copied' ? 'done' : ''}
        aria-label={`Copy ${cmd}`}
        onClick={() => {
          const fallback = () => {
            const el = code.current
            if (el) getSelection()?.selectAllChildren(el)
            show('select')
          }
          if (!navigator.clipboard) return fallback()
          navigator.clipboard.writeText(cmd).then(() => show('copied'), fallback)
        }}
      >
        {state === 'copied' ? 'Copied' : state === 'select' ? 'Press ⌘C' : 'Copy'}
      </button>
    </div>
  )
}

export function HelpSheet({ onClose }: { onClose: () => void }) {
  const [leaving, setLeaving] = useState(false)
  const closeBtn = useRef<HTMLButtonElement>(null)
  const close = () => {
    if (leaving) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return onClose()
    setLeaving(true)
    window.setTimeout(onClose, 160)
  }
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    closeBtn.current?.focus()
    // Esc closes the sheet and nothing else (it doesn't also clear the timeline's selection).
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopPropagation()
      closeRef.current()
    }
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('keydown', key, true)
      back?.focus?.()
    }
  }, [])
  return (
    <div className={`help-layer ${leaving ? 'leaving' : ''}`}>
      <div className="help-scrim" onPointerDown={close} />
      <section className="help-sheet" role="dialog" aria-modal="true" aria-labelledby="help-title">
        <header>
          <h2 id="help-title">How it works</h2>
          <button ref={closeBtn} type="button" className="help-close" onClick={close} aria-label="Close">
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round">
              <path d="M4.5 4.5l7 7M11.5 4.5l-7 7" />
            </svg>
          </button>
        </header>

        <h3>Start it</h3>
        <p className="help-note">In Terminal, in the Demo Studio folder.</p>
        {START.map((c) => (
          <div key={c.cmd} className="help-step">
            <p>{c.note}</p>
            <Copy cmd={c.cmd} />
          </div>
        ))}

        <h3>Make a video</h3>
        <ol className="help-list">
          {STEPS.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>

        <h3>Review loop</h3>
        <ul className="help-list plain">
          <li>Comments collect in the Comments panel. Send to agent sets the video to Changes requested.</li>
          <li>The watcher sees it and runs Claude Code with /apply-comments. It edits the video, keeps the old edit in Versions, and sets In review.</li>
          <li>No watcher running? In Claude Code, in this folder, run:</li>
        </ul>
        <Copy cmd="/apply-comments" />

        <h3>Shortcuts</h3>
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

        <h3>Where files live</h3>
        <dl className="help-keys files">
          {FILES.map(([k, v]) => (
            <div key={k}>
              <dt>
                <code>{k}</code>
              </dt>
              <dd>{v}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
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
