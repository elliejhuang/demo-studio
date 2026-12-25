// Finding words in the transcript. Capitals, accents and punctuation don't matter; a match starts at the start of a
// word, and may stop partway through one while it is still being typed. A space at the end asks for the whole word.
export interface Found { from: number; to: number } // items from..to, both included

const plain = (s: string) => s.normalize('NFD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '')

// Every word run together, which item each letter came from, and where words start. Made once per transcript.
export interface Index { all: string; from: Int32Array; starts: Uint8Array }

export function indexWords(items: { text: string }[]): Index {
  const said = items.map((it) => plain(it.text))
  const all = said.join('')
  const from = new Int32Array(all.length)
  const starts = new Uint8Array(all.length + 1)
  let at = 0
  said.forEach((s, i) => {
    starts[at] = 1
    from.fill(i, at, (at += s.length))
  })
  starts[at] = 1
  return { all, from, starts }
}

export function findWords({ all, from, starts }: Index, query: string): Found[] {
  const want = plain(query)
  if (!want) return []
  const whole = /\s$/.test(query)
  const out: Found[] = []
  for (let at = all.indexOf(want); at >= 0; ) {
    const end = at + want.length
    const ok = !!starts[at] && (!whole || !!starts[end])
    if (ok) out.push({ from: from[at], to: from[end - 1] })
    // The next one starts after this word, not in the rest of it.
    at = all.indexOf(want, ok ? end : at + 1)
  }
  return out
}

/** Which match is next (or before) the picked words lo..hi, going round at the ends. -1: there are none. */
export function stepTo(found: Found[], dir: 1 | -1, lo: number, hi: number): number {
  if (!found.length) return -1
  if (dir > 0) {
    const n = found.findIndex((f) => f.from > (lo < 0 ? -1 : Math.max(lo, hi)))
    return n < 0 ? 0 : n
  }
  for (let n = found.length - 1; n >= 0; n--) if (lo >= 0 && found[n].from < lo) return n
  return found.length - 1
}
