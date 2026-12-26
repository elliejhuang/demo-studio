// The Style controls: an accordion in the left column (Look, Canvas, Window, Frame, Cursor). One section is open
// under its header and scrolls inside the column; each section's Reset sits at its bottom-right.
// All state lives in Preview; this only lays it out.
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
import { AccSection } from './Accordion'
import { FrameControls, type Frame } from './FrameControls'
import { LookControls, type LookProps } from './LookControls'
import { Row, Seg } from './StyleBits'
import './stylepanel.css'

export type StyleSection = 'look' | 'canvas' | 'window' | 'frame' | 'cursor'

export interface StyleProps {
  section: StyleSection | null
  setSection: (s: StyleSection | null) => void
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
  frameIsDefault: boolean
  resetFrame: () => void
  fades: LookProps['fades']
  setFades: LookProps['setFades']
  hasCursor: boolean
  cursor: CursorSettings
  setCursor: (c: CursorSettings) => void
  hasKeys: boolean
  keySet: KeySettings
  setKeys: (k: KeySettings) => void
  preset: LookProps['preset']
  styleIsDefault: boolean // Look's Reset puts the whole style back to how a new project starts
  resetStyle: () => void
  canvasIsDefault: boolean
  resetCanvas: () => void
  windowIsDefault: boolean
  frameEvery: boolean
  setFrameEvery: (on: boolean) => void
  resetWindow: () => void
}

const KINDS: { id: BackgroundKind; label: string }[] = [
  { id: 'gradient', label: 'Gradient' },
  { id: 'solid', label: 'Solid' },
  { id: 'image', label: 'Image' },
]

export function StylePanel(p: StyleProps) {
  const { look, setL } = p
  const bgInput = useRef<HTMLInputElement>(null)
  const open = (s: StyleSection) => ({ open: p.section === s, onToggle: () => p.setSection(p.section === s ? null : s) })
  return (
    <div className="style-panel acc-list">
      <AccSection title="Look" {...open('look')} onReset={p.resetStyle} resetDisabled={p.styleIsDefault} resetLabel="Reset all" resetTitle="Shape, background, window, colour, fades, cursor and shortcuts back to how a new project starts">
        <LookControls look={look} setLook={p.setLook} fades={p.fades} setFades={p.setFades} preset={p.preset} />
      </AccSection>

      <AccSection title="Canvas" {...open('canvas')} onReset={p.resetCanvas} resetDisabled={p.canvasIsDefault}>
        <RatioPick value={look.ratio} onPick={(id) => setL('ratio', id)} />
        {p.mixedShapes && <FillChoice fill={look.fill ?? 'blur'} onFill={p.setFill} />}
        <Seg label="Background" value={look.kind} options={KINDS} onPick={(k) => setL('kind', k)} />
        {look.kind === 'gradient' && (
          <>
            <div className="dots">
              {GRADIENT_PRESETS.map((g) => (
                <button key={g.name} title={g.name} className="gradient-dot" style={{ background: `linear-gradient(135deg, ${g.a}, ${g.b})` }} onClick={() => p.setLook((l) => ({ ...l, colorA: g.a, colorB: g.b, angle: 135 }))} />
              ))}
            </div>
            <div className="mini-row">
              <ColorSwatch bare showHex label="From" value={look.colorA} onChange={(v) => setL('colorA', v)} />
              <ColorSwatch bare showHex label="To" value={look.colorB} onChange={(v) => setL('colorB', v)} />
            </div>
          </>
        )}
        {look.kind === 'solid' && <ColorSwatch bare showHex label="Colour" value={look.solid} onChange={(v) => setL('solid', v)} />}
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
      </AccSection>

      <AccSection title="Window" {...open('window')} onReset={p.resetWindow} resetDisabled={p.windowIsDefault}>
        <Slider label="Padding" value={look.padding} min={0} max={15} step={0.5} unit="%" onChange={(v) => setL('padding', v)} />
        <Slider label="Rounded corners" value={look.radius} min={0} max={4} step={0.1} unit="" onChange={(v) => setL('radius', v)} />
        <Slider label="Shadow" value={look.shadow} min={0} max={1} step={0.1} unit="" onChange={(v) => setL('shadow', v)} />
      </AccSection>

      <AccSection title="Frame" {...open('frame')} onReset={p.resetFrame} resetDisabled={p.frameIsDefault} resetTitle={p.clipLabel ? `Back to how ${p.frameEvery ? 'every clip' : p.clipLabel.toLowerCase()} started` : undefined}>
        <FrameControls {...{ every: p.frameEvery, setEvery: p.clipLabel ? p.setFrameEvery : undefined, frameKind: p.frameKind, setFrame: p.setFrame, device: p.device, cover: p.cover, setC: p.setC, avatar: p.avatar, setAvatar: p.setAvatar, pickAvatar: p.pickAvatar, videoH: p.videoH, videoW: p.videoW, cutting: p.cutting, setCut: p.setCut, setCutting: p.setCutting }} />
      </AccSection>

      {(p.hasCursor || p.hasKeys) && (
        <AccSection title="Cursor" {...open('cursor')}>
          {p.hasCursor && (
            <>
              <Row label="Smoothing">
                <Seg label="Cursor smoothing" value={p.cursor.smoothing} options={SMOOTHINGS} onPick={(id) => p.setCursor({ ...p.cursor, smoothing: id })} />
              </Row>
              <Slider label="Size" value={p.cursor.size} min={SIZE_MIN} max={SIZE_MAX} step={0.25} unit="×" onChange={(v) => p.setCursor({ ...p.cursor, size: v })} />
              <SwitchRow on={p.cursor.hideIdle} onChange={(on) => p.setCursor({ ...p.cursor, hideIdle: on })} label="Hide when still" />
              <SwitchRow on={p.cursor.press} onChange={(on) => p.setCursor({ ...p.cursor, press: on })} label="Press on click" />
            </>
          )}
          {p.hasKeys && (
            <>
              <SwitchRow on={p.keySet.show} onChange={(on) => p.setKeys({ ...p.keySet, show: on })} label="Show shortcuts" />
              {p.keySet.show && <Slider label="Size" value={p.keySet.size} min={KEY_SIZE_MIN} max={KEY_SIZE_MAX} step={0.25} unit="×" onChange={(v) => p.setKeys({ ...p.keySet, size: v })} />}
            </>
          )}
        </AccSection>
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
