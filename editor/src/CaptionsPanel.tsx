import { useRef, useState, type ReactNode } from 'react'
import {
  CAPTION_STYLES,
  captionLook,
  captionStyleOf,
  captionsIn,
  findCaptions,
  groupLines,
  makeCaptions,
  wordsToProject,
  type Word,
} from './captions'
import type { ClipState } from './clipOps'
import { fmt } from './edit'
import type { TextOverlay } from './overlay'
import type { Layout } from './sequence.js'
import { selIds, useReveal, type Sel } from './Timeline'
import type { ProjectEdit } from './types'
import { Toggle, type MenuItem } from './ui'
import './captions.css'

// Auto captions in the editor. "Captions" (a clip's settings card, or the timeline's right-click
// menu with a clip selected) listens to the clip's speech on the dev server and puts it on the
// Text lane as short caption lines (text overlays with `caption: true`, see captions.ts), lined up
// with the clip as it's edited. "Captions for all clips" does every clip. Running it again on a
// clip replaces its captions, after asking. A caption's pop-up sets the look of them all, and
// finds a word in them.

type Toast = (msg: string, actions?: { label: string; onPick: () => void }[], stay?: boolean) => void

export interface CaptionsDeps {
  // The project as it is now (for what's shown), and a ref to the latest (for work done after a wait).
  overlays: TextOverlay[]
  live: { current: { doc: { clips: ClipState[]; edit: ProjectEdit }; lay: Layout } }
  setProject: (f: (p: ProjectEdit) => ProjectEdit) => void
  showToast: Toast
  pause: () => void
  seek: (T: number) => void
  selectText: (id: string) => void
  newStep: () => void // the next change is its own undo step
  isImage: (media: string) => boolean
}

// Where a clip's captions are: its place in the sequence, with the first clip's reaching back
// before 0 and the last one's on past the end, so captions left out there are its too.
function reach(lay: Layout, i: number) {
  const s = lay.slots[i]
  if (!s) return { start: 0, end: 0 }
  return { start: i === 0 ? -Infinity : s.start, end: i === lay.slots.length - 1 ? Infinity : s.end }
}

// What the clip's speech says, from the server (recording time). null: it couldn't be read.
async function wordsOf(media: string, onProgress: (p: number | null) => void): Promise<Word[] | null> {
  const url = `/api/recordings/${encodeURIComponent(media)}/transcribe`
  const timer = window.setInterval(async () => {
    const r = (await fetch(url)
      .then((x) => x.json())
      .catch(() => null)) as { state?: string; progress?: number } | null
    onProgress(r?.state === 'running' && typeof r.progress === 'number' ? r.progress : null)
  }, 700)
  try {
    const res = await fetch(url, { method: 'POST' })
    const body = (await res.json().catch(() => null)) as { words?: Word[] } | null
    return res.ok && Array.isArray(body?.words) ? body.words : null
  } catch {
    return null
  } finally {
    window.clearInterval(timer)
  }
}

