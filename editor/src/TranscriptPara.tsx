// The pieces of the transcript that are only drawn (TranscriptPanel.tsx holds what they do): one
// paragraph of words, and the control that steps through the repeats.
import { memo, type ReactNode } from 'react'
import type { Item, Para } from './transcript'

export const clock = (T: number) => `${Math.floor(T / 60)}:${String(Math.floor(T % 60)).padStart(2, '0')}`
export const count = (n: number, one: string) => `${n.toLocaleString('en')} ${one}${n === 1 ? '' : 's'}`

interface ParaProps {
  para: Para
  items: Item[]
  rep: Uint8Array
  sig: string // changes when anything about its words does
  a: number // picked words a..b in it (-1: none)
  b: number
  caret: number
  now: number
  name: string
}
// One paragraph. Only the ones whose words, picks or current word changed draw again.
export const ParaView = memo(
  function ParaView({ para, items, rep, a, b, caret, now, name }: ParaProps) {
    const words: ReactNode[] = []
    let chars = 0
    for (let i = para.from; i < para.to; i++) {
      const it = items[i]
      chars += it.text.length + 1
      const picked = a >= 0 && i >= a && i <= b
      // The space after a word is part of it only while the next word looks the same, so marks end with their word.
      const next = i + 1 < para.to && items[i + 1].cut === it.cut && rep[i + 1] === rep[i] && picked === (a >= 0 && i + 1 >= a && i + 1 <= b)
      words.push(
        <span
          key={i}
          id={`tr-w${i}`}
          role="option"
          data-i={i}
          data-rep={rep[i] ? '' : undefined}
          className={`${it.cut ? 'cut' : ''}${i === caret ? ' caret' : ''}`}
          aria-selected={picked}
          aria-current={i === now ? 'true' : undefined}
          aria-label={it.cut ? `${it.text}, cut` : rep[i] ? `${it.text}, said twice` : undefined}
        >
          {next ? `${it.text} ` : it.text}
        </span>,
      )
      if (!next) words.push(' ')
    }
    return (
      <div className="tr-para" role="group" aria-label={`${name}${para.cut ? 'cut' : clock(para.T)}`} style={{ containIntrinsicSize: `auto ${Math.ceil(chars / 34) * 22 + 4}px` }}>
        <span className="tr-time" aria-hidden>
          {para.cut ? '' : clock(para.T)}
        </span>
        <div className="tr-words">{words}</div>
      </div>
    )
  },
  (p, n) => p.sig === n.sig && p.a === n.a && p.b === n.b && p.caret === n.caret && p.now === n.now,
)

// "2 repeats" (sentences said more than once), or "1 of 2" while one is picked, with up and down through every time they are said.
// Which repeat you're on, and which time it was said: "take 2 of 2", or "1 of 3, take 2" when there are several.
export function RepeatBar(p: { at: number; of: number; take: number; takes: number; step: (dir: 1 | -1) => void }) {
  return (
    <div className="tr-repeats" role="group" aria-label="Said twice" title="Something said again within 40 seconds. Nothing is cut until you press Delete.">
      <span>{p.at < 0 ? count(p.of, 'repeat') : p.of > 1 ? `${p.at + 1} of ${p.of}, take ${p.take}` : `take ${p.take} of ${p.takes}`}</span>
      {([-1, 1] as const).map((d) => (
        <button key={d} type="button" aria-label={d < 0 ? 'Previous repeat' : 'Next repeat'} title={d < 0 ? 'Previous repeat' : 'Next repeat'} onClick={() => p.step(d)}>
          <svg viewBox="0 0 10 6" aria-hidden>
            <path d={d < 0 ? 'M1 5l4-4 4 4' : 'M1 1l4 4 4-4'} />
          </svg>
        </button>
      ))}
    </div>
  )
}
