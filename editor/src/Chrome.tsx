import type { Ref } from 'react'
import type { FrameRects } from './frameRect'

export type AvatarKind = 'none' | 'dot' | 'initial' | 'image'

// The profile picture at the right of the header. Optional in saved files: without one the
// header shows the light blue dot it always has.
export interface Avatar {
  kind: AvatarKind
  color: string
  letter: string
  image: string | null // a small data URL, saved in the edit file like the background image
}

export const DEFAULT_AVATAR: Avatar = { kind: 'dot', color: '#8ab4f8', letter: '', image: null }

export interface Cover {
  enabled: boolean
  height: number // % of the recording's height (older projects); the Style panel shows pixels
  y?: number // gap to the recording in recording pixels: 0 touches it, negative overlaps it (frameRect.ts)
  cut?: number // recording pixels hidden from the top (the real browser's header); left out: 0
  theme: 'light' | 'dark'
  label: string
  url: string
  avatar?: Partial<Avatar>
}

export const avatarOf = (cover: Cover): Avatar => ({ ...DEFAULT_AVATAR, ...cover.avatar })

// A letter needs a colour it can be read on, so pick white or near-black from the background.
function inkOn(hex: string) {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex)
  if (!m) return '#fff'
  const n = parseInt(m[1], 16)
  const lum = (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255
  return lum > 0.62 ? '#1f1f24' : '#fff'
}

function AvatarMark({ avatar }: { avatar: Avatar }) {
  if (avatar.kind === 'none') return null
  if (avatar.kind === 'image' && avatar.image) return <span className="avatar" style={{ background: `center / cover no-repeat url(${avatar.image})` }} />
  if (avatar.kind === 'initial')
    return (
      <span className="avatar initial" style={{ background: avatar.color, color: inkOn(avatar.color) }}>
        {(avatar.letter.trim()[0] ?? '').toUpperCase()}
      </span>
    )
  return <span className="avatar" style={{ background: avatar.color }} />
}

const icon = { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const

// Puts the bar where frameRect says (fractions of the area), and the window behind bar and recording (its
// shadow). The bar's text and icons scale with its width, and grow with a bar taller than usual (r.grow).
export function placeBar(el: HTMLElement | null, win: HTMLElement | null, r: FrameRects | null, media: HTMLElement) {
  media.style.clipPath = r?.clip ?? '' // the recording's own header, when it is hidden
  const b = r?.bar
  if (win) {
    win.style.display = r ? '' : 'none'
    if (r) {
      const top = Math.min(b ? b.y : 1, r.top)
      const bottom = Math.max(b ? b.y + b.h : 0, r.media.y + r.media.h)
      win.style.left = `${r.media.x * 100}%`
      win.style.width = `${r.media.w * 100}%`
      win.style.top = `${top * 100}%`
      win.style.height = `${(bottom - top) * 100}%`
    }
  }
  if (!el) return
  el.style.display = b ? '' : 'none'
  if (!b) return
  el.style.left = `${b.x * 100}%`
  el.style.top = `${b.y * 100}%`
  el.style.width = `${b.w * 100}%`
  el.style.height = `${b.h * 100}%`
  el.style.right = 'auto'
  el.style.setProperty('--u', `${1.136 * b.w * (r?.grow ?? 1)}cqw`)
}

export function BrowserHeader({ cover, barRef, main }: { cover: Cover; barRef?: Ref<HTMLDivElement>; main?: boolean }) {
  return (
    <div className={`chrome ${cover.theme}`} ref={barRef} {...(main ? { 'data-frame-bar': '' } : {})}>
      <div className="chrome-tabs">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="tab">
          <span className="tab-title">{cover.label || 'New Tab'}</span>
          <span className="x">×</span>
        </span>
        <span className="plus">+</span>
      </div>
      <div className="chrome-bar">
        <svg {...icon}>
          <path d="M19 12H5M12 19l-7-7 7-7" />
        </svg>
        <svg {...icon} className="dim">
          <path d="M5 12h14M12 5l7 7-7 7" />
        </svg>
        <svg {...icon}>
          <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" />
        </svg>
        <span className="omni">
          <svg {...icon}>
            <rect x="5" y="11" width="14" height="9" rx="2" />
            <path d="M8 11V8a4 4 0 0 1 8 0v3" />
          </svg>
          <span className="omni-text">{cover.url}</span>
        </span>
        <AvatarMark avatar={avatarOf(cover)} />
        <svg viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </div>
    </div>
  )
}
