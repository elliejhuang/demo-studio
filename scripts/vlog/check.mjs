#!/usr/bin/env node
// Automatic checker for a vlog edit ("week in my life" style). Implements the 19 tests in
// docs/vlog/style-tests.md against a project file, a build report and the source word list. All numbers
// there are provisional; the thresholds below are copied from it and kept in one place (T).
//
//   node scripts/vlog/check.mjs --project "<name>" --report <build-report.json> --words <candidates.json> \
//     [--export <mp4>] [--plan <plan.json>] [--media <recording name>] [--recordings <dir>] [--model <ggml.bin>] \
//     [--aspect 1.7778] --out <check.json>
//
// --project is a name in projects/ (or a path to a .json). --words is scripts/podcast/candidates.mjs output for
// the SOURCE recording. --plan is optional: { beats: [{from,to}] } (recording time, deliberate pauses test 6 ignores).
// Each test gives { id, name, pass: true | false | null, detail }; null = not measurable (reason in detail).
// Times: clips, cuts, words, zooms are recording time; overlays, markers, music, report `at` are project time.
// Project time = clips laid end to end (a transition never changes the length). Speed sections are not applied.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(HERE, '../..')
const argv = process.argv.slice(2)
const opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
const need = (k) => { const v = opt(k); if (!v) { console.error(`missing ${k}\nusage: node scripts/vlog/check.mjs --project NAME --report R --words W [--export MP4] [--plan P] --out OUT`); process.exit(2) } return v }
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const projArg = need('--project')
const projFile = fs.existsSync(projArg) ? projArg : path.join(ROOT, 'projects', projArg.endsWith('.json') ? projArg : `${projArg}.json`)
const project = readJson(projFile)
const report = readJson(need('--report'))
const wordsJson = readJson(need('--words'))
const plan = opt('--plan') ? readJson(opt('--plan')) : {}
const outFile = need('--out')
const exportFile = opt('--export')
const recordingsDir = path.resolve(opt('--recordings') ?? path.join(ROOT, 'recordings'))
const MODEL = path.resolve(opt('--model') ?? path.join(ROOT, 'models/ggml-base.en.bin'))
const ASPECT = parseFloat(opt('--aspect') ?? '') || 16 / 9 // frame width / height; the spec has no aspect field to read

// Thresholds from docs/vlog/style-tests.md
const T = {
  hook: [3, 8], titleBy: 15, title: [2, 4], premiseWithin: 30, label: [1, 3], ending: [10, 20],
  silence: 0.5, silenceDb: -35, medianShot: [2, 5], longestShot: 12, changeEvery: 6,
  lufs: [-15, -13], truePeak: -1, musicUnder: [15, 20], musicCover: 0.6,
  punch: [1.05, 1.15], punchEvery: 20, hardCuts: 0.95, transMax: 0.5,
  textHeight: [4, 6], safe: 0.05, textMin: 1.5, labelWords: 5, satOff: 0.10,
}

const tokens = (Array.isArray(wordsJson) ? wordsJson : wordsJson.words).map((w) => ({ ...w, text: String(w.text ?? w.w ?? '') })).sort((a, b) => a.t - b.t)
const words = tokens.filter((w) => /[a-z0-9]/i.test(w.text))
const r1 = (x) => Math.round(x * 10) / 10
const r2 = (x) => Math.round(x * 100) / 100
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')
const SENT = /[.?!]["')\]]?$/

function run(cmd, args) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const o = [], e = []
    p.stdout.on('data', (c) => o.push(c))
    p.stderr.on('data', (c) => e.push(c))
    p.on('error', rej)
    p.on('close', (code) => res({ code, stdout: Buffer.concat(o), stderr: Buffer.concat(e).toString() }))
  })
}

// ---- Project geometry: clips, kept stretches, recording <-> project time -------------------------
const clips = project.clips ?? []
const mergeCuts = (cuts) => {
  const s = cuts.map((c) => [c.start, c.end]).sort((a, b) => a[0] - b[0])
  const out = []
  for (const c of s) (out.length && c[0] <= out[out.length - 1][1]) ? (out[out.length - 1][1] = Math.max(out[out.length - 1][1], c[1])) : out.push([...c])
  return out
}
let cursor = 0
const segs = clips.map((c) => {
  const { start, end } = c.edit?.trim ?? { start: 0, end: 0 }
  const kept = []
  let a = start
  for (const [cs, ce] of mergeCuts(c.edit?.cuts ?? [])) {
    if (ce <= a || cs >= end) continue
    if (cs > a) kept.push({ a, b: cs })
    a = Math.max(a, ce)
  }
  if (a < end) kept.push({ a, b: end })
  let p = cursor
  for (const k of kept) { k.p = p; p += k.b - k.a }
  const seg = { id: c.id, media: c.media, start, end, kept, p0: cursor, len: p - cursor, clip: c }
  cursor = p
  return seg
})
const total = cursor
const toProject = (seg, r) => { const k = seg.kept.find((q) => r >= q.a - 1e-6 && r <= q.b + 1e-6); return k ? k.p + (r - k.a) : null }

