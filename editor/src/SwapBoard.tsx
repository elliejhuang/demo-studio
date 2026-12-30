import { useEffect, useRef, useState, type KeyboardEvent as Key } from 'react'
import type { ClipState } from './clipOps'
import { FloatingCard } from './FloatingCard'
import { GlassIcon } from './glassIcons'
import { ClipThumb } from './ProjectTimeline'
import { SPREADS, shotUsed, shotsToTry, type Spread } from './swap'

// A board of moments from the clip's own recording. Clicking one puts it in the video straight away, so
// several can be tried; the board stays until Done, Esc or a click anywhere else.
export function SwapBoard(p: { clip: ClipState; clips: ClipState[]; src: string; duration: number; anchor: () => HTMLElement | undefined; onPick: (start: number) => void; onClose: () => void }) {
  const { start, end } = p.clip.edit.trim
  const len = end - start
  const [spread, setSpread] = useState<Spread>('near')
  // Where the board is centred: only a change of spread moves it, so the frames stay put while you try them.
  const [from, setFrom] = useState(start)
  const shots = shotsToTry(from, len, p.duration, spread)
  const { onClose } = p
  useEffect(() => {
    const down = (e: PointerEvent) => !(e.target as Element | null)?.closest?.('.swap-board, .stage-wrap, .transport, [data-tool=swap]') && onClose()
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      onClose()
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('keydown', key, true)
    }
  }, [onClose])
  // Opens on the shot in use, so arrows, Return and Esc are enough.
  const grid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const g = grid.current
    ;(g?.querySelector<HTMLElement>('.on') ?? g?.querySelector('button'))?.focus({ preventScroll: true })
  }, [])
  const arrows = (e: Key) => {
    const all = [...e.currentTarget.children] as HTMLElement[]
    const row = all.filter((x) => x.offsetTop === all[0].offsetTop).length
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: row, ArrowUp: -row }[e.key]
    if (!step) return
    e.preventDefault()
    e.stopPropagation()
    all[all.indexOf(e.target as HTMLElement) + step]?.focus()
  }
  return (
    <FloatingCard anchor={p.anchor} deps={[spread]}>
      <div className="swap-board" role="dialog" aria-label="Swap shot">
        <div className="pop-head">
          <GlassIcon n="swap" />
          <strong>Swap shot</strong>
        </div>
        <div className="chips mini" role="radiogroup" aria-label="Where to look">
          {SPREADS.map((s) => (
            <button key={s.id} role="radio" aria-checked={spread === s.id} className={spread === s.id ? 'on' : ''} onClick={() => (setSpread(s.id), setFrom(start))}>
              {s.label}
            </button>
          ))}
        </div>
        <div className="swap-grid" ref={grid} onKeyDown={arrows}>
          {shots.map((t) => {
            const on = Math.abs(t - start) < 0.01
            const used = !on && shotUsed(p.clips, p.clip.id, p.clip.media, t, len)
            return (
              <button key={t} className={`swap-shot ${on ? 'on' : ''}`} aria-pressed={on} aria-label={`From ${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}${used ? ', already in the video' : ''}`} onClick={() => p.onPick(t)}>
                <ClipThumb src={p.src} t={Math.min(t + len / 2, p.duration - 0.05)} />
                {used && <span className="swap-used">Used</span>}
              </button>
            )
          })}
        </div>
        {shots.length < 2 && <p className="muted small">This is all the footage there is.</p>}
        <button className="btn primary swap-done" onClick={onClose}>
          Done
        </button>
        <button className="glass-close" onClick={onClose} aria-label="Close">
          <GlassIcon n="close" />
        </button>
      </div>
    </FloatingCard>
  )
}
