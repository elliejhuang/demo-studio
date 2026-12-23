#!/usr/bin/env node
// Candidate cuts in a podcast's speech: fillers (um/uh/hmm), false starts / stutters, long pauses.
// Precision over recall: each filler is re-transcribed alone with whisper before it is `verified`.
//   node scripts/podcast/candidates.mjs <audio.wav> --out <file.json> [--model <ggml.bin>] [--no-verify]
// Output: { words:[{t,end,text}], candidates:[{id,kind,start,end,verified,snippetText,before,after,...}] }
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const MODEL_DEFAULT = path.resolve(HERE, '../../models/ggml-base.en.bin')
const WHISPER = ['/opt/homebrew/bin/whisper-cli'].find((f) => fs.existsSync(f)) ?? 'whisper-cli'
const r3 = (v) => Math.round(v * 1000) / 1000
const HOP = 0.01 // energy frame hop, seconds
// --lenient (opt-in): find more um/uh. Looser voiced threshold, words cover less of their own edges, and the
// snippet is also re-transcribed with an "Um, uh," prompt so whisper writes the disfluency it would otherwise drop.
const LENIENT = process.argv.includes('--lenient')

function run(cmd, args, { out = false } = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const o = [], e = []
    p.stdout.on('data', (c) => o.push(c))
    p.stderr.on('data', (c) => e.push(c))
    p.on('error', rej)
    p.on('close', (code) => {
      const err = Buffer.concat(e).toString()
      if (code !== 0 && !(out === 'any')) rej(new Error(`${cmd} exited ${code}: ${err.slice(-400)}`))
      else res({ stdout: Buffer.concat(o), stderr: err })
    })
  })
}

// ---- 1. words with DTW times: the same steps as editor/server/captions.ts + editor/src/captions.ts ----
function parseWhisperJson(json) {
  const pieces = []
  for (const seg of json?.transcription ?? []) Array.isArray(seg?.tokens) ? pieces.push(...seg.tokens) : pieces.push(seg)
  const words = []
  let cur = null
  const close = () => {
    if (cur && cur.text && !/^[[(].*[\])]$/.test(cur.text) && !/^[♪*]+$/.test(cur.text)) words.push(cur)
    cur = null
  }
  for (const p of pieces) {
    const raw = typeof p?.text === 'string' ? p.text : ''
    const from = Number(p?.offsets?.from), to = Number(p?.offsets?.to)
    if (!raw.trim() || /^\[_/.test(raw.trim()) || !Number.isFinite(from) || !Number.isFinite(to)) continue
    const end = r3(Math.max(to, from) / 1000)
    const prev = cur ?? words[words.length - 1] ?? null
    if (!/^\s/.test(raw) && prev) {
      if (!cur) words.pop()
      cur = prev
      cur.text += raw.trim()
      cur.end = Math.max(cur.end, end)
      continue
    }
    close()
    cur = { t: r3(from / 1000), end, text: raw.trim() }
    if (typeof p.t_dtw === 'number' && p.t_dtw >= 0) cur.at = r3(p.t_dtw / 100)
  }
  close()
  return words
}
function refineWords(words, quiet) {
  return words.map((w) => {
    const at = w.at ?? (w.t + w.end) / 2
    let t = Math.min(w.t, at), end = Math.max(w.end, at)
    for (const s of quiet) {
      if (t > s.start && t < s.end && at >= s.end) t = s.end
      if (end > s.start && end < s.end && at <= s.start) end = s.start
    }
    return { t: r3(t), end: r3(Math.max(end, t)), text: w.text }
  })
}
async function transcribeWords(wav, model, quiet) {
  const key = createHash('sha1').update(`${wav}|${fs.statSync(wav).size}|${fs.statSync(wav).mtimeMs}|${path.basename(model)}`).digest('hex')
  const cache = path.join(os.tmpdir(), `podcast-candidates-${key}.json`)
  let json
  try { json = JSON.parse(fs.readFileSync(cache, 'utf8')) } catch {
    const preset = path.basename(model).match(/^ggml-((?:tiny|base|small|medium)(?:\.en)?|large-v[123]|large-v3-turbo)\.bin$/)?.[1]
    const of = cache.replace(/\.json$/, '')
    await run(WHISPER, ['-m', model, '-f', wav, ...(preset ? ['-dtw', preset, '-nfa'] : []), '-ojf', '-of', of, '-np'])
    json = JSON.parse(fs.readFileSync(`${of}.json`, 'utf8'))
  }
  return refineWords(parseWhisperJson(json), quiet)
}

// ---- audio: voice band (300-3400 Hz) energy frames and quiet stretches ----
const VOICE = 'highpass=f=300,lowpass=f=3400'
async function energy(wav) {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', wav, '-ac', '1', '-ar', '16000', '-af', VOICE, '-f', 's16le', '-'])
  const s = new Int16Array(stdout.buffer, stdout.byteOffset, Math.floor(stdout.length / 2))
  const hop = 160, win = 320, n = Math.floor((s.length - win) / hop)
  const db = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    for (let j = i * hop; j < i * hop + win; j++) sum += (s[j] / 32768) ** 2
    db[i] = 10 * Math.log10(sum / win + 1e-10)
  }
  return { db, duration: s.length / 16000 }
}
// Same as GET /api/recordings/<name>/silences?band=voice: silencedetect at -35 dB, at least 0.25 s.
async function quietStretches(wav) {
  const { stderr } = await run('ffmpeg', ['-v', 'info', '-i', wav, '-af', `${VOICE},silencedetect=noise=-35dB:d=0.25`, '-f', 'null', '-'])
  const out = []
  let start = null
  for (const m of stderr.matchAll(/silence_(start|end): (-?[\d.]+)/g)) {
    if (m[1] === 'start') start = Math.max(0, +m[2])
    else if (start !== null) { out.push({ start, end: +m[2] }); start = null }
  }
  return out
}

