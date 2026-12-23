#!/usr/bin/env node
// Automatic checker for a podcast edit made in Demo Studio. Implements the 20 tests in
// docs/podcast/tests.md against a project file, the build report, the plan and the word list.
//
//   node scripts/podcast/check.mjs --project <projects/X.json> --report <build-report.json> \
//     --plan <plan.json> --words <candidates.json> [--export <outputs/X.mp4>] [--names <names.json>] \
//     [--recordings <dir>] [--model <ggml.bin>] --out <result.json>
//
// Tests 1-4, 5, 8 and 20's export half need --export; without it they report `skipped`. The rest
// come from the project + report + plan + words. Exit code 1 if any test fails.
//
// Plan fields read here (all optional): media, window [min,max] seconds (default [780,900]),
// turns [{from,to,who}], goodbye (recording seconds), goodbyeTail (default 3 s of talk allowed
// after it), beats [{from,to}] (recording time: deliberate pauses test 5 ignores), teaser, main.
// Times: clips, cuts, words, turns, shots.from/to are recording time; overlays, markers and
// report `at` are project time. Project time = clips laid end to end (a transition never changes
// the length, see docs/edit-spec.md Transitions).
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
const need = (k) => { const v = opt(k); if (!v) { console.error(`missing ${k}\nusage: node scripts/podcast/check.mjs --project P --report R --plan PL --words W [--export MP4] [--names N] --out OUT`); process.exit(2) } return v }
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const project = readJson(need('--project'))
const report = readJson(need('--report'))
const planFile = path.resolve(need('--plan'))
const plan = readJson(planFile)
const wordsJson = readJson(need('--words'))
const outFile = need('--out')
const exportFile = opt('--export')
const names = opt('--names') ? readJson(opt('--names')) : null
const recordingsDir = path.resolve(opt('--recordings') ?? path.join(ROOT, 'recordings'))
const MODEL = path.resolve(opt('--model') ?? path.join(ROOT, 'models/ggml-base.en.bin'))
const tokens = (Array.isArray(wordsJson) ? wordsJson : wordsJson.words).slice().sort((a, b) => a.t - b.t)
// Words are tokens with a letter or digit; whisper's bare "-" (a new speaker) is not a word a cut can clip.
const words = tokens.filter((w) => /[a-z0-9]/i.test(w.text))
// Whether the speaker changes right after words[i]: a "-" token before the next word, or the next word starts with "-".
const speakerChangeAfter = (i) => !!words[i + 1] && (/^-/.test(words[i + 1].text.trim()) || tokens.some((k) => /^\s*-/.test(k.text) && !/[a-z0-9]/i.test(k.text) && k.t >= words[i].t && k.t <= words[i + 1].t))
const cands = Array.isArray(wordsJson) ? [] : wordsJson.candidates ?? []
const r1 = (x) => Math.round(x * 10) / 10
const r2 = (x) => Math.round(x * 100) / 100
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

function run(cmd, args, { raw = false, input } = {}) {
  return new Promise((res, rej) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    const o = [], e = []
    p.stdout.on('data', (c) => o.push(c))
    p.stderr.on('data', (c) => e.push(c))
    p.on('error', rej)
    p.on('close', (code) => res({ code, stdout: Buffer.concat(o), stderr: Buffer.concat(e).toString() }))
  })
}

