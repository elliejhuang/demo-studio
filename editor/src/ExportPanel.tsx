// The Export panel. At the top, where the video is going: YouTube (also saves a thumbnail of the frame at the playhead, a
// description with the chapters, and the captions as an .srt next to the MP4, server/youtube.ts) or X (the video alone).
// Under it, a plain list of the files that will be made. Then one button: YouTube 1080p (H.264 + AAC, 1920 on the long
// side, the clips' own frame rate).
// There is only that one export: what More sets (GIF, size, frame rate, loudness, motion blur, captions)
// is what the button does, and its label follows the size ("YouTube 4K"; "GIF" for a GIF).
import { useEffect, useState, type ReactNode } from 'react'
import { EXPORT_RATES } from './editing'
import { GIF_SIZES, gifEstimate, sizeLabel } from './gif'
import { exportFiles, goLabel, X_FREE, type ExportFor } from './exportFor'
import { ExportChecks } from './ExportChecks'
import type { Finding } from './findings'
import { Seg } from './StyleBits'
import { Toggle } from './ui'

// Export sizes: the longest side of the MP4.
export const EXPORT_SIZES = [
  { width: 1280, title: '720p' },
  { width: 1920, title: 'Standard' },
  { width: 2560, title: 'Large' },
  { width: 3840, title: '4K' },
]
// The stage's picture right now, small (a data URL), for the thumbnail until the server's render lands. The stage's
// <canvas> only holds overlays (it is transparent), so the frame comes from the <video> that is showing, with
// the canvas drawn over it.
export function canvasPicture(c: HTMLCanvasElement | null): string | null {
  const box = c?.parentElement
  if (!c || !box) return null
  const vid = [...box.querySelectorAll('video')].find((v) => v.style.visibility !== 'hidden' && v.readyState >= 2 && v.videoWidth > 0)
  if (!vid) return null
  try {
    const o = document.createElement('canvas')
    o.width = 320
    o.height = 180
    const g = o.getContext('2d')
    if (!g) return null
    g.fillStyle = '#e8e8e8'
    g.fillRect(0, 0, o.width, o.height)
    const draw = (src: CanvasImageSource, w: number, h: number) => {
      const k = Math.max(o.width / w, o.height / h)
      g.drawImage(src, (o.width - w * k) / 2, (o.height - h * k) / 2, w * k, h * k)
    }
    draw(vid, vid.videoWidth, vid.videoHeight)
    if (c.width && c.height) draw(c, c.width, c.height)
    return o.toDataURL('image/jpeg', 0.8)
  } catch {
    return null
  }
}
const FOR = [
  { id: 'youtube', label: 'YouTube' },
  { id: 'x', label: 'X' },
] as const

export interface ExportPanelProps {
  name: string
  at: number // the playhead (project time) when the panel opened: the thumbnail's frame
  save: () => Promise<boolean> // the server draws what's on disk
  aspect: number
  total: number
  to: ExportFor
  onTo: (to: ExportFor) => void
  srt: boolean // captions are written beside a YouTube export
  chapters: boolean
  gif: boolean
  width: number
  fps: 'match' | (typeof EXPORT_RATES)[number]
  sourceFps: number
  loudness: boolean
  joinFades: boolean // Soften audio cuts: 10 ms fades at every cut (left out of the project: off)
  motionBlur: boolean
  more: boolean
  savingFrame: boolean
  captionsField: ReactNode
  onFormat: (gif: boolean) => void
  onWidth: (w: number) => void
  onFps: (f: 'match' | (typeof EXPORT_RATES)[number]) => void
  onLoudness: (on: boolean) => void
  onJoinFades: (on: boolean) => void
  onBlur: (on: boolean) => void
  onMore: (open: boolean) => void
  onSaveFrame: () => void
  result?: ReactNode // after an export: Show in Finder, Copy
  soundField?: ReactNode // Save sound as M4A
  frame: () => string | null // the stage's current picture, to show at once
  checks: Finding[] // what looks like a mistake, if anything
  onCheck: (t: number) => void
  busy: boolean // one is being made: the next can start when it's done
  onGo: () => void
}