// ---- 4. pauses: the editor's "Tight" rule, ported from editor/src/pauses.ts ----
const TIGHT = { shortest: 0.4, longest: 3, pad: 0.075 }
const TALK_WINDOW = 2, TALK_NEAR = 0.6, MEASURE_SLACK = 0.01
function talkPauses(quiet, from, to) {
  const soundIn = (a, b) => (b <= a ? 0 : b - a - quiet.reduce((q, s) => q + Math.max(0, Math.min(b, s.end) - Math.max(a, s.start)), 0))
  const sound = soundIn(from, to)
  if (sound < 1 || sound < (to - from) * 0.15) return []
  const out = []
  for (const s of quiet) {
    const len = s.end - s.start
    if (len < TIGHT.shortest - MEASURE_SLACK || len > TIGHT.longest + MEASURE_SLACK) continue
    if (s.start - from < TALK_NEAR || to - s.end < TALK_NEAR) continue
    if (soundIn(Math.max(from, s.start - TALK_WINDOW), s.start) < TALK_NEAR) continue
    if (soundIn(s.end, Math.min(to, s.end + TALK_WINDOW)) < TALK_NEAR) continue
    out.push({ start: s.start + TIGHT.pad, end: s.end - TIGHT.pad })
  }
  return out
}

// whisper's word edges often run on into the quiet beside them. Pull each edge in to where the voice
// band is above -35 dB, so a pause or a filler next to a word isn't hidden by the word's own span.
function tighten(words, db) {
  return words.map((w) => {
    let a = Math.round(w.t / HOP), b = Math.round(w.end / HOP)
    while (a < b - 3 && db[a] < -35) a++
    while (b > a + 3 && db[b] < -35) b--
    return { ...w, t: r3(a * HOP), end: r3(b * HOP) }
  })
}

