// Auto captions: the words a clip's sound says (transcribed on the dev server by whisper.cpp,
// see server/captions.ts) turned into short caption lines in project time. Captions are ordinary
// text overlays with `caption: true`, so they sit on the Text lane and can be edited, moved
// and deleted like any text, follow their footage when clips change, and burn into the export.
// Pure logic, shared by the editor, the dev server (the .srt) and the tests.
import { keptRuns, projectTime, type Layout } from './sequence.js'
import type { TextOverlay } from './overlay.ts'

// One spoken word, in seconds. From the server: recording time. After `wordsToProject`: project time.
// `at` (from the server only): a moment inside the word from whisper's DTW alignment, which is
// steadier than its start and end around pauses (see `refineWords`).
export interface Word {
  t: number
  end: number
  text: string
  at?: number
}

// ---- Reading whisper.cpp's output ---------------------------------------------------------
// Takes either shape whisper-cli writes, in milliseconds:
//   -ojf (full, what the server uses):  { transcription: [{ tokens: [{ text: " Fig", offsets: { from, to }, t_dtw: 474 }, { text: "ma", … }] }] }
//   -ml 1 -sow -oj (a segment per word): { transcription: [{ offsets: { from: 50, to: 360 }, text: " Hello" }] }
// A piece starting with a space starts a new word; one without (the rest of a word, or
// punctuation) joins the word before. Special tokens ("[_BEG_]"), empty pieces and sound tags
// ("[BLANK_AUDIO]", "(music)", "♪") are left out. t_dtw is in hundredths of a second, -1 when off.
export function parseWhisperJson(json: unknown, offset = 0): Word[] {
  const list = (json as { transcription?: unknown })?.transcription
  if (!Array.isArray(list)) return []
  type Piece = { text?: unknown; offsets?: { from?: number; to?: number }; t_dtw?: number }
  const pieces: Piece[] = []
  for (const seg of list as (Piece & { tokens?: Piece[] })[]) {
    if (Array.isArray(seg?.tokens)) pieces.push(...seg.tokens)
    else if (seg) pieces.push(seg)
  }
  const words: Word[] = []
  let cur: Word | null = null
  const close = () => {
    if (cur && cur.text && !/^[[(].*[\])]$/.test(cur.text) && !/^[♪*]+$/.test(cur.text)) words.push(cur)
    cur = null
  }
  for (const p of pieces) {
    const raw = typeof p?.text === 'string' ? p.text : ''
    const from = Number(p?.offsets?.from)
    const to = Number(p?.offsets?.to)
    if (!raw.trim() || /^\[_/.test(raw.trim()) || !Number.isFinite(from) || !Number.isFinite(to)) continue
    const end = round3(Math.max(to, from) / 1000 + offset)
    const prev: Word | null = cur ?? words[words.length - 1] ?? null
    if (!/^\s/.test(raw) && prev) {
      // The rest of a word, or punctuation after it.
      if (!cur) words.pop() // the word before was already closed: reopen it
      cur = prev
      cur.text += raw.trim()
      cur.end = Math.max(cur.end, end)
      continue
    }
    close()
    cur = { t: round3(from / 1000 + offset), end, text: raw.trim() }
    if (typeof p.t_dtw === 'number' && p.t_dtw >= 0) cur.at = round3(p.t_dtw / 100 + offset)
  }
  close()
  return words
}

// whisper's own word times drift around pauses: the word before a pause often runs on into it,
// and the word after starts early, by up to a second. Quiet stretches of the sound (`silences`,
// e.g. ffmpeg silencedetect) fix that: a word never starts or ends inside a quiet stretch on the
// far side of its `at`. A word ending in one is pulled back to where it starts, a word starting
// in one is pushed on to where it ends.
export function refineWords(words: Word[], silences: { start: number; end: number }[]): Word[] {
  return words.map((w) => {
    const at = w.at ?? (w.t + w.end) / 2
    let t = Math.min(w.t, at)
    let end = Math.max(w.end, at)
    for (const s of silences) {
      if (t > s.start && t < s.end && at >= s.end) t = s.end
      if (end > s.start && end < s.end && at <= s.start) end = s.start
    }
    return { ...w, t: round3(t), end: round3(Math.max(end, t)) }
  })
}

// A clip's timing (the fields of its EditState that move footage), spelled out so this file
// doesn't pull the editor's other modules into the dev server's build.
type Section = { id: string; start: number; end: number }
export type ClipTiming = { trim: { start: number; end: number }; cuts: Section[]; speeds: (Section & { rate: number })[] }

// ---- Recording time to project time --------------------------------------------------------
// A clip's words, moved to where they play in the finished video: through its trim, cuts and
// speed sections, and its place in the sequence. A word whose middle is trimmed or cut away is
// left out; one that runs into a cut is shortened to its kept part.
export function wordsToProject(
  words: Word[],
  clips: { edit: ClipTiming }[],
  lay: Layout,
  index: number,
): Word[] {
  const c = clips[index]
  if (!c || !lay.slots[index]) return []
  const runs = keptRuns(c.edit)
  const out: Word[] = []
  for (const w of words) {
    const mid = (w.t + w.end) / 2
    const run = runs.find((r) => mid >= r.a && mid < r.b)
    if (!run) continue
    const t = projectTime(lay, clips, index, Math.max(w.t, run.a))
    const end = projectTime(lay, clips, index, Math.min(w.end, run.b))
    out.push({ t: round3(t), end: round3(Math.max(t, end)), text: w.text })
  }
  return out
}

// ---- Lines --------------------------------------------------------------------------------
export const LINE_CHARS = 32 // longest line, in characters
export const LINE_WORDS = 7 // most words on a line
export const LINE_PAUSE = 0.4 // a pause longer than this (seconds) starts a new line
export const MIN_SHOW = 0.8 // each line stays on screen at least this long, if there's room
export const MAX_SHOW = 4 // and never longer than this
const BRIDGE = 0.3 // a gap this short to the next line is closed, so captions don't flicker

export interface Line {
  start: number
  end: number
  text: string
}

const endsSentence = (w: string) => /[.!?…]["')\]]*$/.test(w)
const endsClause = (w: string) => /[,;:]["')\]]*$/.test(w)

// Groups words into short caption lines: at most LINE_CHARS characters and LINE_WORDS words,
// broken at pauses over LINE_PAUSE and at the ends of sentences (and at a comma once a line is
// half full). Each line shows from its first word to its last, stretched to MIN_SHOW where the
// next line leaves room, kept under MAX_SHOW, and never past `until`.
export function groupLines(words: Word[], until = Infinity): Line[] {
  const groups: Word[][] = []
  let cur: Word[] = []
  let chars = 0
  for (const w of words) {
    if (cur.length) {
      const prev = cur[cur.length - 1]
      const len = chars + 1 + w.text.length
      const brk =
        w.t - prev.end > LINE_PAUSE ||
        endsSentence(prev.text) ||
        (endsClause(prev.text) && chars >= LINE_CHARS / 2) ||
        len > LINE_CHARS ||
        cur.length >= LINE_WORDS ||
        w.end - cur[0].t > MAX_SHOW
      if (brk) {
        groups.push(cur)
        cur = []
        chars = 0
      }
    }
    chars = cur.length ? chars + 1 + w.text.length : w.text.length
    cur.push(w)
  }
  if (cur.length) groups.push(cur)

  const lines: Line[] = groups.map((g) => ({ start: g[0].t, end: g[g.length - 1].end, text: g.map((w) => w.text).join(' ') }))
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i]
    const next = lines[i + 1]?.start ?? Infinity
    const room = Math.min(next, until)
    let end = Math.max(l.end, l.start + MIN_SHOW)
    if (next - l.end < BRIDGE) end = Math.max(end, next)
    end = Math.min(end, room, l.start + MAX_SHOW)
    l.end = round3(end > l.start ? end : l.start + 0.05)
  }
  return lines.filter((l) => l.start < until)
}

// ---- Caption overlays ---------------------------------------------------------------------
export type CaptionStyle = 'clean' | 'boxed' | 'bold'

// The three looks. Changing the look of one caption changes them all (`captionLook`); only
// these fields change, so captions moved or retimed by hand stay where they are.
export const CAPTION_STYLES: { id: CaptionStyle; title: string; look: Pick<TextOverlay, 'size' | 'weight' | 'preset'> }[] = [
  { id: 'clean', title: 'Clean', look: { size: 3.4, weight: 'bold', preset: 'plain' } },
  { id: 'boxed', title: 'Boxed', look: { size: 3, weight: 'bold', preset: 'dark' } },
  { id: 'bold', title: 'Bold', look: { size: 5, weight: 'bold', preset: 'plain' } },
]

// Bottom centre, white with a soft shadow, no fades (captions pop on and off like subtitles).
export const CAPTION_BASE = { x: 0.5, y: 0.87, align: 'center', fadeIn: 0, fadeOut: 0, caption: true } as const

export function captionStyleOf(o: Pick<TextOverlay, 'preset' | 'size'>): CaptionStyle {
  if (o.preset !== 'plain') return 'boxed'
  return o.size >= 4.4 ? 'bold' : 'clean'
}

// What changes on every caption when one caption's look is changed.
export function captionLook(style: CaptionStyle): Partial<TextOverlay> {
  const s = CAPTION_STYLES.find((x) => x.id === style) ?? CAPTION_STYLES[0]
  return { ...s.look, color: undefined, shadow: undefined }
}

export function makeCaptions(lines: Line[], opts: { style?: CaptionStyle; lowercase?: boolean; font?: string; id?: () => string } = {}): TextOverlay[] {
  const id = opts.id ?? (() => Math.random().toString(36).slice(2, 10))
  const look = (CAPTION_STYLES.find((x) => x.id === opts.style) ?? CAPTION_STYLES[0]).look
  return lines.map((l) => ({
    id: id(),
    start: l.start,
    end: l.end,
    text: l.text,
    ...CAPTION_BASE,
    ...look,
    ...(opts.lowercase ? { lowercase: true as const } : {}),
    ...(opts.font ? { font: opts.font } : {}),
  }))
}

// The captions on a clip: those whose middle falls in its place in the sequence.
export function captionsIn(overlays: TextOverlay[], slot: { start: number; end: number }): TextOverlay[] {
  return overlays.filter((o) => o.caption && (o.start + o.end) / 2 >= slot.start && (o.start + o.end) / 2 < slot.end)
}

// ---- .srt ---------------------------------------------------------------------------------
// 62.345 -> "00:01:02,345"
export function srtTime(sec: number): string {
  const ms = Math.max(0, Math.round(sec * 1000))
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`
}

// The project's captions as a SubRip file, in project time, in order. Anything past `total`
// (the export's length) is cut off there.
export function toSrt(overlays: Pick<TextOverlay, 'start' | 'end' | 'text' | 'caption' | 'lowercase'>[], total = Infinity): string {
  const caps = overlays
    .filter((o) => o.caption && typeof o.text === 'string' && o.text.trim() && o.start < total && o.end > o.start)
    .sort((a, b) => a.start - b.start || a.end - b.end)
  return caps
    .map((o, i) => {
      const text = o.lowercase ? o.text.toLowerCase() : o.text
      return `${i + 1}\n${srtTime(o.start)} --> ${srtTime(Math.min(o.end, total))}\n${text.trim()}\n`
    })
    .join('\n')
}

// ---- Find in the transcript ---------------------------------------------------------------
// Captions whose words contain `query` (case and punctuation ignored), in time order.
export function findCaptions<T extends Pick<TextOverlay, 'start' | 'text' | 'caption'>>(overlays: T[], query: string): T[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s']/gu, '').replace(/\s+/g, ' ').trim()
  const q = norm(query)
  if (!q) return []
  return overlays.filter((o) => o.caption && norm(o.text).includes(q)).sort((a, b) => a.start - b.start)
}

function round3(x: number) {
  return Math.round(x * 1000) / 1000
}