// The source recording the word list belongs to: --media, else the media with the most kept footage.
const mediaLen = {}
for (const s of segs) mediaLen[s.media] = (mediaLen[s.media] ?? 0) + s.len
const sourceMedia = opt('--media') ?? Object.keys(mediaLen).sort((a, b) => mediaLen[b] - mediaLen[a])[0]
const speechSegs = segs.filter((s) => s.media === sourceMedia)
const toProjectAny = (r) => { for (const s of speechSegs) { const t = toProject(s, r); if (t !== null) return t } return null }
const mid = (w) => (w.t + w.end) / 2
// Spoken words in kept footage, in playing order, with project times (pt, pe).
const spoken = []
for (const seg of speechSegs) for (const w of words) if (w.end > seg.start && w.t < seg.end) {
  const m = mid(w)
  const k = seg.kept.find((q) => m >= q.a && m <= q.b)
  if (k) spoken.push({ ...w, seg: seg.id, pt: k.p + (Math.max(w.t, k.a) - k.a), pe: k.p + (Math.min(w.end, k.b) - k.a) })
}
spoken.sort((a, b) => a.pt - b.pt)
// Talk stretches in project time: spoken words joined across gaps under 1 s.
const talk = []
for (const w of spoken) { const l = talk[talk.length - 1]; if (l && w.pt - l[1] < 1) l[1] = Math.max(l[1], w.pe); else talk.push([w.pt, w.pe]) }
const inTalk = (a, b) => talk.some(([x, y]) => b > x && a < y)
const talkSeconds = (a, b) => talk.reduce((s, [x, y]) => s + Math.max(0, Math.min(y, b) - Math.max(x, a)), 0)

const overlays = (project.edit?.overlays ?? []).slice().sort((a, b) => a.start - b.start)
const labels = overlays.filter((o) => !o.caption)
const text = (o) => String(o.text ?? o.words ?? o.label ?? '')
const projZoom = project.zoom ?? {}
// Zooms in project time: start of the zoom-in, end of the zoom-out.
const zooms = []
for (const s of segs) for (const z of s.clip.edit?.zooms ?? []) {
  const tin = toProject(s, z.t)
  if (tin === null) continue
  const level = z.level ?? projZoom.level ?? null
  zooms.push({ id: z.id, clip: s.id, level, a: tin - (z.easeIn ?? 0), full: tin, b: tin + (z.hold ?? 0) + (z.easeOut ?? 0), rec: z.t })
}
const dedupe = (xs, tol = 0.05) => { const s = xs.filter((x) => x > 0.01 && x < total - 0.01).sort((a, b) => a - b); const o = []; for (const x of s) if (!o.length || x - o[o.length - 1] > tol) o.push(x); return o }
// Hard changes of picture: clip starts, joins left by a cut, the report's shot changes.
const cutJoins = [...segs.slice(1).filter((s) => s.len > 0).map((s) => s.p0), ...segs.flatMap((s) => s.kept.slice(1).map((k) => k.p))]
const shotChanges = (report.shots ?? []).slice(1).map((s) => s.at).filter(Number.isFinite)
const framing = dedupe([...cutJoins, ...shotChanges, ...zooms.flatMap((z) => [z.a, z.b])])
const visible = dedupe([...framing, ...overlays.flatMap((o) => [o.start, o.end])])
const gaps = (pts) => { const e = [0, ...pts, total]; const o = []; for (let i = 0; i + 1 < e.length; i++) o.push({ a: e[i], b: e[i + 1], len: e[i + 1] - e[i] }); return o }