// The frame at the playhead, small, as the thumbnail will be (drawn by the server, not saved).
function ThumbPreview({ name, at, save, frame }: Pick<ExportPanelProps, 'name' | 'at' | 'save' | 'frame'>) {
  const [t] = useState(at)
  // The stage's own frame first, so the box is never empty; the server's render replaces it when it lands.
  const [src, setSrc] = useState<string | null>(frame)
  useEffect(() => {
    let stop = false
    let url: string | null = null
    void (async () => {
      if (!(await save()) || stop) return
      const r = await fetch(`/api/export/frame?name=${encodeURIComponent(name)}&width=480&t=${t.toFixed(3)}&preview=1`, { method: 'POST' }).catch(() => null)
      if (!r?.ok || stop) return
      url = URL.createObjectURL(await r.blob())
      if (stop) return URL.revokeObjectURL(url)
      setSrc(url)
    })()
    return () => {
      stop = true
      if (url) URL.revokeObjectURL(url)
    }
    // Once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  return (
    <div className="export-thumb" data-export-thumb role="img" aria-label="Thumbnail" style={src ? { backgroundImage: `url(${src})` } : undefined} />
  )
}

export function ExportPanel(p: ExportPanelProps) {
  const files = exportFiles(p)
  return (
    <div className="export-panel" role="dialog" aria-label="Export settings">
      {p.result}
      <Seg label="Where it's going" value={p.to} options={FOR} onPick={p.onTo} />
      <div>
        <ul className="export-files" aria-label="What you'll get">
          {files.map((f) => (
            <li key={f}>
              <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3 8.5 6.5 12 13 4.5" />
              </svg>
              <span>
                {f.split(', ')[0]}
                <span className="muted">{f.split(', ').slice(1).join(', ')}</span>
              </span>
              {f.startsWith('Thumbnail') && <ThumbPreview name={p.name} at={p.at} save={p.save} frame={p.frame} />}
            </li>
          ))}
        </ul>
        {p.to === 'x' && !p.gif && p.total > X_FREE && <span className="chip-sub">Over 2:20, so X needs Premium to post it</span>}
      </div>
      <ExportChecks list={p.checks} onGo={p.onCheck} />
      <div className={`export-more ${p.more ? 'open' : ''}`}>
        <button className="more-toggle" aria-label="More" aria-expanded={p.more} onClick={() => p.onMore(!p.more)}>
          <span>More</span>
          <span className="muted">{p.more ? 'Hide' : 'Show'}</span>
        </button>
        {p.more && (
          <div className="export-more-body">
            <div className="export-field">
              <span className="export-label" id="export-format">
                Format
                {p.gif && <span className="muted"> · about {sizeLabel(gifEstimate(p.width, p.aspect, p.total))}</span>}
              </span>
              <div className="chips" role="group" aria-labelledby="export-format">
                <button className={!p.gif ? 'on' : ''} aria-pressed={!p.gif} onClick={() => p.onFormat(false)}>
                  MP4
                  <span className="chip-sub">video</span>
                </button>
                <button className={p.gif ? 'on' : ''} aria-pressed={p.gif} onClick={() => p.onFormat(true)} title="Loops, no sound">
                  GIF
                  <span className="chip-sub">loops</span>
                </button>
              </div>
            </div>
            <div className="export-field">
              <span className="export-label" id="export-size">
                Size <span className="muted">({p.gif ? 'width' : 'longest side'})</span>
              </span>
              <div className={`chips ${p.gif ? '' : 'four'}`} role="group" aria-labelledby="export-size">
                {(p.gif ? GIF_SIZES : EXPORT_SIZES).map((x) => (
                  <button key={x.width} className={p.width === x.width ? 'on' : ''} aria-pressed={p.width === x.width} onClick={() => p.onWidth(x.width)}>
                    <span>{x.title}</span>
                    <span className="chip-sub">{x.width}</span>
                  </button>
                ))}
              </div>
            </div>
            {!p.gif && (
              <>
                <div className="export-field">
                  <span className="export-label" id="export-fps">
                    Frame rate
                  </span>
                  <div className="chips four" role="group" aria-labelledby="export-fps">
                    <button className={p.fps === 'match' ? 'on' : ''} aria-pressed={p.fps === 'match'} onClick={() => p.onFps('match')} title="The clips' own frame rate">
                      Match
                      <span className="chip-sub">{p.sourceFps}</span>
                    </button>
                    {EXPORT_RATES.map((f) => (
                      <button key={f} className={p.fps === f ? 'on' : ''} aria-pressed={p.fps === f} onClick={() => p.onFps(f)}>
                        {f}
                        <span className="chip-sub">fps</span>
                      </button>
                    ))}
                  </div>
                </div>
                <div className="export-field" title="Brings the sound to YouTube's level (-14 LUFS). The preview plays your sound as it is.">
                  <Toggle on={p.loudness} onChange={p.onLoudness} label="YouTube loudness" />
                </div>
                <div className="export-field" title="Fades the sound in and out over 10 ms at every cut, so a cut that lands on a word or noise doesn't click. Leave off to keep click sounds and hard cuts crisp.">
                  <Toggle on={p.joinFades} onChange={p.onJoinFades} label="Soften audio cuts" />
                </div>
                <div className="export-field" title="Softens fast zooms and cursor moves. Only frames that move fast are blurred, so the export stays quick.">
                  <Toggle on={p.motionBlur} onChange={p.onBlur} label="Motion blur" />
                </div>
                {p.to === 'youtube' && p.captionsField}
              </>
            )}
            <button className="reset-btn" disabled={p.savingFrame} title="The frame at the playhead as a PNG at this size, in outputs/ (for a thumbnail)" onClick={p.onSaveFrame}>
              Save frame as PNG
            </button>
            {p.soundField}
          </div>
        )}
      </div>
      <button className="btn primary export-go" data-export-youtube disabled={p.busy} onClick={p.onGo} title={p.busy ? 'One video exports at a time' : `Makes: ${files.join('; ')}`}>
        {p.busy ? 'Exporting…' : goLabel(p.gif, p.width, p.to)}
      </button>
      <p className="export-where">Saves to the outputs folder on this Mac. Nothing is uploaded.</p>
    </div>
  )
}
