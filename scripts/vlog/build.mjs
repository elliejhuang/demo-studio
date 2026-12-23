// Builds a Demo Studio project (edit spec version 3) for a "week in my life" vlog from an edit plan, the
// word list and the cut candidates (scripts/podcast/candidates.mjs). Written to pass docs/vlog/style-tests.md.
//
//   node scripts/vlog/build.mjs <plan.json> [--out <project.json>] [--report <report.json>]
//
// The plan (source times are the recording's own seconds; `at` of title is project seconds):
//   { name, media, candidates: "<candidates.json>", scenes?: "<scenes.json>"   // [{ t }] picture changes in the source
//     coldOpen: { from, to }, main: { from, to },
//     cuts: [{ from, to, reason, silent? }],          // dead footage, already snapped to word gaps
//     optional: [{ from, to, reason }],               // bigger cuts: reported only, never applied
//     sections: [{ at, label }], title: { text, at, dur },
//     music: { sound, duration, voiceLUFS, musicLUFS, underDb, tailAt, tailBoostDb, fadeIn, crossfade, fadeOut },
//     apply: { pause: true, filler: "verified", restart: "verified" },
//     look?, fades?, text?: { size, labelDur } }
//
// Picture: clip 1 is the cold open (a line from later in the recording), clip 2 the main take with the plan's
// cuts, the Tight pause cuts and the verified fillers/restarts. Every join is a hard cut (no transitions).
// Punch-ins (1.1x, instant in and out) are added only where nothing else changes the picture for 6 s: a cut,
// a scene change in the source, a text in or out. They start on a cut or at a sentence end, and never closer
// than 20 s to one another.
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
const planFile = args[0]
if (!planFile || planFile.startsWith('--')) { console.error('usage: node scripts/vlog/build.mjs <plan.json> [--out <project.json>] [--report <report.json>]'); process.exit(2) }
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'))
const base = path.dirname(path.resolve(planFile))
const cand = JSON.parse(fs.readFileSync(path.resolve(base, plan.candidates), 'utf8'))
const words = cand.words.filter((w) => /[a-z0-9]/i.test(w.text)).sort((a, b) => a.t - b.t)
const R = (x) => Math.round(x * 1000) / 1000
const id = (p, i) => `${p}${String(i).padStart(3, '0')}`
const CHANGE_EVERY = 6, ZOOM_EVERY = 20, ZOOM_LEVEL = plan.zoom?.level ?? 1.1
const SIZE = plan.text?.size ?? 3 // % of the frame's width; 3 x 16:9 = 5.3% of its height
const LABEL_DUR = plan.text?.labelDur ?? 2

