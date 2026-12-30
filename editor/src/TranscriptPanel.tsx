// Edit by transcript: the words of every clip, beside the video. Click a word to go there; pick
// words (drag, Shift-click, Shift and the arrows) and press Delete to cut them. Cut words stay,
// struck through, and can be put back. The logic is in transcript.ts, the words come from heard.ts.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { ClipState } from './clipOps'
import { useFind } from './FindBar'
import { hear, useHeard, type Heard } from './heard'
import { typingIn } from './keys'
import { layout, type Layout } from './sequence.js'
import { buildTranscript, editWords, findRepeats, wordAtTime } from './transcript'
import { ParaView, RepeatBar, clock, count } from './TranscriptPara'
import './transcript.css'

export interface TranscriptProps {
  clips: ClipState[]
  lay: Layout
  time: number
  playing: boolean
  meta: (c: ClipState) => { name: string; duration: number; image: boolean }
  onSeek: (T: number) => void
  onClips: (next: ClipState[], T: number) => void
  notify: (msg: string) => void
  elsewhere: string // what is selected or marked on the timeline ('' for nothing)
  onPick: () => void // words were picked: the timeline lets go of its selection and range
  onBack: () => void
}

const secs = (s: number) => (s < 60 ? `${s.toFixed(1)} s` : clock(s))
// What the clips are cut to: the footer's "Cut 3 words" is only true while this is what it left.
const shapeOf = (clips: ClipState[]) => JSON.stringify(clips.map((c) => [c.id, c.edit.trim.start, c.edit.trim.end, c.edit.cuts.map((x) => [x.start, x.end])]))
const wordEl = (i: number) => document.getElementById(`tr-w${i}`)

function trouble(h: Heard | undefined): { text: string; again?: boolean } | null {
  if (!h || h.state === 'waiting') return { text: 'Waiting to transcribe…' }
  if (h.state === 'listening') return { text: h.progress === null ? 'Transcribing…' : `Transcribing… ${Math.round(h.progress * 100)}%` }
  if (h.state === 'ready') return h.words.length ? null : { text: h.source ? 'No speech' : 'No sound' }
  if (/model is missing/i.test(h.error)) return { text: 'The speech model isn’t here yet. Put ggml-base.en.bin in the models folder, then try again.', again: true }
  if (/ENOENT|whisper-cli/i.test(h.error)) return { text: 'Couldn’t start whisper-cli. Install it with “brew install whisper-cpp”, then try again.', again: true }
  return { text: 'Couldn’t transcribe this.', again: true }
}