// ---- Audio helpers (export) ----------------------------------------------------------------------
const VOICE = 'highpass=f=300,lowpass=f=3400'
async function decode(file, { band = true, seconds } = {}) {
  const r = await run('ffmpeg', ['-v', 'error', '-i', file, ...(seconds ? ['-t', String(seconds)] : []), '-vn', '-ac', '1', '-ar', '16000', ...(band ? ['-af', VOICE] : []), '-f', 's16le', '-'])
  return new Int16Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 2))
}
const rmsDb = (s, a, b) => {
  const i0 = Math.max(0, Math.floor(a * 16000)), i1 = Math.min(s.length, Math.floor(b * 16000))
  if (i1 <= i0) return -120
  let sum = 0
  for (let i = i0; i < i1; i++) sum += (s[i] / 32768) ** 2
  return 10 * Math.log10(sum / (i1 - i0) + 1e-12)
}
async function duration(file) {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
  return parseFloat(r.stdout.toString())
}
const WHISPER = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].find((f) => fs.existsSync(f)) ?? 'whisper-cli'
async function transcribeExport(file) {
  const st = fs.statSync(file)
  const key = createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}|vlog-check-v1`).digest('hex')
  const cache = path.join(os.tmpdir(), `vlog-check-${key}.json`)
  if (fs.existsSync(cache)) return readJson(cache)
  const wav = path.join(os.tmpdir(), `vlog-check-${key}.wav`)
  await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', wav])
  const of = path.join(os.tmpdir(), `vlog-check-${key}-w`)
  const r = await run(WHISPER, ['-m', MODEL, '-f', wav, '-ojf', '-of', of, '-np'])
  if (r.code !== 0) throw new Error(`whisper-cli failed: ${r.stderr.slice(-300)}`)
  const json = readJson(`${of}.json`)
  const out = []
  for (const seg of json.transcription ?? []) {
    const t = String(seg.text ?? '').replace(/\[[^\]]*\]|\([^)]*\)|[♪*]+/g, ' ')
    for (const w of t.split(/\s+/)) if (norm(w)) out.push(w)
  }
  fs.writeFileSync(cache, JSON.stringify(out))
  return out
}
async function whisperWindow(file, at, len, tag) {
  const wav = path.join(os.tmpdir(), `vlog-check-${tag}-${process.pid}.wav`)
  await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, at)), '-t', String(len), '-i', file, '-vn', '-ac', '1', '-ar', '16000', wav])
  const out = await run(WHISPER, ['-m', MODEL, '-f', wav, '-nt', '-np'])
  return String(out.stdout)
}
const lev1 = (a, b) => {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1 || a.length < 5 || b.length < 5) return false
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  if (a.length === b.length) return a.slice(i + 1) === b.slice(i + 1)
  const [s, l] = a.length < b.length ? [a, b] : [b, a]
  return s.slice(i) === l.slice(i + 1)
}
function align(E, A) {
  const n = E.length, m = A.length, W = m + 1
  const t = new Uint16Array((n + 1) * W)
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    t[i * W + j] = lev1(E[i - 1], A[j - 1]) ? t[(i - 1) * W + j - 1] + 1 : Math.max(t[(i - 1) * W + j], t[i * W + j - 1])
  }
  const matched = new Uint8Array(n)
  let i = n, j = m
  while (i > 0 && j > 0) {
    if (lev1(E[i - 1], A[j - 1]) && t[i * W + j] === t[(i - 1) * W + j - 1] + 1) { matched[i - 1] = 1; i--; j-- }
    else if (t[(i - 1) * W + j] >= t[i * W + j - 1]) i--
    else j--
  }
  return { matched, lcs: t[n * W + m] }
}

// ---- Tests -----------------------------------------------------------------------------------------
const results = []
const add = (id, name, pass, detail) => results.push({ id, name, pass, detail })
const NEEDX = 'needs --export'
let expDur = null
let pcm = null
if (exportFile) { expDur = await duration(exportFile); pcm = await decode(exportFile) }
const sourceFile = path.join(recordingsDir, sourceMedia ?? '', 'recording.mp4')

// 1 cold open
{
  const first = segs[0]
  if (!first) add(1, 'Cold open', null, 'project has no clips')
  else {
    // Hook = leading clips of one recording that start later than that recording's earliest clip (the body).
    const bodyStart = Math.min(...segs.filter((s) => s.media === first.media).map((s) => s.start))
    let jump = 0
    while (jump < segs.length && segs[jump].media === first.media && segs[jump].start > bodyStart + 1e-6) jump++
    const hookEnd = jump > 0 && jump < segs.length ? segs[jump].p0 : null
    const early = overlays.filter((o) => hookEnd !== null && o.start < hookEnd - 0.05)
    const ok = hookEnd !== null && hookEnd >= T.hook[0] && hookEnd <= T.hook[1] && !early.length
    add(1, 'Cold open', ok, hookEnd === null
      ? `the project does not open with footage taken from later in the recording (first clip "${first.id}" starts at ${r1(first.start)}s, the recording's earliest clip starts at ${r1(bodyStart)}s)`
      : `hook = clips before "${segs[jump].id}" = ${r1(hookEnd)}s (want ${T.hook[0]}-${T.hook[1]}s, from later footage)${early.length ? `; text before it ends: "${text(early[0]).slice(0, 30)}" at ${r1(early[0].start)}s` : ''}`)
  }
}

// 2 title
{
  const isTitle = (o) => !o.caption && o.template !== 'lower-third' && (/title/i.test(`${o.template ?? ''} ${o.id ?? ''}`) || (o.size ?? 0) >= 5 || (o.template === undefined && o.start < T.titleBy))
  const cand = labels.filter(isTitle)
  const t = cand[0]
  if (!t) add(2, 'Title', false, `no title overlay found (${labels.length} non-caption overlay(s), none a big title)`)
  else {
    const d = t.end - t.start
    add(2, 'Title', t.start <= T.titleBy && d >= T.title[0] - 1e-6 && d <= T.title[1] + 1e-6, `"${text(t).slice(0, 30)}" at ${r1(t.start)}s for ${r1(d)}s (want start <= ${T.titleBy}s, ${T.title[0]}-${T.title[1]}s long)`)
  }
}

// 3 premise
{
  const re = /\bweek\b|day in (the|my) life|\bvlog\b/i
  const ov = overlays.find((o) => o.start < T.premiseWithin && re.test(text(o)))
  const heard = spoken.filter((w) => w.pt < T.premiseWithin).map((w) => w.text).join(' ')
  const sp = heard.match(re)
  let ex = null
  if (exportFile) ex = (await whisperWindow(exportFile, 0, T.premiseWithin, 'premise')).match(re)
  if (ov) add(3, 'Premise', true, `shown on screen: "${text(ov).replace(/\n/g, ' ').slice(0, 40)}" at ${r1(ov.start)}s`)
  else if (ex) add(3, 'Premise', true, `heard in the export's first ${T.premiseWithin}s: "${ex[0]}"`)
  else if (sp) add(3, 'Premise', true, `said in the first ${T.premiseWithin}s (source words placed in project time): "${sp[0]}"`)
  else if (exportFile) add(3, 'Premise', false, `no "week" / "day in my life" / "vlog" in the export's first ${T.premiseWithin}s or in overlays`)
  else add(3, 'Premise', null, `not in overlays or in the ${spoken.filter((w) => w.pt < T.premiseWithin).length} source words placed in the first ${T.premiseWithin}s; ${NEEDX} to listen to the real first ${T.premiseWithin}s`)
}