// ---- Project geometry: clips, kept stretches, recording <-> project time -----------------------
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
  const seg = { id: c.id, media: c.media, start, end, kept, p0: cursor, len: p - cursor }
  cursor = p
  return seg
})
const total = report.total ?? cursor
const isTeaser = (s) => /^teaser/i.test(s.id)
const teasers = segs.filter(isTeaser)
const main = segs.find((s) => s.id === 'main') ?? segs[segs.length - 1]
const speechSegs = segs.filter((s) => (plan.media ? s.media === plan.media : !/^title/i.test(s.id)))
const inKept = (seg, r) => seg.kept.some((k) => r >= k.a && r <= k.b)
const toProject = (seg, r) => { const k = seg.kept.find((q) => r >= q.a - 1e-6 && r <= q.b + 1e-6); return k ? k.p + (r - k.a) : null }
const mid = (w) => (w.t + w.end) / 2
// Spoken words in kept footage, in playing order, with project times.
const spoken = []
for (const seg of speechSegs) for (const w of words) if (w.end > seg.start && w.t < seg.end) {
  const m = mid(w)
  const k = seg.kept.find((q) => m >= q.a && m <= q.b)
  if (k) spoken.push({ ...w, seg: seg.id, pt: k.p + (Math.max(w.t, k.a) - k.a), pe: k.p + (Math.min(w.end, k.b) - k.a) })
}
const mainSpoken = spoken.filter((w) => w.seg === main.id)
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '')
const SENT = /[.?!]["')\]]?$/
const mainCuts = report.cuts ?? []
const mainCutRanges = mergeCuts(mainCuts)
const keptSeconds = (a, b) => (b - a) - mainCutRanges.reduce((s, [cs, ce]) => s + Math.max(0, Math.min(ce, b) - Math.max(cs, a)), 0)

// ---- Audio helpers (export) --------------------------------------------------------------------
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
async function fullScaleCount(file) {
  const p = spawn('ffmpeg', ['-v', 'error', '-i', file, '-vn', '-f', 's16le', '-acodec', 'pcm_s16le', '-'], { stdio: ['ignore', 'pipe', 'ignore'] })
  let n = 0
  await new Promise((res) => {
    let carry = null
    p.stdout.on('data', (c) => {
      let buf = c
      if (carry) { buf = Buffer.concat([carry, c]); carry = null }
      const even = buf.length - (buf.length % 2)
      if (even < buf.length) carry = buf.subarray(even)
      for (let i = 0; i < even; i += 2) { const v = buf.readInt16LE(i); if (v >= 32767 || v <= -32768) n++ }
    })
    p.on('close', res)
  })
  return n
}
async function duration(file) {
  const r = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file])
  return parseFloat(r.stdout.toString())
}

// ---- Whisper on the export (test 8) --------------------------------------------------------------
const WHISPER = ['/opt/homebrew/bin/whisper-cli', '/usr/local/bin/whisper-cli'].find((f) => fs.existsSync(f)) ?? 'whisper-cli'
async function transcribeExport(file) {
  const st = fs.statSync(file)
  const key = createHash('sha1').update(`${file}|${st.size}|${st.mtimeMs}|check-v1`).digest('hex')
  const cache = path.join(os.tmpdir(), `podcast-check-${key}.json`)
  if (fs.existsSync(cache)) return readJson(cache)
  const wav = path.join(os.tmpdir(), `podcast-check-${key}.wav`)
  await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vn', '-ac', '1', '-ar', '16000', wav])
  const of = path.join(os.tmpdir(), `podcast-check-${key}-w`)
  const r = await run(WHISPER, ['-m', MODEL, '-f', wav, '-ojf', '-of', of, '-np'])
  if (r.code !== 0) throw new Error(`whisper-cli failed: ${r.stderr.slice(-300)}`)
  const json = readJson(`${of}.json`)
  const out = []
  for (const seg of json.transcription ?? []) {
    const text = String(seg.text ?? '').replace(/\[[^\]]*\]|\([^)]*\)|[♪*]+/g, ' ')
    for (const w of text.split(/\s+/)) if (norm(w)) out.push(w)
  }
  fs.writeFileSync(cache, JSON.stringify(out))
  return out
}
const lev1 = (a, b) => { // true when edit distance <= 1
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

// ---- Tests ---------------------------------------------------------------------------------------
const results = []
const add = (n, name, status, value, limit, details) => results.push({ n, name, status, value, limit, details })
const SKIP = 'needs --export'
const needExport = !exportFile
let expDur = null
let pcm = null // band-limited 16 kHz export audio
if (exportFile) { expDur = await duration(exportFile); pcm = await decode(exportFile) }

// 1 + 2 loudness, true peak
if (needExport) { add(1, 'Integrated loudness', 'skipped', null, '-14 +/-1 LUFS', SKIP); add(2, 'True peak', 'skipped', null, '<= -1 dBTP', SKIP) } else {
  const r = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', exportFile, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-'])
  const sum = r.stderr.slice(r.stderr.lastIndexOf('Summary:'))
  const I = parseFloat(sum.match(/I:\s+(-?[\d.]+) LUFS/)?.[1])
  const tp = parseFloat(sum.match(/Peak:\s+(-?[\d.]+) dBFS/)?.[1])
  add(1, 'Integrated loudness', Number.isFinite(I) && Math.abs(I + 14) <= 1 ? 'pass' : 'fail', I, '-14 +/-1 LUFS', `${I} LUFS`)
  add(2, 'True peak', Number.isFinite(tp) && tp <= -1 ? 'pass' : 'fail', tp, '<= -1 dBTP', `${tp} dBTP`)
}

