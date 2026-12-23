// Builds a Demo Studio project (edit spec version 3) for a two-tile Zoom podcast from an episode
// plan, the word list and the cut candidates (scripts/podcast/candidates.mjs).
//
//   node scripts/podcast/build.mjs <plan.json> [--out <project.json>] [--report <report.json>]
//
// The plan (all times in the recording's own seconds):
//   { name, media, titleCard: { media, seconds }, candidates: "<candidates.json>",
//     teaser: [{ from, to }], main: { from, to }, cuts: [{ from, to, reason }],
//     apply: { pause: true, filler: "verified", restart: "verified" },
//     turns: [{ from, to, who: "guest" | "hosts" }],     // who is talking, in order
//     wideAt: [{ from, to }],                            // stretches that stay on both tiles
//     tiles: { guest: { x, y }, hosts: { x, y }, level },
//     overlays: [{ at, dur, text, x, y, size, ... }],     // `at` in recording time of the main clip
//     chapters: [{ at, label }], fades: { in, out } }
//
// Framing: both tiles (wide) is the rest state. While the guest answers, her tile fills the
// screen for runs of `guestShot` seconds, with `wideShot` seconds of both tiles between them
// (the hosts' reactions). A host question longer than `hostTile` seconds gets the hosts' tile.
// Shots change only at a cut or at the end of a sentence, never mid-sentence.
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined }
const planFile = args[0]
const plan = JSON.parse(fs.readFileSync(planFile, 'utf8'))
const base = path.dirname(path.resolve(planFile))
const cand = JSON.parse(fs.readFileSync(path.resolve(base, plan.candidates), 'utf8'))
const words = cand.words
const R = (x) => Math.round(x * 1000) / 1000
const id = (p, i) => `${p}${String(i).padStart(3, '0')}`
const F = { guestShot: 24, wideShot: 6, hostTile: 12, hostShot: 16, minShot: 3, ...(plan.framing ?? {}) }

// ---- Cuts on the main stretch ---------------------------------------------------------------
const { from: m0, to: m1 } = plan.main
const want = (c) => {
  const a = plan.apply?.[c.kind]
  return a === true || (a === 'verified' && c.verified)
}
let cuts = plan.cuts.map((c) => ({ start: c.from, end: c.to, kind: 'content', reason: c.reason }))
const inContent = (c) => cuts.some((k) => c.start < k.end && c.end > k.start)
const auto = cand.candidates.filter((c) => want(c) && c.start >= m0 && c.end <= m1 && !inContent(c))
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
cuts = merged.filter((c) => c.end > m0 && c.start < m1)
const kept = (r) => !cuts.some((c) => r > c.start && r < c.end)

// ---- Project time ---------------------------------------------------------------------------
const teaserLen = plan.teaser.reduce((s, t) => s + (t.to - t.from), 0)
const cardLen = plan.titleCard ? plan.titleCard.seconds : 0
const mainStart = teaserLen + cardLen
const cutBefore = (r) => cuts.reduce((s, c) => s + Math.max(0, Math.min(c.end, r) - Math.max(c.start, m0)), 0)
const projectTime = (r) => R(mainStart + (r - m0) - cutBefore(r))
const total = projectTime(m1)