// ---- helpers: boundaries sit in local quiet ----
// The lowest-energy frame within +-60 ms of t, never moving inside a neighbouring word (lo..hi).
function snap(db, t, lo, hi) {
  const a = Math.max(Math.round((t - 0.06) / HOP), Math.ceil(lo / HOP), 0)
  const b = Math.min(Math.round((t + 0.06) / HOP), Math.floor(hi / HOP), db.length - 1)
  if (b < a) return t
  let best = a
  for (let i = a; i <= b; i++) if (db[i] < db[best] - 1e-6 || (Math.abs(db[i] - db[best]) < 1e-6 && Math.abs(i * HOP - t) < Math.abs(best * HOP - t))) best = i
  return r3(best * HOP)
}
const norm = (w) => w.toLowerCase().replace(/[^a-z0-9']/g, '')
const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'hmm', 'hm', 'mm', 'mmm', 'mhm', 'er', 'erm', 'ah', 'eh', 'uhm', 'mmhmm', 'uhhuh', 'huh'])
const LENIENT_FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'hmm', 'mm', 'mmm', 'erm'])
function context(words, start, end) {
  const before = words.filter((w) => w.end <= start + 0.04).slice(-6).map((w) => w.text).join(' ')
  const after = words.filter((w) => w.t >= end - 0.04).slice(0, 6).map((w) => w.text).join(' ')
  return { before, after }
}

// ---- 2. fillers: voiced stretches no word covers ----
function voicedGaps(db, words, duration) {
  const sorted = [...db].sort((x, y) => x - y)
  const speech = sorted[Math.floor(sorted.length * 0.9)]
  const thr = speech - (LENIENT ? 26 : 20) // dB relative to the file's speech level
  const COVER = LENIENT ? 0.02 : 0.05
  const covered = new Uint8Array(db.length)
  for (const w of words) for (let i = Math.max(0, Math.floor((w.t - COVER) / HOP)); i <= Math.min(db.length - 1, Math.ceil((w.end + COVER) / HOP)); i++) covered[i] = 1
  const gaps = []
  let i = 0
  while (i < db.length) {
    if (db[i] < thr || covered[i]) { i++; continue }
    let j = i
    while (j < db.length && (!covered[j]) && (db[j] >= thr || (j + 3 < db.length && db.slice(j, j + 4).some((v) => v >= thr) && j - i > 0))) j++ // bridge dips under 40 ms
    const start = i * HOP, end = j * HOP
    if (end - start >= 0.12) {
      let sum = 0
      for (let k = i; k < j; k++) sum += db[k]
      gaps.push({ start, end, level: sum / (j - i) - thr })
    }
    i = Math.max(j, i + 1)
  }
  return { gaps, thr, speech }
}

// ---- 3. restarts: a word / 2-3 word phrase said, then said again within 1.2 s ----
const EMPHASIS = new Set(['very', 'really', 'no', 'yes', 'yeah', 'so', 'much', 'many', 'ha', 'haha', 'bye', 'never', 'well', 'there', 'that', 'had', 'more', 'okay', 'oh', 'right', 'good', 'big', 'long', 'little', 'again', 'wow', 'please', 'sorry'])
function restarts(words) {
  const out = []
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + 2 * n <= words.length; i++) {
      let same = true
      for (let k = 0; k < n && same; k++) same = norm(words[i + k].text) !== '' && norm(words[i + k].text) === norm(words[i + n + k].text)
      if (!same) continue
      const gap = words[i + n].t - words[i + n - 1].end
      if (gap > 1.2 || gap < -0.05) continue
      if (out.some((c) => c.i <= i && i < c.i + c.n)) continue // inside a longer phrase already taken
      const firstDur = words[i + n - 1].end - words[i].t, secondDur = words[i + 2 * n - 1].end - words[i + n].t
      const punct = /[,\-–—…]$/.test(words[i + n - 1].text) // whisper wrote a comma / dash after the first try
      const emphasis = n === 1 && EMPHASIS.has(norm(words[i].text))
      const truncated = gap < 0.3 && firstDur < secondDur * 0.8
      out.push({ i, n, gap, verified: norm(words[i].text) === 'blah' ? false : n >= 2 ? !emphasis || punct : punct || (!emphasis && truncated), evidence: punct ? 'punctuation' : n >= 2 ? 'phrase' : truncated ? 'truncated' : 'none' })
    }
  }
  return out
}

