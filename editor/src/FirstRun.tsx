import { useState } from 'react'
import { Cmd } from './HelpPopover'
import { IN_APP } from './inApp'

// What the main area holds before there is any project: a place to drop a file, the two ways to
// start (import, or record from Terminal), and where your files stay.
export function FirstRun({ importing, onPick, onFiles }: { importing: string | null; onPick: () => void; onFiles: (files: FileList) => void }) {
  const [over, setOver] = useState(false)
  return (
    <section
      className={`first-run${over ? ' over' : ''}`}
      data-first-run
      aria-label="Start a project"
      onDragOver={(e) => {
        if (![...e.dataTransfer.types].includes('Files')) return
        e.preventDefault()
        setOver(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (e.dataTransfer.files.length && !importing) onFiles(e.dataTransfer.files)
      }}
    >
      <svg className="first-run-art" viewBox="0 0 48 48" aria-hidden>
        <rect x="6" y="10" width="36" height="24" rx="4" />
        <path d="M24 17v10M19.5 22.5 24 27l4.5-4.5M14 40h20" />
      </svg>
      <h2>{importing ? `Importing ${importing}…` : 'Drop a video here'}</h2>
      <p>Then trim it, zoom in on the details, and add text and music.</p>
      <button className="btn primary" disabled={!!importing} onClick={onPick}>
        Import media
      </button>
      <div className="first-run-rec">
        {IN_APP ? (
          <p>Or record your screen, from the Record menu at the top.</p>
        ) : (
          <>
            <p>Or record your screen, from Terminal in this folder:</p>
            <Cmd cmd="./bin/demo-recorder" />
          </>
        )}
      </div>
      <p className="first-run-private">Your videos stay on this Mac.</p>
    </section>
  )
}
