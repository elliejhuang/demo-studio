// The Style controls, one section at a time (Canvas, Background, Window, Frame, Cursor, Color): what the floating panel shows
// for the tool you picked. The panel has the title and Reset. All state lives in Preview; this only lays it out.
import { useRef } from 'react'
import type { Avatar, Cover } from './Chrome'
import type { ClipFit } from './types'
import type { DeviceFrame } from './device'
import { RatioPick } from './RatioPick'
import { GRADIENT_PRESETS, type BackgroundKind, type LookSettings } from './look'
import { SIZE_MAX, SIZE_MIN, SMOOTHINGS, type CursorSettings } from './cursor'
import { KEY_SIZE_MAX, KEY_SIZE_MIN, type KeySettings } from './recorder'
import { ColorSwatch, Slider, SwitchRow } from './ui'
import { FillChoice } from './VlogTools'
import { FrameControls, type Frame } from './FrameControls'
import { LookControls, type LookProps } from './LookControls'
import { Row, Seg } from './StyleBits'
import './stylepanel.css'

export type StyleSection = 'canvas' | 'background' | 'window' | 'frame' | 'cursor' | 'color'

export interface StyleProps {
  section: StyleSection
  look: LookSettings
  setL: <K extends keyof LookSettings>(key: K, value: LookSettings[K]) => void
  setLook: LookProps['setLook']
  clipLabel: string | null // "Clip 2" when there are several clips
  mixedShapes: boolean
  setFill: (f: ClipFit) => void
  pickImage: (f: File | undefined) => void
  pickAvatar: (f: File | undefined) => void
  cover: Cover
  setC: <K extends keyof Cover>(key: K, value: Cover[K]) => void
  avatar: Avatar
  setAvatar: (p: Partial<Avatar>) => void
  frameKind: Frame
  setFrame: (k: Frame, color?: DeviceFrame['color']) => void
  device?: DeviceFrame
  videoH: number
  videoW: number
  cutting: boolean
  setCut: (px: number) => void
  setCutting: (on: boolean) => void
  fades: LookProps['fades']
  setFades: LookProps['setFades']
  hasCursor: boolean
  cursor: CursorSettings
  setCursor: (c: CursorSettings) => void
  hasKeys: boolean
  keySet: KeySettings
  setKeys: (k: KeySettings) => void
  preset: LookProps['preset']
  picture: LookProps['picture']
  styleIsDefault: boolean // Reset all, under Color, puts the whole style back to how a new project starts
  resetStyle: () => void
  frameEvery: boolean
  setFrameEvery: (on: boolean) => void
}

const KINDS: { id: BackgroundKind; label: string }[] = [
  { id: 'gradient', label: 'Gradient' },
  { id: 'solid', label: 'Solid' },
  { id: 'image', label: 'Image' },
]