// ---- 5. verification: the span alone (+0.25 s each side) through whisper ----
const SNIP_PAD = 0.25
async function snippet(wav, tmp, id, a, b, model, prompt = 'Um, uh, hmm, I- I') {
  const f = path.join(tmp, `${id}.wav`)
  const t0 = Math.max(0, a - SNIP_PAD)
  await run('ffmpeg', ['-y', '-v', 'error', '-ss', String(t0), '-t', String(b - t0 + SNIP_PAD), '-i', wav, '-af', 'apad=whole_dur=1.2', '-ac', '1', '-ar', '16000', f])
  const { stdout } = await run(WHISPER, ['-m', model, '-f', f, '-nt', '-np', '-nth', '0.4', '--prompt', prompt, '-tp', '0'], { out: 'any' })
  return { text: stdout.toString().replace(/\s+/g, ' ').trim(), t0, t1: b + SNIP_PAD }
}
// A filler / partial word / repeat, and no word the main transcript has in that stretch.
function judge(text, words, t0, t1, start, end, lenient = false) {
  const clean = text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪/g, ' ')
  const toks = clean.split(/\s+/).filter((x) => norm(x) || /-$/.test(x))
  const near = new Set(words.filter((w) => w.end > t0 && w.t < t1 && !(w.t >= start + 0.04 && w.end <= end - 0.04)).map((w) => norm(w.text))) // neighbours clipped into the padding
  const inside = new Set(words.filter((w) => w.end > start + 0.04 && w.t < end - 0.04).map((w) => norm(w.text)))
  let good = 0, filler = 0
  for (const tk of toks) {
    const n = norm(tk)
    if (FILLERS.has(n)) { good++; filler++ } else if (inside.has(n)) return { ok: false, filler: 0 } // a real word lives here
    else if (near.has(n)) continue // a neighbour clipped into the padding (also "improv-" cut off by it)
    else if (/-$/.test(tk) && !lenient) good++ // a cut-off word of its own: "I-"
    else if (lenient) continue // lenient: words whisper heard in the padding that the main pass didn't are ignored; an explicit um/uh must still be there
    else return { ok: false, filler: 0 } // something else was said
  }
  return { ok: lenient ? filler > 0 && toks.some((tk) => LENIENT_FILLERS.has(norm(tk))) : good > 0, filler }
}
async function pool(items, size, fn) {
  let k = 0
  await Promise.all(Array.from({ length: size }, async () => { while (k < items.length) { const it = items[k++]; await fn(it) } }))
}

// ---- main ----
const args = process.argv.slice(2)
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const wav = args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--out' && args[i - 1] !== '--model')
const outFile = flag('--out')
if (!wav || !outFile) { console.error('usage: candidates.mjs <audio.wav> --out <file.json> [--model <ggml.bin>] [--no-verify] [--lenient]'); process.exit(2) }
const model = flag('--model') ?? MODEL_DEFAULT

const [{ db, duration }, quiet] = await Promise.all([energy(wav), quietStretches(wav)])
const words = tighten(await transcribeWords(wav, model, quiet), db)
const cands = []
const add = (c) => cands.push({ ...c, ...context(words, c.start, c.end) })
const gapAround = (t0, t1) => ({ lo: Math.max(0, ...words.filter((w) => w.end <= t0 + 0.04).map((w) => w.end)), hi: Math.min(duration, ...words.filter((w) => w.t >= t1 - 0.04).map((w) => w.t)) })

