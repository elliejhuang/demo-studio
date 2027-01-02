// Auto zoom settings (the zoom every click gets, and how it eases). Lives in the left column under Edit's Zoom tool.
import { useState } from 'react'
import { Slider, Toggle } from './ui'
import { ZOOM_MAX, ZOOM_MIN, type ZoomSettings } from './zoom'

export function AutoZoom(p: {
  zoom: ZoomSettings
  set: <K extends keyof ZoomSettings>(key: K, value: ZoomSettings[K]) => void
  clicks: number // clicks in the focused clip's recording
  clipLabel: string | null // "Clip 2" when there are several
  regenerate: () => void
  sampleClicks: boolean // the recording has no clicks but has sample ones
  useSample: boolean
  setUseSample: (on: boolean) => void
}) {
  const [confirm, setConfirm] = useState(false)
  const { zoom, set } = p
  return (
    <div className="auto-zoom">
      <Toggle on={zoom.enabled} onChange={(on) => set('enabled', on)} label="Zooms on" />
      {/* Zooms ease with a spring (a project saved with another easing keeps it); follow cursor is set per zoom in its pop-up. */}
      <div className="fields" data-disabled={!zoom.enabled}>
        <Slider label="Zoom level" value={zoom.level} min={ZOOM_MIN} max={ZOOM_MAX} step={0.1} unit="×" onChange={(v) => set('level', v)} />
        <Slider label="Zoom in" value={zoom.easeIn} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeIn', v)} />
        <Slider label="Hold after click" value={zoom.hold} min={0} max={3} step={0.1} unit="s" onChange={(v) => set('hold', v)} />
        <Slider label="Zoom out" value={zoom.easeOut} min={0.2} max={1.5} step={0.1} unit="s" onChange={(v) => set('easeOut', v)} />
      </div>
      {p.clicks > 0 &&
        (confirm ? (
          <div className="confirm-inline" onKeyDown={(e) => e.key === 'Escape' && (e.preventDefault(), setConfirm(false))}>
            <p className="muted">Replace every zoom{p.clipLabel ? ` in ${p.clipLabel.toLowerCase()}` : ''} with one at each click?</p>
            <div className="g-pair">
            <button
              className="reset-btn on"
              autoFocus
              onClick={() => {
                p.regenerate()
                setConfirm(false)
              }}
            >
              Replace zooms
            </button>
            <button className="reset-btn" onClick={() => setConfirm(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button className="g-wide" onClick={() => setConfirm(true)} title="Replaces all zooms with one at each click in the recording (Undo brings them back)">
            Put a zoom on every click{p.clipLabel ? ` (${p.clipLabel.toLowerCase()})` : ''}
          </button>
        ))}
      {p.sampleClicks && (
        <label className="check inline" title="This recording has no clicks logged. Sample clicks let you try zooms.">
          <input type="checkbox" checked={p.useSample} onChange={(e) => p.setUseSample(e.target.checked)} />
          Use 4 sample clicks
        </label>
      )}
    </div>
  )
}