export function StylePanel(p: StyleProps) {
  const { look, setL } = p
  const bgInput = useRef<HTMLInputElement>(null)
  return (
    <div className="style-panel" data-section={p.section}>
      {p.section === 'color' && (
        <>
          <LookControls look={look} setLook={p.setLook} fades={p.fades} setFades={p.setFades} preset={p.preset} picture={p.picture} />
          <button type="button" className="reset-btn reset-all" disabled={p.styleIsDefault} title="Shape, background, window, color, fades, cursor and shortcuts back to how a new project starts" onClick={p.resetStyle}>
            Reset all of Style
          </button>
        </>
      )}
      {p.section === 'canvas' && (
        <>
          <RatioPick value={look.ratio} onPick={(id) => setL('ratio', id)} />
          {p.mixedShapes && <FillChoice fill={look.fill ?? 'blur'} onFill={p.setFill} />}
        </>
      )}
      {p.section === 'background' && (
        <>
        <Seg label="Background" value={look.kind} options={KINDS} onPick={(k) => setL('kind', k)} />
        {look.kind === 'gradient' && (
          <>
            <div className="dots">
              {GRADIENT_PRESETS.map((g) => (
                <button key={g.name} title={g.name} className={`gradient-dot${look.colorA === g.a && look.colorB === g.b ? ' on' : ''}`} style={{ background: `linear-gradient(135deg, ${g.a}, ${g.b})` }} onClick={() => p.setLook((l) => ({ ...l, colorA: g.a, colorB: g.b, angle: 135 }))} />
              ))}
            </div>
            <Row label="From">
              <ColorSwatch bare showHex label="From" value={look.colorA} onChange={(v) => setL('colorA', v)} />
            </Row>
            <Row label="To">
              <ColorSwatch bare showHex label="To" value={look.colorB} onChange={(v) => setL('colorB', v)} />
            </Row>
          </>
        )}
        {look.kind === 'solid' && (
          <Row label="Color">
            <ColorSwatch bare showHex label="Color" value={look.solid} onChange={(v) => setL('solid', v)} />
          </Row>
        )}
        {look.kind === 'image' && (
          <>
            <button className="reset-btn image-pick" onClick={() => bgInput.current?.click()}>
              {look.image && <span className="image-thumb" style={{ backgroundImage: `url(${look.image})` }} aria-hidden />}
              {look.image ? 'Replace image' : 'Choose image'}
            </button>
            {look.image && <Slider label="Blur" value={look.blur} min={0} max={5} step={0.1} unit="" onChange={(v) => setL('blur', v)} />}
          </>
        )}
        {/* On any background; 0 is saved as none. */}
        <Slider label="Texture" value={look.texture ?? 0} min={0} max={100} step={5} unit="%" onChange={(v) => setL('texture', v || undefined)} />
        </>
      )}
      {p.section === 'window' && (
        <>
        <Slider label="Padding" value={look.padding} min={0} max={15} step={0.5} unit="%" onChange={(v) => setL('padding', v)} />
        <Slider label="Rounded corners" value={look.radius} min={0} max={4} step={0.1} unit="" onChange={(v) => setL('radius', v)} />
        <Slider label="Shadow" value={look.shadow} min={0} max={1} step={0.1} unit="" onChange={(v) => setL('shadow', v)} />
        </>
      )}
      {p.section === 'frame' && (
        <FrameControls {...{ every: p.frameEvery, setEvery: p.clipLabel ? p.setFrameEvery : undefined, frameKind: p.frameKind, setFrame: p.setFrame, device: p.device, cover: p.cover, setC: p.setC, avatar: p.avatar, setAvatar: p.setAvatar, pickAvatar: p.pickAvatar, videoH: p.videoH, videoW: p.videoW, cutting: p.cutting, setCut: p.setCut, setCutting: p.setCutting }} />
      )}
      {p.section === 'cursor' && (
        <>
          {!p.hasCursor && !p.hasKeys && <p className="muted small">These recordings have no cursor to draw.</p>}
          {p.hasCursor && (
            <>
              <Seg label="Cursor smoothing" value={p.cursor.smoothing} options={SMOOTHINGS} onPick={(id) => p.setCursor({ ...p.cursor, smoothing: id })} />
              <Slider label="Size" value={p.cursor.size} min={SIZE_MIN} max={SIZE_MAX} step={0.25} unit="×" onChange={(v) => p.setCursor({ ...p.cursor, size: v })} />
              <SwitchRow on={p.cursor.hideIdle} onChange={(on) => p.setCursor({ ...p.cursor, hideIdle: on })} label="Hide when still" />
              <SwitchRow on={p.cursor.press} onChange={(on) => p.setCursor({ ...p.cursor, press: on })} label="Press on click" />
            </>
          )}
          {p.hasKeys && (
            <>
              <SwitchRow on={p.keySet.show} onChange={(on) => p.setKeys({ ...p.keySet, show: on })} label="Show shortcuts" />
              {p.keySet.show && <Slider label="Shortcut size" value={p.keySet.size} min={KEY_SIZE_MIN} max={KEY_SIZE_MAX} step={0.25} unit="×" onChange={(v) => p.setKeys({ ...p.keySet, size: v })} />}
            </>
          )}
        </>
      )}
      <input
        ref={bgInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          p.pickImage(e.target.files?.[0])
          e.target.value = '' // so picking the same file again still counts
        }}
      />
    </div>
  )
}
