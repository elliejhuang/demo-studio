// The Canvas shape choice. Auto, 16:9 and 9:16 are up front (a YouTube video, a Short, or whatever
// the recording is); 1:1 and 4:5 sit under More, which is open when the project already uses one.
import { useEffect, useState } from 'react'
import { RATIOS, type FrameRatio } from './look'
import { Seg } from './StyleBits'

const FRONT: FrameRatio[] = ['auto', '16:9', '9:16']
const opt = (r: (typeof RATIOS)[number]) => ({ id: r.id, label: r.label, icon: `r-${r.id.replace(':', 'x')}` })

export function RatioPick({ value, onPick }: { value: FrameRatio; onPick: (id: FrameRatio) => void }) {
  const inMore = !FRONT.includes(value)
  const [open, setOpen] = useState(inMore)
  useEffect(() => {
    if (inMore) setOpen(true)
  }, [inMore])
  return (
    <div className="ratio-pick">
      <Seg label="Shape" value={value} options={RATIOS.filter((r) => FRONT.includes(r.id)).map(opt)} onPick={onPick} />
      <button className={`more-toggle ${open ? 'open' : ''}`} data-ratios-more aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <svg className="caret" viewBox="0 0 12 12" aria-hidden>
          <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        More
      </button>
      {open && <Seg label="More shapes" value={value} options={RATIOS.filter((r) => !FRONT.includes(r.id)).map(opt)} onPick={onPick} />}
    </div>
  )
}