export function TranscriptPanel(p: TranscriptProps) {
  const { clips, lay } = p
  const live = useRef(p)
  live.current = p
  const infos = clips.map((c) => p.meta(c))
  const heard = useHeard(clips.filter((_, i) => !infos[i].image).map((c) => c.media))
  const [open, setOpen] = useState<Set<string>>(() => new Set())
  const [sel, setSel] = useState<{ a: number; f: number } | null>(null) // from the first word picked to the last one reached
  const [keys, setKeys] = useState(false) // moving by keyboard: the word reached gets a box
  const [done, setDone] = useState<{ text: string; shape: string } | null>(null)
  const said = useMemo(() => (done && done.shape === shapeOf(clips) ? done.text : ''), [done, clips])
  const list = useRef<HTMLDivElement>(null)

  const doc = useMemo(() => {
    const length = new Map(live.current.clips.map((c) => [c.media, live.current.meta(c).duration]))
    const source = (m: string) => {
      const h = heard.of(m)
      return { words: h?.state === 'ready' ? h.words : null, duration: length.get(m) ?? 0, quiet: h?.state === 'ready' ? h.quiet : null }
    }
    return buildTranscript(clips, lay, source, open)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clips, lay, heard.version, open])
  const { items, paras } = doc
  const repeats = useMemo(() => findRepeats(items), [items])
  const { rep, sigs } = useMemo(() => {
    const rep = new Uint8Array(items.length)
    for (const r of repeats) rep.fill(1, r.from, r.to + 1)
    const sigs = paras.map((q) => {
      let s = `${q.from} ${q.cut ? '' : clock(q.T)}`
      for (let i = q.from; i < q.to; i++) s += `${items[i].cut ? '-' : rep[i] ? '+' : ' '}${items[i].text}`
      return s
    })
    return { rep, sigs }
  }, [items, paras, repeats])

  // Other words in the list (a clip moved, split or trimmed): what was picked no longer means the same.
  const shape = `${clips.map((c) => c.id).join()} ${items.length}`
  const lastShape = useRef(shape)
  if (lastShape.current !== shape) {
    lastShape.current = shape
    if (sel) setSel(null)
  }
  useEffect(() => {
    if (p.elsewhere) setSel(null)
  }, [p.elsewhere])

  const lo = sel ? Math.min(sel.a, sel.f) : -1
  const hi = sel ? Math.max(sel.a, sel.f) : -1
  const picked = useMemo(() => {
    let kept = 0
    let cut = 0
    for (let i = Math.max(0, lo); i <= hi && i < items.length; i++) items[i].cut ? cut++ : kept++
    return { kept, cut }
  }, [items, lo, hi])
  const cutCount = useMemo(() => items.reduce((n, it) => n + (it.cut ? 1 : 0), 0), [items])
  const now = wordAtTime(doc, p.time)

  // ---- Keeping a word in view. Only the words scroll, never the page. ----------------------
  const box = () => list.current?.closest<HTMLElement>('.acc-scroll') ?? null
  const heldUntil = useRef(0) // scrolled by hand: leave the words there for a moment
  const show = (i: number, how: 'near' | 'top' | 'smooth') => {
    const go = (again: boolean) => {
      const s = box()
      const r = wordEl(i)?.getBoundingClientRect()
      if (!s || !r) return
      const v = s.getBoundingClientRect()
      const above = r.top - v.top - 8
      const below = r.bottom - v.bottom + 30
      if (above >= 0 && below <= 0) return
      const by = how === 'near' ? (above < 0 ? above : below) : r.top - v.top - v.height * 0.25
      const glide = how === 'smooth' && Math.abs(by) < v.height * 1.5 && !matchMedia('(prefers-reduced-motion: reduce)').matches
      s.scrollBy({ top: by, behavior: glide ? 'smooth' : 'instant' })
      // Paragraphs off screen only have a guessed height, so a long jump is checked once more.
      if (!glide && again) requestAnimationFrame(() => go(false))
    }
    go(true)
  }
  useEffect(() => {
    const s = box()
    if (!s) return
    const hold = () => (heldUntil.current = performance.now() + 4000)
    s.addEventListener('wheel', hold, { passive: true })
    s.addEventListener('touchmove', hold, { passive: true })
    return () => {
      s.removeEventListener('wheel', hold)
      s.removeEventListener('touchmove', hold)
    }
  }, [])
  const dragging = useRef(false)
  const shown = useRef(false)
  useLayoutEffect(() => {
    if (now < 0 || dragging.current || performance.now() < heldUntil.current) return
    show(now, shown.current && p.playing ? 'smooth' : 'top')
    shown.current = true
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now, p.playing])

  // ---- Picking and cutting -----------------------------------------------------------------
  const pick = (a: number, f: number) => {
    setSel({ a, f })
    setDone(null)
    if (live.current.elsewhere) live.current.onPick()
  }
  const change = (what: 'cut' | 'back') => {
    if (!sel) return
    if (!(what === 'cut' ? picked.kept : picked.cut)) return
    const out = editWords(clips, doc, lo, hi, what)
    if (!out) return p.notify('That’s every word there is. A video needs something left in it.')
    if (!out.count) return p.notify('Couldn’t cut that word on its own. Pick the ones beside it too.')
    let first = lo
    while (first < hi && items[first].cut === (what === 'cut')) first++
    // Not at a pause, the cut may clip a neighbour or leave some of the word: wait just before it, to be played back.
    const rough = out.rough >= 0
    p.onClips(out.clips, rough ? Math.max(0, items[out.rough].T - 1) : items[first].T)
    const n = count(out.count, 'word')
    setDone({ text: rough ? `Cut ${n} mid-sentence. Play it back to check.` : `${what === 'cut' ? 'Cut' : 'Put back'} ${n}, ${secs(Math.abs(layout(out.clips).total - lay.total))}`, shape: shapeOf(out.clips) })
    if (out.removed) p.notify(`Took out ${count(out.removed, 'clip')} with nothing left in ${out.removed === 1 ? 'it' : 'them'}`)
    if (find.open) find.focus()
    else list.current?.focus({ preventScroll: true })
  }
  const changeRef = useRef(change)
  changeRef.current = change
  // Delete is for the picked words wherever focus is (the play button, say), except in a text field.
  const has = !!sel
  useEffect(() => {
    if (!has) return
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== 'Delete' && e.key !== 'Backspace') || typingIn(e.target)) return
      e.preventDefault()
      e.stopImmediatePropagation()
      if (!e.repeat) changeRef.current('cut')
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [has])

  // The word under the pointer, or the nearest one before it on that line.
  const wordAt = (x: number, y: number): number | null => {
    const v = box()?.getBoundingClientRect()
    if (v) [x, y] = [Math.min(v.right - 4, Math.max(v.left + 4, x)), Math.min(v.bottom - 4, Math.max(v.top + 4, y))]
    const el = document.elementFromPoint(x, y)
    const hit = el?.closest<HTMLElement>('[data-i]')
    if (hit) return Number(hit.dataset.i)
    let best: number | null = null
    for (const w of el?.closest('.tr-para')?.querySelectorAll<HTMLElement>('[data-i]') ?? []) {
      const r = w.getBoundingClientRect()
      if (best === null || r.top < y - r.height || (r.top <= y && r.left <= x)) best = Number(w.dataset.i)
    }
    return best
  }
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || (e.target as Element).closest('button')) return
    e.preventDefault()
    setKeys(false)
    list.current!.focus({ preventScroll: true })
    const i = (e.target as Element).closest('.tr-para') ? wordAt(e.clientX, e.clientY) : null
    if (i === null) return setSel(null)
    const a = e.shiftKey && sel ? sel.a : i
    let f = i
    let at = { x: e.clientX, y: e.clientY }
    let raf = 0
    pick(a, f)
    dragging.current = true
    const reach = () => {
      const n = wordAt(at.x, at.y)
      if (n !== null && n !== f) pick(a, (f = n))
    }
    // Held past the top or bottom edge, the words scroll under the pointer.
    const roll = () => {
      const s = box()
      const v = s?.getBoundingClientRect()
      const by = v ? Math.min(0, at.y - v.top) + Math.max(0, at.y - v.bottom) : 0
      if (s && by) {
        s.scrollTop += Math.max(-18, Math.min(18, by / 3))
        reach()
      }
      raf = requestAnimationFrame(roll)
    }
    raf = requestAnimationFrame(roll)
    const move = (ev: PointerEvent) => {
      at = { x: ev.clientX, y: ev.clientY }
      reach()
    }
    const up = (ev: PointerEvent) => {
      cancelAnimationFrame(raf)
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      dragging.current = false
      if (ev.type === 'pointerup' && a === f && !e.shiftKey) p.onSeek(items[a].T + 0.001)
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  // The word on the line above or below, nearest across.
  const lineFrom = (i: number, dir: 1 | -1) => {
    const from = wordEl(i)!.getBoundingClientRect()
    let line: number | null = null
    let best = i
    let far = Infinity
    for (let k = i + dir; k >= 0 && k < items.length; k += dir) {
      const r = wordEl(k)!.getClientRects()[0]
      if (Math.abs(r.top - from.top) < 6) continue
      if (line === null) line = r.top
      if (Math.abs(r.top - line) > 6) break
      const d = Math.abs(r.left - from.left)
      if (d < far) [best, far] = [k, d]
    }
    return best
  }
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.target !== list.current) return
    const cmd = e.metaKey || e.ctrlKey
    const key = e.key.toLowerCase()
    if (cmd && key === 'a') {
      e.preventDefault()
      return pick(0, items.length - 1)
    }
    if (cmd && key === 'c' && sel) {
      e.preventDefault()
      e.stopPropagation()
      void navigator.clipboard?.writeText(items.slice(lo, hi + 1).map((i) => i.text).join(' '))
      return
    }
    // ⌘Z, ⌘S and the like, Space (play) and Tab work as everywhere; any other key stays here.
    if (cmd || e.key === ' ' || e.key === 'Tab') return
    if (e.key === 'Escape') {
      if (!sel) return
      e.preventDefault()
      e.stopPropagation()
      return setSel(null)
    }
    e.stopPropagation()
    if (e.key === 'Enter' && sel) return p.onSeek(items[sel.f].T + 0.001)
    const last = items.length - 1
    const at = sel ? sel.f : -1
    let to: number | null = null
    if (at < 0) to = /^Arrow|^Home$|^End$/.test(e.key) ? Math.max(0, now) : null
    else if (e.key === 'ArrowRight') to = Math.min(last, at + 1)
    else if (e.key === 'ArrowLeft') to = Math.max(0, at - 1)
    else if (e.key === 'ArrowDown') to = lineFrom(at, 1)
    else if (e.key === 'ArrowUp') to = lineFrom(at, -1)
    else if (e.key === 'Home') to = 0
    else if (e.key === 'End') to = last
    if (to === null) return
    e.preventDefault()
    setKeys(true)
    pick(e.shiftKey && sel ? sel.a : to, to)
    show(to, 'near')
  }

  // Pick these words, show them, and take the video there.
  const goTo = (from: number, to: number) => {
    setKeys(false)
    pick(from, to)
    heldUntil.current = 0
    show(from, 'top')
    p.onSeek(items[from].T + 0.001)
  }
  const find = useFind({ items, lo, hi, now, go: goTo, clear: () => setSel(null), words: () => list.current })

  // ---- Repeats -----------------------------------------------------------------------------
  const onRepeat = repeats.find((r) => r.from === lo && r.to === hi)?.group ?? -1
  const step = (dir: 1 | -1) => {
    const r = dir > 0 ? (repeats.find((x) => x.from > lo) ?? repeats[0]) : ((sel && [...repeats].reverse().find((x) => x.from < lo)) || repeats[repeats.length - 1])
    if (!r) return
    goTo(r.from, r.to)
  }
  const takes = repeats.filter((r) => r.group === onRepeat)
  const repeatBar = repeats.length > 0 && <RepeatBar at={onRepeat} of={new Set(repeats.map((r) => r.group)).size} take={takes.findIndex((r) => r.from === lo) + 1} takes={takes.length} step={step} />

  // ---- The words ---------------------------------------------------------------------------
  const body = useMemo(() => {
    const out: React.ReactNode[] = []
    let n = 0
    clips.forEach((c, i) => {
      const { name, image } = p.meta(c)
      const h = image ? ({ state: 'ready', words: [], source: null, quiet: null } as Heard) : heard.of(c.media)
      const said = trouble(h)
      const before = clips[i - 1]
      // Pieces of one recording that carry on from each other read as one.
      const carriesOn = before?.media === c.media && before.edit.trim.end <= c.edit.trim.start + 1e-3
      if (clips.length > 1 && !carriesOn)
        out.push(
          <div key={`${c.id}-name`} className="tr-clip" aria-hidden={!said}>
            <span>{name}</span>
            {said && !said.again && <span className="tr-note">{said.text}</span>}
          </div>,
        )
      if (said && (said.again || clips.length === 1))
        out.push(
          <div key={`${c.id}-state`} className="tr-state" role="status">
            <span>{h?.state === 'ready' ? `${said.text} in this clip` : said.text}</span>
            {said.again && (
              <button type="button" onClick={() => hear(c.media, true)}>
                Try again
              </button>
            )}
          </div>,
        )
      for (; n < paras.length && paras[n].clip === i; n++) {
        const q = paras[n]
        if (q.fold) {
          out.push(
            <button key={q.key} type="button" className="tr-fold" onClick={() => setOpen((o) => new Set(o).add(q.key))} title="Trimmed off on the timeline. Show the words, to put some back.">
              {count(q.fold, 'word')} trimmed off
            </button>,
          )
          continue
        }
        const on = lo < q.to && hi >= q.from && lo >= 0
        const inside = (k: number) => (k >= q.from && k < q.to ? k : -1)
        out.push(<ParaView key={q.key} para={q} items={items} rep={rep} sig={sigs[n]} a={on ? Math.max(lo, q.from) : -1} b={on ? Math.min(hi, q.to - 1) : -1} caret={inside(sel ? sel.f : -1)} now={inside(now)} name={clips.length > 1 ? `${name}, ` : ''} />)
      }
    })
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, rep, sigs, lo, hi, sel?.f, now, heard.version])

  const words = (
    <div
      ref={list}
      className={`transcript${keys ? ' keys' : ''}`}
      {...(items.length ? { role: 'listbox', 'aria-label': 'Transcript', 'aria-multiselectable': true, 'aria-activedescendant': sel ? `tr-w${sel.f}` : undefined, tabIndex: 0 } : {})}
      onPointerDown={items.length ? onPointerDown : undefined}
      onKeyDown={items.length ? onKeyDown : undefined}
      onKeyUp={(e) => e.key === 'Tab' && setKeys(true)}
    >
      {body}
    </div>
  )
  const status = said || (sel ? `${count(hi - lo + 1, 'word')} picked` : cutCount ? `${count(cutCount, 'word')} cut` : 'Pick words, then Delete to cut')
  const foot = items.length > 0 && (
    <div className="tr-foot">
      <span role="status">{status}</span>
      {sel && picked.cut > 0 && (
        <button type="button" onClick={() => change('back')}>
          Put back
        </button>
      )}
      {sel && picked.kept > 0 && (
        <button type="button" onClick={() => change('cut')} title="Cut these words out of the video (Delete)">
          Cut <kbd>⌫</kbd>
        </button>
      )}
    </div>
  )
  const { onBack } = p
  const onEsc = useRef(() => {})
  onEsc.current = () => (find.open ? find.close() : has ? setSel(null) : onBack())
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && !e.defaultPrevented && !document.querySelector('.glass-panel') && onEsc.current()
    window.addEventListener('keydown', esc)
    return () => window.removeEventListener('keydown', esc)
  }, [])
  return (
    <section className="words" aria-label="Transcript panel">
      {find.bar}
      {repeatBar}
      <div className="dock-scroll">{words}</div>
      {foot}
    </section>
  )
}