// ---- Cuts on the main stretch ---------------------------------------------------------------
const { from: m0, to: m1 } = plan.main
const want = (c) => {
  const a = plan.apply?.[c.kind]
  return a === true || (a === 'verified' && c.verified)
}
// Plan cuts are content; those that end before the main take starts are already outside it.
let cuts = plan.cuts.filter((c) => c.to > m0 && c.from < m1).map((c) => ({ start: Math.max(c.from, m0), end: Math.min(c.to, m1), kind: 'content', reason: c.reason }))
const overlaps = (c) => cuts.some((k) => c.start < k.end && c.end > k.start)
// An automatic cut is a pause, a filler or a stutter: never a long one (whisper's repeated-word loops look like a
// 18 s "restart"), and both edges must sit between words (moved up to 0.12 s to get there, else the cut is skipped).
const MAX_AUTO = plan.maxAuto ?? 2.5
const freeAt = (t) => !words.some((w) => t > w.t + 0.03 && t < w.end - 0.03)
const nearFree = (t) => { for (let d = 0; d <= 0.12 + 1e-9; d += 0.01) for (const s of d ? [-1, 1] : [1]) if (freeAt(t + s * d)) return R(t + s * d); return null }
// With the source sound (plan.audio, a wav, and plan.gain, the export's gain in dB), an edge goes to the
// nearest point within 0.12 s, moving outward first, where the 80 ms around it is quiet: below the export's
// -35 dB, or within 6 dB of the room sound (the 10th percentile of 20 ms levels over 4 s). That's the rule
// the clean-cuts test checks; whisper's word times smear, so the sound decides when it's there.
let quietEdge = null
if (plan.audio) {
  const { spawnSync } = await import('node:child_process')
  const r = spawnSync('ffmpeg', ['-v', 'error', '-i', path.resolve(base, plan.audio), '-vn', '-ac', '1', '-ar', '16000', '-af', 'highpass=f=300,lowpass=f=3400', '-f', 's16le', '-'], { maxBuffer: 1 << 30 })
  const pcm = new Int16Array(r.stdout.buffer, r.stdout.byteOffset, Math.floor(r.stdout.length / 2))
  const db = (a, b) => { const i0 = Math.max(0, Math.floor(a * 16000)), i1 = Math.min(pcm.length, Math.floor(b * 16000)); if (i1 <= i0) return -120; let s = 0; for (let i = i0; i < i1; i++) s += (pcm[i] / 32768) ** 2; return 10 * Math.log10(s / (i1 - i0) + 1e-12) }
  const floor = -35 - (plan.gain ?? 0)
  const room = (t) => { const v = []; for (let x = t - 2; x < t + 2; x += 0.02) v.push(db(x, x + 0.02)); v.sort((p, q) => p - q); return v[Math.floor(v.length * 0.1)] }
  const quiet = (t, lim) => db(t - 0.04, t + 0.04) < lim
  quietEdge = (t, out, radius = 0.12) => { const lim = Math.max(floor, room(t) + 6); for (let d = 0; d <= radius + 1e-9; d += 0.01) for (const s of d ? [out, -out] : [1]) if (quiet(t + s * d, lim)) return R(t + s * d); return null }
}
const skipped = []
const auto = []
for (const c of cand.candidates.filter((c) => want(c) && c.start >= m0 && c.end <= m1 && !overlaps(c))) {
  if (c.kind !== 'pause' && c.end - c.start > MAX_AUTO) { skipped.push({ ...pick(c), why: `longer than ${MAX_AUTO} s` }); continue }
  const a = quietEdge ? quietEdge(c.start, -1) : nearFree(c.start), b = quietEdge ? quietEdge(c.end, 1) : nearFree(c.end)
  if (a === null || b === null || b - a < 0.05) { skipped.push({ ...pick(c), why: 'an edge falls inside a word' }); continue }
  auto.push({ ...c, start: a, end: b })
}
// Content cuts come from the plan, whose edges were set from word times (good to about a word): with
// the sound, each edge moves to quiet within 0.3 s, outward first; one that finds none stays and is reported.
if (quietEdge) for (const c of cuts) if (c.kind === "content") {
  const a = quietEdge(c.start, -1, 0.3), b = quietEdge(c.end, 1, 0.3)
  if (a !== null) c.start = a; else skipped.push({ kind: "content", start: c.start, why: "no quiet within 0.3 s of the start" })
  if (b !== null) c.end = b; else skipped.push({ kind: "content", end: c.end, why: "no quiet within 0.3 s of the end" })
}
function pick(c) { return { id: c.id, kind: c.kind, start: c.start, end: c.end, text: c.snippetText } }
cuts = [...cuts, ...auto.map((c) => ({ start: c.start, end: c.end, kind: c.kind, reason: c.kind, candidate: c.id }))]
cuts.sort((a, b) => a.start - b.start)
const merged = []
for (const c of cuts) {
  const last = merged[merged.length - 1]
  if (last && c.start <= last.end + 0.02) {
    last.end = Math.max(last.end, c.end)
    if (c.kind === 'content') Object.assign(last, { kind: 'content', reason: c.reason })
  } else merged.push({ ...c })
}
cuts = merged

