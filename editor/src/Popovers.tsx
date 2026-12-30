import { audioFades, type ClipAudio } from './detach'
import { useState } from 'react'
import { BUILTIN_SOUNDS, soundTitle, type LibraryItem, type MusicTrack, type SoundCue } from './audio'
import { CaptionPopover, type CaptionPopProps } from './CaptionsPanel'
import { fmt } from './edit'
import { FontField } from './FontField'
import { WeightField } from './WeightField'
import { addKey, BLUR_AMOUNT, BLUR_AMOUNT_RANGE, featherOf, keyNear, removeKey, type MaskBox } from './masks'
import { pickOf, SHAPE_PICKS, shapePath, withShape, type ShapePick } from './blurShapes'
import { FONT_PX_MAX, FONT_PX_MIN, fontPx, realignedX, sizeOfPx, TEXT_COLORS, TEXT_PRESETS, TRACKING_MAX, TRACKING_MIN, type TextAlign, type TextOverlay } from './overlay'
import { LAYOUT_LIST, LAYOUT_TITLES, LayoutIcon } from './Layers'
import { useReveal } from './Timeline'
import type { Layer, LayerLayout } from './types'
import { PopHead, Row } from './StyleBits'
import { Slider, Toggle } from './ui'

// The pop-ups for things on the project timeline: sound effects, music and text.


export function SoundPopover(props: {
  cue: SoundCue
  library: LibraryItem[]
  style: React.CSSProperties
  onChange: (patch: Partial<SoundCue>) => void
  onListen: (sound: string, volume: number) => void
}) {
  const { cue, library } = props
  const ref = useReveal(props.style)
  const mine = library.filter((i) => i.kind === 'sound')
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <PopHead icon="sound" title="Sound" value={fmt(cue.t)} />
      <div className="g-list sound-chips" role="group" aria-label="Which sound">
        {BUILTIN_SOUNDS.map((b) => (
          <button key={b.id} className={cue.sound === b.id ? 'on' : ''} onClick={() => (props.onChange({ sound: b.id }), props.onListen(b.id, cue.volume))}>
            {b.title}
          </button>
        ))}
        {mine.map((m) => {
          const id = `library/${m.file}`
          // One of yours named like a built-in ("Click") says it's yours, so the two can be told apart.
          const dup = BUILTIN_SOUNDS.some((b) => b.title.toLowerCase() === m.title.trim().toLowerCase())
          return (
            <button key={id} className={cue.sound === id ? 'on' : ''} onClick={() => (props.onChange({ sound: id }), props.onListen(id, cue.volume))}>
              {dup ? `${m.title} (yours)` : m.title}
            </button>
          )
        })}
      </div>
      <div className="pop-fields">
        <Slider label="Volume" value={Math.round(cue.volume * 100)} min={0} max={200} step={10} unit="%" onChange={(v) => props.onChange({ volume: Math.round(v) / 100 })} />
      </div>
      <button className="g-wide" onClick={() => props.onListen(cue.sound, cue.volume)}>
        Listen
      </button>
    </div>
  )
}

// Sound taken off a clip: its volume and its fades (the dots on its block do the same).
export function ClipAudioPopover(props: { audio: ClipAudio; name: string; style: React.CSSProperties; onChange: (patch: Partial<ClipAudio>) => void }) {
  const { audio, onChange } = props
  const ref = useReveal(props.style)
  const most = Math.max(0, Math.floor((audio.end - audio.start) * 10) / 10)
  const { fadeIn, fadeOut } = audioFades(audio, audio.end - audio.start)
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <PopHead icon="detach" title="Detached audio" hint={props.name} />
      <div className="pop-fields">
        <Slider label="Volume" value={Math.round(audio.volume * 100)} min={0} max={100} step={5} unit="%" onChange={(v) => onChange({ volume: Math.round(v) / 100 })} />
        <Slider label="Fade in" value={fadeIn} min={0} max={Math.min(10, most)} step={0.1} unit="s" onChange={(v) => onChange({ fadeIn: v || undefined })} />
        <Slider label="Fade out" value={fadeOut} min={0} max={Math.min(10, most)} step={0.1} unit="s" onChange={(v) => onChange({ fadeOut: v || undefined })} />
      </div>
    </div>
  )
}

