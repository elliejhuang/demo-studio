import { useState } from 'react'
import { BUILTIN_SOUNDS, soundTitle, type LibraryItem, type MusicTrack, type SoundCue } from './audio'
import { PlayButton } from './AudioPanel'
import { CaptionPopover, type CaptionPopProps } from './CaptionsPanel'
import { fmt } from './edit'
import { TEXT_COLORS, TEXT_PRESETS, type TextAlign, type TextOverlay } from './overlay'
import { LAYOUT_LIST, LAYOUT_TITLES, LayoutIcon } from './Layers'
import { useReveal } from './Timeline'
import type { Layer, LayerLayout } from './types'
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
  const ref = useReveal()
  const mine = library.filter((i) => i.kind === 'sound')
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Sound at {fmt(cue.t)}</strong>
        <PlayButton on={false} onClick={() => props.onListen(cue.sound, cue.volume)} />
      </div>
      <div className="chips sound-chips">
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
  const ref = useReveal()
  const item = library.find((i) => `library/${i.file}` === music.sound)
  return (
    <div className="tl-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>♪ {soundTitle(music.sound, library)}</strong>
        <PlayButton on={false} onClick={() => props.onListen(music.sound, music.volume)} />
      </div>
      <div className="pop-fields">
        <Slider label="Volume" value={Math.round(music.volume * 100)} min={0} max={150} step={5} unit="%" onChange={(v) => props.onChange({ volume: Math.round(v) / 100 })} />
        <Slider label="Fade in" value={music.fadeIn} min={0} max={10} step={0.5} unit="s" onChange={(fadeIn) => props.onChange({ fadeIn })} />
        <Slider label="Fade out" value={music.fadeOut} min={0} max={10} step={0.5} unit="s" onChange={(fadeOut) => props.onChange({ fadeOut })} />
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
      {item?.credit && <p className="muted small pop-hint">This track needs a credit. It's saved next to your export as a -credits.txt file.</p>}
    </div>
  )
}

export const TEXT_POP_W = 372
const ALIGNS: { id: TextAlign; title: string }[] = [
  { id: 'left', title: 'Left' },
  { id: 'center', title: 'Centre' },
  { id: 'right', title: 'Right' },
]

export function TextPopover(props: { overlay: TextOverlay; style: React.CSSProperties; onChange: (patch: Partial<TextOverlay>) => void; captions?: CaptionPopProps }) {
  const { overlay: o, onChange } = props
  const ref = useReveal()
  // Clearing the box doesn't leave empty text on the video; it keeps the last words until you type new ones.
  const [draft, setDraft] = useState<string | null>(null)
  // A caption has its own pop-up: the look of every caption, and find (CaptionsPanel.tsx).
  if (props.captions) return <CaptionPopover {...props.captions} overlay={o} style={props.style} onChange={onChange} />
  return (
    <div className="tl-pop text-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Text at {fmt(o.start)}</strong>
        <span className="muted small">{(o.end - o.start).toFixed(1)}s</span>
      </div>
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
        <button className={`chip-gap ${o.weight === 'bold' ? 'on' : ''}`} onClick={() => onChange({ weight: o.weight === 'bold' ? 'regular' : 'bold' })}>
          Bold
        </button>
      </div>
      <div className="text-look">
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
        <Toggle on={o.shadow !== false} onChange={(on) => onChange({ shadow: on ? undefined : false })} label="Shadow" />
      </div>
      <div className="pop-trio">
        <Slider label="Size" value={o.size} min={1} max={15} step={0.5} unit="" onChange={(size) => onChange({ size })} />
        <Slider label="Fade in" value={o.fadeIn} min={0} max={3} step={0.1} unit="s" onChange={(fadeIn) => onChange({ fadeIn })} />
        <Slider label="Fade out" value={o.fadeOut} min={0} max={3} step={0.1} unit="s" onChange={(fadeOut) => onChange({ fadeOut })} />
      </div>
      <p className="muted small pop-hint">
        {o.template === 'lower-third' ? 'The lines after the first show smaller, for a place or a role. ' : ''}
        Drag the text on the video to move it, or double-click it to type there. Drag the block's edges to choose when it shows.
      </p>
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
  const ref = useReveal()
  return (
    <div className="tl-pop layer-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong className="layer-pop-title">{info?.name ?? l.media}</strong>
        <span className="muted small">
          {fmt(l.start)} · {(l.end - l.start).toFixed(1)}s
        </span>
      </div>
      <div className="chips layout-chips" role="group" aria-label="Layout">
        {LAYOUT_LIST.map((n) => (
          <button key={n} className={l.layout === n ? 'on' : ''} title={LAYOUT_TITLES[n]} aria-label={LAYOUT_TITLES[n]} onClick={() => props.onLayout(n)}>
            <LayoutIcon name={n} />
          </button>
        ))}
      </div>
      <div className="chips">
        <span className="muted small chip-label">Fit</span>
        <button className={l.fit === 'fit' ? 'on' : ''} title="Show the whole picture inside the box" onClick={() => onChange({ fit: 'fit' })}>
          Whole
        </button>
        <button className={l.fit === 'crop' ? 'on' : ''} title="Fill the box, cutting off what doesn't fit" onClick={() => onChange({ fit: 'crop' })}>
          Crop
        </button>
        {!info?.hasSound && <span className="muted small chip-gap">{info?.image ? 'A still image, no sound' : 'No sound'}</span>}
      </div>
      {info?.hasSound && (
        <div className="pop-sound">
          <Toggle on={l.sound.on} onChange={(on) => onChange({ sound: { ...l.sound, on } })} label={l.sound.on ? 'Sound on' : 'Muted'} />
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
      </div>
      <div className="pop-foot">
        <button className="reset-btn" onClick={props.onRemove} title="Take this overlay out (Delete). Undo brings it back.">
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
  const left = o.align === 'left' ? o.x : o.align === 'right' ? o.x - w : o.x - w / 2
  const x = align === 'left' ? left : align === 'right' ? left + w : left + w / 2
  // The text stays where it is on screen (it can sit out in the frame's padding: no 0 to 1 clamp).
  return { align, x: Math.round(x * 1000) / 1000 }
}

// The colour a text's preset gives it when it has none of its own.
const presetColor = (o: TextOverlay) => (o.preset === 'light' ? '#1a1a1f' : '#ffffff')