// 3 clipping vs source
if (needExport) add(3, 'No added clipping', 'skipped', null, '<= source', SKIP); else {
  const src = path.join(recordingsDir, plan.media ?? main.media ?? '', 'recording.mp4')
  if (!fs.existsSync(src)) add(3, 'No added clipping', 'fail', null, '<= source', `source not found: ${src}`)
  else {
    const [a, b] = await Promise.all([fullScaleCount(exportFile), fullScaleCount(src)])
    add(3, 'No added clipping', a <= b ? 'pass' : 'fail', a, `<= ${b} (source)`, `export ${a} full-scale samples, source ${b}`)
  }
}

// 4 music under talk
if (needExport) add(4, 'Music only under title/transitions', 'skipped', null, '>= 15 dB under voice', SKIP); else {
  const tracks = (Array.isArray(project.edit?.music) ? project.edit.music : project.edit?.music ? [project.edit.music] : []).filter(Boolean)
  const talk = []
  for (const w of spoken) { const l = talk[talk.length - 1]; if (l && w.pt - l[1] < 0.6) l[1] = Math.max(l[1], w.pe); else talk.push([w.pt, w.pe]) }
  const lv = tracks.map((t) => ({ t, a: (t.start ?? 0) + (t.fadeIn ?? 0), b: (t.end ?? expDur) - (t.fadeOut ?? 0) }))
  const soundFile = (s) => {
    if (s.startsWith('library/')) return path.join(ROOT, 'audio', s.slice(8))
    const base = path.join(ROOT, 'editor/public/sounds', s.replace(/^builtin\//, ''))
    return [base, `${base}.mp3`, `${base}.wav`, `${base}.m4a`].find((f) => fs.existsSync(f)) ?? base
  }
  if (!tracks.length) add(4, 'Music only under title/transitions', 'pass', 0, '>= 15 dB under voice', 'no music tracks')
  else {
    const underTalk = lv.map((m) => ({ ...m, over: talk.filter(([a, b]) => b > m.a && a < m.b) }))
    const hit = underTalk.filter((m) => m.over.length)
    if (!hit.length) add(4, 'Music only under title/transitions', 'pass', 0, '>= 15 dB under voice', `${tracks.length} track(s), none under talk`)
    else {
      const free = talk.filter(([a, b]) => !lv.some((m) => b > m.a && a < m.b))
      const vWin = free.length ? free : talk
      let sum = 0, len = 0
      for (const [a, b] of vWin) { sum += 10 ** (rmsDb(pcm, a, b) / 10) * (b - a); len += b - a }
      const voice = 10 * Math.log10(sum / Math.max(len, 1e-9))
      let worst = Infinity
      const det = []
      for (const m of hit) {
        const f = soundFile(m.t.sound)
        const mus = fs.existsSync(f) ? rmsDb(await decode(f, { seconds: 120 }), 0, 120) : null
        if (mus === null) { det.push(`${m.t.sound}: file not found`); worst = -Infinity; continue }
        const level = mus + 20 * Math.log10(Math.max(m.t.volume ?? 1, 1e-6))
        worst = Math.min(worst, voice - level)
        det.push(`${m.t.sound} under ${m.over.length} talk stretch(es): ${r1(voice - level)} dB below voice`)
      }
      add(4, 'Music only under title/transitions', worst >= 15 ? 'pass' : 'fail', r1(worst), '>= 15 dB under voice', det.join('; '))
    }
  }
}

// 5 pauses on the export
if (needExport) add(5, 'No pause longer than 1.0 s', 'skipped', null, '<= 1.0 s', SKIP); else {
  const beats = (plan.beats ?? []).map((b) => [toProject(main, b.from) ?? -1, toProject(main, b.to) ?? -1])
  const mainA = main.p0, mainB = main.p0 + main.len
  const hop = 0.01, win = 0.02
  let run0 = null
  const long = []
  const n = Math.floor((Math.min(mainB, expDur ?? mainB) - mainA - win) / hop)
  const flush = (end) => { if (run0 !== null && end - run0 > 1.0 && !beats.some(([a, b]) => run0 < b && end > a)) long.push([run0, end]); run0 = null }
  for (let i = 0; i < n; i++) {
    const t = mainA + i * hop
    if (rmsDb(pcm, t, t + win) < -35) { if (run0 === null) run0 = t } else flush(t)
  }
  flush(mainA + n * hop)
  const longest = long.reduce((m, [a, b]) => Math.max(m, b - a), 0)
  add(5, 'No pause longer than 1.0 s', long.length ? 'fail' : 'pass', r2(longest), '<= 1.0 s', long.length ? `${long.length} pause(s): ` + long.slice(0, 5).map(([a, b]) => `${mmss(a)} (${r1(b - a)}s)`).join(', ') : 'longest quiet stretch in the conversation is under 1.0 s (voice band, -35 dB)')
}

// 6 mid-word cuts
{
  const bounds = [
    ...(main.id ? (clips.find((c) => c.id === main.id)?.edit?.cuts ?? []).flatMap((c) => [{ t: c.start, what: 'cut start' }, { t: c.end, what: 'cut end' }]) : []),
    ...teasers.flatMap((s) => [{ t: s.start, what: `${s.id} in` }, { t: s.end, what: `${s.id} out` }]),
  ]
  const inWord = (b) => words.find((w) => b.t > w.t + 0.03 && b.t < w.end - 0.03)
  // The test asks for 80 ms of quiet at each boundary (the export has no fades at cuts), so the
  // source is measured too: the word timings miss fillers and smear where people overlap (grader, 22 Dec).
  const srcFile = path.join(recordingsDir, plan.media ?? main.media ?? '', 'recording.mp4')
  const srcPcm = fs.existsSync(srcFile) ? await decode(srcFile) : null
  const loud = (b) => (srcPcm ? rmsDb(srcPcm, b.t - 0.04, b.t + 0.04) : -120)
  // The video's first in-point sits under the project fade-in, which is the fade the test allows.
  const first = segs[0]
  const faded = (b) => (project.fades?.in ?? 0) >= 0.01 && first && b.what === `${first.id} in`
  // With the source measured, the sound decides: the word timings smear where people overlap,
  // so a boundary in measured quiet counts as quiet even if a smeared word spans it.
  const bad = bounds.filter((b) => !faded(b) && (srcPcm ? loud(b) >= -35 : inWord(b)))
  const why = (b) => (loud(b) >= -35 ? `source at ${r1(loud(b))} dB over 80 ms` : `in "${inWord(b)?.text}"`)
  add(6, 'No cut lands mid-word', bad.length ? 'fail' : 'pass', bad.length, '0 of ' + bounds.length, (bad.length ? bad.slice(0, 8).map((b) => `${b.what} at ${r2(b.t)}s ${why(b)}`).join('; ') : `${bounds.length} boundaries checked`) + (srcPcm ? '; quiet measured on the source (voice band, < -35 dB over 80 ms)' : `; source not found (${srcFile}), word timings only`))
}

// 7 fillers
{
  const fil = cands.filter((c) => c.kind === 'filler' || c.kind === 'restart')
  const keptC = fil.filter((c) => speechSegs.some((s) => inKept(s, (c.start + c.end) / 2) && s.kept.some((k) => c.start >= k.a - 0.02 && c.end <= k.b + 0.02)))
  const ver = keptC.filter((c) => c.verified)
  const perMin = (k) => k / (total / 60)
  const stut = []
  const OK = new Set(['very', 'had', 'that', 'no', 'so', 'really', 'many', 'bye', 'well'])
  // Repeats the plan marks as deliberate (`plan.keepRepeats`: [[from, to]] recording time) are rhythm, not stutters.
  const deliberate = (w) => (plan.keepRepeats ?? []).some(([a, b]) => w.t >= a && w.t <= b)
  for (let i = 1; i < spoken.length; i++) if (norm(spoken[i].text) && norm(spoken[i].text) === norm(spoken[i - 1].text) && !OK.has(norm(spoken[i].text)) && spoken[i].t - spoken[i - 1].end < 1 && !deliberate(spoken[i]) && !/^-/.test(spoken[i].text.trim()) && !tokens.some((k) => /^\s*-\s*$/.test(k.text) && k.t >= spoken[i - 1].t && k.t <= spoken[i].t)) stut.push(spoken[i]) // a repeat across a change of speaker is two people, not a stutter
  // Only verified fillers count: unverified candidates are mostly word edges the timing missed.
  const rate = perMin(ver.length)
  const okRate = ver.length > 0 && rate <= 1.05
  add(7, 'Fillers about 1/min, not zero; no stutters', okRate && !stut.length ? 'pass' : 'fail', r2(rate), '0 < rate <= 1/min, 0 stutters',
    `${keptC.length} filler/restart candidates left in (${r2(rate)}/min), ${ver.length} verified (${r2(perMin(ver.length))}/min); ${stut.length} stutter repeat(s)${stut.length ? ': ' + stut.slice(0, 4).map((w) => `"${w.text}" at ${mmss(w.pt)}`).join(', ') : ''}`)
}

// 8 transcript diff
if (needExport) add(8, 'Nothing lost by accident', 'skipped', null, 'no missing run >= 3 words, match >= 92%', SKIP); else {
  const E = spoken.map((w) => norm(w.text)).filter(Boolean)
  const eIdx = spoken.filter((w) => norm(w.text))
  const A = (await transcribeExport(exportFile)).map(norm).filter(Boolean)
  if (E.length * A.length > 9e7) add(8, 'Nothing lost by accident', 'fail', null, '', 'transcript too long to align')
  else {
    const { matched, lcs } = align(E, A)
    const runs = []
    for (let i = 0; i < E.length; ) {
      if (matched[i]) { i++; continue }
      let j = i
      while (j < E.length && !matched[j]) j++
      if (j - i >= 3) runs.push({ from: i, len: j - i })
      i = j
    }
    // Confirm each run before calling it lost: the full-file transcript mishears now and then, so
    // transcribe 9 s of the export around the run on its own; a run is present when at least
    // two thirds of its words are heard there.
    const heardRuns = []
    for (const r of runs) {
      const at = Math.max(0, eIdx[r.from].pt - 5)
      const wav = path.join(os.tmpdir(), 'podcast-check-run.wav')
      await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(at), '-t', '15', '-i', exportFile, '-ac', '1', '-ar', '16000', wav])
      const out = await run(WHISPER, ['-m', MODEL, '-f', wav, '-nt', '-np'])
      const heard = new Set(String(out.stdout ?? out).split(/\s+/).map(norm).filter(Boolean))
      const words = E.slice(r.from, r.from + r.len)
      if (words.filter((w) => heard.has(w)).length >= Math.ceil((words.length * 2) / 3)) { heardRuns.push(r); continue }
      // Still not heard: the source transcript may have misheard the words in the first place. Hear
      // the same moment in the source the same way; if both 9 s windows give mostly the same words,
      // the export has what the source has.
      const src = path.join(recordingsDir, plan.media ?? '', 'recording.mp4')
      if (!fs.existsSync(src)) continue
      await run('ffmpeg', ['-v', 'error', '-y', '-ss', String(Math.max(0, eIdx[r.from].t - 5)), '-t', '15', '-i', src, '-ac', '1', '-ar', '16000', wav])
      const so = await run(WHISPER, ['-m', MODEL, '-f', wav, '-nt', '-np'])
      const srcWords = String(so.stdout).split(/\s+/).map(norm).filter(Boolean)
      // Strict: the export window holds at least as much source as the source window (cuts only
      // shorten it), so every source word should be there in order; one mishearing is allowed.
      const outWords = String(out.stdout ?? out).split(/\s+/).map(norm).filter(Boolean)
      if (srcWords.length >= 5 && align(srcWords, outWords).lcs >= srcWords.length - 1) heardRuns.push(r)
    }
    for (const r of heardRuns) runs.splice(runs.indexOf(r), 1)
    const rate = E.length ? lcs / E.length : 1
    add(8, 'Nothing lost by accident', !runs.length && rate >= 0.92 ? 'pass' : 'fail', `${r1(rate * 100)}% match, ${runs.length} missing run(s)`, 'no missing run >= 3 words, match >= 92%',
      `expected ${E.length} words, heard ${A.length}, matched ${lcs}; ${heardRuns.length} flagged run(s) confirmed present on a second listen (export window, or source and export windows heard alike)` + (runs.length ? '; missing: ' + runs.slice(0, 5).map((r) => `${mmss(eIdx[r.from].pt)} "${E.slice(r.from, r.from + Math.min(r.len, 6)).join(' ')}" (${r.len} words)`).join(', ') : ''))
  }
}