export function useCaptions(d: CaptionsDeps) {
  const [busy, setBusy] = useState(false)
  const [srt, setSrt] = useState(true)
  // Kept here, not in the pop-up, so it stays while Find jumps from caption to caption.
  const [query, setQuery] = useState('')
  const busyRef = useRef(false)
  const deps = useRef(d)
  deps.current = d

  // Captions for these clips (ids), or every clip (null).
  const run = async (ids: string[] | null, confirmed = false) => {
    const { live, showToast, setProject, pause, newStep, isImage } = deps.current
    if (busyRef.current) return
    const doc = live.current.doc
    const targets = doc.clips.filter((c) => (!ids || ids.includes(c.id)) && !isImage(c.media))
    if (!targets.length) return showToast('There’s no video clip to caption here')
    const one = targets.length === 1
    const old = targets.flatMap((c) => captionsIn(doc.edit.overlays, reach(live.current.lay, doc.clips.indexOf(c))))
    if (old.length && !confirmed) {
      showToast(
        `Replace the ${old.length} caption${old.length === 1 ? '' : 's'} on ${one ? 'this clip' : 'these clips'}?`,
        [
          { label: 'Replace', onPick: () => void run(ids, true) },
          { label: 'Keep', onPick: () => showToast('Kept your captions') },
        ],
        true,
      )
      return
    }
    pause()
    busyRef.current = true
    setBusy(true)
    const media = [...new Set(targets.map((c) => c.media))]
    const words = new Map<string, Word[] | null>()
    for (let k = 0; k < media.length; k++) {
      const label = media.length > 1 ? `Listening to clip ${k + 1} of ${media.length}…` : 'Listening for speech…'
      showToast(label, undefined, true)
      words.set(media[k], await wordsOf(media[k], (p) => showToast(p === null ? label : `${label} ${Math.round(p * 100)}%`, undefined, true)))
    }
    busyRef.current = false
    setBusy(false)

    // The project may have changed while it listened: place the words on it as it is now.
    const { doc: now, lay } = live.current
    const existing = now.edit.overlays.filter((o) => o.caption)
    const style = existing.length ? captionStyleOf(existing[0]) : 'clean'
    const lowercase = existing.some((o) => o.lowercase)
    const slots: { start: number; end: number }[] = []
    const add: TextOverlay[] = []
    let failed = 0
    for (const c of targets) {
      const i = now.clips.findIndex((x) => x.id === c.id)
      const w = words.get(c.media)
      if (i < 0) continue
      if (!w) {
        failed++
        continue
      }
      const slot = lay.slots[i]
      slots.push(reach(lay, i))
      add.push(...makeCaptions(groupLines(wordsToProject(w, now.clips, lay, i), Math.min(slot.end, lay.total)), { style, lowercase }))
    }
    if (slots.length) {
      newStep()
      setProject((e) => {
        const drop = new Set(slots.flatMap((s) => captionsIn(e.overlays, s).map((o) => o.id)))
        return { ...e, overlays: [...e.overlays.filter((o) => !drop.has(o.id)), ...add] }
      })
    }
    if (failed && !add.length) showToast(`Couldn’t listen to ${one ? 'this clip' : 'the clips'}. Is whisper-cli installed?`)
    else if (!add.length) showToast(one ? 'No speech found in this clip' : 'No speech found in these clips')
    else showToast(`Added ${add.length} caption${add.length === 1 ? '' : 's'}${failed ? ` · ${failed} clip${failed === 1 ? '' : 's'} couldn’t be read` : ''}`)
  }

  const clipIdsOf = (sel: Sel | null) => [...new Set(selIds(sel, 'clip').map((k) => k.split('#')[0]))]

  // For the right-click menu.
  const menuItems = (sel: Sel | null): MenuItem[] => {
    const ids = clipIdsOf(sel)
    const count = deps.current.live.current.doc.clips.length
    const items: MenuItem[] = []
    if (ids.length || count === 1) items.push({ label: busy ? 'Captioning…' : 'Captions', disabled: busy, onPick: () => void run(ids.length ? ids : null) })
    if (count > 1) items.push({ label: 'Captions for all clips', disabled: busy, onPick: () => void run(null) })
    return items
  }

  // For a clip's settings card.
  const clipButton = (clipId: string): ReactNode => (
    <button onClick={() => void run([clipId])} disabled={busy} title="Turns what's said in this clip into captions on the Text lane. ⌘Z undoes it.">
      {busy ? 'Captioning…' : 'Captions'}
    </button>
  )

  // For a caption's pop-up: the look of every caption, and find.
  const popover = (o: TextOverlay): CaptionPopProps | undefined => {
    if (!o.caption) return undefined
    const { setProject, seek, selectText, overlays } = deps.current
    return {
      all: overlays,
      query,
      setQuery,
      onAll: (patch) => setProject((e) => ({ ...e, overlays: e.overlays.map((x) => (x.caption ? { ...x, ...patch } : x)) })),
      onRemoveAll: () => setProject((e) => ({ ...e, overlays: e.overlays.filter((x) => !x.caption) })),
      onJump: (x) => {
        selectText(x.id)
        seek(x.start + 0.001)
      },
    }
  }

  const hasCaptions = d.overlays.some((o) => o.caption)
  // For the Export panel: write the captions as an .srt next to the MP4.
  const exportField: ReactNode = hasCaptions ? (
    <div className="export-field">
      <label className="check" title="A subtitles file next to the MP4, for YouTube. The captions are in the video either way.">
        <input type="checkbox" checked={srt} onChange={(e) => setSrt(e.target.checked)} />
        Captions file (.srt)
      </label>
    </div>
  ) : null

  return { busy, run, menuItems, clipButton, popover, exportField, srtParam: hasCaptions && srt ? '&srt=1' : '' }
}

