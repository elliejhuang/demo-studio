// Clean up, Remove pauses: which pauses go, then the button that takes them out.
import { CUSTOM_MAX, CUSTOM_MIN, CUSTOM_STEP, lengthsLabel, PAUSE_MODES, pauseLengths, type CustomPause, type PauseMode } from './pauses'
import { Slider } from './ui'

const NOTES: Record<PauseMode, string> = {
  gentle: 'Only short pauses, 0.5 to 1 s; leaves 0.2 s',
  tight: 'Also longer gaps, 0.4 to 3 s; leaves 0.15 s, and 0.3 s between clips',
  custom: 'Pauses between the lengths you set; leaves 0.2 s',
}
const NAMES: Record<PauseMode, string> = { gentle: 'Gentle', tight: 'Tight', custom: 'Custom' }

export function PausesPanel(p: { mode: PauseMode; custom: CustomPause; scope: string; finding: boolean; onMode: (m: PauseMode) => void; onCustom: (c: Partial<CustomPause>) => void; onGo: () => void }) {
  const set = pauseLengths(p.mode, p.custom)
  return (
    <div className="pauses-panel">
      <div className="g-choices" role="group" aria-label="Which pauses to remove">
        {(['gentle', 'tight', 'custom'] as const).map((m) => (
          <button key={m} className={p.mode === m ? 'on' : ''} aria-pressed={p.mode === m} onClick={() => p.onMode(m)} title={NOTES[m]}>
            <span>{NAMES[m]}</span>
            <span className="muted">{m === 'custom' ? 'Between the lengths you set' : lengthsLabel(PAUSE_MODES[m])}</span>
          </button>
        ))}
      </div>
      {p.mode === 'custom' && (
        <div className="pause-custom">
          <Slider label="Shortest" value={p.custom.shortest} min={CUSTOM_MIN} max={p.custom.longest - CUSTOM_STEP} step={CUSTOM_STEP} unit="s" onChange={(v) => p.onCustom({ shortest: v })} />
          <Slider label="Longest" value={p.custom.longest} min={p.custom.shortest + CUSTOM_STEP} max={CUSTOM_MAX} step={CUSTOM_STEP} unit="s" onChange={(v) => p.onCustom({ longest: v })} />
        </div>
      )}
      <button
        className="g-wide pauses-go"
        disabled={p.finding}
        onClick={p.onGo}
        title={`Cuts out the pauses in the talking that are ${lengthsLabel(set)} long, leaving ${+(set.pad * 2).toFixed(2)} s. Each becomes a cut you can drag back or put back. ⌘Z takes them all back.`}
      >
        {p.finding ? 'Finding pauses…' : `Remove pauses${p.scope ? ` · ${p.scope.toLowerCase()}` : ''}`}
      </button>
    </div>
  )
}