export function MusicPopover(props: {
  music: MusicTrack
  library: LibraryItem[]
  style: React.CSSProperties
  onChange: (patch: Partial<MusicTrack>) => void
  onListen: (sound: string, volume: number) => void
}) {
  const { music, library } = props
  const ref = useReveal(props.style)
  const item = library.find((i) => `library/${i.file}` === music.sound)
  const [copied, setCopied] = useState(false)
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <PopHead icon="music" title={soundTitle(music.sound, library)} />
      <div className="pop-fields">
        <Slider label="Volume" value={Math.round(music.volume * 100)} min={0} max={150} step={5} unit="%" onChange={(v) => props.onChange({ volume: Math.round(v) / 100 })} />
        <Slider label="Fade in" value={music.fadeIn} min={0} max={10} step={0.1} unit="s" onChange={(fadeIn) => props.onChange({ fadeIn })} />
        <Slider label="Fade out" value={music.fadeOut} min={0} max={10} step={0.1} unit="s" onChange={(fadeOut) => props.onChange({ fadeOut })} />
        <Slider
          label="Start the track at"
          value={music.offset}
          min={0}
          max={Math.max(0, Math.floor((item?.duration ?? 600) - 1))}
          step={0.5}
          unit="s"
          onChange={(offset) => props.onChange({ offset })}
        />
      </div>
      {item?.credit && (
        <p className="g-row" title={`Saved next to your export as a -credits.txt file: ${item.credit}`}>
          <span>Needs a credit</span>
          <button className="g-link" onClick={() => void navigator.clipboard.writeText(item.credit!).then(() => setCopied(true))}>
            {copied ? 'Copied' : 'Copy'}
          </button>
        </p>
      )}
      <button className="g-wide" onClick={() => props.onListen(music.sound, music.volume)}>
        Listen
      </button>
    </div>
  )
}

export const TEXT_POP_W = 372
const ALIGNS: { id: TextAlign; title: string }[] = [
  { id: 'left', title: 'Left' },
  { id: 'center', title: 'Center' },
  { id: 'right', title: 'Right' },
]

export function TextPopover(props: { overlay: TextOverlay; style: React.CSSProperties; onChange: (patch: Partial<TextOverlay>) => void; captions?: CaptionPopProps }) {
  const { overlay: o, onChange } = props
  const ref = useReveal(props.style)
  // Clearing the box doesn't leave empty text on the video; it keeps the last words until you type new ones.
  const [draft, setDraft] = useState<string | null>(null)
  // A caption has its own pop-up: the look of every caption, and find (CaptionsPanel.tsx).
  if (props.captions) return <CaptionPopover {...props.captions} overlay={o} style={props.style} onChange={onChange} />
  return (
    <div className="tl-pop text-pop" style={props.style} ref={ref}>
      <PopHead icon="text" title="Text" value={`${(o.end - o.start).toFixed(1)} s`} hint={`Starts at ${fmt(o.start)}`} />
      <textarea
        className="pop-text"
        rows={Math.min(4, Math.max(1, (draft ?? o.text).split('\n').length))}
        value={draft ?? o.text}
        aria-label="Text"
        placeholder="Type the text"
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value.trim()) onChange({ text: e.target.value })
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <div className="chips">
        {TEXT_PRESETS.map((x) => (
          <button key={x.id} className={o.preset === x.id ? 'on' : ''} onClick={() => onChange({ preset: x.id })}>
            {x.title}
          </button>
        ))}
      </div>
      <div className="chips">
        {ALIGNS.map((x) => (
          <button key={x.id} className={o.align === x.id ? 'on' : ''} onClick={() => onChange(alignTo(o, x.id))} title={`Line up the text on its ${x.title.toLowerCase()}`}>
            {x.title}
          </button>
        ))}
      </div>
      <Row label="Color">
        <div className="text-colors" role="radiogroup" aria-label="Text colour">
          {TEXT_COLORS.map((c) => (
            <button
              key={c.id}
              type="button"
              role="radio"
              aria-checked={(o.color ?? presetColor(o)) === c.id}
              className={`text-color ${(o.color ?? presetColor(o)) === c.id ? 'on' : ''}`}
              style={{ background: c.id }}
              title={c.title}
              aria-label={c.title}
              onClick={() => onChange({ color: c.id === presetColor(o) ? undefined : c.id })}
            />
          ))}
          {/* Any other colour: the system picker, opened from a swatch of its own. */}
          <label className={`text-color custom ${o.color && !TEXT_COLORS.some((c) => c.id === o.color) ? 'on' : ''}`} title="Another colour">
            <input type="color" value={o.color ?? presetColor(o)} onChange={(e) => onChange({ color: e.target.value.toLowerCase() })} aria-label="Another colour" />
            <span style={o.color && !TEXT_COLORS.some((c) => c.id === o.color) ? { background: o.color } : undefined} aria-hidden />
          </label>
        </div>
      </Row>
      <FontField font={o.font} onChange={(font) => onChange({ font })} />
      <WeightField font={o.font} weight={o.weight} onChange={(weight) => onChange({ weight })} />
      <div className="pop-trio">
        <Slider label="Size" value={fontPx(o.size)} min={FONT_PX_MIN} max={FONT_PX_MAX} step={1} unit="" onChange={(px) => onChange({ size: sizeOfPx(px) })} />
        <Slider label="Spacing" value={o.tracking ?? 0} min={TRACKING_MIN} max={TRACKING_MAX} step={0.01} unit="em" onChange={(v) => onChange({ tracking: v || undefined })} />
        <Slider label="Line height" value={o.leading ?? 1.2} min={0.9} max={1.6} step={0.02} unit="×" onChange={(v) => onChange({ leading: v })} />
        <Slider label="Fade in" value={o.fadeIn} min={0} max={3} step={0.1} unit="s" onChange={(fadeIn) => onChange({ fadeIn })} />
        <Slider label="Fade out" value={o.fadeOut} min={0} max={3} step={0.1} unit="s" onChange={(fadeOut) => onChange({ fadeOut })} />
        <Toggle on={o.shadow !== false} onChange={(on) => onChange({ shadow: on ? undefined : false })} label="Shadow" />
      </div>
    </div>
  )
}

