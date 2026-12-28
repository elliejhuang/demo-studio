// The end screen: a 20-second still card after the last clip (the end-screen colour, or the last frame
// blurred) with a title on it, for YouTube's end-screen elements. It's a still-image clip.
import { useState, type RefObject } from 'react'
import type { ClipState } from './clipOps'
import { newId } from './zoom'
import { END_SCREEN_SECONDS, endScreenImage } from './EndScreen'
import { importFile } from './importing'
import { normalizeOverlay, TEXT_TEMPLATES, type TextOverlay } from './overlay'
import type { ProjectEdit } from './types'

export function useEndScreen(o: {
  live: RefObject<{ doc: { clips: ClipState[] }; look: { endColor?: string }; lay: { total: number } }>
  screenAspect: number
  srcOf: (media: string) => string
  load: (c: { id: string; media: string }) => ClipState
  ensureMedia: (names: string[]) => Promise<boolean>
  setClips: (f: (cs: ClipState[]) => ClipState[], opts?: { commit?: boolean }) => void
  setProject: (f: (e: ProjectEdit) => ProjectEdit) => void
  begin: () => void
  notice: (msg: string) => void
  shown: (textId: string, at: number) => void
}) {
  const [makingEnd, setMakingEnd] = useState(false)
  const addEndScreen = async (blurred = false) => {
    if (makingEnd) return
    o.begin()
    setMakingEnd(true)
    const { doc, look, lay } = o.live.current
    const last = doc.clips[doc.clips.length - 1]
    try {
      const w = 1920
      const blob = await endScreenImage({
        width: w,
        height: Math.round(w / o.screenAspect / 2) * 2,
        color: look.endColor,
        frame: blurred ? { src: o.srcOf(last.media), t: last.edit.trim.end - 0.05 } : undefined,
      })
      const r = await importFile(new File([blob], 'End screen.png', { type: 'image/png' }), true, END_SCREEN_SECONDS)
      if ('error' in r) return o.notice(r.error)
      if (!(await o.ensureMedia([r.name]))) return o.notice("Couldn't read the end screen after making it.")
      const clip: ClipState = { ...o.load({ id: newId(), media: r.name }), endScreen: true }
      const start = lay.total
      o.begin()
      o.setClips((cs) => [...cs, clip], { commit: true })
      const tpl = TEXT_TEMPLATES.find((t) => t.id === 'title') ?? TEXT_TEMPLATES[0]
      const text: TextOverlay = normalizeOverlay({ ...tpl.make, id: newId(), start, end: start + END_SCREEN_SECONDS, text: 'Thanks for watching', y: 0.17 })
      o.setProject((e) => ({ ...e, overlays: [...e.overlays, text] }))
      o.shown(text.id, start)
    } catch (err) {
      o.notice(err instanceof Error ? err.message : String(err))
    } finally {
      setMakingEnd(false)
    }
  }
  return { makingEnd, addEndScreen }
}
