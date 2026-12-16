// YouTube chapters from the project's markers: "0:00 Intro", then each marker's name at its
// moment in the finished video. YouTube only shows chapters when the first is at 0:00, there
// are at least three, and each lasts 10 seconds or more; `problems` says which of those fail.

export const CHAPTER_MIN_SECONDS = 10
export const CHAPTER_MIN_COUNT = 3

export interface ChapterMarker {
  t: number
  label?: string
}

// 0:00, 4:05, 1:02:03 (whole seconds, rounded down, as YouTube reads them).
export function chapterTime(t: number) {
  const s = Math.max(0, Math.floor(t + 1e-6))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`
}

export function chapters(markers: ChapterMarker[], total: number): { text: string; problems: string[] } {
  const list = markers
    .filter((m) => Number.isFinite(m.t) && m.t >= 0 && m.t < total)
    .sort((a, b) => a.t - b.t)
    .map((m, i) => ({ t: m.t, label: (m.label ?? '').trim() || `Chapter ${i + 2}` }))
  // A marker in the first second is the opening chapter itself (it takes Intro's place).
  const rows = list.length && list[0].t < 1 ? [{ t: 0, label: list[0].label }, ...list.slice(1)] : [{ t: 0, label: 'Intro' }, ...list]
  const problems: string[] = []
  if (rows.length < CHAPTER_MIN_COUNT) {
    const more = CHAPTER_MIN_COUNT - rows.length
    problems.push(`YouTube needs at least ${CHAPTER_MIN_COUNT} chapters: add ${more} more marker${more === 1 ? '' : 's'}`)
  }
  rows.forEach((r, i) => {
    const end = i + 1 < rows.length ? rows[i + 1].t : total
    if (end - r.t < CHAPTER_MIN_SECONDS - 1e-6) problems.push(`"${r.label}" is ${Math.max(0, Math.floor(end - r.t))}s: chapters need ${CHAPTER_MIN_SECONDS}s or more`)
  })
  return { text: rows.map((r) => `${chapterTime(r.t)} ${r.label}`).join('\n'), problems }
}
