// The frame round the clips (browser header, iPhone, iPad): picked once, it goes on every clip of the video, or on one clip
// when "This clip" is chosen. An end screen is a card, so it stays bare unless it's the clip being styled.
import type { Cover } from './Chrome'
import type { ClipState } from './clipOps'
import type { DeviceFrame, DeviceKind } from './device'

export type FrameKind = 'none' | 'browser' | DeviceKind

const takes = (c: ClipState, id: string, every: boolean) => c.id === id || (every && !c.endScreen)
export const frameOf = (c: ClipState): FrameKind => c.device?.kind ?? (c.cover.enabled ? 'browser' : 'none')

function framed(c: ClipState, kind: FrameKind, color?: DeviceFrame['color']): ClipState {
  const { device, ...rest } = c
  const n: ClipState = { ...rest, cover: { ...c.cover, enabled: kind === 'browser' } }
  if (kind === 'iphone' || kind === 'ipad') n.device = { kind, color: color ?? device?.color ?? 'dark' }
  return n
}

export const withFrame = (cs: ClipState[], id: string, every: boolean, kind: FrameKind, color?: DeviceFrame['color']): ClipState[] => {
  // One colour for all of them: the styled clip's.
  const shade = color ?? cs.find((c) => c.id === id)?.device?.color
  return cs.map((c) => (takes(c, id, every) ? framed(c, kind, shade) : c))
}

// The browser bar's look (dark, profile picture) goes on every clip too, and its height and place on clips of the same size.
// The tab title, the address and the hidden top belong to each recording.
export const withCover = (cs: ClipState[], id: string, every: boolean, f: (c: Cover) => Cover, key: keyof Cover, sizeOf: (c: ClipState) => string): ClipState[] => {
  const size = sizeOf(cs.find((c) => c.id === id) ?? cs[0])
  const shared = key === 'theme' || key === 'avatar' || key === 'height' || key === 'y'
  const fits = (c: ClipState) => (key !== 'height' && key !== 'y') || sizeOf(c) === size
  return cs.map((c) => (c.id === id || (shared && takes(c, id, every) && fits(c)) ? { ...c, cover: f(c.cover) } : c))
}

export const withoutFrame = (cs: ClipState[], id: string, every: boolean, fresh: (c: ClipState) => Cover): ClipState[] =>
  cs.map((c) => {
    if (!takes(c, id, every)) return c
    const { device: _, ...rest } = c
    return { ...rest, cover: fresh(c) }
  })

// A clip added to a video whose clips all have the same frame comes in with it.
export const joinFrame = (clip: ClipState, cs: ClipState[]): ClipState => {
  const all = cs.filter((c) => !c.endScreen)
  const kind = all.length ? frameOf(all[0]) : 'none'
  if (kind === 'none' || all.some((c) => frameOf(c) !== kind)) return clip
  const n = framed(clip, kind, all[0].device?.color)
  return kind === 'browser' ? { ...n, cover: { ...n.cover, theme: all[0].cover.theme, avatar: all[0].cover.avatar } } : n
}