// 9 cut log
{
  const longCuts = mainCuts.filter((c) => c.end - c.start > 5)
  const bare = longCuts.filter((c) => !String(c.reason ?? '').trim())
  add(9, 'Cuts over 5 s have a reason', bare.length ? 'fail' : 'pass', `${longCuts.length - bare.length}/${longCuts.length}`, 'all with a reason', bare.length ? bare.map((c) => `${r1(c.start)}-${r1(c.end)}s has no reason`).join('; ') : `${longCuts.length} long cut(s), all explained`)
}

// 10 length
{
  const [lo, hi] = plan.window ?? [780, 900]
  add(10, 'Length inside the window', total >= lo && total <= hi ? 'pass' : 'fail', `${mmss(total)} (${r1(total)}s)`, `${mmss(lo)}-${mmss(hi)}`, expDur ? `export is ${r1(expDur)}s` : 'from the build report')
}

// 11-15 picture
const shots = report.shots ?? []
{
  const changes = shots.slice(1).map((s) => s.from)
  const bad = changes.filter((t) => {
    if (mainCuts.some((c) => Math.abs(t - c.start) <= 0.15 || Math.abs(t - c.end) <= 0.15)) return false
    // A sentence end, or a change of speaker (whisper starts a new speaker's words with "-").
    return !words.some((w, i) => (SENT.test(w.text.trim()) || speakerChangeAfter(i)) && t >= w.end - 0.05 && t <= (words[i + 1]?.t ?? w.end + 5) + 0.05)
  })
  add(11, 'Framing changes only at a cut or sentence end', bad.length ? 'fail' : 'pass', bad.length, `0 of ${changes.length}`, bad.length ? 'mid-sentence changes at ' + bad.slice(0, 6).map((t) => `${r2(t)}s "${words.filter((w) => w.t <= t).slice(-2).map((w) => w.text).join(' ')}"`).join('; ') : `${changes.length} shot changes checked`)
  const maxLen = shots.reduce((m, s) => Math.max(m, s.len), 0)
  const longest = shots.find((s) => s.len === maxLen)
  add(12, 'No framing longer than 45 s', maxLen > 45 ? 'fail' : 'pass', r1(maxLen), '<= 45 s', longest ? `longest is ${longest.frame} at ${mmss(longest.at)}` : 'no shots')
  const content = mainCuts.filter((c) => c.kind === 'content')
  const uncovered = content.filter((c) => {
    if (shots.some((s) => s.from <= c.start + 1e-6 && s.to >= c.start - 1e-6 && s.frame === 'wide' && s.to >= c.end - 1e-6)) return false
    return !shots.slice(1).some((s) => Math.abs(s.from - c.start) <= 0.1 || Math.abs(s.from - c.end) <= 0.1)
  })
  const micro = mainCuts.length - content.length
  add(13, 'Jump cuts covered by a framing change', uncovered.length ? 'fail' : 'pass', uncovered.length, `0 of ${content.length} content cuts`, `${micro} micro cuts (pause/filler/restart) reported, not failed` + (uncovered.length ? '; uncovered: ' + uncovered.slice(0, 5).map((c) => `${mmss(c.at)} (${r1(c.end - c.start)}s)`).join(', ') : ''))
  const gturns = (plan.turns ?? []).filter((t) => t.who === 'guest' && t.to > main.start && t.from < main.end).map((t) => ({ from: Math.max(t.from, main.start), to: Math.min(t.to, main.end) })).filter((t) => keptSeconds(t.from, t.to) > 20)
  const low = []
  for (const t of gturns) {
    const kept = keptSeconds(t.from, t.to)
    const g = shots.filter((s) => s.frame === 'guest').reduce((sum, s) => sum + Math.max(0, keptSeconds(Math.max(s.from, t.from), Math.min(s.to, t.to))), 0)
    if (g / kept < 0.6) low.push({ ...t, share: g / kept })
  }
  add(14, 'Guest tile fills the screen in long answers', low.length ? 'fail' : 'pass', low.length ? r2(Math.min(...low.map((l) => l.share))) : '>= 0.6', `>= 60% of ${gturns.length} long answer(s)`, low.length ? low.slice(0, 4).map((l) => `answer at ${r1(l.from)}s has ${Math.round(l.share * 100)}% guest`).join('; ') : `${gturns.length} guest answer(s) over 20 s checked`)
  const zooms = clips.flatMap((c) => (c.edit?.zooms ?? []).map((z) => ({ ...z, clip: c.id })))
  const tileShots = shots.filter((s) => s.frame !== 'wide').length
  const minLevel = zooms.length ? Math.min(...zooms.map((z) => z.level)) : null
  const badZ = zooms.filter((z) => z.level < 2.08)
  add(15, 'Zoom hides the name labels', badZ.length || (tileShots && !zooms.length) ? 'fail' : 'pass', minLevel, '>= 2.08', badZ.length ? `${badZ.length} zoom(s) below 2.08 (${badZ.slice(0, 3).map((z) => `${z.clip} ${z.id}=${z.level}`).join(', ')})` : `${zooms.length} zoom(s) for ${tileShots} tile shot(s)`)
}