// 4 day labels
{
  const DAY = /^\s*(day\s*\d+|(mon|tues?|wednes|thurs?|fri|satur|sun)day|(mon|tue|wed|thu|fri|sat|sun)\b)/i
  const ls = labels.filter((o) => DAY.test(text(o)))
  if (!ls.length) add(4, 'Day labels', false, `no overlay starts with a day name or "Day N" (${labels.length} non-caption overlay(s), ${(project.markers ?? []).length} marker(s))`)
  else {
    const badLen = ls.filter((o) => o.end - o.start < T.label[0] - 1e-6 || o.end - o.start > T.label[1] + 1e-6)
    const style = (o) => JSON.stringify([o.size, o.x, o.y, o.align ?? 'center', o.weight ?? 'bold', o.preset ?? 'plain', o.font ?? null, o.color ?? null, text(o) === text(o).toUpperCase() ? 'upper' : text(o) === text(o).toLowerCase() ? 'lower' : 'mixed'])
    const styles = new Set(ls.map(style))
    add(4, 'Day labels', !badLen.length && styles.size === 1, `${ls.length} label(s): ${ls.slice(0, 7).map((o) => `"${text(o).slice(0, 12)}" ${r1(o.end - o.start)}s`).join(', ')}; ${badLen.length} outside ${T.label[0]}-${T.label[1]}s; ${styles.size} distinct style(s) (size, position, align, weight, case)`)
  }
}

// 5 ending
{
  const winA = Math.max(0, total - T.ending[1])
  const tail = spoken.filter((w) => w.pt >= winA).map((w) => w.text).join(' ')
  const signRe = /\bbye\b|see you|next (week|time|video)|thanks? (so much )?for watching|until next|take care/i
  const ovSign = overlays.find((o) => o.end > winA && signRe.test(text(o)))
  const sign = tail.match(signRe) || (ovSign && [text(ovSign).slice(0, 20)])
  // End-screen areas: middle two thirds of the lower half, and the four corners (15% boxes).
  const hits = []
  for (const o of overlays.filter((o) => o.end > winA)) {
    const b = bbox(o)
    const inZone = (zx0, zy0, zx1, zy1) => b.x0 < zx1 && b.x1 > zx0 && b.y0 < zy1 && b.y1 > zy0
    const zones = [[1 / 6, 0.5, 5 / 6, 1], [0, 0, 0.15, 0.15], [0.85, 0, 1, 0.15], [0, 0.85, 0.15, 1], [0.85, 0.85, 1, 1]]
    if (zones.some((z) => inZone(...z))) hits.push(`"${text(o).replace(/\n/g, ' ').slice(0, 22)}" at ${r1(o.start)}-${r1(o.end)}s (x ${r2(b.x0)}-${r2(b.x1)}, y ${r2(b.y0)}-${r2(b.y1)})`)
  }
  add(5, 'Ending', !!sign && !hits.length, `last ${T.ending[1]}s (${mmss(winA)}-${mmss(total)}): sign-off ${sign ? `found "${String(sign[0]).trim()}"` : 'not found in speech or text'}; ${hits.length} text(s) in end-screen areas${hits.length ? ': ' + hits.slice(0, 3).join('; ') : ''}`)
}

// Estimated text box in frame fractions (the spec gives size as % of area width; area = frame is assumed).
function bbox(o) {
  const lines = text(o).split('\n')
  const size = (o.size ?? 3) / 100
  const w = Math.max(...lines.map((l) => l.length)) * size * 0.55
  const h = lines.length * size * 1.25 * ASPECT
  const x0 = (o.align ?? 'center') === 'left' ? o.x : (o.align ?? 'center') === 'right' ? o.x - w : o.x - w / 2
  return { x0, x1: x0 + w, y0: o.y - h / 2, y1: o.y + h / 2, w, h }
}

// 6 silence inside talking
if (!exportFile) add(6, 'Silence', null, NEEDX); else {
  const beats = (plan.beats ?? []).map((b) => [toProjectAny(b.from) ?? -1, toProjectAny(b.to) ?? -1])
  const hop = 0.01, win = 0.02
  const end = Math.min(total, expDur) - win
  let r0 = null
  const long = []
  const flush = (e) => {
    if (r0 !== null && e - r0 > T.silence) {
      // inside talking: a spoken word ends at or before the run's start and the next one starts at or after its end, with under 4 s between
      const prev = [...spoken].reverse().find((w) => w.pe <= r0 + 0.3)
      const next = spoken.find((w) => w.pt >= e - 0.3)
      if (prev && next && next.pt - prev.pe < 4 && !beats.some(([a, b]) => r0 < b && e > a)) long.push([r0, e])
    }
    r0 = null
  }
  for (let t = 0; t < end; t += hop) { if (rmsDb(pcm, t, t + win) < T.silenceDb) { if (r0 === null) r0 = t } else flush(t) }
  flush(end)
  const longest = long.reduce((m, [a, b]) => Math.max(m, b - a), 0)
  add(6, 'Silence', !long.length, long.length ? `${long.length} silence(s) over ${T.silence}s inside talk (longest ${r2(longest)}s): ${long.slice(0, 5).map(([a, b]) => `${mmss(a)} (${r1(b - a)}s)`).join(', ')}` : `no quiet stretch over ${T.silence}s between spoken words (voice band, ${T.silenceDb} dB)`)
}

