// Add, Text: plain text, the ready-made titles, and the end screens.
import { TEXT_TEMPLATES } from './overlay'

export function TextMenu(p: { onText: (t: (typeof TEXT_TEMPLATES)[number]) => void; onEnd: (blurred: boolean) => void; busy: boolean }) {
  return (
    <div className="g-list text-menu" role="menu" aria-label="Add text">
      {TEXT_TEMPLATES.map((t) => (
        <button key={t.id} role="menuitem" title={t.note} onClick={() => p.onText(t)}>
          <span>{t.title}</span>
          {t.id === 'plain' && <kbd>T</kbd>}
        </button>
      ))}
      {[false, true].map((blurred) => (
        <button key={String(blurred)} role="menuitem" disabled={p.busy} title={blurred ? 'The last frame, blurred' : 'A 20 s card to finish on'} onClick={() => p.onEnd(blurred)}>
          <span>{blurred ? 'End screen on last frame' : 'End screen'}</span>
          {!blurred && <span className="muted">20 s</span>}
        </button>
      ))}
    </div>
  )
}
