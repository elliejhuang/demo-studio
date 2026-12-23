// Adds pause candidates found in the sound itself to a candidates file (scripts/podcast/candidates.mjs).
// The word finder only sees gaps between words, and whisper's word times smear across silences in
// casual talk ("lunch" running 1.7 s), so many real pauses never show up. Here a pause is a run of
// at least `min` seconds below -35 dB in the voice band (the same measure as the vlog silence test)
// that sits inside talk: words joined across gaps under 1 s. Each becomes a verified pause candidate,
// so the builder trims it like any other (keeping 0.075 s each side).
//
//   node scripts/vlog/audio-pauses.mjs <audio.wav> <candidates.json> --out <file.json> [--min 0.45] [--gain dB]
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'

const args = process.argv.slice(2)
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d }
const [wav, candFile] = args
const out = opt('--out')
const min = Number(opt('--min', '0.45'))
// The silence test runs on the export, which is turned up to -14 LUFS, so its -35 dB is lower on the
// source by the export's gain: pass --gain (dB, -14 minus the source's loudness).
const floor = -35 - Number(opt('--gain', '0'))
if (!wav || !candFile || !out) { console.error('usage: audio-pauses.mjs <audio.wav> <candidates.json> --out <file.json> [--min 0.45] [--gain dB]'); process.exit(1) }

const r = spawnSync('ffmpeg', ['-v', 'error', '-i', wav, '-vn', '-ac', '1', '-ar', '16000', '-af', 'highpass=f=300,lowpass=f=3400', '-f', 's16le', '-'], { maxBuffer: 1 << 30 })
const pcm = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 2))
const rmsDb = (a, b) => {
  const i0 = Math.max(0, Math.floor(a * 16000)), i1 = Math.min(pcm.length, Math.floor(b * 16000))
  if (i1 <= i0) return -120
  let s = 0
  for (let i = i0; i < i1; i++) s += (pcm[i] / 32768) ** 2
  return 10 * Math.log10(s / (i1 - i0) + 1e-12)
}

const cand = JSON.parse(fs.readFileSync(candFile, 'utf8'))
const words = cand.words.filter((w) => /[a-z0-9]/i.test(w.text ?? ''))
// Talk: words joined across gaps under 1 s.
const talk = []
for (const w of words) {
  const last = talk[talk.length - 1]
  if (last && w.t - last.b < 1) last.b = Math.max(last.b, w.end)
  else talk.push({ a: w.t, b: w.end })
}

const hop = 0.01, win = 0.02, dur = pcm.length / 16000
const runs = []
let r0 = null
for (let t = 0; t + win < dur; t += hop) {
  if (rmsDb(t, t + win) < floor) { if (r0 === null) r0 = t } else if (r0 !== null) { if (t - r0 >= min) runs.push({ a: r0, b: t }); r0 = null }
}
const existing = cand.candidates.filter((c) => c.kind === 'pause')
const added = []
let widened = 0
for (const run of runs) {
  if (!talk.some((s) => run.a > s.a && run.b < s.b)) continue
  // A word-gap pause that covers only part of this quiet run is widened to the whole run.
  const part = existing.filter((c) => c.start < run.b && c.end > run.a)
  if (part.length) { for (const c of part) { const a = Math.min(c.start, run.a), b = Math.max(c.end, run.b); if (b - a > c.end - c.start + 0.05) { c.start = Math.round(a * 1000) / 1000; c.end = Math.round(b * 1000) / 1000; c.widened = true; widened++ } } continue }
  added.push({ kind: 'pause', start: Math.round(run.a * 1000) / 1000, end: Math.round(run.b * 1000) / 1000, verified: true, source: 'audio', id: `pa${String(added.length).padStart(4, '0')}` })
}
cand.candidates = [...cand.candidates, ...added].sort((x, y) => x.start - y.start)
fs.writeFileSync(out, JSON.stringify(cand))
console.log(`floor ${floor} dB: ${runs.length} quiet runs >= ${min}s, ${added.length} inside talk and new, ${widened} word-gap pauses widened to the full quiet run (${added.reduce((s, c) => s + c.end - c.start, 0).toFixed(1)} s) -> ${out}`)