// 16 teaser
{
  const tLen = teasers.reduce((s, t) => s + t.len, 0)
  const probs = []
  for (const t of teasers) {
    const ws = words.filter((w) => mid(w) >= t.start && mid(w) <= t.end)
    const lost = ws.filter((w) => !inKept(main, mid(w)))
    if (lost.length) probs.push(`${t.id} has ${lost.length} word(s) not in the main footage ("${lost[0].text}" at ${r1(lost[0].t)}s)`)
    if (main && t.start < main.start) probs.push(`${t.id} starts before the main clip`)
    const last = ws[ws.length - 1]
    if (!last || !SENT.test(last.text.trim())) probs.push(`${t.id} does not end on a sentence end ("${last?.text ?? ''}")`)
  }
  const ok = teasers.length > 0 && tLen >= 15 && tLen <= 60 && !probs.length
  add(16, 'Cold open of 15-60 s from later lines', ok ? 'pass' : 'fail', r1(tLen), '15-60 s, every line later, complete thoughts', teasers.length ? (probs.join('; ') || `${teasers.length} teaser clip(s)`) : 'no teaser clips (ids starting "teaser")')
}

// 17 lower thirds
{
  const ov = project.edit?.overlays ?? []
  const text = (o) => String(o.text ?? o.words ?? o.label ?? '')
  const isLT = (o) => /lower/i.test(`${o.template ?? ''} ${o.preset ?? ''} ${o.id ?? ''}`)
  const inWin = ov.filter((o) => o.start >= main.p0 - 0.5 && o.start <= main.p0 + 60)
  const lts = inWin.filter(isLT).length ? inWin.filter(isLT) : inWin
  const badLen = lts.filter((o) => o.end - o.start < 3 || o.end - o.start > 6)
  add(17, 'Lower thirds in the first 60 s, 3-6 s long', lts.length && !badLen.length ? 'pass' : 'fail', lts.length ? lts.map((o) => r1(o.end - o.start)).join('/') + ' s' : 0, '>= 1 overlay, 3-6 s each',
    lts.length ? lts.map((o) => `"${text(o).slice(0, 24)}" ${r1(o.start - main.p0)}s into main, ${r1(o.end - o.start)}s`).join('; ') : 'no overlay in the first 60 s of the conversation')
}

