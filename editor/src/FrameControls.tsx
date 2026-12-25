// The Frame section: None / Browser / iPad / iPhone, and under Browser a compact row of options (tab title and
// address, dark bar, profile picture in a pop-over, bar height and Y in recording pixels). Labels are aria-labels only.
import { useEffect, useRef, useState } from 'react'
import type { Avatar, AvatarKind, Cover } from './Chrome'
import type { DeviceFrame } from './device'
import type { FrameKind } from './frameAll'
import { barPctOf, barPxOf } from './frameRect'
import { ColorSwatch } from './ui'
import { IconToggle, NumField, Popover, Seg } from './StyleBits'

export type Frame = FrameKind
const REACH = [
  { id: 'every', label: 'Every clip' },
  { id: 'one', label: 'This clip' },
] as const
const FRAMES: { id: Frame; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'browser', label: 'Browser' },
  { id: 'ipad', label: 'iPad' },
  { id: 'iphone', label: 'iPhone' },
]
const WAYS = [
  { id: 'top', label: 'Add on top' },
  { id: 'replace', label: 'Replace browser' },
] as const
const SHADES = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
] as const
const AVATARS: { id: AvatarKind; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'dot', label: 'Colour dot' },
  { id: 'initial', label: 'Initial' },
  { id: 'image', label: 'Image' },
]

export interface FrameProps {
  frameKind: Frame
  setFrame: (k: Frame, color?: DeviceFrame['color']) => void
  every: boolean // the frame goes on every clip
  setEvery?: (on: boolean) => void // left out with one clip: nothing to choose
  device?: DeviceFrame
  cover: Cover
  setC: <K extends keyof Cover>(key: K, value: Cover[K]) => void
  avatar: Avatar
  setAvatar: (p: Partial<Avatar>) => void
  pickAvatar: (f: File | undefined) => void
  videoW: number
  cutting: boolean // choosing where the old header ends, on the video
  setCut: (px: number) => void
  setCutting: (on: boolean) => void // on: also suggests a place when nothing is hidden yet
  videoH: number // the clip's recording height in pixels (the bar's height and Y are in recording pixels)
}

export function FrameControls(p: FrameProps) {
  const { cover, avatar } = p
  const [pop, setPop] = useState(false)
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const { setCutting } = p
  useEffect(() => () => setCutting(false), []) // leaving the Frame section ends it
  const pickKind = (k: AvatarKind) => {
    if (k === 'image' && !avatar.image) file.current?.click()
    else if (k === 'initial' && !avatar.letter.trim()) p.setAvatar({ kind: 'initial', letter: (cover.label.trim()[0] ?? 'A').toUpperCase() })
    else p.setAvatar({ kind: k })
  }
  return (
    <>
      <Seg label="Frame around this clip" value={p.frameKind} options={FRAMES} onPick={(k) => p.setFrame(k)} />
      {p.setEvery && <Seg label="Which clips get the frame" value={p.every ? 'every' : 'one'} options={REACH} onPick={(r) => p.setEvery!(r === 'every')} />}
      {p.device && <Seg label="Device colour" value={p.device.color} options={SHADES} onPick={(c) => p.setFrame(p.device!.kind, c)} />}
      {cover.enabled && !p.device && (
        <>
          <div className="pair">
            <input className="text" type="text" aria-label="Tab title" value={cover.label} placeholder="Tab title" onChange={(e) => p.setC('label', e.target.value)} />
            <input className="text" type="text" aria-label="Address" value={cover.url} placeholder="Address" onChange={(e) => p.setC('url', e.target.value)} />
          </div>
          <Seg label="Where the browser header goes" value={cover.cut || p.cutting ? 'replace' : 'top'} options={WAYS} onPick={(k) => (k === 'replace' ? setCutting(true) : (setCutting(false), p.setCut(0)))} />
          {(!!cover.cut || p.cutting) && (
            <div className="mini-row cut-row">
              <NumField label="Hide from the top" prefix="Hide top" value={cover.cut ?? 0} min={0} max={Math.floor(p.videoH * 0.6)} onChange={p.setCut} />
              <button type="button" className="reset-btn" aria-pressed={p.cutting} title="Drag a line on the video to where the old header ends" onClick={() => setCutting(!p.cutting)}>
                {p.cutting ? 'Done' : 'Adjust'}
              </button>
            </div>
          )}
          <div className="mini-row">
            <IconToggle on={cover.theme === 'dark'} label="Dark browser bar" onChange={(on) => p.setC('theme', on ? 'dark' : 'light')}>
              <svg viewBox="0 0 16 16" aria-hidden>
                <path d="M13.5 9.6A5.7 5.7 0 0 1 6.4 2.5a5.7 5.7 0 1 0 7.1 7.1Z" />
              </svg>
            </IconToggle>
            <button
              type="button"
              ref={setAnchor}
              className={`icon-toggle avatar-btn${pop ? ' on' : ''}`}
              aria-label="Profile picture"
              aria-haspopup="dialog"
              aria-expanded={pop}
              title="Profile picture"
              onClick={() => setPop((o) => !o)}
            >
              <span
                className={`avatar-dot k-${avatar.kind}`}
                style={avatar.kind === 'image' && avatar.image ? { backgroundImage: `url(${avatar.image})` } : avatar.kind === 'dot' || avatar.kind === 'initial' ? { background: avatar.color } : undefined}
                aria-hidden
              >
                {avatar.kind === 'initial' ? avatar.letter.trim()[0]?.toUpperCase() : ''}
              </span>
            </button>
            <NumField label="Bar height" prefix="Height" value={barPxOf(cover.height, p.videoH)} min={Math.ceil(Math.min(p.videoW, p.videoH) * 0.04)} max={Math.floor(Math.max(p.videoH * 0.3, p.videoW * 0.15))} onChange={(px) => p.setC('height', barPctOf(px, p.videoH))} />
            <NumField label="Browser Y offset" prefix="Y" value={cover.y ?? 0} min={-p.videoH} max={p.videoH} onChange={(y) => p.setC('y', y)} />
          </div>
          {pop && (
            <Popover anchor={anchor} label="Profile picture" onClose={() => setPop(false)}>
              <Seg label="Profile picture kind" value={avatar.kind} options={AVATARS} onPick={pickKind} />
              {(avatar.kind === 'dot' || avatar.kind === 'initial') && (
                <div className="mini-row">
                  <ColorSwatch bare showHex label="Colour" value={avatar.color} onChange={(v) => p.setAvatar({ color: v })} />
                  {avatar.kind === 'initial' && <input className="text letter" type="text" maxLength={1} value={avatar.letter} onChange={(e) => p.setAvatar({ letter: e.target.value.toUpperCase() })} aria-label="Letter on the profile picture" />}
                </div>
              )}
              {avatar.kind === 'image' && avatar.image && (
                <button className="reset-btn" onClick={() => file.current?.click()} title="Use another image">
                  Replace image
                </button>
              )}
            </Popover>
          )}
        </>
      )}
      <input
        ref={file}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          p.pickAvatar(e.target.files?.[0])
          e.target.value = ''
        }}
      />
    </>
  )
}
