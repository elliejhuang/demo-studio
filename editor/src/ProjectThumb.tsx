// The small picture beside a project's name in the sidebar.
import { useState } from 'react'

export interface ProjectEntry {
  name: string
  clips: number
  thumb?: { v: string; padded: boolean; bg: string | null; bgV: string | null } | null
}

// The project's longest clip on its own background. No picture: a plain tile, so names stay lined up.
export function Thumb({ p }: { p: ProjectEntry }) {
  const t = p.thumb
  const [bad, setBad] = useState<string | null>(null)
  const at = `/api/projects/${encodeURIComponent(p.name)}/thumb`
  const background = t?.bgV ? `center / cover no-repeat url("${at}?part=bg&v=${t.bgV}")` : (t?.bg ?? undefined)
  return (
    <span className={`proj-thumb${t?.padded ? ' padded' : ''}`} style={background ? { background } : undefined} aria-hidden>
      {t && bad !== t.v && <img src={`${at}?v=${t.v}`} alt="" draggable={false} loading="lazy" onError={() => setBad(t.v)} />}
    </span>
  )
}
