// Auto captions (src/captions.ts): reading whisper's words, moving them through a clip's edit
// into project time, grouping them into lines, and the .srt.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  CAPTION_BASE,
  LINE_CHARS,
  LINE_WORDS,
  captionLook,
  captionStyleOf,
  captionsIn,
  findCaptions,
  groupLines,
  makeCaptions,
  parseWhisperJson,
  refineWords,
  srtTime,
  toSrt,
  wordsToProject,
  type ClipTiming,
  type Word,
} from '../src/captions.ts'
import { layout } from '../src/sequence.js'

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/whisper-words.json', import.meta.url), 'utf8'))

// ---- whisper JSON ----------------------------------------------------------------------
test('parses a real whisper-cli -ml 1 -sow -oj run into words', () => {
  const words = parseWhisperJson(fixture)
  // `say "Hello there. This is a quick demo of Figma auto layout. Watch how the button grows when I type more text."`
  assert.equal(words.length, 21)
  assert.deepEqual(words[0], { t: 0.05, end: 0.36, text: 'Hello' })
  assert.deepEqual(words[1], { t: 0.36, end: 0.9, text: 'there,' })
  assert.equal(words.map((w) => w.text).join(' '), 'Hello there, this is a quick demo of Figma Auto Layout, watch how the button grows when I type more text')
  assert.deepEqual(words[20], { t: 5.7, end: 6.12, text: 'text' })
  for (const w of words) assert.ok(w.end >= w.t)
})

test('whisper: empty segments and sound tags are dropped, lone punctuation joins the word before, offset moves times', () => {
  const ms = (from: number, to: number, text: string) => ({ offsets: { from, to }, text })
  const words = parseWhisperJson(
    { transcription: [ms(0, 40, ''), ms(40, 300, ' [BLANK_AUDIO]'), ms(300, 600, ' Okay'), ms(600, 620, '.'), ms(700, 900, ' (music)'), ms(900, 1200, ' Next'), ms(1200, 1300, ' ♪')] },
    2,
  )
  assert.deepEqual(words, [
    { t: 2.3, end: 2.62, text: 'Okay.' },
    { t: 2.9, end: 3.2, text: 'Next' },
  ])
  assert.deepEqual(parseWhisperJson(null), [])
  assert.deepEqual(parseWhisperJson({ transcription: 'nope' }), [])
})

const dtwFixture = JSON.parse(fs.readFileSync(new URL('./fixtures/whisper-dtw.json', import.meta.url), 'utf8'))

test('parses a real whisper-cli -ojf run with DTW: tokens join into words, each with its DTW moment', () => {
  const words = parseWhisperJson(dtwFixture)
  assert.equal(words.map((w) => w.text).join(' '), 'Welcome to the studio Today we caption a design demo in Figma')
  assert.deepEqual(words[0], { t: 0.01, end: 0.69, text: 'Welcome', at: 0.3 })
  assert.deepEqual(words.at(-1), { t: 4.49, end: 5, text: 'Figma', at: 4.74 }) // " Fig" + "ma"
})

test('word times are tidied with the pauses: within 0.3 s of the real speech', () => {
  // The real pause in the fixture's sound is 1.277 to 2.702 s. Raw whisper says "studio" is at 2.00 s
  // and "Today" starts at 2.00 s, 0.7 s early.
  const raw = parseWhisperJson(dtwFixture)
  assert.equal(raw.find((w) => w.text === 'Today')!.t, 2)
  const words = refineWords(raw, [{ start: 1.277, end: 2.702 }, { start: 5.037, end: 5.238 }])
  const studio = words.find((w) => w.text === 'studio')!
  const today = words.find((w) => w.text === 'Today')!
  assert.ok(Math.abs(studio.end - 1.277) < 0.3, `studio ends at ${studio.end}`)
  assert.ok(Math.abs(today.t - 2.702) < 0.3, `Today starts at ${today.t}`)
  const lines = groupLines(words)
  console.log(lines.map((l) => `  ${srtTime(l.start)} → ${srtTime(l.end)}  ${l.text}`).join('\n'))
  assert.equal(lines[0].text, 'Welcome to the studio')
  assert.ok(Math.abs(lines[0].start - 0) < 0.3 && Math.abs(lines[0].end - 1.277) < 0.3)
  assert.ok(Math.abs(lines[1].start - 2.702) < 0.3)
  assert.ok(Math.abs(lines.at(-1)!.end - 5.037) < 0.3)
  // Without any pauses to go on, words keep whisper's times (only start ≤ at ≤ end is made true).
  assert.deepEqual(refineWords([{ t: 1, end: 2, text: 'a', at: 2.5 }], []), [{ t: 1, end: 2.5, text: 'a', at: 2.5 }])
})