export const LAYER_POP_W = 372

// What the layer pop-up needs to know about the recording a layer shows.
export interface LayerInfo {
  name: string
  duration: number
  image: boolean
  hasSound: boolean
}

export function LayerPopover(props: {
  layer: Layer
  info: LayerInfo | null
  style: React.CSSProperties
  onChange: (patch: Partial<Layer>) => void
  onLayout: (name: LayerLayout) => void
  onOffset: (offset: number) => void
  onRate: (rate: number) => void
  onRemove: () => void
}) {
  const { layer: l, info, onChange } = props
  const ref = useReveal(props.style)
  return (
    <div className="tl-pop layer-pop" style={props.style} ref={ref}>
      <PopHead icon="layer" title="Overlay" value={`${(l.end - l.start).toFixed(1)} s`} hint={`${info?.name ?? l.media}, starts at ${fmt(l.start)}`} />
      <div className="layout-chips" role="group" aria-label="Layout">
        {LAYOUT_LIST.map((n) => (
          <button key={n} className={l.layout === n ? 'on' : ''} title={LAYOUT_TITLES[n]} aria-label={LAYOUT_TITLES[n]} onClick={() => props.onLayout(n)}>
            <LayoutIcon name={n} />
          </button>
        ))}
      </div>
      <div className="chips" role="group" aria-label="Fit">
        <button className={l.fit === 'fit' ? 'on' : ''} title="Show the whole picture inside the box" onClick={() => onChange({ fit: 'fit' })}>
          Whole
        </button>
        <button className={l.fit === 'crop' ? 'on' : ''} title="Fill the box, cutting off what doesn't fit" onClick={() => onChange({ fit: 'crop' })}>
          Crop
        </button>
      </div>
      {!info?.hasSound && <p className="g-row muted">{info?.image ? 'A still image, no sound' : 'No sound'}</p>}
      {info?.hasSound && (
        <div className="pop-sound">
          <Toggle on={l.sound.on} onChange={(on) => onChange({ sound: { ...l.sound, on } })} label="Sound" />
          <div data-disabled={!l.sound.on}>
            <Slider label="Volume" value={Math.round(l.sound.volume * 100)} min={0} max={100} step={10} unit="%" onChange={(v) => onChange({ sound: { ...l.sound, volume: Math.round(v) / 100 } })} />
          </div>
        </div>
      )}
      <div className="pop-trio">
        <Slider label="Corners" value={l.radius} min={0} max={10} step={0.5} unit="" onChange={(radius) => onChange({ radius })} />
        <Slider label="Shadow" value={l.shadow} min={0} max={1} step={0.1} unit="" onChange={(shadow) => onChange({ shadow })} />
        <Slider label="Opacity" value={l.opacity} min={0} max={1} step={0.1} unit="" onChange={(opacity) => onChange({ opacity })} />
        {!info?.image && (
          <Slider
            label="Starts at"
            value={l.offset}
            min={0}
            max={Math.max(0, Math.floor(((info?.duration ?? 600) - 0.1) * 10) / 10)}
            step={0.1}
            unit="s"
            onChange={props.onOffset}
          />
        )}
        {!info?.image && <Slider label="Speed" value={l.rate} min={0.25} max={4} step={0.25} unit="×" onChange={props.onRate} />}
        <button className="reset-btn trio-remove" onClick={props.onRemove} title="Take this overlay out (Delete). Undo brings it back.">
          Remove
        </button>
      </div>
    </div>
  )
}