// 7 median shot length
{
  const lens = gaps(framing).map((g) => g.len).sort((a, b) => a - b)
  const med = lens.length % 2 ? lens[(lens.length - 1) / 2] : (lens[lens.length / 2 - 1] + lens[lens.length / 2]) / 2
  add(7, 'Median shot length', med >= T.medianShot[0] && med <= T.medianShot[1], `median ${r2(med)}s over ${lens.length} shots (cuts, clip joins, report shot changes, zoom starts and ends); want ${T.medianShot[0]}-${T.medianShot[1]}s`)
}

// 8 longest shot while talking
{
  const bad = gaps(visible).filter((g) => g.len > T.longestShot && talkSeconds(g.a, g.b) > 0)
  const longest = gaps(visible).filter((g) => talkSeconds(g.a, g.b) > 0).reduce((m, g) => Math.max(m, g.len), 0)
  add(8, 'Longest shot', !bad.length, bad.length ? `${bad.length} stretch(es) over ${T.longestShot}s with talk and no cut, zoom or text change: ${bad.slice(0, 5).map((g) => `${mmss(g.a)} (${r1(g.len)}s)`).join(', ')}` : `longest talking stretch without a change is ${r1(longest)}s`)
}

// 9 visual change every 6 s
{
  const bad = gaps(visible).filter((g) => g.len > T.changeEvery)
  const longest = gaps(visible).reduce((m, g) => Math.max(m, g.len), 0)
  add(9, 'Visual change', !bad.length, bad.length ? `${bad.length} stretch(es) over ${T.changeEvery}s with nothing changing (longest ${r1(longest)}s): ${bad.slice(0, 5).map((g) => `${mmss(g.a)} (${r1(g.len)}s)`).join(', ')}` : `a cut, zoom or text change at least every ${T.changeEvery}s (longest ${r1(longest)}s)`)
}

// 10 clean cuts
{
  const bounds = speechSegs.flatMap((s) => [{ t: s.start, what: `${s.id} in` }, { t: s.end, what: `${s.id} out` }, ...(s.clip.edit?.cuts ?? []).flatMap((c) => [{ t: c.start, what: 'cut start' }, { t: c.end, what: 'cut end' }])])
  const inside = (t) => words.find((w) => t > w.t + 0.03 && t < w.end - 0.03)
  // Same rule as podcast test 6: each boundary sits in 80 ms of quiet, measured on the source.
  // Quiet is -35 dB on the export, which is turned up to -14 LUFS, so on the source it is lower by
  // that gain. With the sound measured it decides: whisper's word times smear across pauses.
  let srcPcm = null, floor = -35
  if (fs.existsSync(sourceFile)) {
    const lr = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', sourceFile, '-vn', '-af', 'ebur128', '-f', 'null', '-'])
    const srcI = parseFloat(lr.stderr.slice(lr.stderr.lastIndexOf('Summary:')).match(/I:\s+(-?[\d.]+) LUFS/)?.[1])
    if (Number.isFinite(srcI)) { floor = -35 - (-14 - srcI); srcPcm = await decode(sourceFile) }
  }
  const level = (t) => rmsDb(srcPcm, t - 0.04, t + 0.04)
  // A room is never silent: a boundary also counts as quiet when it is within 6 dB of the room sound
  // around it (the 10th percentile of 20 ms levels over 4 s), i.e. between words, not in one.
  const room = (t) => { const v = []; for (let x = t - 2; x < t + 2; x += 0.02) v.push(rmsDb(srcPcm, x, x + 0.02)); v.sort((a, b) => a - b); return v[Math.floor(v.length * 0.1)] }
  const quietAt = (t) => Math.max(floor, room(t) + 6)
  // Away from speech (silent b-roll, room sound) a loud boundary is not a cut word, so only boundaries
  // within 0.5 s of a word are judged by the sound.
  const nearWord = (t) => words.some((w) => w.end > t - 0.5 && w.t < t + 0.5)
  const bad = bounds.filter((b) => (srcPcm ? nearWord(b.t) && level(b.t) >= quietAt(b.t) : inside(b.t)))
  const why = (b) => (srcPcm ? `source at ${r1(level(b.t))} dB over 80 ms (quiet is < ${r1(quietAt(b.t))})${inside(b.t) ? `, near "${inside(b.t).text}"` : ''}` : `in "${inside(b.t).text}"`)
  add(10, 'Clean cuts', !bad.length, (bad.length ? `${bad.length} of ${bounds.length} cut points not in quiet: ${bad.slice(0, 6).map((b) => `${b.what} at ${r2(b.t)}s ${why(b)}`).join('; ')}` : `${bounds.length} cut points checked`) + (srcPcm ? `; quiet measured on the source (voice band, below the export-matched -35 dB (${r1(floor)} here) or within 6 dB of the room sound)` : '; source not found, word list only'))
}

