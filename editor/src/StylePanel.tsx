// The Style controls: a list of five sections (like the Edit tool list) and one panel showing only
// the picked section. Every control is a row: label in a fixed column, the control right after it.
// All state lives in Preview; this only lays it out.
import { useRef, useState, type ReactNode } from 'react'
import type { Avatar, AvatarKind, Cover } from './Chrome'
import type { ClipFit } from './types'
import type { DeviceFrame, DeviceKind } from './device'
import { GRADIENT_PRESETS, RATIOS, type BackgroundKind, type LookSettings } from './look'
import { LOOKS, DEFAULT_FADE_SECONDS, type ColorLook } from './vlog'
import { SIZE_MAX, SIZE_MIN, SMOOTHINGS, type CursorSettings } from './cursor'
import { KEY_SIZE_MAX, KEY_SIZE_MIN, type KeySettings } from './recorder'
import type { PresetId } from './presets'
import { ColorSwatch, ContextMenu, Slider, SwitchRow } from './ui'
import { FillChoice, LookExtras, PresetRow } from './VlogTools'
import './stylepanel.css'

export type StyleSection = 'look' | 'canvas' | 'window' | 'frame' | 'cursor'
type Frame = 'none' | 'browser' | DeviceKind
type Setter<T> = (f: (x: T) => T) => void

export interface StyleProps {
  section: StyleSection
  setSection: (s: StyleSection) => void
  narrow: boolean
  look: LookSettings
  setL: <K extends keyof LookSettings>(key: K, value: LookSettings[K]) => void
  setLook: Setter<LookSettings>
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
  frameIsDefault: boolean
  resetFrame: () => void
  fades: { in: number; out: number }
  setFades: (f: { in?: number; out?: number }) => void
  hasCursor: boolean
  cursor: CursorSettings
  setCursor: (c: CursorSettings) => void
  hasKeys: boolean
  keySet: KeySettings
  setKeys: (k: KeySettings) => void
  preset: { applied: PresetId | null; apply: (id: PresetId) => void }
  styleIsDefault: boolean
  resetStyle: () => void
  hasDefault: boolean
  saveAsDefault: () => void
  resetDefault: () => void
}

// One labelled row: the label above, the control across the whole panel.
const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="field row">
    <span>{label}</span>
    {children}
  </div>
)
// Two short rows side by side, equal columns.
const Pair = ({ children }: { children: ReactNode }) => <div className="pair">{children}</div>

// A segmented choice: one of a few options, picked by fill.
function Seg<T extends string>(p: { value: T; options: readonly { id: T; label: string; icon?: string }[]; onPick: (id: T) => void; label: string }) {
  return (
    <div className="tabs seg" role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button key={o.id} className={p.value === o.id ? 'on' : ''} aria-pressed={p.value === o.id} onClick={() => p.onPick(o.id)}>
          {o.icon && <span className={`ratio-icon ${o.icon}`} aria-hidden />}
          {o.label}
        </button>
      ))}
    </div>
  )
}

const Head = ({ title, children }: { title: string; children?: ReactNode }) => (
  <div className="sub-head">
    <h4>{title}</h4>
    {children}
  </div>
)

const KINDS: { id: BackgroundKind; label: string }[] = [
  { id: 'gradient', label: 'Gradient' },
  { id: 'solid', label: 'Solid' },
  { id: 'image', label: 'Image' },
]
const FRAMES: { id: Frame; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'browser', label: 'Browser' },
  { id: 'iphone', label: 'iPhone' },
  { id: 'ipad', label: 'iPad' },
]
const SHADES = [
  { id: 'dark', label: 'Dark' },
  { id: 'light', label: 'Light' },
] as const
const THEMES = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
] as const
const AVATARS: { id: AvatarKind; label: string }[] = [
  { id: 'none', label: 'None' },
  { id: 'dot', label: 'Colour dot' },
  { id: 'initial', label: 'Initial' },
  { id: 'image', label: 'Image' },
]

