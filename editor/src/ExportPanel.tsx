// The Export panel. It opens with one button: YouTube 1080p (H.264 + AAC, 1920 on the long side,
// the clips' own frame rate), which also saves a thumbnail of the frame at the playhead, a
// description with the chapters, and the captions as an .srt next to the MP4 (server/youtube.ts).
// Everything else (GIF, other sizes, frame rate, loudness, motion blur, Save frame) is under More.
import { useEffect, useState, type ReactNode } from 'react'
import { EXPORT_RATES } from './editing'
import { GIF_SIZES, gifEstimate, sizeLabel } from './gif'
import { Toggle } from './ui'

// Export sizes: the longest side of the MP4.
export const EXPORT_SIZES = [
  { width: 1280, title: '720p' },
  { width: 1920, title: 'Standard' },
  { width: 2560, title: 'Large' },
  { width: 3840, title: '4K' },
]
export const YOUTUBE_WIDTH = 1920

export interface ExportPanelProps {
  name: string
  at: number // the playhead (project time) when the panel opened: the thumbnail's frame
  save: () => Promise<boolean> // the server draws what's on disk
  aspect: number
  total: number
  gif: boolean
  width: number
  fps: 'match' | (typeof EXPORT_RATES)[number]
  sourceFps: number
  loudness: boolean
  motionBlur: boolean
  more: boolean
  savingFrame: boolean
  captionsField: ReactNode
  onFormat: (gif: boolean) => void
  onWidth: (w: number) => void
  onFps: (f: 'match' | (typeof EXPORT_RATES)[number]) => void
  onLoudness: (on: boolean) => void
  onBlur: (on: boolean) => void
  onMore: (open: boolean) => void
  onSaveFrame: () => void
  onGo: (youtube: boolean) => void
}

// The frame at the playhead, small, as the thumbnail will be (drawn by the server, not saved).
function ThumbPreview({ name, at, save }: Pick<ExportPanelProps, 'name' | 'at' | 'save'>) {
  const [t] = useState(at)
  const [src, setSrc] = useState<string | null>(null)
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
    <div className="export-thumb-block">
      <div className="export-thumb" data-export-thumb role="img" aria-label="Thumbnail" style={src ? { backgroundImage: `url(${src})` } : undefined} />
      <span className="export-label">Thumbnail</span>
    </div>
  )
}

export function ExportPanel(p: ExportPanelProps) {
  return (
    <div className="export-panel" role="dialog" aria-label="Export settings">
      <ThumbPreview name={p.name} at={p.at} save={p.save} />
      <button className="btn primary export-go" data-export-youtube onClick={() => p.onGo(true)} title="MP4 for YouTube, with a thumbnail, a description and the captions beside it">
        YouTube 1080p
      </button>
      <div className={`export-more ${p.more ? 'open' : ''}`}>
        <button className="more-toggle" aria-expanded={p.more} onClick={() => p.onMore(!p.more)}>
          <svg className="caret" viewBox="0 0 12 12" aria-hidden>
            <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          More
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
                  <Toggle on={p.loudness} onChange={p.onLoudness} label="Even out loudness" />
                </div>
                <div className="export-field" title="Softens fast zooms and cursor moves. Only frames that move fast are blurred, so the export stays quick.">
                  <Toggle on={p.motionBlur} onChange={p.onBlur} label="Motion blur" />
                </div>
                {p.captionsField}
              </>
            )}
            <button className="reset-btn" disabled={p.savingFrame} title="The frame at the playhead as a PNG at this size, in outputs/ (for a thumbnail)" onClick={p.onSaveFrame}>
              Save frame as PNG
            </button>
            <button className="btn export-go" onClick={() => p.onGo(false)}>
              Export
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