// 11 nothing lost
if (!exportFile) add(11, 'Nothing lost', null, NEEDX); else {
  const E = spoken.map((w) => norm(w.text)).filter(Boolean)
  const eIdx = spoken.filter((w) => norm(w.text))
  const A = (await transcribeExport(exportFile)).map(norm).filter(Boolean)
  if (E.length * A.length > 9e7) add(11, 'Nothing lost', null, 'transcript too long to align')
  else {
    const { matched, lcs } = align(E, A)
    const runs = []
    for (let i = 0; i < E.length;) {
      if (matched[i]) { i++; continue }
      let j = i
      while (j < E.length && !matched[j]) j++
      if (j - i >= 3) runs.push({ from: i, len: j - i })
      i = j
    }
    // Second listen: a missing run counts as present when 9 s of the export around it, transcribed alone, holds two
    // thirds of its words, or when the same 9 s of the source and of the export are heard alike.
    const confirmed = []
    for (const r of runs) {
      const out = await whisperWindow(exportFile, eIdx[r.from].pt - 3, 9, 'run')
      const heard = new Set(out.split(/\s+/).map(norm).filter(Boolean))
      const ws = E.slice(r.from, r.from + r.len)
      if (ws.filter((w) => heard.has(w)).length >= Math.ceil((ws.length * 2) / 3)) { confirmed.push(r); continue }
      if (!fs.existsSync(sourceFile)) continue
      const srcWords = (await whisperWindow(sourceFile, eIdx[r.from].t - 3, 9, 'runsrc')).split(/\s+/).map(norm).filter(Boolean)
      const outWords = out.split(/\s+/).map(norm).filter(Boolean)
      if (srcWords.length >= 5 && align(srcWords, outWords).lcs >= srcWords.length - 1) confirmed.push(r)
    }
    const lost = runs.filter((r) => !confirmed.includes(r))
    const rate = E.length ? lcs / E.length : 1
    add(11, 'Nothing lost', !lost.length && rate >= 0.92, `${r1(rate * 100)}% of ${E.length} expected words matched (heard ${A.length}); ${confirmed.length} flagged run(s) confirmed present on a second listen` + (lost.length ? `; missing: ${lost.slice(0, 5).map((r) => `${mmss(eIdx[r.from].pt)} "${E.slice(r.from, r.from + Math.min(r.len, 6)).join(' ')}" (${r.len} words)`).join(', ')}` : ''))
  }
}

// 12 loudness and true peak
if (!exportFile) add(12, 'Loudness', null, NEEDX); else {
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', exportFile, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'])
  const sum = r.stderr.slice(r.stderr.lastIndexOf('Summary:'))
  const I = parseFloat(sum.match(/I:\s+(-?[\d.]+) LUFS/)?.[1])
  const tp = parseFloat(sum.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1])
  add(12, 'Loudness', Number.isFinite(I) && Number.isFinite(tp) && I >= T.lufs[0] && I <= T.lufs[1] && tp <= T.truePeak, `${I} LUFS (want -14 +/-1), true peak ${tp} dBTP (want <= ${T.truePeak})`)
}