export function StylePanel(p: StyleProps) {
  const { look, setL, cover, avatar } = p
  const bgInput = useRef<HTMLInputElement>(null)
  const avatarInput = useRef<HTMLInputElement>(null)
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const sections: { id: StyleSection; label: string }[] = [
    { id: 'look', label: 'Look' },
    { id: 'canvas', label: 'Canvas' },
    { id: 'window', label: 'Window' },
    { id: 'frame', label: 'Frame' },
    ...(p.hasCursor || p.hasKeys ? [{ id: 'cursor' as const, label: 'Cursor' }] : []),
  ]
  const section = sections.some((s) => s.id === p.section) ? p.section : 'look'
  const file = (ref: React.RefObject<HTMLInputElement | null>, pick: (f: File | undefined) => void) => (
    <input
      ref={ref}
      type="file"
      accept="image/*"
      hidden
      onChange={(e) => {
        pick(e.target.files?.[0])
        e.target.value = '' // so picking the same file again still counts
      }}
    />
  )

  const panels: Record<StyleSection, ReactNode> = {
    look: (
      <>
        <div className="panel-tools">
          <button
            className="reset-btn default-btn"
            aria-haspopup="menu"
            aria-expanded={!!menu}
            title="What new projects start with"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setMenu((m) => (m ? null : { x: r.left, y: r.bottom + 6 }))
            }}
          >
            Default
            <svg className="tools-caret" viewBox="0 0 10 6" aria-hidden>
              <path d="M1 1l4 4 4-4" />
            </svg>
          </button>
          <button className="reset-btn" disabled={p.styleIsDefault} onClick={p.resetStyle} title="Shape, background, colour, fades, cursor and shortcuts back to how a new project starts">
            Reset all
          </button>
        </div>
        <PresetRow applied={p.preset.applied} onApply={p.preset.apply} />
        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            label="Default look"
            onClose={() => setMenu(null)}
            items={[
              { label: 'Save as default', onPick: p.saveAsDefault },
              { label: 'Reset default', disabled: !p.hasDefault, onPick: p.resetDefault },
            ]}
          />
        )}
        <Head title="Colour" />
        <div className="chips look-chips" role="group" aria-label="Colour look for the whole video">
          {LOOKS.map((x) => (
            <button
              key={x.id}
              className={(look.grade ?? 'none') === x.id ? 'on' : ''}
              title={x.note}
              onClick={() =>
                p.setLook((l) => {
                  const n = { ...l }
                  if (x.id === 'none') delete n.grade
                  else n.grade = x.id as ColorLook
                  return n
                })
              }
            >
              <span className={`look-swatch look-${x.id}`} aria-hidden />
              {x.title}
            </button>
          ))}
        </div>
        <LookExtras look={look} setLook={p.setLook} />
        <Head title="Fades" />
        <SwitchRow on={p.fades.in > 0} onChange={(on) => p.setFades({ in: on ? DEFAULT_FADE_SECONDS : 0 })} label="Fade in from black" />
        <SwitchRow on={p.fades.out > 0} onChange={(on) => p.setFades({ out: on ? DEFAULT_FADE_SECONDS : 0 })} label="Fade out to black" />
      </>
    ),
    canvas: (
      <>
        <Head title="Shape">
          <span className="muted small">{look.ratio === 'auto' && p.clipLabel ? 'Fits the first clip' : RATIOS.find((r) => r.id === look.ratio)?.note}</span>
        </Head>
        <Seg label="Shape" value={look.ratio} options={RATIOS.map((r) => ({ id: r.id, label: r.label, icon: `r-${r.id.replace(':', 'x')}` }))} onPick={(id) => setL('ratio', id)} />
        {p.mixedShapes && <FillChoice fill={look.fill ?? 'blur'} onFill={p.setFill} />}
        <Head title="Background" />
        <Seg label="Background" value={look.kind} options={KINDS} onPick={(k) => setL('kind', k)} />
        {look.kind === 'gradient' && (
          <>
            <div className="swatches">
              {GRADIENT_PRESETS.map((g) => (
                <button
                  key={g.name}
                  title={g.name}
                  className="swatch"
                  style={{ background: `linear-gradient(${g.angle}deg, ${g.a}, ${g.b})` }}
                  onClick={() => p.setLook((l) => ({ ...l, colorA: g.a, colorB: g.b, angle: g.angle }))}
                />
              ))}
            </div>
            <Pair>
              <Row label="From">
                <ColorSwatch label="From" value={look.colorA} onChange={(v) => setL('colorA', v)} />
              </Row>
              <Row label="To">
                <ColorSwatch label="To" value={look.colorB} onChange={(v) => setL('colorB', v)} />
              </Row>
            </Pair>
            <Slider label="Angle" value={look.angle} min={0} max={360} step={5} unit="°" onChange={(v) => setL('angle', v)} />
          </>
        )}
        {look.kind === 'solid' && (
          <Row label="Colour">
            <ColorSwatch label="Colour" value={look.solid} onChange={(v) => setL('solid', v)} showHex />
          </Row>
        )}
        {look.kind === 'image' && (
          <>
            <Row label="Image">
              <button className="reset-btn image-pick" onClick={() => bgInput.current?.click()}>
                {look.image && <span className="image-thumb" style={{ backgroundImage: `url(${look.image})` }} aria-hidden />}
                {look.image ? 'Replace image' : 'Choose image'}
              </button>
            </Row>
            {look.image && <Slider label="Blur" value={look.blur} min={0} max={5} step={0.1} unit="" onChange={(v) => setL('blur', v)} />}
          </>
        )}
      </>
    ),
    window: (
      <>
        <Slider label="Padding" value={look.padding} min={0} max={15} step={0.5} unit="%" onChange={(v) => setL('padding', v)} />
        <Slider label="Rounded corners" value={look.radius} min={0} max={4} step={0.1} unit="" onChange={(v) => setL('radius', v)} />
        <Slider label="Shadow" value={look.shadow} min={0} max={1} step={0.1} unit="" onChange={(v) => setL('shadow', v)} />
      </>
    ),
    frame: (
      <>
        <div className="panel-tools">
          {p.clipLabel && <span className="muted small">{p.clipLabel}</span>}
          <button className="reset-btn" disabled={p.frameIsDefault} onClick={p.resetFrame}>
            Reset
          </button>
        </div>
        <Row label="Type">
          <Seg label="Frame around this clip" value={p.frameKind} options={FRAMES} onPick={(k) => p.setFrame(k)} />
        </Row>
        {p.device && (
          <Row label="Device colour">
            <Seg label="Device colour" value={p.device.color} options={SHADES} onPick={(c) => p.setFrame(p.device!.kind, c)} />
          </Row>
        )}
        {cover.enabled && (
          <>
            <Head title="Browser bar" />
            <Slider label="Height" value={cover.height} min={4} max={30} step={0.5} unit="%" onChange={(v) => p.setC('height', v)} />
            <Pair>
              <Row label="Tab title">
                <input className="text" type="text" aria-label="Tab title" value={cover.label} placeholder="Site name" onChange={(e) => p.setC('label', e.target.value)} />
              </Row>
              <Row label="Address">
                <input className="text" type="text" aria-label="Address" value={cover.url} placeholder="example.com" onChange={(e) => p.setC('url', e.target.value)} />
              </Row>
            </Pair>
            <Row label="Style">
              <Seg label="Browser style" value={cover.theme} options={THEMES} onPick={(k) => p.setC('theme', k)} />
            </Row>
            <Row label="Profile picture">
              <Seg
                label="Profile picture"
                value={avatar.kind}
                options={AVATARS}
                onPick={(k) => {
                  if (k === 'image' && !avatar.image) avatarInput.current?.click()
                  else if (k === 'initial' && !avatar.letter.trim()) p.setAvatar({ kind: 'initial', letter: (cover.label.trim()[0] ?? 'A').toUpperCase() })
                  else p.setAvatar({ kind: k })
                }}
              />
            </Row>
            {(avatar.kind === 'dot' || avatar.kind === 'initial') && (
              <Pair>
                <Row label="Picture colour">
                  <ColorSwatch label="Colour" value={avatar.color} onChange={(v) => p.setAvatar({ color: v })} />
                </Row>
                {avatar.kind === 'initial' && (
                  <Row label="Letter">
                    <input className="text" type="text" maxLength={1} value={avatar.letter} onChange={(e) => p.setAvatar({ letter: e.target.value.toUpperCase() })} aria-label="Letter on the profile picture" />
                  </Row>
                )}
              </Pair>
            )}
            {avatar.kind === 'image' && avatar.image && (
              <Row label="Picture">
                <button className="reset-btn avatar-pick" onClick={() => avatarInput.current?.click()} title="Use another image">
                  <span className="avatar-thumb" style={{ backgroundImage: `url(${avatar.image})` }} aria-hidden />
                  Replace image
                </button>
              </Row>
            )}
          </>
        )}
      </>
    ),
    cursor: (
      <>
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
            {p.hasCursor && <Head title="Shortcuts" />}
            <SwitchRow on={p.keySet.show} onChange={(on) => p.setKeys({ ...p.keySet, show: on })} label="Show shortcuts" />
            {p.keySet.show && <Slider label="Size" value={p.keySet.size} min={KEY_SIZE_MIN} max={KEY_SIZE_MAX} step={0.25} unit="×" onChange={(v) => p.setKeys({ ...p.keySet, size: v })} />}
          </>
        )}
      </>
    ),
  }

  return (
    <div className={`style-panel${p.narrow ? ' narrow' : ''}`}>
      <div className="sec-tabs" role="tablist" aria-label="Style sections" aria-orientation={p.narrow ? 'horizontal' : 'vertical'}>
        {sections.map((s) => (
          <button key={s.id} role="tab" id={`sec-${s.id}`} aria-selected={section === s.id} aria-controls="sec-panel" className={section === s.id ? 'on' : ''} onClick={() => p.setSection(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      <div className="sec-panel" role="tabpanel" id="sec-panel" aria-labelledby={`sec-${section}`} key={section}>
        {panels[section]}
      </div>
      {file(bgInput, p.pickImage)}
      {file(avatarInput, p.pickAvatar)}
    </div>
  )
}