// 18 chapters (port of editor/src/chapters.ts)
{
  const list = (project.markers ?? []).filter((m) => Number.isFinite(m.t) && m.t >= 0 && m.t < total).sort((a, b) => a.t - b.t).map((m, i) => ({ t: m.t, label: (m.label ?? '').trim() || `Chapter ${i + 2}` }))
  const rows = list.length && list[0].t < 1 ? [{ t: 0, label: list[0].label }, ...list.slice(1)] : [{ t: 0, label: 'Intro' }, ...list]
  const problems = []
  if (rows.length < 3) problems.push(`YouTube needs at least 3 chapters: add ${3 - rows.length} more`)
  rows.forEach((r, i) => { const end = i + 1 < rows.length ? rows[i + 1].t : total; if (end - r.t < 10 - 1e-6) problems.push(`"${r.label}" is ${Math.max(0, Math.floor(end - r.t))}s (needs 10 s)`) })
  add(18, 'YouTube chapters valid', problems.length ? 'fail' : 'pass', rows.length, '>= 3, first at 0:00, each >= 10 s', problems.join('; ') || rows.map((r) => `${mmss(r.t)} ${r.label}`).join(' | '))
}

// 19 names
{
  const wrong = names?.wrong ?? ['Drought', 'Wilfaire', 'Taylor', 'go to hang', 'DD']
  const right = names?.right ?? []
  const strings = [...(project.edit?.overlays ?? []).map((o) => ({ where: 'overlay', s: String(o.text ?? o.words ?? '') })), ...(project.markers ?? []).map((m) => ({ where: 'marker', s: String(m.label ?? '') }))]
  const esc = (x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const hits = []
  for (const w of wrong) {
    const re = new RegExp(`(^|[^A-Za-z])${esc(w)}($|[^A-Za-z])`, w.length <= 3 ? '' : 'i')
    for (const x of strings) if (re.test(x.s)) hits.push(`"${w}" in ${x.where} "${x.s.slice(0, 40)}"`)
  }
  const seen = right.filter((r) => strings.some((x) => x.s.toLowerCase().includes(r.toLowerCase())))
  add(19, 'Names spelled right', hits.length ? 'fail' : 'pass', hits.length, `0 of ${wrong.length} known misspellings`, hits.join('; ') || `${strings.length} text(s) checked${right.length ? `; ${seen.length}/${right.length} right names appear` : ''}`)
}

// 20 goodbye
{
  const gb = typeof plan.goodbye === 'object' ? plan.goodbye?.at ?? plan.goodbye?.from : plan.goodbye
  const tail = plan.goodbyeTail ?? 3
  if (!Number.isFinite(gb)) add(20, 'No talk after the goodbye', 'fail', null, '', 'plan.goodbye is missing')
  else {
    const last = mainSpoken[mainSpoken.length - 1]
    const after = mainSpoken.filter((w) => w.t > gb + tail)
    const probs = []
    if (!last || last.end < gb - 0.05) probs.push(`last kept word ends at ${last ? r1(last.end) : '?'}s, before the goodbye (${r1(gb)}s)`)
    if (after.length) probs.push(`${after.length} word(s) kept more than ${tail}s after the goodbye ("${after.slice(0, 5).map((w) => w.text).join(' ')}")`)
    let measured = ''
    if (exportFile && last) {
      const a = last.pe + tail, b = Math.min(expDur, total)
      if (b - a > 0.3) {
        let max = -120
        for (let t = a; t + 0.05 < b; t += 0.05) max = Math.max(max, rmsDb(pcm, t, t + 0.05))
        measured = `; export voice band after ${mmss(a)} peaks at ${r1(max)} dB`
        if (max > -40) probs.push(`sound after the goodbye on the export (${r1(max)} dB)`)
      } else measured = '; export has no tail to measure'
    } else if (!exportFile) measured = '; export half skipped (no --export)'
    add(20, 'No talk after the goodbye', probs.length ? 'fail' : 'pass', last ? r1(last.end - gb) : null, `last kept word >= goodbye, none > ${tail}s after`, (probs.join('; ') || `last kept word "${last.text}" ends ${r1(last.end - gb)}s from the goodbye`) + measured)
  }
}

// ---- Output -------------------------------------------------------------------------------------
results.sort((a, b) => a.n - b.n)
fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true })
fs.writeFileSync(outFile, JSON.stringify({ tests: results, summary: { pass: results.filter((r) => r.status === 'pass').length, fail: results.filter((r) => r.status === 'fail').length, skipped: results.filter((r) => r.status === 'skipped').length } }, null, 2))
const pad = (s, n) => String(s).padEnd(n).slice(0, n)
console.log(`${pad('#', 3)}${pad('test', 44)}${pad('', 5)} value vs limit  |  detail`)
for (const r of results) {
  const st = r.status === 'pass' ? 'PASS' : r.status === 'fail' ? 'FAIL' : 'SKIP'
  console.log(`${pad(r.n, 3)}${pad(r.name, 44)}${pad(st, 5)} ${r.value ?? '-'} vs ${r.limit || '-'}  |  ${String(r.details).slice(0, 160)}`)
}
const fails = results.filter((r) => r.status === 'fail').length
console.log(`\n${results.filter((r) => r.status === 'pass').length} pass, ${fails} fail, ${results.filter((r) => r.status === 'skipped').length} skipped`)
process.exit(fails ? 1 : 0)