// music tracks and where their files live
const tracks = (Array.isArray(project.edit?.music) ? project.edit.music : project.edit?.music ? [project.edit.music] : []).filter(Boolean)
const trackSpan = (m) => ({ a: m.start ?? 0, b: m.end ?? total })
const soundFile = (s) => {
  if (s.startsWith('library/')) return path.join(ROOT, 'audio', s.slice(8))
  const base = path.join(ROOT, 'editor/public/sounds', s.replace(/^builtin\//, ''))
  return [base, `${base}.mp3`, `${base}.wav`, `${base}.m4a`].find((f) => fs.existsSync(f)) ?? base
}

// 13 music under talk
{
  const hit = tracks.filter((m) => { const { a, b } = trackSpan(m); return talk.some(([x, y]) => y > a + (m.fadeIn ?? 0) && x < b - (m.fadeOut ?? 0)) })
  if (!tracks.length) add(13, 'Music under talk', true, 'no music tracks, so none under talk')
  else if (!hit.length) add(13, 'Music under talk', true, `${tracks.length} track(s), none under talk`)
  else {
    // Voice level: the export in stretches with no music when there are some; otherwise the source recording at the
    // spoken words (the spec method: track volume x file level vs the source voice).
    let voice = null, method = ''
    if (exportFile) {
      const free = talk.filter(([a, b]) => !tracks.some((m) => { const s = trackSpan(m); return b > s.a && a < s.b }))
      const vWin = free.length ? free : talk
      let sum = 0, len = 0
      for (const [a, b] of vWin) { sum += 10 ** (rmsDb(pcm, a, b) / 10) * (b - a); len += b - a }
      voice = 10 * Math.log10(sum / Math.max(len, 1e-9))
      method = `voice measured on the export (${free.length ? 'music-free' : 'all'} talk)`
    } else if (fs.existsSync(sourceFile)) {
      const src = await decode(sourceFile)
      let sum = 0, len = 0
      for (const w of spoken) { const l = w.end - w.t; if (l > 0.05) { sum += 10 ** (rmsDb(src, w.t, w.end) / 10) * l; len += l } }
      voice = 10 * Math.log10(sum / Math.max(len, 1e-9))
      method = `no export: voice measured on the source recording at the spoken words, music = file level x track volume (clip volume ${project.clips?.[0]?.edit?.videoSound?.volume ?? 1} assumed 1)`
    }
    if (voice === null) add(13, 'Music under talk', null, `no export and source recording not found at ${sourceFile}; track volumes: ${hit.map((m) => `${m.sound} x${m.volume ?? 1}`).join(', ')}`)
    else {
      let worst = Infinity, best = -Infinity
      const det = []
      for (const m of hit) {
        const f = soundFile(m.sound)
        if (!fs.existsSync(f)) { det.push(`${m.sound}: file not found`); worst = -Infinity; continue }
        const mus = rmsDb(await decode(f, { seconds: 120 }), 0, 120)
        const level = mus + 20 * Math.log10(Math.max(m.volume ?? 1, 1e-6))
        const d = voice - level
        worst = Math.min(worst, d); best = Math.max(best, d)
        det.push(`${m.sound} ${r1(d)} dB under voice`)
      }
      add(13, 'Music under talk', Number.isFinite(worst) && worst >= T.musicUnder[0] && best <= T.musicUnder[1], `${det.join('; ')} (want ${T.musicUnder[0]}-${T.musicUnder[1]} dB); ${method}; voice band RMS`)
    }
  }
}

// 14 music under non-talking footage (from the spec: track spans against the talk stretches)
{
  const spans = dedupeSpans(tracks.map((m) => { const s = trackSpan(m); return [s.a, s.b] }))
  const free = []
  let c = 0
  for (const [a, b] of talk) { if (a > c) free.push([c, a]); c = Math.max(c, b) }
  if (c < total) free.push([c, total])
  const freeLen = free.reduce((s, [a, b]) => s + b - a, 0)
  const covered = free.reduce((s, [a, b]) => s + spans.reduce((q, [x, y]) => q + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0), 0)
  const share = freeLen ? covered / freeLen : 1
  add(14, 'Music elsewhere', share >= T.musicCover, `music covers ${Math.round(share * 100)}% of ${r1(freeLen)}s of non-talking footage (talk = words joined across gaps under 1 s; track spans from the spec, fades not subtracted); want >= ${T.musicCover * 100}%`)
}
function dedupeSpans(sp) { const s = sp.sort((a, b) => a[0] - b[0]); const o = []; for (const x of s) (o.length && x[0] <= o[o.length - 1][1]) ? (o[o.length - 1][1] = Math.max(o[o.length - 1][1], x[1])) : o.push([...x]); return o }

// 15 punch-ins
{
  if (!zooms.length) add(15, 'Punch-ins', true, 'no zooms in the project, nothing to check')
  else {
    const probs = []
    const sentEnds = spoken.filter((w) => SENT.test(w.text.trim())).map((w) => w.pe)
    const onBoundary = (t) => [...cutJoins, ...sentEnds].some((x) => Math.abs(x - t) <= 0.3)
    for (const z of zooms) {
      if (!(z.level >= T.punch[0] - 1e-6 && z.level <= T.punch[1] + 1e-6)) probs.push(`${z.clip}/${z.id} level ${z.level ?? '?'}`)
      else if (!onBoundary(z.a)) probs.push(`${z.clip}/${z.id} at ${mmss(z.a)} is not on a cut or sentence end`)
    }
    const starts = zooms.map((z) => z.a).sort((a, b) => a - b)
    const dense = starts.filter((t, i) => i && t - starts[i - 1] < T.punchEvery).length
    if (dense) probs.push(`${dense} zoom(s) within ${T.punchEvery}s of the one before`)
    add(15, 'Punch-ins', !probs.length, probs.length ? `${probs.length} problem(s): ${probs.slice(0, 4).join('; ')}` : `${zooms.length} zoom(s), all ${T.punch[0]}-${T.punch[1]}x, on a cut or sentence end, none closer than ${T.punchEvery}s`)
  }
}

// 16 transitions
{
  const joins = clips.slice(1)
  const soft = joins.filter((c) => c.transition && c.transition.kind !== 'cut' && (c.transition.duration ?? 0) > 0)
  const long = soft.filter((c) => c.transition.duration > T.transMax + 1e-6)
  const hard = joins.length ? (joins.length - soft.length) / joins.length : 1
  add(16, 'Transitions', hard >= T.hardCuts && !long.length, `${joins.length - soft.length} of ${joins.length} joins are hard cuts (${Math.round(hard * 100)}%, want >= ${T.hardCuts * 100}%); ${soft.length} soft join(s)${soft.length ? ` (${soft.slice(0, 4).map((c) => `${c.transition.kind} ${c.transition.duration}s`).join(', ')})` : ''}; ${long.length} longer than ${T.transMax}s`)
}

// 17 text style
{
  const real = labels
  if (!overlays.length) add(17, 'Text style', null, 'no overlays to measure')
  else {
    const probs = []
    const fonts = new Set(real.map((o) => o.font ?? 'default'))
    const sizes = new Set(real.map((o) => o.size ?? 3))
    // size is % of area width; with area = frame, text height as % of frame height = size x width/height
    const frameH = (o) => (o.size ?? 3) * ASPECT
    if (fonts.size > 1) probs.push(`${fonts.size} fonts`)
    if (sizes.size > 1) probs.push(`${sizes.size} sizes (${[...sizes].sort((a, b) => a - b).join(', ')})`)
    const badH = real.filter((o) => frameH(o) < T.textHeight[0] - 1e-6 || frameH(o) > T.textHeight[1] + 1e-6)
    if (badH.length) probs.push(`${badH.length} outside ${T.textHeight[0]}-${T.textHeight[1]}% of frame height (e.g. ${r1(frameH(badH[0]))}%)`)
    const out = overlays.filter((o) => { const b = bbox(o); return b.x0 < T.safe || b.x1 > 1 - T.safe || b.y0 < T.safe || b.y1 > 1 - T.safe })
    if (out.length) probs.push(`${out.length} outside the ${T.safe * 100}% safe margin (e.g. "${text(out[0]).replace(/\n/g, ' ').slice(0, 20)}")`)
    const short = overlays.filter((o) => o.end - o.start < T.textMin - 1e-6)
    if (short.length) probs.push(`${short.length} on screen under ${T.textMin}s`)
    const wide = real.filter((o) => text(o).split('\n').some((l) => l.trim().split(/\s+/).length > T.labelWords))
    if (wide.length) probs.push(`${wide.length} label(s) with a line over ${T.labelWords} words`)
    add(17, 'Text style', !probs.length, probs.length ? `${probs.join('; ')} (${real.length} label(s), ${overlays.length - real.length} caption(s); frame assumed ${r2(ASPECT)}:1, no padding; captions count only for margin and duration; box estimated at 0.55 em per character)` : `${real.length} label(s) and ${overlays.length - real.length} caption(s): one font, one size, ${T.textHeight[0]}-${T.textHeight[1]}% tall, inside the margin, >= ${T.textMin}s, <= ${T.labelWords} words a line`)
  }
}

// 18 grade
if (!exportFile) add(18, 'Grade', null, NEEDX); else {
  const spans = segs.filter((s) => s.len >= 1).map((s) => ({ id: s.id, a: s.p0, b: s.p0 + s.len }))
  const pick = spans.length > 40 ? Array.from({ length: 40 }, (_, i) => spans[Math.floor((i * spans.length) / 40)]) : spans
  const sats = []
  for (const s of pick) {
    const vals = []
    for (const f of [0.2, 0.5, 0.8]) {
      const t = Math.min(s.a + (s.b - s.a) * f, expDur - 0.1)
      const r = await run('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', exportFile, '-frames:v', '1', '-vf', 'signalstats,metadata=print:file=-', '-f', 'null', '-'])
      const v = parseFloat(String(r.stdout).match(/SATAVG=([\d.]+)/)?.[1])
      if (Number.isFinite(v)) vals.push(v)
    }
    if (vals.length) sats.push({ id: s.id, sat: vals.reduce((a, b) => a + b, 0) / vals.length })
  }
  if (sats.length < 2) add(18, 'Grade', null, `only ${sats.length} clip(s) sampled`)
  else {
    const sorted = sats.map((s) => s.sat).sort((a, b) => a - b)
    const med = sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
    const off = sats.filter((s) => Math.abs(s.sat - med) / Math.max(med, 1e-6) > T.satOff)
    add(18, 'Grade', !off.length, `median saturation ${r1(med)} over ${sats.length} clip(s) (3 frames each, signalstats SATAVG; look.grade ${project.look?.grade ?? 'none'}); ${off.length} off by more than ${T.satOff * 100}%${off.length ? ': ' + off.slice(0, 5).map((s) => `${s.id} ${r1(s.sat)}`).join(', ') : ''}`)
  }
}

// 19 runtime (report only)
add(19, 'Runtime (reported, not forced)', null, `${mmss(total)} (${r1(total)}s) from the spec${expDur ? `; export ${mmss(expDur)} (${r1(expDur)}s)` : ''}; report says ${report.total ? mmss(report.total) : 'n/a'}; suggested 20-30 min is a guess, report only`)

// ---- Output ----------------------------------------------------------------------------------------
results.sort((a, b) => a.id - b.id)
const summary = { pass: results.filter((r) => r.pass === true).length, fail: results.filter((r) => r.pass === false).length, null: results.filter((r) => r.pass === null).length }
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify({ project: path.basename(projFile, '.json'), export: exportFile ?? null, source: sourceMedia, total, tests: results, summary }, null, 2))
for (const r of results) console.log(`${String(r.id).padStart(2)} ${r.pass === true ? 'PASS' : r.pass === false ? 'FAIL' : 'NULL'} ${r.name} | ${String(r.detail).slice(0, 170)}`)
console.log(`\n${summary.pass} pass, ${summary.fail} fail, ${summary.null} null`)
process.exit(summary.fail ? 1 : 0)