// ---- recording time to project time ------------------------------------------------------
const edit = (trim: [number, number], cuts: [number, number][] = [], speeds: [number, number, number][] = []): ClipTiming => ({
  trim: { start: trim[0], end: trim[1] },
  cuts: cuts.map(([start, end], i) => ({ id: `c${i}`, start, end })),
  speeds: speeds.map(([start, end, rate], i) => ({ id: `s${i}`, start, end, rate })),
})

test('maps words through trims, cuts, speed sections and the clip’s place in the sequence', () => {
  // Clip 0 plays recording 1..9 (8 s). Clip 1 plays 0..2, cuts 2..4, plays 4..6, then 6..10 at 2x:
  // 2 + 2 + 2 = 6 s, starting at project time 8.
  const clips = [
    { id: 'a', edit: edit([1, 9]) },
    { id: 'b', edit: edit([0, 10], [[2, 4]], [[6, 10, 2]]) },
  ]
  const lay = layout(clips as never)
  assert.equal(lay.total, 14)

  const a = wordsToProject(
    [
      { t: 0.5, end: 0.9, text: 'trimmed' },
      { t: 2, end: 2.5, text: 'kept' },
      { t: 8.8, end: 9.4, text: 'edge' }, // middle (9.1) is past the trim end
    ],
    clips,
    lay,
    0,
  )
  assert.deepEqual(a, [{ t: 1, end: 1.5, text: 'kept' }])

  const b = wordsToProject(
    [
      { t: 1, end: 1.5, text: 'before' },
      { t: 2.5, end: 3, text: 'cut' }, // inside the cut
      { t: 3.8, end: 4.4, text: 'straddles' }, // starts in the cut, middle kept: shortened to 4..4.4
      { t: 7, end: 8, text: 'fast' }, // at 2x: 6 + (1 / 2)
    ],
    clips,
    lay,
    1,
  )
  assert.deepEqual(b, [
    { t: 9, end: 9.5, text: 'before' },
    { t: 10, end: 10.4, text: 'straddles' },
    { t: 12.5, end: 13, text: 'fast' },
  ])
  assert.deepEqual(wordsToProject([{ t: 1, end: 2, text: 'x' }], clips, lay, 5), [])
})

// ---- grouping into lines ---------------------------------------------------------------------
const spaced = (texts: string[], step = 0.3, from = 0): Word[] => texts.map((text, i) => ({ t: from + i * step, end: from + i * step + step * 0.9, text }))

test('lines hold at most 7 words', () => {
  const lines = groupLines(spaced(['one', 'two', 'and', 'four', 'five', 'six', 'seven', 'eight', 'nine']))
  assert.deepEqual(
    lines.map((l) => l.text),
    ['one two and four five six seven', 'eight nine'],
  )
})

test('lines hold at most 32 characters', () => {
  const lines = groupLines(spaced(['extraordinarily', 'complicated', 'sentences', 'really', 'do', 'wrap']))
  for (const l of lines) assert.ok(l.text.length <= LINE_CHARS, l.text)
  assert.deepEqual(
    lines.map((l) => l.text),
    ['extraordinarily complicated', 'sentences really do wrap'],
  )
})

test('lines break at pauses over 0.4 s and at sentence ends', () => {
  const words: Word[] = [
    { t: 0, end: 0.3, text: 'Hi' },
    { t: 0.35, end: 0.6, text: 'there.' },
    { t: 0.65, end: 0.9, text: 'So' },
    { t: 0.95, end: 1.2, text: 'today' },
    { t: 1.7, end: 2.0, text: 'we' }, // 0.5 s pause before
    { t: 2.05, end: 2.3, text: 'build' },
  ]
  assert.deepEqual(
    groupLines(words).map((l) => l.text),
    ['Hi there.', 'So today', 'we build'],
  )
})

test('each line shows 0.8 s to 4 s, without running into the next or past the clip', () => {
  // A lone short word with room after it is held to 0.8 s.
  const [solo] = groupLines([{ t: 1, end: 1.2, text: 'Yes.' }])
  assert.deepEqual(solo, { start: 1, end: 1.8, text: 'Yes.' })
  // When the next line starts sooner, it ends there instead.
  const two = groupLines([
    { t: 0, end: 0.2, text: 'Yes.' },
    { t: 0.5, end: 0.9, text: 'No.' },
  ])
  assert.equal(two[0].end, 0.5)
  // A short gap (under 0.3 s) to the next line is closed, so captions don't flicker.
  const close = groupLines([
    { t: 0, end: 1.0, text: 'Really.' },
    { t: 1.2, end: 2.0, text: 'Truly.' },
  ])
  assert.equal(close[0].end, 1.2)
  // A word whisper stretched over 6 s is cut to 4 s.
  assert.equal(groupLines([{ t: 2, end: 8, text: 'hmmmm' }])[0].end, 6)
  // Never past `until` (the clip's end in project time).
  assert.equal(groupLines([{ t: 1, end: 1.2, text: 'End.' }], 1.5)[0].end, 1.5)
  // A long run of words with no pause becomes several lines, none over 4 s.
  for (const l of groupLines(spaced(Array(40).fill('la'), 0.7))) {
    assert.ok(l.end - l.start <= 4 + 1e-9)
    assert.ok(l.end - l.start >= 0.8 - 1e-9)
  }
})

