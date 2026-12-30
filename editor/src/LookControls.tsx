// What Color opens: presets (each can be starred: the starred one is what new projects start with), the color looks, each
// shown on this video's own picture, then fade in, fade out and film grain.
import { useState } from 'react'
import { LOOKS, DEFAULT_FADE_SECONDS, pictureFilter, warmthId, warmthMatrix, warmthsInUse, type ColorLook } from './vlog'
import { PRESETS, type PresetId } from './presets'
import type { LookSettings } from './look'
import { LookExtras } from './VlogTools'
import { SwitchRow } from './ui'

export interface LookProps {
  look: LookSettings
  setLook: (f: (l: LookSettings) => LookSettings) => void
  fades: { in: number; out: number }
  setFades: (f: { in?: number; out?: number }) => void
  picture: () => string | null // the video as it is now, small, for the looks to be shown on
  preset: { applied: PresetId | null; apply: (id: PresetId) => void; starred: PresetId | null; star: (id: PresetId) => void }
}

const Star = ({ on }: { on: boolean }) => (
  <svg viewBox="0 0 16 16" aria-hidden className={on ? 'on' : ''}>
    <path d="M8 1.8l1.9 4 4.4.5-3.3 3 .9 4.4L8 11.5 4.1 13.7 5 9.3 1.7 6.3l4.4-.5Z" />
  </svg>
)

export function LookControls(p: LookProps) {
  const { look } = p
  const [picture] = useState(p.picture)
  return (
    <>
      <div className="preset-chips" role="group" aria-label="Style presets">
        {PRESETS.filter((x) => x.id !== 'none').map((x) => (
          <span key={x.id} className={`preset${p.preset.applied === x.id ? ' on' : ''}`}>
            <button title={x.note} aria-pressed={p.preset.applied === x.id} onClick={() => p.preset.apply(p.preset.applied === x.id ? 'none' : x.id)}>
              {x.title}
            </button>
            <button className="star" aria-label={`Star ${x.title}`} aria-pressed={p.preset.starred === x.id} title={p.preset.starred === x.id ? 'New projects start with this. Press to clear.' : 'Start new projects with this'} onClick={() => p.preset.star(x.id)}>
              <Star on={p.preset.starred === x.id} />
            </button>
          </span>
        ))}
      </div>
      <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden>
        {[...new Set(LOOKS.flatMap((x) => warmthsInUse([], x.id)))].map((w) => (
          <filter key={w} id={warmthId(w)} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values={warmthMatrix(w)} />
          </filter>
        ))}
      </svg>
      <div className="look-chips" role="group" aria-label="Colour look for the whole video">
        {LOOKS.map((x) => (
          <button
            key={x.id}
            className={(look.grade ?? 'none') === x.id ? 'on' : ''}
            title={`${x.title}: ${x.note}`}
            aria-label={x.title}
            aria-pressed={(look.grade ?? 'none') === x.id}
            onClick={() =>
              p.setLook((l) => {
                const n = { ...l }
                if (x.id === 'none') delete n.grade
                else n.grade = x.id as ColorLook
                return n
              })
            }
          >
            <span className="look-swatch" style={{ backgroundImage: picture ? `url(${picture})` : undefined, filter: pictureFilter(undefined, x.id) || undefined }} aria-hidden />
            <span className="look-name">{x.title}</span>
          </button>
        ))}
      </div>
      <LookExtras look={look} setLook={p.setLook} />
      <div className="pill-row">
        <SwitchRow label="Fade in from black" on={p.fades.in > 0} onChange={(on) => p.setFades({ in: on ? DEFAULT_FADE_SECONDS : 0 })} />
        <SwitchRow label="Fade out to black" on={p.fades.out > 0} onChange={(on) => p.setFades({ out: on ? DEFAULT_FADE_SECONDS : 0 })} />
        <SwitchRow
          label="Film grain"
          on={!!look.grain}
          onChange={(on) =>
            p.setLook((l) => {
              const n = { ...l }
              if (on) n.grain = true
              else delete n.grain
              return n
            })
          }
        />
      </div>
    </>
  )
}