function layout(cuts) {
const kept = (r) => !cuts.some((c) => r > c.start && r < c.end)
// ---- Project time ---------------------------------------------------------------------------
const cold = plan.coldOpen
const coldLen = cold.to - cold.from
const cutBefore = (r) => cuts.reduce((s, c) => s + Math.max(0, Math.min(c.end, r) - Math.max(c.start, m0)), 0)
const projectTime = (r) => R(coldLen + (r - m0) - cutBefore(r))
const total = projectTime(m1)
const cutAt = cuts.map((c) => projectTime(c.start)) // the join each cut leaves, project time

// ---- Overlays: one title, one label per section, one style ----------------------------------
const overlays = []
const ov = (o) => overlays.push({ id: id('t', overlays.length), fadeIn: 0.3, fadeOut: 0.3, size: SIZE, weight: 'bold', ...o })
const titleStart = plan.title.at
const titleEnd = titleStart + plan.title.dur
ov({ start: R(titleStart), end: R(titleEnd), text: plan.title.text, x: 0.5, y: 0.5, preset: 'plain', align: 'center', template: 'title' })
const sections = plan.sections.map((s) => {
  let start = Math.max(projectTime(s.at), coldLen + 0.2) // never over the cold open
  if (start < titleEnd + 0.5 && s === plan.sections[0]) start = titleEnd + 0.5 // the first label comes after the title
  return { ...s, start: R(start) }
})
for (const s of sections) {
  if (s.start + LABEL_DUR > total - 20) console.error(`warning: label "${s.label}" at ${s.start}s is inside the last 20 s (end-screen area)`)
  ov({ start: s.start, end: R(s.start + LABEL_DUR), text: s.label, x: 0.06, y: 0.9, preset: 'dark', align: 'left' })
}
overlays.sort((a, b) => a.start - b.start)
overlays.forEach((o, i) => { o.id = id('t', i) })

// ---- Picture changes (project time) ---------------------------------------------------------
// Scene changes in the source (a different phone clip starts) are visible changes too.
const scenesRec = plan.scenes ? JSON.parse(fs.readFileSync(path.resolve(base, plan.scenes), 'utf8')).map((s) => s.t ?? s) : []
const scenes = scenesRec.filter((t) => t > m0 && t < m1 && kept(t)).map((t) => ({ rec: t, at: projectTime(t) }))
const natural = [
  { at: coldLen, kind: 'cut' }, // the cold open's hard cut
  ...cuts.map((c, i) => ({ at: cutAt[i], kind: 'cut' })),
  ...scenes.map((s) => ({ at: s.at, kind: 'scene' })),
  ...overlays.flatMap((o) => [{ at: o.start, kind: 'text' }, { at: o.end, kind: 'text' }]),
]
const uniq = (xs) => { const s = xs.filter((x) => x > 0.01 && x < total - 0.01).sort((a, b) => a - b); const o = []; for (const x of s) if (!o.length || x - o[o.length - 1] > 0.05) o.push(x); return o }
const gapsOf = (pts) => { const e = [0, ...pts, total]; const o = []; for (let i = 0; i + 1 < e.length; i++) o.push({ a: e[i], b: e[i + 1], len: e[i + 1] - e[i] }); return o }

// ---- Punch-ins -----------------------------------------------------------------------------
// Places a punch-in may start: a cut's join, or just after the end of a sentence (project time + recording time).
const sentEnd = (w) => /[.?!]["')\]]?$/.test(w.text.trim())
const startsAll = [
  ...cuts.map((c, i) => ({ p: cutAt[i], rec: R(c.end + 0.001), kind: 'cut' })),
  ...words.filter((w) => sentEnd(w) && w.end > m0 && w.end < m1 && kept(w.end + 0.06) && kept(w.end)).map((w) => ({ p: projectTime(w.end + 0.05), rec: R(w.end + 0.05), kind: 'sentence' })),
].sort((a, b) => a.p - b.p)
const zooms = []
const unresolved = []
let pts = uniq(natural.map((n) => n.at))
for (let guard = 0; guard < 5000; guard++) {
  const gap = gapsOf(pts).find((g) => g.len > CHANGE_EVERY + 0.01 && !unresolved.some((u) => Math.abs(u.a - g.a) < 0.01))
  if (!gap) break
  const { a: g0, b: g1 } = gap
  // A start inside the gap (or at its left edge) that is 20 s from every other punch-in, leaves at most 6 s before
  // it, and has room for a hold that leaves at most 6 s after it.
  const ok = (c) => c.p >= g0 - 0.01 && c.p - g0 <= CHANGE_EVERY && g1 - c.p >= 1.2 && zooms.every((z) => Math.abs(z.p - c.p) >= ZOOM_EVERY)
  const opts = startsAll.filter(ok).map((c) => {
    const hmax = Math.min(CHANGE_EVERY, g1 - c.p - 0.4)
    const hmin = Math.max(1, g1 - c.p - CHANGE_EVERY)
    return { ...c, hmax, hmin }
  }).filter((c) => c.hmin <= c.hmax + 1e-6)
  if (!opts.length) { unresolved.push({ a: g0, b: g1 }); continue }
  // Prefer a start that centres the zoom in the gap; a cut join over a sentence end when it is as good.
  const score = (c) => Math.abs((c.p + (c.hmin + c.hmax) / 2 / 1) - (g0 + g1) / 2) + (c.kind === 'cut' ? 0 : 0.5)
  const best = opts.reduce((x, y) => (score(y) < score(x) ? y : x))
  const hold = R(Math.min(best.hmax, Math.max(best.hmin, (g1 - best.p) / 2)))
  zooms.push({ p: best.p, rec: best.rec, hold, kind: best.kind })
  pts = uniq([...pts, best.p, best.p + hold])
}
zooms.sort((a, b) => a.p - b.p)
const zoomSpecs = zooms.map((z, i) => ({ id: id('z', i), t: z.rec, x: 0.5, y: 0.5, level: ZOOM_LEVEL, easeIn: 0, hold: z.hold, easeOut: 0, follow: false }))

// ---- Music ---------------------------------------------------------------------------------
const M = plan.music
const underLufs = M.voiceLUFS - M.underDb
// calibDb: the LUFS rule alone left the music further under the voice than test 13 measures (voice band, 300-3400 Hz,
// at the spoken words), so the plan adds the difference.
const baseVol = Math.min(2, 10 ** ((underLufs - M.musicLUFS + (M.calibDb ?? 0)) / 20))
const tailVol = Math.min(2, baseVol * 10 ** (M.tailBoostDb / 20))
const tailStart = projectTime(M.tailAt)
const music = [
  { id: 'mu000', sound: M.sound, start: R(coldLen), end: R(tailStart + M.crossfade), volume: Math.round(baseVol * 1e6) / 1e6, fadeIn: M.fadeIn, fadeOut: M.crossfade, offset: 0 },
  { id: 'mu001', sound: M.sound, start: R(tailStart), end: R(total), volume: Math.round(tailVol * 1e6) / 1e6, fadeIn: M.crossfade, fadeOut: M.fadeOut, offset: R((tailStart - coldLen) % M.duration) },
]

return { kept, coldLen, projectTime, total, cutAt, overlays, sections, scenes, natural, zooms, zoomSpecs, unresolved, music, baseVol, tailVol, tailStart, uniq, gapsOf }
}
// ---- Jump cuts -------------------------------------------------------------------------------
// Where talking runs on with no pause and no punch-in fits (they need 20 s between them), a few hundredths of a second
// are taken out of the quietest word gap near the middle of the stretch: a jump cut. Only inside gaps between words.
// Off unless plan.wordGapJumps: on a static talking shot a 0.05-0.2 s skip reads as a glitch, not an edit (01:55, 22 Dec).
const wgaps = []
{
  let maxEnd = -1
  for (let i = 0; i < words.length - 1; i++) {
    maxEnd = Math.max(maxEnd, words[i].end)
    const nxt = words[i + 1].t
    if (nxt - maxEnd >= 0.09 && nxt > m0 && maxEnd < m1) wgaps.push({ a: maxEnd, b: nxt })
  }
}
const cold = plan.coldOpen
const recTime = (p, cs) => { let r = m0 + (p - (cold.to - cold.from)); for (const c of cs) if (r >= c.start - 1e-9) r += c.end - c.start; return r }
const byStart = (a, b) => a.start - b.start
let jumps = []
let L
for (let iter = 0; iter < 80; iter++) {
  const all = [...cuts, ...jumps].sort(byStart)
  L = layout(all)
  if (!L.unresolved.length) break
  const added = []
  for (const u of L.unresolved) {
    const lo = recTime(u.a + 0.4, all), hi = recTime(u.b - 0.4, all), target = recTime((u.a + u.b) / 2, all)
    const fits = wgaps.filter((g) => (g.a + g.b) / 2 > lo && (g.a + g.b) / 2 < hi && all.every((c) => g.b < c.start - 0.3 || g.a > c.end + 0.3) && added.every((c) => g.b < c.start - 0.3 || g.a > c.end + 0.3))
    if (!fits.length || !plan.wordGapJumps) {
            // Off when plan.brollJumps is false: 0.3 s cuts in a still b-roll shot read as stutters.
      if (plan.brollJumps === false) continue
// No word gap to use (silent b-roll, or words all run together): a short jump cut where no word is within 0.35 s.
      for (let d = 0; d <= (hi - lo) / 2; d += 0.1) for (const sgn of d ? [-1, 1] : [1]) {
        const t = target + sgn * d
        if (t < lo || t > hi || words.some((w) => w.end > t - 0.5 && w.t < t + 0.5) || [...all, ...added].some((c) => t > c.start - 0.5 && t < c.end + 0.5) || (quietEdge && (quietEdge(t - 0.15, -1, 0) === null || quietEdge(t + 0.15, 1, 0) === null))) continue
        added.push({ start: R(t - 0.15), end: R(t + 0.15), kind: 'broll-jump', reason: 'jump cut in b-roll: the picture changes (0.3 s)' })
        d = Infinity
        break
      }
      continue
    }
    const best = fits.reduce((x, y) => ((y.b - y.a) - 0.25 * Math.abs((y.a + y.b) / 2 - target) > (x.b - x.a) - 0.25 * Math.abs((x.a + x.b) / 2 - target) ? y : x))
    const len = Math.min(0.2, best.b - best.a - 0.05), mid = (best.a + best.b) / 2
    added.push({ start: R(mid - len / 2), end: R(mid + len / 2), kind: 'jump', reason: 'jump cut: tightens a gap between words so the picture changes' })
  }
  if (!added.length) break
  jumps = [...jumps, ...added]
}
cuts = [...cuts, ...jumps].sort(byStart)
const { kept, coldLen, projectTime, total, cutAt, overlays, sections, scenes, natural, zooms, zoomSpecs, unresolved, music, baseVol, tailVol, tailStart, uniq, gapsOf } = L
const R6 = (x) => Math.round(x * 1e6) / 1e6
// ---- Spec ----------------------------------------------------------------------------------
const clipSound = { on: true, volume: 1 }
const spec = {
  version: 3,
  status: 'draft',
  clips: [
    { id: 'hook', media: plan.media, edit: { trim: { start: cold.from, end: cold.to }, cuts: [], splits: [], speeds: [], zooms: [], videoSound: clipSound } },
    { id: 'main', media: plan.media, edit: { trim: { start: m0, end: m1 }, cuts: cuts.map((c, i) => ({ id: id('k', i), start: R(c.start), end: R(c.end) })), splits: [], speeds: [], zooms: zoomSpecs, videoSound: clipSound } },
  ],
  edit: { overlays, sounds: [], music, boxes: [] },
  zoom: { enabled: true, level: ZOOM_LEVEL, easeIn: 0, hold: 2, easeOut: 0, easing: 'linear', follow: false },
  look: plan.look ?? {},
  fades: plan.fades ?? { in: 0.3, out: 1.5 },
  markers: [{ id: 'm000', t: 0, label: sections[0].label }, ...sections.slice(1).map((s, i) => ({ id: id('m', i + 1), t: s.start, label: s.label }))],
  comments: [],
}
const out = opt('--out')
if (out) fs.writeFileSync(out, JSON.stringify(spec, null, 2))

// ---- Report --------------------------------------------------------------------------------
const kinds = ['content', 'pause', 'filler', 'restart', 'broll-jump', 'jump']
const shots = uniq([...natural.filter((n) => n.kind !== 'text').map((n) => n.at), ...zooms.flatMap((z) => [z.p, z.p + z.hold])])
  .map((t) => ({ at: R(t), kind: scenes.some((s) => Math.abs(s.at - t) < 0.06) ? 'scene' : zooms.some((z) => Math.abs(z.p - t) < 0.06 || Math.abs(z.p + z.hold - t) < 0.06) ? 'zoom' : 'cut' }))
const optional = (plan.optional ?? []).map((o) => {
  const k = cuts.reduce((s, c) => s + Math.max(0, Math.min(c.end, o.to) - Math.max(c.start, o.from)), 0)
  return { ...o, len: R(o.to - o.from), keptLen: R(o.to - o.from - k), at: projectTime(o.from), atEnd: projectTime(o.to), applied: false }
})
const report = {
  total: R(total),
  mainKept: R(total - coldLen),
  cuts: cuts.map((c, i) => ({ start: R(c.start), end: R(c.end), kind: c.kind, reason: c.reason, ...(c.candidate ? { candidate: c.candidate } : {}), at: cutAt[i] })),
  cutSeconds: Object.fromEntries(kinds.map((k) => [k, R(cuts.filter((c) => c.kind === k).reduce((s, c) => s + c.end - c.start, 0))])),
  cutCounts: Object.fromEntries(kinds.map((k) => [k, cuts.filter((c) => c.kind === k).length])),
  shots,
  zooms: zooms.map((z, i) => ({ id: zoomSpecs[i].id, at: z.p, hold: z.hold, level: ZOOM_LEVEL, on: z.kind })),
  unresolvedGaps: unresolved.map((u) => ({ at: R(u.a), len: R(u.b - u.a) })),
  skippedAuto: skipped,
  jumpCuts: cuts.filter((c) => c.kind === 'jump').length,
  brollJumpCuts: cuts.filter((c) => c.kind === 'broll-jump').length,
  music: { baseVolume: R6(baseVol), tailVolume: R6(tailVol), tailStart, underDb: plan.music.underDb },
  markers: spec.markers,
  overlays: overlays.map((o) => ({ at: o.start, end: o.end, text: o.text })),
  optional,
}
const rep = opt('--report')
if (rep) fs.writeFileSync(rep, JSON.stringify(report, null, 2))
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
const lens = gapsOf(uniq([...natural.map((n) => n.at), ...zooms.flatMap((z) => [z.p, z.p + z.hold])])).map((g) => g.len)
console.log(`length ${mmss(total)} (${R(total)}s)  cuts ${cuts.length} (${JSON.stringify(report.cutSeconds)})  zooms ${zooms.length}  changes ${shots.length}  longest unchanged ${Math.max(...lens).toFixed(1)}s  unresolved gaps ${unresolved.length}`)