test('the real transcript groups into readable lines', () => {
  const words = parseWhisperJson(fixture)
  const clips = [{ id: 'c1', edit: edit([0, 6.35]) }]
  const lines = groupLines(wordsToProject(words, clips, layout(clips as never), 0), 6.35)
  console.log(lines.map((l) => `  ${srtTime(l.start)} → ${srtTime(l.end)}  ${l.text}`).join('\n'))
  for (const l of lines) {
    assert.ok(l.text.length <= LINE_CHARS && l.text.split(' ').length <= LINE_WORDS, l.text)
    assert.ok(l.end > l.start)
  }
  for (let i = 1; i < lines.length; i++) assert.ok(lines[i].start >= lines[i - 1].end - 1e-9, 'no overlaps')
  assert.equal(lines.map((l) => l.text).join(' '), words.map((w) => w.text).join(' '))
})

// ---- caption overlays and looks --------------------------------------------------------------
test('captions are text overlays with caption: true, bottom centre, in the chosen look', () => {
  let n = 0
  const caps = makeCaptions([{ start: 1, end: 2, text: 'Hello there,' }], { style: 'boxed', lowercase: true, id: () => `k${n++}` })
  assert.deepEqual(caps[0], { id: 'k0', start: 1, end: 2, text: 'Hello there,', ...CAPTION_BASE, size: 3, weight: 'bold', preset: 'dark', lowercase: true })
  assert.equal(captionStyleOf(caps[0]), 'boxed')
  assert.equal(captionStyleOf({ ...caps[0], ...captionLook('bold') }), 'bold')
  assert.equal(captionStyleOf({ ...caps[0], ...captionLook('clean') }), 'clean')
  assert.equal(captionStyleOf(makeCaptions([{ start: 0, end: 1, text: 'x' }])[0]), 'clean')
  assert.equal(makeCaptions([{ start: 0, end: 1, text: 'x' }], { font: 'Avenir Next' })[0].font, 'Avenir Next')
  assert.ok(!('font' in makeCaptions([{ start: 0, end: 1, text: 'x' }])[0]))
})

test('captionsIn finds a clip’s captions by where their middle falls', () => {
  const o = (id: string, start: number, end: number, caption = true) => ({ id, start, end, text: id, x: 0.5, y: 0.5, size: 3, weight: 'bold' as const, preset: 'plain' as const, align: 'center' as const, fadeIn: 0, fadeOut: 0, ...(caption ? { caption: true as const } : {}) })
  const list = [o('a', 0, 1), o('b', 4.5, 5.6), o('c', 5.5, 7), o('t', 5, 6, false)]
  assert.deepEqual(
    captionsIn(list, { start: 5, end: 10 }).map((x) => x.id),
    ['b', 'c'],
  )
})

// ---- .srt ------------------------------------------------------------------------------------
test('srt timestamps', () => {
  assert.equal(srtTime(62.345), '00:01:02,345')
  assert.equal(srtTime(0), '00:00:00,000')
  assert.equal(srtTime(3725.0004), '01:02:05,000')
  assert.equal(srtTime(59.9996), '00:01:00,000')
  assert.equal(srtTime(-1), '00:00:00,000')
})

test('srt file: captions only, in time order, lowercase when shown lowercase, cut off at the video’s end', () => {
  const srt = toSrt(
    [
      { start: 3, end: 4.5, text: 'Second line', caption: true },
      { start: 0.5, end: 1.25, text: 'First', caption: true, lowercase: true },
      { start: 1, end: 2, text: 'A title, not a caption' },
      { start: 9, end: 12, text: 'Runs past the end', caption: true },
      { start: 20, end: 21, text: 'After the end', caption: true },
    ],
    10,
  )
  assert.equal(srt, '1\n00:00:00,500 --> 00:00:01,250\nfirst\n\n2\n00:00:03,000 --> 00:00:04,500\nSecond line\n\n3\n00:00:09,000 --> 00:00:10,000\nRuns past the end\n')
  assert.equal(toSrt([]), '')
})

test('find in the transcript ignores case and punctuation', () => {
  const caps = [
    { start: 5, text: 'and then Figma,', caption: true as const },
    { start: 1, text: 'open figma', caption: true as const },
    { start: 2, text: 'figma title' },
  ]
  assert.deepEqual(
    findCaptions(caps, 'FIGMA').map((c) => c.start),
    [1, 5],
  )
  assert.deepEqual(findCaptions(caps, '  '), [])
})
