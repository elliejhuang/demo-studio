import type { ReviewComment } from './types'

// The open comments as plain text, in video order, to paste to whoever makes the changes.
const stamp = (t: number) => {
  const tenths = Math.round(Math.max(0, t) * 10)
  return `${Math.floor(tenths / 600)}:${String(Math.floor((tenths % 600) / 10)).padStart(2, '0')}.${tenths % 10}`
}

export const commentsText = (name: string, comments: ReviewComment[]) => {
  const open = comments.filter((c) => !c.resolved).sort((a, b) => a.t - b.t)
  if (!open.length) return ''
  return [`Comments on "${name}" in Demo Studio (${open.length} open):`, ...open.map((c, i) => `${i + 1}. ${stamp(c.t)} ${c.text.trim().replace(/\s*\n\s*/g, ' / ')}`)].join('\n')
}
