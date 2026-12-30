// One quiet line in the Export panel when something looks like a mistake (findings.ts). It opens a list; a click closes the
// panel and goes there (the playhead's frame is also the thumbnail, so it mustn't move behind an open panel).
import { useState } from 'react'
import type { Finding } from './findings'

const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

export function ExportChecks({ list, onGo }: { list: Finding[]; onGo: (t: number) => void }) {
  const [open, setOpen] = useState(false)
  if (!list.length) return null
  return (
    <div className={`export-more ${open ? 'open' : ''}`}>
      <button className="more-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{list.length === 1 ? '1 thing to look at' : `${list.length} things to look at`}</span>
        <span className="muted">{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <ul className="export-checks">
          {list.map((f, i) => (
            <li key={i}>
              <button onClick={() => onGo(f.t)}>
                <span className="muted">{clock(f.t)}</span>
                {f.what}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