export interface CaptionPopProps {
  all: TextOverlay[]
  query: string
  setQuery: (q: string) => void
  onAll: (patch: Partial<TextOverlay>) => void
  onRemoveAll: () => void
  onJump: (o: TextOverlay) => void
}

// A caption's pop-up: its words, the look of all captions, find, and remove all.
export function CaptionPopover(props: CaptionPopProps & { overlay: TextOverlay; style: React.CSSProperties; onChange: (patch: Partial<TextOverlay>) => void }) {
  const { overlay: o, onChange, all } = props
  const ref = useReveal()
  const [draft, setDraft] = useState<string | null>(null)
  const { query, setQuery } = props
  const [confirmRemove, setConfirmRemove] = useState(false)
  const style = captionStyleOf(o)
  const count = all.filter((x) => x.caption).length
  const hits = findCaptions(all, query)
  const at = hits.findIndex((x) => x.id === o.id)
  const next = () => {
    if (!hits.length) return
    props.onJump(hits[(at + 1) % hits.length] ?? hits[0])
  }
  return (
    <div className="tl-pop text-pop caption-pop" style={props.style} ref={ref}>
      <div className="pop-head">
        <strong>Caption at {fmt(o.start)}</strong>
        <span className="muted small">{(o.end - o.start).toFixed(1)}s</span>
      </div>
      <textarea
        className="pop-text"
        rows={1}
        value={draft ?? o.text}
        aria-label="Caption"
        placeholder="Type the caption"
        onChange={(e) => {
          setDraft(e.target.value)
          if (e.target.value.trim()) onChange({ text: e.target.value })
        }}
        onBlur={() => setDraft(null)}
        onKeyDown={(e) => e.stopPropagation()}
      />
      <div className="caption-look">
        <div className="chips" role="radiogroup" aria-label={`Look of all ${count} captions`}>
          {CAPTION_STYLES.map((s) => (
            <button key={s.id} role="radio" aria-checked={style === s.id} className={style === s.id ? 'on' : ''} onClick={() => props.onAll(captionLook(s.id))}>
              {s.title}
            </button>
          ))}
        </div>
        <Toggle on={!!o.lowercase} onChange={(on) => props.onAll({ lowercase: on ? true : undefined })} label="lowercase" />
      </div>
      <div className="caption-find">
        <input
          type="search"
          value={query}
          placeholder="Find a word"
          aria-label="Find a word in the captions"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation()
            if (e.key === 'Enter') next()
          }}
        />
        {query.trim() && (
          <>
            <span className="muted small">{hits.length ? `${at >= 0 ? at + 1 : '–'} of ${hits.length}` : 'None'}</span>
            <button className="btn" onClick={next} disabled={!hits.length}>
              Next
            </button>
          </>
        )}
      </div>
      <div className="pop-actions caption-actions">
        {confirmRemove ? (
          <>
            <span className="muted small">Remove all {count} captions?</span>
            <button onClick={props.onRemoveAll}>Remove</button>
            <button onClick={() => setConfirmRemove(false)}>Keep</button>
          </>
        ) : (
          <button onClick={() => setConfirmRemove(true)}>Remove all captions</button>
        )}
      </div>
      <p className="muted small pop-hint">The look applies to every caption. Drag a caption's edges on the Text lane to retime it.</p>
    </div>
  )
}