// Changing the alignment keeps the text where it is on screen: the anchor moves to the
// edge (or middle) it now lines up on, by the text's current width.
function alignTo(o: TextOverlay, align: TextAlign): Partial<TextOverlay> {
  if (align === o.align) return {}
  const el = document.querySelector<HTMLElement>(`.ov-layer [data-id="${o.id}"]`)
  const layer = el?.parentElement
  if (!el || !layer || !layer.offsetWidth) return { align }
  const w = el.offsetWidth / layer.offsetWidth
  const x = realignedX(o, align, w)
  // The text stays where it is on screen (it can sit out in the frame's padding: no 0 to 1 clamp).
  return { align, x: Math.round(x * 1000) / 1000 }
}

// The colour a text's preset gives it when it has none of its own.
const presetColor = (o: TextOverlay) => (o.preset === 'light' ? '#1a1a1f' : '#ffffff')

// A blur box's pop-up: its shape, how strong it is, and its keys. With no keys the box stays
// put; Add key here pins where it is at the playhead, and after that moving it on the video
// changes (or adds) the key at the playhead, so it can follow a face.
export const MASK_POP_W = 300
export function MaskPopover(props: { mask: MaskBox; aspect: number; time: number; now: () => number; style: React.CSSProperties; onChange: (f: (m: MaskBox) => MaskBox) => void }) {
  const { mask: m, time, onChange } = props
  const ref = useReveal(props.style)
  const keys = m.keys ?? []
  const here = keyNear(m, time)
  const picked = pickOf(m, props.aspect)
  return (
    <div className="tl-pop mask-pop" style={props.style} ref={ref}>
      <PopHead icon={m.kind === 'spotlight' ? 'spot' : 'blur'} title={m.kind === 'spotlight' ? 'Spotlight' : 'Blur'} value={`${(m.end - m.start).toFixed(1)} s`} hint={`Starts at ${fmt(m.start)}`} />
      <div className="shape-chips" role="group" aria-label="Shape">
        {SHAPE_PICKS.map((x) => (
          <button key={x.id} className={picked === x.id ? 'on' : ''} aria-label={x.title} aria-pressed={picked === x.id} title={x.title} onClick={() => onChange((b) => withShape(b, x.id, props.aspect))}>
            <ShapeIcon shape={x.id} />
          </button>
        ))}
      </div>
      <div className="pop-fields">
        <Slider label="Strength" value={m.amount ?? BLUR_AMOUNT} min={BLUR_AMOUNT_RANGE[0]} max={BLUR_AMOUNT_RANGE[1]} step={1} unit="" onChange={(v) => onChange((b) => ({ ...b, amount: Math.round(v) }))} />
        <Slider label="Soft edge" value={Math.round(featherOf(m) * 100)} min={0} max={100} step={1} unit="" onChange={(v) => onChange((b) => ({ ...b, feather: Math.round(v) / 100 }))} />
      </div>
      <p className="g-row">
        <span className="g-dim">Keys</span>
        <span>{keys.length || 'None, it stays put'}</span>
      </p>
      <div className="pop-actions mask-keys">
        {here ? (
          <button onClick={() => onChange((b) => removeKey(b, props.now()))} title="Take away the key at the playhead">
            Remove key
          </button>
        ) : (
          <button onClick={() => onChange((b) => addKey(b, props.now()))} title="Pin where the blur is at the playhead. Then move the playhead, and move the blur on the video to make it follow">
            Add key here
          </button>
        )}
      </div>
    </div>
  )
}
// The shape itself, filled.
function ShapeIcon({ shape }: { shape: ShapePick }) {
  return (
    <svg width="18" height="18" viewBox="-9 -9 18 18" fill="currentColor" aria-hidden>
      {shape === 'ellipse' ? (
        <ellipse rx="5.6" ry="7" />
      ) : shape === 'circle' ? (
        <circle r="6.5" />
      ) : shape === 'rect' ? (
        <rect x="-6" y="-6" width="12" height="12" rx="1.5" />
      ) : shape === 'pill' ? (
        <rect x="-8" y="-4" width="16" height="8" rx="4" />
      ) : (
        <path d={shapePath(shape, shape === 'cloud' ? 1.3 : 1)} transform={shape === 'cloud' ? 'translate(-8 -6) scale(12.3)' : 'translate(-7.5 -7.5) scale(15)'} />
      )}
    </svg>
  )
}