// ---- Framing --------------------------------------------------------------------------------
// Places a shot may change: the cuts, the gaps after sentence ends, and the gaps where the
// speaker changes (whisper starts a new speaker's words with "-").
const sentenceEnd = (i) => /[.?!]["']?$/.test(words[i].text.trim()) || /^-/.test(words[i + 1].text.trim())
const breaks = [
  ...cuts.map((c) => ({ t: c.start, at: c.end, cut: true })),
  ...words.slice(0, -1).flatMap((w, i) =>
    sentenceEnd(i) && kept(w.end) ? [{ t: (w.end + words[i + 1].t) / 2, at: (w.end + words[i + 1].t) / 2 }] : [],
  ),
].filter((b) => b.t > m0 && b.t < m1).sort((a, b) => a.t - b.t)
// The break nearest `t` inside [lo, hi] (cuts preferred within 2 s), or null.
function breakNear(t, lo, hi) {
  const inside = breaks.filter((b) => b.t >= lo && b.t <= hi)
  if (!inside.length) return null
  const score = (b) => Math.abs(b.t - t) - (b.cut ? 2 : 0)
  return inside.reduce((a, b) => (score(b) < score(a) ? b : a))
}
// Fallback when no sentence ends near: the widest gap between two kept words near `t`.
function wordGapNear(t, lo, hi) {
  let best = null
  for (let i = 0; i < words.length - 1; i++) {
    const g = { t: (words[i].end + words[i + 1].t) / 2, gap: words[i + 1].t - words[i].end }
    if (g.t < lo || g.t > hi || Math.abs(g.t - t) > 6 || !kept(g.t)) continue
    if (!best || g.gap - Math.abs(g.t - t) / 20 > best.gap - Math.abs(best.t - t) / 20) best = g
  }
  return best
}
const wideAt = plan.wideAt ?? []
const forcedWide = (a, b) => wideAt.some((w) => a < w.to && b > w.from)
const shots = [] // { from, to, frame: wide | guest | hosts }  (from/to = recording time)
for (const turn of plan.turns) {
  const a = Math.max(turn.from, m0)
  const b = Math.min(turn.to, m1)
  if (b <= a) continue
  // Kept seconds in the turn: framing goes by what's on screen, not by the raw recording.
  const keptLen = b - a - cuts.reduce((s, c) => s + Math.max(0, Math.min(c.end, b) - Math.max(c.start, a)), 0)
  // The guest opens on her tile and alternates with both tiles; a long host turn does the same
  // with the hosts' tile; a short one stays on both. A `wideAt` stretch holds both tiles.
  const pattern =
    turn.who === 'guest' ? [['guest', F.guestShot], ['wide', F.wideShot]]
    : keptLen > F.hostTile ? [['hosts', F.hostShot], ['wide', F.wideShot]]
    : [['wide', Infinity]]
  let t = a
  let k = 0
  while (t < b - 0.01) {
    const forced = wideAt.find((w) => t >= w.from - 0.01 && t < w.to)
    const [frame, len] = forced ? ['wide', Infinity] : pattern[k % pattern.length]
    // Where this shot wants to end: after `len` kept seconds, at the end of a forced stretch,
    // or where the next forced stretch begins.
    let target = forced ? forced.to : t + len + cutBefore(t + len) - cutBefore(t)
    const next = wideAt.find((w) => w.from > t + 0.01 && w.from < target)
    if (next) target = next.from
    let end = b
    if (target < b - F.minShot) {
      const br = breakNear(target, Math.max(t + F.minShot, target - 10), Math.min(b - F.minShot, target + 10)) ?? wordGapNear(target, t + F.minShot, b - F.minShot)
      end = br ? br.t : b
    }
    // A content cut inside a tile shot ends it there, so the jump is covered by a change of framing.
    const jump = frame !== 'wide' && cuts.find((c) => c.kind === 'content' && c.start > t + 0.3 && c.start < end - 0.3)
    if (jump) end = jump.start
    shots.push({ from: t, to: end, frame })
    t = end
    if (!forced) k++
  }
}
// Join neighbours with the same frame.
const joined = []
for (const s of shots) {
  const last = joined[joined.length - 1]
  if (last && last.frame === s.frame && Math.abs(last.to - s.from) < 0.05) last.to = s.to
  else joined.push({ ...s })
}
// A held shot is at most 30 s in the file (the spec's limit): longer ones become back-to-back zooms.
const tile = plan.tiles
const zooms = []
let zi = 0
for (const s of joined) {
  if (s.frame === 'wide') continue
  const p = tile[s.frame]
  for (let t = s.from; t < s.to - 0.01; t += 30) {
    const hold = Math.min(30, s.to - t)
    zooms.push({ id: id('z', zi++), t: R(t + 0.001), x: p.x, y: p.y, level: tile.level, easeIn: 0, hold: R(hold - 0.002), easeOut: 0, follow: false })
  }
}

// ---- Spec -----------------------------------------------------------------------------------
const clipSound = { on: true, volume: 1 }
const clips = [
  ...plan.teaser.map((t, i) => ({
    id: `teaser${i + 1}`,
    media: plan.media,
    edit: { trim: { start: t.from, end: t.to }, cuts: [], speeds: [], zooms: t.frame === 'guest' ? [{ id: `tz${i}`, t: t.from + 0.001, x: tile.guest.x, y: tile.guest.y, level: tile.level, easeIn: 0, hold: R(Math.min(30, t.to - t.from)), easeOut: 0, follow: false }] : [], videoSound: clipSound },
    ...(i > 0 ? { transition: { kind: 'dissolve', duration: 0.3 } } : {}),
  })),
  ...(plan.titleCard ? [{ id: 'title', media: plan.titleCard.media, edit: { trim: { start: 0, end: plan.titleCard.seconds }, cuts: [], speeds: [], zooms: [] }, transition: { kind: 'dip', duration: 0.6 } }] : []),
  {
    id: 'main',
    media: plan.media,
    edit: { trim: { start: m0, end: m1 }, cuts: cuts.map((c, i) => ({ id: id('k', i), start: R(c.start), end: R(c.end) })), speeds: [], zooms, videoSound: clipSound },
    cleanVoice: plan.cleanVoice ?? false,
    transition: { kind: 'dissolve', duration: 0.5 },
  },
]
const overlays = (plan.overlays ?? []).map((o, i) => {
  const start = projectTime(o.at)
  const { at, dur, ...rest } = o
  return { id: id('t', i), start, end: R(start + dur), fadeIn: 0.3, fadeOut: 0.3, ...rest }
})
// Music in the plan: `at: "title"` starts `lead` seconds before the title card (the end of the teaser).
const music = (plan.music ?? []).map((m, i) => {
  const start = R(Math.max(0, (m.at === 'title' ? teaserLen : projectTime(m.at)) - (m.lead ?? 0)))
  return { id: id('mu', i), sound: m.sound, start, end: R(start + m.len), volume: m.volume ?? 1, fadeIn: m.fadeIn ?? 0, fadeOut: m.fadeOut ?? 0, offset: m.offset ?? 0 }
})
const markers = (plan.chapters ?? []).map((c, i) => ({ id: id('m', i), t: c.at === 'start' ? 0 : projectTime(c.at), label: c.label }))
const spec = {
  version: 3,
  status: 'draft',
  clips,
  edit: { overlays, sounds: [], music, boxes: [] },
  zoom: { enabled: true, level: tile.level, easeIn: 0, hold: 2, easeOut: 0, easing: 'linear', follow: false },
  look: { ...(plan.look ?? {}) },
  fades: plan.fades ?? { in: 0.5, out: 1.5 },
  markers,
  comments: [],
}

const out = opt('--out')
if (out) fs.writeFileSync(out, JSON.stringify(spec, null, 2))
const report = {
  total: R(total),
  mainKept: R(total - mainStart),
  cuts: cuts.map((c) => ({ ...c, start: R(c.start), end: R(c.end), at: projectTime(c.start) })),
  cutSeconds: Object.fromEntries(['content', 'pause', 'filler', 'restart'].map((k) => [k, R(cuts.filter((c) => c.kind === k).reduce((s, c) => s + c.end - c.start, 0))])),
  shots: joined.map((s) => ({ ...s, from: R(s.from), to: R(s.to), at: projectTime(s.from), len: R(projectTime(s.to) - projectTime(s.from)) })),
  markers,
}
const rep = opt('--report')
if (rep) fs.writeFileSync(rep, JSON.stringify(report, null, 2))
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`
console.log(`length ${mmss(total)}  cuts ${cuts.length} (${JSON.stringify(report.cutSeconds)})  shots ${joined.length}  zooms ${zooms.length}  longest shot ${Math.max(...report.shots.map((s) => s.len)).toFixed(1)}s`)