const { gaps, thr, speech } = voicedGaps(db, words, duration)
for (const g of gaps) {
  const { lo, hi } = gapAround(g.start, g.end)
  const start = snap(db, g.start, lo, hi), end = snap(db, g.end, lo, hi)
  if (LENIENT && end - start < 0.3 && words.some((w) => w.t >= end - 0.02 && w.t - end < 0.1)) continue // short and glued to the next word: that word's onset, not an um
  if (end - start >= 0.1) add({ kind: 'filler', start, end, verified: false, snippetText: '', level: r3(g.level) })
}
for (const r of restarts(words)) {
  const start = snap(db, words[r.i].t, 0, words[r.i].end), end = snap(db, words[r.i + r.n].t, words[r.i + r.n - 1].end, words[r.i + r.n].end)
  if (end > start) add({ kind: 'restart', start, end, verified: r.verified, snippetText: words.slice(r.i, r.i + r.n).map((w) => w.text).join(' '), evidence: r.evidence })
}
let dropped = 0
for (const p of talkPauses(quiet, 0, duration)) {
  if (words.some((w) => Math.min(w.end, p.end) - Math.max(w.t, p.start) > 0.04)) { dropped++; continue } // a word's timing runs into it
  add({ kind: 'pause', start: r3(p.start), end: r3(p.end), verified: true, snippetText: '' })
}

if (!args.includes('--no-verify')) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'podcast-snips-'))
  const fl = cands.filter((c) => c.kind === 'filler')
  let done = 0
  await pool(fl, 3, async (c, i) => {
    let s = await snippet(wav, tmp, `c${fl.indexOf(c)}`, c.start, c.end, model)
    let j = judge(s.text, words, s.t0, s.t1, c.start, c.end)
    if (LENIENT && !j.ok) { // second look: padding words the main pass lacks are ignored, but an explicit um/uh must be there
      let jl = judge(s.text, words, s.t0, s.t1, c.start, c.end, true)
      if (!jl.ok) { // and once more with an um-prompt, so whisper writes the disfluency it would otherwise drop
        const s2 = await snippet(wav, tmp, `c${fl.indexOf(c)}p`, c.start, c.end, model, 'Um, uh, um, uh, hmm.')
        const j2 = judge(s2.text, words, s2.t0, s2.t1, c.start, c.end, true)
        if (j2.ok) { s = s2; jl = j2 }
      }
      if (jl.ok) j = jl
    }
    c.snippetText = s.text
    c.verified = j.ok
    c.confidence = j.ok ? r3(Math.min(1, 0.5 + (j.filler ? 0.3 : 0) + Math.min(c.level, 20) / 100)) : 0
    if (++done % 25 === 0) console.error(`verified ${done}/${fl.length}`)
  })
  fs.rmSync(tmp, { recursive: true, force: true })
}
cands.sort((a, b) => a.start - b.start)
cands.forEach((c, i) => { c.id = `${c.kind[0]}${String(i + 1).padStart(4, '0')}`; c.start = r3(c.start); c.end = r3(c.end) })
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify({ words, candidates: cands }, null, 1))

console.log(`words ${words.length}, duration ${duration.toFixed(1)}s, speech p90 ${speech.toFixed(1)} dB, voiced threshold ${thr.toFixed(1)} dB, pauses dropped for word overlap ${dropped}`)
for (const kind of ['filler', 'restart', 'pause']) {
  const k = cands.filter((c) => c.kind === kind), v = k.filter((c) => c.verified)
  const sec = (a) => a.reduce((s, c) => s + c.end - c.start, 0).toFixed(1)
  console.log(`${kind.padEnd(8)} ${String(k.length).padStart(4)} candidates (${sec(k)} s), ${String(v.length).padStart(4)} verified (${sec(v)} s)`)
}
console.log(`total ${cands.length} candidates, ${cands.reduce((s, c) => s + c.end - c.start, 0).toFixed(1)} s; verified ${cands.filter((c) => c.verified).reduce((s, c) => s + c.end - c.start, 0).toFixed(1)} s -> ${outFile}`)
