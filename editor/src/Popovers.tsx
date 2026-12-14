import { useState } from 'react'
import { BUILTIN_SOUNDS, soundTitle, type LibraryItem, type MusicTrack, type SoundCue } from './audio'
import { PlayButton } from './AudioPanel'
import { fmt } from './edit'
import { TEXT_PRESETS, type TextAlign, type TextOverlay } from './overlay'
import { useReveal } from './Timeline'
import { Slider } from './ui'

// The pop-ups for things on the project timeline: sound effects, music and text.

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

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
          return (
            <button key={id} className={cue.sound === id ? 'on' : ''} onClick={() => (props.onChange({ sound: id }), props.onListen(id, cue.volume))}>
              {m.title}
            </button>
          )
        })}
      </div>
      <div className="pop-fields">
        <Slider label="Volume" value={cue.volume} min={0} max={2} step={0.1} unit="" onChange={(volume) => props.onChange({ volume })} />
      </div>
      <p className="muted small pop-hint">Drag it along the Sound lane to move it. Find more sounds in the Audio panel below.</p>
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
        <Slider label="Volume" value={music.volume} min={0} max={1.5} step={0.05} unit="" onChange={(volume) => props.onChange({ volume })} />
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
      <p className="muted small pop-hint">The music plays under the whole video and loops if it's shorter. Press Delete to remove it.</p>
    </div>
  )
}

export const TEXT_POP_W = 372
const ALIGNS: { id: TextAlign; title: string }[] = [
  { id: 'left', title: 'Left' },
  { id: 'center', title: 'Centre' },
  { id: 'right', title: 'Right' },
]

export function TextPopover(props: { overlay: TextOverlay; style: React.CSSProperties; onChange: (patch: Partial<TextOverlay>) => void }) {
  const { overlay: o, onChange } = props
  const ref = useReveal()
  // Clearing the box doesn't leave empty text on the video; it keeps the last words until you type new ones.
  const [draft, setDraft] = useState<string | null>(null)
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
      <div className="pop-trio">
        <Slider label="Size" value={o.size} min={1} max={15} step={0.5} unit="" onChange={(size) => onChange({ size })} />
        <Slider label="Fade in" value={o.fadeIn} min={0} max={3} step={0.1} unit="s" onChange={(fadeIn) => onChange({ fadeIn })} />
        <Slider label="Fade out" value={o.fadeOut} min={0} max={3} step={0.1} unit="s" onChange={(fadeOut) => onChange({ fadeOut })} />
      </div>
      <p className="muted small pop-hint">Drag the text on the video to move it, or double-click it to type there. Drag the block's edges to choose when it shows.</p>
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
  return { align, x: Math.round(clamp(x, 0, 1) * 1000) / 1000 }
}

