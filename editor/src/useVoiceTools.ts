// The three sound tools (see voice.ts) in the editor: they fetch the waveforms, make one undo step
// and say what they did.
import { useState, type RefObject } from 'react'
import type { ClipState } from './clipOps'
import { keptPieces, layout, type Layout } from './sequence.js'
import type { ProjectEdit } from './types'
import { VOLUME_MOST, audioTransition, blockClip, evenVolumes, fadeMusic, quietIn, talkTimes, voiceLevel } from './voice'

type Wave = { rate: number; peaks: number[] }
type Now = { doc: { clips: ClipState[]; edit: ProjectEdit }; lay: Layout }
const waves = new Map<string, Promise<Wave | null>>()
export function waveOf(media: string) {
  let w = waves.get(media)
  if (!w) {
    w = fetch(`/api/recordings/${encodeURIComponent(media)}/peaks`)
      .then((r) => (r.ok ? (r.json() as Promise<Wave>) : null))
      .then((x) => (x?.peaks?.length ? x : null))
      .catch(() => null)
    waves.set(media, w)
    void w.then((x) => x ?? waves.delete(media)) // ask again next time
  }
  return w
}
// A little before the clip's start too: an audio transition plays from there.
const quietOf = (c: ClipState, w: Wave) => quietIn(w, Math.max(0, c.edit.trim.start - 2), c.edit.trim.end)

export function useVoiceTools(o: {
  live: RefObject<Now>
  hasSound: (media: string) => boolean
  setClips: (f: (cs: ClipState[]) => ClipState[], opts?: { commit?: boolean }) => void
  setProject: (f: (e: ProjectEdit) => ProjectEdit) => void
  newStep: () => void
  say: (msg: string) => void
}) {
  const [busy, setBusy] = useState<'even' | 'music' | 'transition' | null>(null)
  const talks = (c: ClipState) => c.edit.videoSound.on && c.edit.videoSound.volume > 0 && o.hasSound(c.media)
  // The clips, and the voices detached from them.
  const all = () => [...o.live.current.doc.clips, ...(o.live.current.doc.edit.audio ?? []).map(blockClip)]
  const listen = async (what: 'even' | 'music' | 'transition', clips: ClipState[]) => {
    setBusy(what)
    const names = [...new Set(clips.filter(talks).map((c) => c.media))]
    const got = new Map(await Promise.all(names.map(async (m) => [m, await waveOf(m)] as const)))
    setBusy(null)
    return (c: ClipState) => (talks(c) ? (got.get(c.media) ?? null) : null)
  }

  const transition = async (id: string) => {
    if (busy) return
    const k = o.live.current.doc.clips.findIndex((c) => c.id === id)
    if (k < 1) return o.say('An audio transition needs a clip before this one')
    const wave = await listen('transition', [o.live.current.doc.clips[k]])
    const { doc, lay } = o.live.current
    const i = doc.clips.findIndex((c) => c.id === id)
    const w = i > 0 ? wave(doc.clips[i]) : null
    const r = w ? audioTransition(doc.clips[i], quietOf(doc.clips[i], w), lay.slots[i - 1].end - lay.slots[i - 1].start) : null
    if (!r) return o.say(w ? 'No talking to bring in early here, or a clip is too short' : 'This clip has no sound')
    o.newStep()
    o.setClips((cs) => cs.map((c) => (c.id === id ? r.clip : c)), { commit: true })
    o.say(`Its sound now starts ${r.early.toFixed(1)}s before the picture`)
  }

  const music = async () => {
    if (busy) return
    const wave = await listen('music', all())
    const { doc } = o.live.current
    const lay = layout(doc.clips)
    const talk = talkTimes(doc.clips, lay, (c) => {
      const w = wave(c)
      return w && quietOf(c, w)
    }, doc.edit.audio)
    const r = fadeMusic(doc.edit.music, talk, lay.total)
    if (!r.changed) return o.say(talk.length ? 'The music already fades out where talking starts' : 'No talking found')
    o.newStep()
    o.setProject((e) => ({ ...e, music: r.music }))
    o.say(`${r.changed} track${r.changed === 1 ? '' : 's'} now fade${r.changed === 1 ? 's' : ''} out as you start talking`)
  }

  const even = async () => {
    if (busy) return
    const wave = await listen('even', all())
    const { doc } = o.live.current
    const list = all().flatMap((c) => {
      const w = wave(c)
      const level = w && voiceLevel(c, quietOf(c, w), w)
      return level ? [{ id: c.id, level, volume: c.edit.videoSound.volume, seconds: keptPieces(c.edit).reduce((n, p) => n + p.b - p.a, 0), take: { media: c.media, from: c.edit.trim.start, to: c.edit.trim.end } }] : []
    })
    const v = evenVolumes(list)
    if (!v.size) return o.say(list.length > 1 ? 'Every clip is already about as loud' : 'Nothing to even out: only one clip has talking')
    o.newStep()
    o.setClips((cs) => cs.map((c) => (v.has(c.id) ? { ...c, edit: { ...c.edit, videoSound: { ...c.edit.videoSound, volume: v.get(c.id)! } } } : c)), { commit: true })
    if (doc.edit.audio?.some((a) => v.has(a.id))) o.setProject((e) => ({ ...e, audio: e.audio?.map((a) => (v.has(a.id) ? { ...a, volume: v.get(a.id)! } : a)) }))
    const atMost = [...v.values()].filter((x) => x === VOLUME_MOST).length
    o.say(`Evened out ${v.size} of ${list.length} talking clips${atMost ? `. ${atMost} ${atMost > 1 ? 'are' : 'is'} as loud as ${atMost > 1 ? 'they go' : 'it goes'}` : ''}`)
  }
  return { busy, transition, music, even }
}
