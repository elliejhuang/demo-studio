// The timing core of a project: how clips play one after another, and how a version 1 or 2
// edit (one recording) becomes a version 3 project (a list of clips). Plain JavaScript so
// the editor, the dev server and scripts/review.mjs all share one copy. Types: sequence.d.ts.
//
// Two clocks:
//   recording time  seconds into one clip's recording.mp4. A clip's own edit (trim, cuts,
//                   speeds, zooms) is in this time.
//   project time    seconds into the finished video, after every clip's cuts and speed
//                   changes, with the clips end to end. Text, sound effects, music and
//                   comments are in this time.

export const inSection = (list, t) => list.find((s) => t >= s.start && t < s.end)

export function rateAt(edit, t) {
  return edit.speeds.find((s) => t >= s.start && t < s.end)?.rate ?? 1
}

// The kept part of a recording as stretches that each play at one speed, in order.
export function keptRuns(edit) {
  if (!runsKept) return findRuns(edit)
  let runs = runsKept.get(edit)
  if (!runs) runsKept.set(edit, (runs = findRuns(edit)))
  return runs
}
// Each edit's stretches, kept while followFootage looks up thousands of moments in the same clips.
let runsKept = null
function findRuns(edit) {
  const stops = new Set([edit.trim.start, edit.trim.end])
  for (const s of [...edit.cuts, ...edit.speeds]) {
    stops.add(s.start)
    stops.add(s.end)
  }
  const points = [...stops].filter((p) => p >= edit.trim.start && p <= edit.trim.end).sort((a, b) => a - b)
  const runs = []
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i]
    const b = points[i + 1]
    const mid = (a + b) / 2
    if (b <= a || inSection(edit.cuts, mid)) continue
    runs.push({ a, b, rate: rateAt(edit, mid) })
  }
  return runs
}

// How long the kept part of a recording plays once cuts are removed and speed changes
// applied. `upTo` (recording time) stops the walk early.
export function outputTime(edit, upTo = Infinity) {
  let total = 0
  for (const r of keptRuns(edit)) {
    const b = Math.min(r.b, upTo)
    if (b <= r.a) break
    total += (b - r.a) / r.rate
  }
  return total
}

// The recording time that plays `u` seconds into a clip's kept footage (the inverse of
// outputTime). Exactly on the join of two runs, it is the start of the later one.
export function recordingTimeAt(edit, u) {
  const runs = keptRuns(edit)
  let start = 0
  for (const r of runs) {
    const len = (r.b - r.a) / r.rate
    if (u < start + len) return r.a + Math.max(0, u - start) * r.rate
    start += len
  }
  return runs.length ? runs[runs.length - 1].b : edit.trim.start
}

// Where each clip sits in the finished video. Clips need a full edit (see fillClip).
export function layout(clips) {
  const slots = []
  let start = 0
  clips.forEach((c, index) => {
    const len = outputTime(c.edit)
    slots.push({ index, id: c.id, start, end: start + len })
    start += len
  })
  return { slots, total: start }
}

// The clip and recording time playing at project time T. Exactly on the join of two clips
// it is the later one; at (or past) the very end, the last frame of the last clip.
export function locate(lay, clips, T) {
  const { slots } = lay
  if (!slots.length) return { index: -1, r: 0 }
  // The first slot that ends after T (slots are in order; before the start, the first one with footage).
  let i = 0
  if (T < 0) i = slots.findIndex((s) => T < s.end && s.end > s.start)
  else {
    let n = slots.length
    while (i < n) {
      const mid = (i + n) >> 1
      if (T < slots[mid].end) n = mid
      else i = mid + 1
    }
    if (i === slots.length) i = -1
  }
  if (i < 0) {
    i = slots.length - 1
    while (i > 0 && slots[i].end <= slots[i].start) i--
    return { index: i, r: clips[i].edit.trim.end }
  }
  return { index: i, r: recordingTimeAt(clips[i].edit, Math.max(0, T - slots[i].start)) }
}

// The project time at which clip `index` shows recording time r (clamped into its kept footage).
export function projectTime(lay, clips, index, r) {
  const s = lay.slots[index]
  if (!s) return 0
  return s.start + outputTime(clips[index].edit, r)
}

// A zoom for every click (clicks closer than 0.6s count as one), before any are left out for
// running into each other. The ones left out show on the timeline as dotted buttons to add back.
export function clickZooms(clicks) {
  const sorted = clicks.filter((c) => c.x >= 0 && c.x <= 1 && c.y >= 0 && c.y <= 1).sort((a, b) => a.t - b.t)
  const zooms = []
  for (const c of sorted) {
    const last = zooms[zooms.length - 1]
    if (last && c.t - last.t < 0.6) continue
    zooms.push({ id: `auto-${Math.round(c.t * 1000)}`, t: c.t, x: c.x, y: c.y })
  }
  return zooms
}

// The zoom timings a zoom leaves out, when the project's aren't to hand (DEFAULT_ZOOM's).
export const ZOOM_SPAN_DEFAULTS = { easeIn: 0.6, hold: 1.0, easeOut: 0.7 }
const spanOf = (z, d) => ({ start: z.t - (z.easeIn ?? d.easeIn), end: z.t + (z.hold ?? d.hold) + (z.easeOut ?? d.easeOut) })

// One zoom per spot, never two on top of each other. Zooms you made yourself all stay; an auto
// zoom (one per click) that would run into one before it, or into one you made, is left out.
// An auto zoom still as it was made: at its click (the id's milliseconds), nothing changed on it.
// One you've moved or changed counts as yours.
const untouchedAuto = (z) =>
  String(z.id).startsWith('auto-') &&
  Math.round(z.t * 1000) === Number(String(z.id).slice(5)) &&
  ['level', 'easeIn', 'hold', 'easeOut', 'follow'].every((k) => z[k] === undefined) &&
  !(z.pans && z.pans.length)
export function spaceZooms(zooms, d = ZOOM_SPAN_DEFAULTS) {
  const mine = zooms.filter((z) => !untouchedAuto(z))
  const kept = [...mine]
  const autos = zooms.filter(untouchedAuto).sort((a, b) => a.t - b.t)
  for (const z of autos) {
    const s = spanOf(z, d)
    const hit = kept.some((x) => {
      const o = spanOf(x, d)
      return o.start < s.end - 1e-3 && o.end > s.start + 1e-3
    })
    if (!hit) kept.push(z)
  }
  return zooms.filter((z) => kept.includes(z))
}

// Auto zooms for a recording's clicks: one per click, spaced so none run into each other.
export function zoomsFromClicks(clicks, d = ZOOM_SPAN_DEFAULTS) {
  return spaceZooms(clickZooms(clicks), d)
}

export const DEFAULT_CLICK_SOUND = { on: false, sound: 'builtin/click', volume: 0.6 }
export const DEFAULT_VIDEO_SOUND = { on: true, volume: 1 }

// A clip's edit with every field filled in. A clip saved without an edit (a project made by
// importing several files) starts untrimmed, with an auto zoom on each click if it has any.
export function fillClipEdit(edit, duration, clicks = []) {
  const e = edit && typeof edit === 'object' ? edit : {}
  const trim = e.trim && typeof e.trim === 'object' ? e.trim : { start: 0, end: duration }
  return {
    trim: { start: Math.max(0, trim.start ?? 0), end: Math.min(duration, trim.end ?? duration) },
    splits: Array.isArray(e.splits) ? e.splits : [],
    cuts: Array.isArray(e.cuts) ? e.cuts : [],
    speeds: Array.isArray(e.speeds) ? e.speeds : [],
    zooms: Array.isArray(e.zooms) ? e.zooms : zoomsFromClicks(clicks),
    clickSound: { ...DEFAULT_CLICK_SOUND, ...(e.clickSound ?? {}) },
    videoSound: { ...DEFAULT_VIDEO_SOUND, ...(e.videoSound ?? {}) },
    ...(Array.isArray(e.hiddenClicks) && e.hiddenClicks.length ? { hiddenClicks: e.hiddenClicks } : {}),
    ...takeExtras(e),
  }
}

// A recorder take's optional settings: its mic and computer sound (on, volume) and the
// shortcuts taken out. Kept only when there.
function takeExtras(e) {
  const out = {}
  for (const k of ['micSound', 'systemSound']) if (e[k] && typeof e[k] === 'object') out[k] = { on: e[k].on !== false, volume: typeof e[k].volume === 'number' ? e[k].volume : 1 }
  if (Array.isArray(e.hiddenKeys) && e.hiddenKeys.length) out.hiddenKeys = e.hiddenKeys
  return out
}

// Clicks you took out (Delete on a click's tick): recording times, matched to the millisecond.
// A hidden click has no ripple, no click sound and no auto zoom.
const msOf = (t) => Math.round(t * 1000)
export function isHiddenClick(edit, t) {
  const h = edit && Array.isArray(edit.hiddenClicks) ? edit.hiddenClicks : null
  return !!h && h.some((x) => msOf(x) === msOf(t))
}
export function shownClicks(clicks, edit) {
  const h = edit && Array.isArray(edit.hiddenClicks) ? edit.hiddenClicks : null
  if (!h || !h.length) return clicks
  const set = new Set(h.map(msOf))
  return clicks.filter((c) => !set.has(msOf(c.t)))
}

// A recording's clicks (from events.json). Takes with no logged clicks can still try the
// zoom: "test" clicks are a few moments where the cursor is over the recorded area.
export function clicksIn(events) {
  const pointer = (events?.events ?? []).filter((e) => e.type === 'move' || e.type === 'down' || e.type === 'up')
  const real = pointer.filter((e) => e.type === 'down').map((e) => ({ t: e.t, x: e.x, y: e.y }))
  const inside = pointer.filter((e) => e.type === 'move' && e.x >= 0 && e.x <= 1 && e.y >= 0 && e.y <= 1)
  const test =
    inside.length < 8
      ? []
      : [0.15, 0.4, 0.55, 0.8].map((f) => {
          const p = inside[Math.floor(inside.length * f)]
          return { t: p.t, x: p.x, y: p.y }
        })
  return { real, test }
}

// A clip's full edit, as the editor opens it: a clip saved without an edit (just added to a
// project) starts untrimmed, with zooms from its clicks (or test clicks if it has none).
// Auto zooms saved before they were spaced out (two on top of each other) are spaced out as the
// clip opens: the later one becomes a dotted button on the timeline, to add back if wanted.
export function openClip(clip, events, zoomDefaults = ZOOM_SPAN_DEFAULTS) {
  const duration = events.video.duration
  const { real, test } = clicksIn(events)
  const useTest = clip.useTest ?? (clip.edit ? false : real.length === 0)
  const fresh = fillClipEdit(undefined, duration, useTest ? test : real)
  const e0 = clip.edit ? { ...fresh, ...clip.edit } : fresh
  const e = Array.isArray(e0.zooms) ? { ...e0, zooms: spaceZooms(e0.zooms, zoomDefaults) } : e0
  return {
    useTest,
    edit: {
      trim: { start: Math.max(0, e.trim.start), end: Math.min(duration, e.trim.end) },
      splits: e.splits,
      cuts: e.cuts,
      speeds: e.speeds,
      zooms: e.zooms,
      clickSound: e.clickSound,
      videoSound: e.videoSound,
      ...(Array.isArray(e.hiddenClicks) && e.hiddenClicks.length ? { hiddenClicks: e.hiddenClicks } : {}),
      ...takeExtras(e),
    },
  }
}

// The end a clip's zooms are squeezed to finish by (cameraAt's limit): the end of its trim,
// unless the clips after it carry straight on in the same recording (a clip split in two with
// ⌘B), in which case a zoom running across the split carries on into the next clip.
export function zoomLimit(clips, i) {
  let end = clips[i].edit.trim.end
  for (let k = i; k + 1 < clips.length; k++) {
    const a = clips[k]
    const b = clips[k + 1]
    if (b.media !== a.media || Math.abs(b.edit.trim.start - a.edit.trim.end) > 1e-6) break
    end = b.edit.trim.end
  }
  return end
}

// The last clip of the run clip i is in: the clips after it that carry straight on in the same
// recording (a clip split in two with ⌘B).
function runLast(clips, i) {
  let k = i
  while (k + 1 < clips.length && clips[k + 1].media === clips[k].media && Math.abs(clips[k + 1].edit.trim.start - clips[k].edit.trim.end) <= 1e-6) k++
  return k
}

// Like zoomLimit, but a zoom runs on past the end of its clip into the clips after it (another
// recording, or the same one after a gap): it only has to be zoomed out by the end of the video.
// In clip i's recording time.
export function zoomEnd(clips, lay, i) {
  const last = runLast(clips, i)
  const runEnd = clips[last].edit.trim.end
  const Tend = projectTime(lay, clips, last, runEnd)
  return runEnd + Math.max(0, (lay.total ?? Tend) - Tend)
}

// The zooms on clip i: its own, and any from clips before it that run on past their clip's end
// into this one (moved onto this clip's clock, same framing; they don't follow this clip's cursor).
export function zoomsOn(clips, lay, i, d = ZOOM_SPAN_DEFAULTS) {
  const own = clips[i].edit.zooms
  const out = [...own]
  const carried = []
  const trimI = clips[i].edit.trim
  // A copy of a zoom (from ⌘B) only stands in for it if it plays in this clip at all.
  const seen = new Set(own.filter((z) => {
    const sp = spanOf(z, d)
    return sp.end > trimI.start + 1e-6 && sp.start < trimI.end - 1e-6
  }).map((z) => z.id))
  const slotI = lay.slots[i]?.start ?? 0
  for (let j = 0; j < i; j++) {
    const last = runLast(clips, j)
    if (last >= i) continue // the same run: its own copy of the zoom, and zoomLimit, see to it
    const runEnd = clips[last].edit.trim.end
    const Tend = projectTime(lay, clips, last, runEnd)
    for (const z of clips[j].edit.zooms) {
      if (seen.has(z.id)) continue
      const sp = spanOf(z, d)
      if (sp.end <= runEnd + 1e-6) continue
      const t = trimI.start + (Tend - (runEnd - z.t)) - slotI
      const shift = t - z.t
      if (sp.end + shift <= trimI.start + 1e-6) continue
      seen.add(z.id)
      carried.push({ ...z, id: z.id, t, follow: false, ...(z.pans ? { pans: z.pans.map((q) => ({ ...q, t: q.t + shift })) } : {}) })
    }
  }
  // A copy that never plays here gives way to the zoom carried on into this clip.
  const ids = new Set(carried.map((z) => z.id))
  return [...out.filter((z) => !ids.has(z.id)), ...carried]
}

// The kept pieces of a clip, in recording time: its trim with the cuts taken out.
export function keptPieces(edit) {
  const cuts = [...edit.cuts].sort((a, b) => a.start - b.start)
  const out = []
  let a = edit.trim.start
  for (const c of cuts) {
    if (c.end <= a + 1e-6) continue
    if (c.start >= edit.trim.end - 1e-6) break
    if (c.start > a + 1e-6) out.push({ a, b: Math.min(c.start, edit.trim.end) })
    a = Math.max(a, c.end)
  }
  if (edit.trim.end > a + 1e-6) out.push({ a, b: edit.trim.end })
  return out
}

// Where a clip's picture sits in the frame (which has the first clip's shape), as fractions
// of the frame: a clip of another shape is fitted inside it (blur, bars) or fills it (crop).
export function clipRect(screenAspect, clipAspect, fit) {
  if (Math.abs(clipAspect / screenAspect - 1) < 0.01) return { x: 0, y: 0, w: 1, h: 1, full: true }
  const wider = clipAspect > screenAspect
  const cover = fit === 'crop'
  let w = 1
  let h = 1
  if (wider !== cover) h = screenAspect / clipAspect
  else w = clipAspect / screenAspect
  return { x: (1 - w) / 2, y: (1 - h) / 2, w, h, full: false }
}

const STATUSES = ['draft', 'in_review', 'changes_requested', 'approved']

// ---- Music -------------------------------------------------------------------------------
// `edit.music` is a list of tracks placed in project time: each plays from `start` to `end`
// (left out: the end of the video), looping if the file is shorter, fading in and out at its
// own ends. Older files have one track (or null) under the whole video: it becomes one item at 0.
export const MUSIC_DEFAULTS = { volume: 0.35, fadeIn: 1, fadeOut: 2, offset: 0 }
const isNum = (v) => typeof v === 'number' && Number.isFinite(v)
export function normalizeMusic(raw) {
  const list = Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [{ id: 'm1', start: 0, ...raw }] : []
  const out = []
  list.forEach((m, i) => {
    if (!m || typeof m !== 'object' || typeof m.sound !== 'string' || !m.sound) return
    const item = {
      id: typeof m.id === 'string' && m.id ? m.id : `m${i + 1}`,
      sound: m.sound,
      start: isNum(m.start) ? Math.max(0, m.start) : 0,
      volume: isNum(m.volume) ? m.volume : MUSIC_DEFAULTS.volume,
      fadeIn: isNum(m.fadeIn) ? Math.max(0, m.fadeIn) : MUSIC_DEFAULTS.fadeIn,
      fadeOut: isNum(m.fadeOut) ? Math.max(0, m.fadeOut) : MUSIC_DEFAULTS.fadeOut,
      offset: isNum(m.offset) ? Math.max(0, m.offset) : 0,
    }
    if (isNum(m.end) && m.end > item.start) item.end = m.end
    out.push(item)
  })
  return out.sort((a, b) => a.start - b.start)
}
export const CLIP_FITS = ['blur', 'bars', 'crop']
const round6 = (v) => Math.round(v * 1e6) / 1e6
const r4 = (v) => Math.round(v * 1e4) / 1e4

// A blur box's place at project time T from its keys ({ t, x, y, w, h }, sorted by t): a straight
// line between keys, held before the first and after the last (editor/src/masks.ts).
export function keyedBox(keys, T) {
  if (T <= keys[0].t) return { x: keys[0].x, y: keys[0].y, w: keys[0].w, h: keys[0].h }
  const last = keys[keys.length - 1]
  if (T >= last.t) return { x: last.x, y: last.y, w: last.w, h: last.h }
  let i = 0
  while (keys[i + 1].t < T) i++
  const a = keys[i]
  const b = keys[i + 1]
  const f = (T - a.t) / (b.t - a.t)
  const l = (p, q) => p + (q - p) * f
  return { x: l(a.x, b.x), y: l(a.y, b.y), w: l(a.w, b.w), h: l(a.h, b.h) }
}
const round4 = (v) => Math.round(v * 1e4) / 1e4
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))

// ---- Layers ------------------------------------------------------------------------
// A layer is a recording (a recorder take, an imported video or an image) shown on top of
// the main sequence, in project time from `start` to `end`, in a box on the frame's
// recording area. It plays its recording from `offset` seconds in, at `rate`. A layer with a
// `mainBox` also moves the main sequence into that box while it shows (side by side, top
// and bottom). Later layers are drawn on top of earlier ones. See docs/edit-spec.md.

// ---- The frame -------------------------------------------------------------------------
// The look's fixed frame shapes (width / height); 'auto' (or anything else) wraps the frame
// around the recording area.
export const RATIO_ASPECTS = { '16:9': 16 / 9, '1:1': 1, '4:5': 4 / 5, '9:16': 9 / 16 }

// Where the recording area (the first clip's shape, `areaAspect`) sits in the output frame.
// `ratio` is a fixed frame shape or null; `padding` is % of the frame's width. Everything is in
// units of the frame's width: the frame is 1 wide and `frameH` high, the area `w` by `h` with
// its top left corner at `left`, `top` (always centred).
export function frameGeometry(ratio, padding, areaAspect) {
  const p = padding / 100
  const a = areaAspect
  const aspect = ratio ?? 1 / ((1 - 2 * p) / a + 2 * p)
  const frameH = 1 / aspect
  const availW = 1 - 2 * p
  const availH = Math.max(frameH - 2 * p, 0.05)
  let w = availW
  let h = w / a
  if (h > availH) {
    h = availH
    w = h * a
  }
  return { aspect, frameH, w, h, left: (1 - w) / 2, top: (frameH - h) / 2 }
}

// The whole output frame in the recording area's fractions: boxes (a clip's or a layer's) may
// go anywhere inside it, into the padding around the recording area too, so the edges run
// past 0 and 1 by the padding. `look` needs only `ratio` and `padding`.
export function frameBounds(look, areaAspect) {
  const g = frameGeometry(RATIO_ASPECTS[look?.ratio] ?? null, look?.padding ?? 6, areaAspect)
  const sx = g.left / g.w
  const sy = g.top / g.h
  return { x0: -sx, y0: -sy, x1: 1 + sx, y1: 1 + sy }
}

// The one-click layouts. `pip-*` puts the layer in a corner; `side-right` / `side-left` put it
// right or left of the main sequence; `below` / `above` under or over it; `full` covers the frame.
export const LAYOUTS = ['pip-top-left', 'pip-top-right', 'pip-bottom-left', 'pip-bottom-right', 'side-right', 'side-left', 'below', 'above', 'full']
export const LAYER_FITS = ['fit', 'crop']
// Seconds the main sequence takes to glide into its box and back out again.
export const MAIN_GLIDE = 0.4
const MARGIN = 0.04 // the gap around and between boxes, as a fraction of the recording area's height

// The boxes for a layout, as fractions of the recording area. `areaAspect` is the recording
// area's width / height (the first clip's shape); `mediaAspect` the layer's recording's.
// Side by side and top and bottom share the room so both pictures show whole at the same
// height (or width): two pictures of the same shape get a half each.
export function layoutBoxes(name, areaAspect, mediaAspect) {
  const A = areaAspect
  const m = mediaAspect
  const g = MARGIN
  // Work in units where the area is A wide and 1 high, then turn into fractions.
  const box = (x, y, w, h) => ({ x: round4(x / A), y: round4(y), w: round4(w / A), h: round4(h) })
  if (name === 'full') return { box: { x: 0, y: 0, w: 1, h: 1 }, mainBox: null, fit: 'crop', radius: 0, shadow: 0 }
  if (name && name.startsWith('pip-')) {
    const w = Math.min(0.3 * A, 0.42 * m)
    const h = w / m
    const x = name.endsWith('left') ? g : A - g - w
    const y = name.includes('top') ? g : 1 - g - h
    return { box: box(x, y, w, h), mainBox: null, fit: 'fit', radius: 2, shadow: 0.5 }
  }
  if (name === 'side-right' || name === 'side-left') {
    const h = Math.min(1 - 2 * g, (A - 3 * g) / (A + m))
    const wMain = A * h
    const wLayer = m * h
    const x0 = (A - (wMain + wLayer + g)) / 2
    const y = (1 - h) / 2
    const mainFirst = name === 'side-right'
    const main = box(mainFirst ? x0 : x0 + wLayer + g, y, wMain, h)
    const layer = box(mainFirst ? x0 + wMain + g : x0, y, wLayer, h)
    return { box: layer, mainBox: main, fit: 'fit', radius: 1.5, shadow: 0.4 }
  }
  if (name === 'below' || name === 'above') {
    const w = Math.min(A - 2 * g, (1 - 3 * g) / (1 / A + 1 / m))
    const hMain = w / A
    const hLayer = w / m
    const y0 = (1 - (hMain + hLayer + g)) / 2
    const x = (A - w) / 2
    const mainFirst = name === 'below'
    const main = box(x, mainFirst ? y0 : y0 + hLayer + g, w, hMain)
    const layer = box(x, mainFirst ? y0 + hMain + g : y0, w, hLayer)
    return { box: layer, mainBox: main, fit: 'fit', radius: 1.5, shadow: 0.4 }
  }
  return null
}

const isBox = (b) => !!b && typeof b === 'object' && ['x', 'y', 'w', 'h'].every((k) => typeof b[k] === 'number' && Number.isFinite(b[k])) && b.w > 0 && b.h > 0
const num = (v, d) => (typeof v === 'number' && Number.isFinite(v) ? v : d)

// A layer with every field filled in, or null if it isn't one. Also reads the placeholder
// shape files could carry before layers were built ({ id, clip, start, rect }, where clip
// is the id of one of the project's clips).
export function normalizeLayer(raw, clips = []) {
  if (!raw || typeof raw !== 'object') return null
  const media = typeof raw.media === 'string' ? raw.media : typeof raw.clip === 'string' ? clips.find((c) => c.id === raw.clip)?.media : undefined
  if (!media || typeof raw.start !== 'number') return null
  const box = isBox(raw.box) ? raw.box : isBox(raw.rect) ? raw.rect : null
  const preset = LAYOUTS.includes(raw.layout) ? raw.layout : undefined
  const start = Math.max(0, raw.start)
  const sound = raw.sound && typeof raw.sound === 'object' ? raw.sound : {}
  const out = {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `l${Math.round(start * 1000)}`,
    media,
    start,
    end: num(raw.end, start + 5),
    offset: Math.max(0, num(raw.offset, 0)),
    rate: clamp(num(raw.rate, 1), 0.1, 16),
    box: box ?? { x: 0.66, y: 0.56, w: 0.3, h: 0.4 },
    fit: LAYER_FITS.includes(raw.fit) ? raw.fit : 'fit',
    radius: Math.max(0, num(raw.radius, 2)),
    shadow: clamp(num(raw.shadow, 0.5), 0, 1),
    opacity: clamp(num(raw.opacity, 1), 0, 1),
    sound: { on: typeof sound.on === 'boolean' ? sound.on : true, volume: clamp(num(sound.volume, 1), 0, 1) },
  }
  if (preset) out.layout = preset
  if (isBox(raw.mainBox)) out.mainBox = raw.mainBox
  if (Number.isInteger(raw.track) && raw.track >= 0) out.track = Math.min(raw.track, 50)
  if (raw.color && typeof raw.color === 'object') {
    const color = Object.fromEntries(['brightness', 'contrast', 'saturation', 'warmth'].map((k) => [k, Math.round(clamp(num(raw.color[k], 0), -100, 100))]).filter(([, v]) => v))
    if (Object.keys(color).length) out.color = color
  }
  if (raw.follow && typeof raw.follow.media === 'string') out.follow = { media: raw.follow.media, start: Math.max(0, num(raw.follow.start, 0)) }
  return out
}

// Overlay tracks. Each layer sits on a track above the main video; a higher track is drawn on
// top. A layer without one (files from before tracks) gets the lowest track above every
// earlier layer it overlaps in time, so it draws exactly as it did when later layers were
// simply drawn over earlier ones. Returns the same list when nothing needed a track.
const overlaps = (a, b) => a.start < b.end - 1e-6 && b.start < a.end - 1e-6
export function assignTracks(layers) {
  if (layers.every((l) => Number.isInteger(l.track))) return layers
  const out = []
  for (const l of layers) {
    if (Number.isInteger(l.track)) {
      out.push(l)
      continue
    }
    let track = 0
    for (const o of out) if (overlaps(o, l)) track = Math.max(track, o.track + 1)
    out.push({ ...l, track })
  }
  return out
}
// The order layers are drawn in, bottom first: by track, then by their place in the list.
export function drawOrder(layers) {
  return layers
    .map((l, i) => ({ l, i }))
    .sort((a, b) => (a.l.track ?? 0) - (b.l.track ?? 0) || a.i - b.i)
    .map((x) => x.l)
}
// The lowest track from `from` up where a layer from start to end doesn't run into another one.
export function freeTrack(layers, start, end, from = 0, except) {
  for (let t = from; t < 60; t++) if (!layers.some((l) => l.id !== except && (l.track ?? 0) === t && overlaps(l, { start, end }))) return t
  return from
}

// The recording time a layer shows at project time T (held on its last frame past the end).
export function layerSourceTime(l, T, duration) {
  const t = l.offset + (T - l.start) * l.rate
  return clamp(t, 0, Math.max(0, duration - 0.02))
}

// Whether layer l is on screen at project time T, in a video `total` seconds long.
export const layerShows = (l, T, total) => T >= l.start && T < l.end && T < total

// Where the main sequence is at project time T: inside the `mainBox` of the topmost layer
// showing that has one, gliding in and out over MAIN_GLIDE seconds. `f` runs 0 (the whole
// recording area) to 1 (all the way into the box). Null when no layer moves it.
export function mainBoxAt(layers, T, total) {
  for (let k = layers.length - 1; k >= 0; k--) {
    const l = layers[k]
    if (!l.mainBox || !layerShows(l, T, total)) continue
    const end = Math.min(l.end, total)
    const glide = Math.min(MAIN_GLIDE, (end - l.start) / 2)
    const k0 = glide > 0 ? Math.min(1, (T - l.start) / glide, (end - T) / glide) : 1
    const e = k0 < 0.5 ? 4 * k0 * k0 * k0 : 1 - Math.pow(-2 * k0 + 2, 3) / 2
    return { box: l.mainBox, f: clamp(e, 0, 1), layer: l }
  }
  return null
}

// The rectangle a picture of shape `aspect` takes inside `box` (fractions of an area of shape
// `areaAspect`): the whole box for crop, the largest rectangle of its own shape, centred, for fit.
export function fitInBox(box, areaAspect, aspect, fit) {
  if (fit === 'crop') return { ...box }
  const bw = box.w * areaAspect
  const bh = box.h
  let w = bw
  let h = bh
  if (aspect > bw / bh) h = bw / aspect
  else w = bh * aspect
  return { x: box.x + (box.w - w / areaAspect) / 2, y: box.y + (bh - h) / 2, w: w / areaAspect, h }
}

// Reads any saved project (version 1, 2 or 3) as version 3. `name` is the project's name:
// for version 1 and 2 files it is also the one recording they edit. `duration` (that
// recording's length) keeps the trim inside the recording, as the editor always has.
// Returns null for something that isn't a project. Nothing is written back: the file on
// disk only becomes version 3 the next time it is saved.
export function migrateProject(raw, name, duration) {
  if (!raw || typeof raw !== 'object') return null
  const status = STATUSES.includes(raw.status) ? raw.status : 'draft'
  const comments = Array.isArray(raw.comments) ? raw.comments : []
  if (raw.version === 3) {
    if (!Array.isArray(raw.clips)) return null
    const e = raw.edit && typeof raw.edit === 'object' ? raw.edit : {}
    const markers = Array.isArray(raw.markers) ? raw.markers.filter((m) => m && typeof m.t === 'number') : undefined
    const clips = raw.clips.filter((c) => c && typeof c.media === 'string').map((c, i) => ({ ...c, id: typeof c.id === 'string' && c.id ? c.id : `c${i + 1}` }))
    const layers = Array.isArray(raw.layers) ? raw.layers.map((l) => normalizeLayer(l, clips)).filter(Boolean) : undefined
    return {
      ...raw,
      status,
      comments,
      ...(markers ? { markers } : {}),
      ...(layers ? { layers } : {}),
      clips,
      edit: { overlays: Array.isArray(e.overlays) ? e.overlays : [], sounds: Array.isArray(e.sounds) ? e.sounds : [], music: normalizeMusic(e.music), ...(Array.isArray(e.boxes) ? { boxes: e.boxes } : {}), ...(Array.isArray(e.audio) ? { audio: e.audio } : {}) },
    }
  }
  if (raw.version !== 1 && raw.version !== 2) return null
  const old = raw.edit && typeof raw.edit === 'object' ? raw.edit : {}
  // The clip's own part of the old edit, kept field for field.
  const clipEdit = {}
  for (const k of ['trim', 'splits', 'cuts', 'speeds', 'zooms', 'clickSound', 'videoSound']) if (old[k] !== undefined) clipEdit[k] = old[k]
  const clip = { id: 'c1', media: name, edit: clipEdit }
  if (raw.cover !== undefined) clip.cover = raw.cover
  if (raw.useTest !== undefined) clip.useTest = raw.useTest
  // Text, sounds and comments move from recording time to project time. With one clip,
  // project time is outputTime, so each lands on exactly the frame it was on before.
  let overlays = Array.isArray(old.overlays) ? old.overlays : []
  let sounds = Array.isArray(old.sounds) ? old.sounds : []
  let moved = comments
  if (old.trim && Array.isArray(old.cuts) && Array.isArray(old.speeds)) {
    const t0 = Math.max(0, old.trim.start)
    const t1 = duration !== undefined ? Math.min(duration, old.trim.end) : old.trim.end
    const e = { trim: { start: t0, end: t1 }, cuts: old.cuts, speeds: old.speeds }
    const at = (t) => outputTime(e, Math.min(Math.max(t, t0), t1))
    // Text that was all in cut or trimmed footage never showed, and a sound there never
    // played: they're left out. (The old file is kept as a version when this is first saved.)
    overlays = overlays
      .map((o) => ({ ...o, start: at(o.start), end: at(o.end) }))
      .filter((o) => o.end - o.start > 1e-6)
    sounds = sounds.filter((c) => c.t >= t0 && c.t < t1 && !inSection(old.cuts, c.t)).map((c) => ({ ...c, t: at(c.t) }))
    moved = comments.map((c) => ({ ...c, t: typeof c.t === 'number' ? at(c.t) : c.t }))
  }
  const out = {
    version: 3,
    status,
    clips: [clip],
    edit: { overlays, sounds, music: normalizeMusic(old.music) },
    zoom: raw.zoom,
    look: raw.look,
    comments: moved,
  }
  if (typeof raw.revision === 'number') out.revision = raw.revision
  if (raw.updatedAt) out.updatedAt = raw.updatedAt
  return out
}

// After clips change (trimmed, cut, sped up, reordered, added or removed), moves the
// project's text, sounds, comments and markers so each stays on the footage it was on.
// `from` and `to` are { clips, edit, comments, markers? } with full clip edits. Things in a
// clip that was removed stay where that clip was. Returns { edit, comments, markers?, layers? }
// for `to` (markers and layers only when `to` has a list). Layers keep their length.
export function followFootage(from, to, opts = {}) {
  runsKept = new WeakMap()
  try {
    return follow(from, to, opts)
  } finally {
    runsKept = null
  }
}
function follow(from, to, opts) {
  const la = layout(from.clips)
  const lb = layout(to.clips)
  const keep = opts.keep ?? (() => false)
  const where = new Map(to.clips.map((c, i) => [c.id, i]))
  const fromIds = new Set(from.clips.map((c) => c.id))
  // A clip pasted in shows the same footage as the one it was copied from, but the original's footage isn't there.
  const copies = new Set(opts.copies)
  // Whether clip c still plays recording time r (inside its trim, not in a cut).
  const plays = (c, r) => r >= c.edit.trim.start - 1e-6 && r <= c.edit.trim.end + 1e-6 && !inSection(c.edit.cuts, r)
  // Where the footage at T plays now, or null when it no longer plays (trimmed or cut away).
  const playsNow = (index, r) => {
    const was = from.clips[index]
    const j = where.get(was.id)
    if (j !== undefined && plays(to.clips[j], r)) return projectTime(lb, to.clips, j, r)
    // Its footage went to a new clip of the same recording (a clip split in two, or a piece of
    // it moved somewhere else): follow it there.
    const k = to.clips.findIndex((c) => !fromIds.has(c.id) && !copies.has(c.id) && c.media === was.media && plays(c, r))
    return k >= 0 ? projectTime(lb, to.clips, k, r) : null
  }
  const map = (T) => {
    if (!(T >= 0)) return T
    // A time that didn't move keeps its exact value, so nothing drifts by rounding.
    const out = (v) => (Math.abs(v - T) < 1e-6 ? T : round6(v))
    const { index, r } = locate(la, from.clips, T)
    if (index < 0) return T
    const now = playsNow(index, r)
    if (now !== null) return out(now)
    const j = where.get(from.clips[index].id)
    if (j !== undefined) return out(projectTime(lb, to.clips, j, r))
    // The clip is gone: stay where it was, which is now where the next surviving clip starts.
    for (let k = index + 1; k < from.clips.length; k++) {
      const n = where.get(from.clips[k].id)
      if (n !== undefined) return out(lb.slots[n].start)
    }
    return out(lb.total)
  }
  // Text follows its footage. (Blur and spotlight boxes: followBox, below.)
  const followSpan = (kind, fromList) => (o) => {
    if (keep(kind, o)) return o
    const was = (fromList ?? []).find((x) => x.id === o.id) ?? o
    const len = was.end - was.start
    let start = map(was.start)
    let end = map(was.end)
    // Text that runs across clips follows them only while those clips still play in a row,
    // in the same order. Otherwise (a clip moved away or in between) it keeps its length.
    const a = locate(la, from.clips, was.start).index
    const b = locate(la, from.clips, Math.max(was.start, was.end - 1e-6)).index
    const spans = from.clips.slice(a, b + 1).map((c) => where.get(c.id))
    const together = spans.every((j, k) => j !== undefined && (k === 0 || j === spans[k - 1] + 1))
    const followed = together && end - start >= Math.min(0.1, len)
    if (!followed) end = round6(start + len)
    if (end > lb.total && lb.total > 0) {
      start = round6(Math.max(0, start - (end - lb.total)))
      end = round6(Math.max(start + Math.min(len, 0.1), lb.total))
    }
    return { ...o, start, end }
  }
  // Blur and spotlight boxes are pinned to the picture, so they follow it exactly: the box's
  // stretch is read every 1/60 s, and each run of its footage that still plays in one go keeps
  // its part of the box. Clips moved apart split it (a box that starts a frame before a join goes
  // with the clip it covers), and footage trimmed or cut away takes its part of the box with it,
  // so a blur never ends up over something else.
  const BOX_JOIN = 0.25 // seconds: runs this close together are one box
  // Most boxes sit on clips nobody touched: when every clip from a to b is as it was, in the same
  // order, the box only slides along with them, by this much. null when it needs the close look.
  const slid = (a, b) => {
    const i = locate(la, from.clips, a).index
    const n = locate(la, from.clips, b).index
    if (i < 0 || n < i || a < 0 || b > la.total) return null
    const j = where.get(from.clips[i].id)
    if (j === undefined) return null
    for (let k = i; k <= n; k++) if (to.clips[j + k - i]?.id !== from.clips[k].id || to.clips[j + k - i].edit !== from.clips[k].edit) return null
    return lb.slots[j].start - la.slots[i].start
  }
  // A box that ran right to the edge of its footage is still wanted when more of that footage is
  // shown (a clip dragged longer, part of a cut put back): the project time it now has to reach,
  // or null when nothing was added there. `way` is 1 for its end and -1 for its start. It stops
  // where the footage was already showing before.
  const grown = (T, way) => {
    const { index, r } = locate(la, from.clips, T)
    if (index < 0) return null
    const was = from.clips[index]
    const pieces = keptPieces(was.edit)
    const n = pieces.findIndex((p) => r >= p.a - 1e-6 && r <= p.b + 1e-6)
    if (n < 0) return null
    const edge = way > 0 ? pieces[n].b : pieces[n].a
    if (Math.abs(projectTime(la, from.clips, index, edge) - T) > 2 / 60) return null
    let j = where.get(was.id) ?? -1
    if (j < 0 || !plays(to.clips[j], r)) j = to.clips.findIndex((c) => !fromIds.has(c.id) && !copies.has(c.id) && c.media === was.media && plays(c, r))
    if (j < 0) return null
    const now = keptPieces(to.clips[j].edit).find((p) => r >= p.a - 1e-6 && r <= p.b + 1e-6)
    if (!now) return null
    const reach = way > 0 ? Math.min(now.b, pieces[n + 1]?.a ?? Infinity) : Math.max(now.a, pieces[n - 1]?.b ?? -Infinity)
    if ((reach - edge) * way < 1e-3) return null
    // Just inside the clip, so the time is this clip's own and not the next one's.
    return projectTime(lb, to.clips, j, r) + (outputTime(to.clips[j].edit, reach) - outputTime(to.clips[j].edit, r))
  }
  const followBox = (fromList) => {
    // Where each piece that plays begins: a clip, or its footage after a cut.
    const starts = to.clips.flatMap((c, i) => keptPieces(c.edit).map((p) => lb.slots[i].start + outputTime(c.edit, p.a)))
    const taken = new Set([...(fromList ?? []), ...(to.edit.boxes ?? [])].map((x) => x.id))
    return (o) => {
      if (keep('box', o)) return [o]
      const was = (fromList ?? []).find((x) => x.id === o.id) ?? o
      const keys = Array.isArray(was.keys) && was.keys.length ? was.keys : null
      const STEP = 1 / 60
      const last = Math.max(was.start, was.end - 1e-6)
      const by = slid(was.start, last)
      if (by !== null && (!keys || keys.every((k, i) => k.t >= was.start && k.t <= was.end && (i === 0 || k.t > keys[i - 1].t + 1e-5)))) {
        const t = (v) => (Math.abs(by) < 1e-6 ? v : round6(v + by))
        const own = keys?.map((k) => ({ t: round6(t(k.t)), x: r4(k.x), y: r4(k.y), w: r4(k.w), h: r4(k.h) }))
        return [{ ...o, start: t(was.start), end: t(was.end), ...(own ? { keys: own, x: own[0].x, y: own[0].y, w: own[0].w, h: own[0].h } : {}) }]
      }
      // Each sample: s, the time whose place it keeps; at, where its footage is looked up (inside
      // the stretch); old, whether it's one of the box's own keys.
      const pts = [{ s: last, at: last, old: false }]
      for (let s = was.start; s < last; s += STEP) pts.push({ s, at: s, old: false })
      for (const { start, end } of la.slots) for (const s of [start, end - 1e-6]) if (s > was.start && s < last) pts.push({ s, at: s, old: false })
      for (const k of keys ?? []) if (k.t >= was.start && k.t <= was.end) pts.push({ s: k.t, at: Math.min(k.t, last), old: true })
      pts.sort((p, q) => p.s - q.s || Number(q.old) - Number(p.old))
      const runs = []
      let run = null
      pts.forEach((p, i) => {
        const { index, r } = locate(la, from.clips, p.at)
        const now = index < 0 ? null : playsNow(index, r)
        if (now === null) return
        const t = Math.abs(now - p.at) < 1e-6 ? p.s : now + (p.s - p.at)
        const prev = run?.[run.length - 1]
        if (!prev || t < prev.t - 1e-3 || t - prev.t > BOX_JOIN) runs.push((run = []))
        run.push({ ...p, t, i })
      })
      let before = -Infinity // where the last stretch ends now
      const spans = runs.map((r) => {
        const a = r[0]
        const z = r[r.length - 1]
        let start = a.t
        let end = z.t + (was.end - z.s <= 2e-6 ? was.end - z.s : 0)
        // Where the footage was cut off, the box reaches right to the edge of its clip.
        if (a.i > 0) start = starts.find((x) => start >= x && start - x <= 2 * STEP) ?? start
        if (z.i < pts.length - 1) end = lb.slots.find((x) => end <= x.end + 1e-6 && x.end - end <= 2 * STEP)?.end ?? end
        // Each stretch can grow, not only the first: the clip after a join can be the one that starts earlier now.
        // Not one the stretch before it has already grown up to, nor the frame or so of a box that ends on a join.
        if (a.i === 0) start = grown(was.start, -1) ?? start
        else if (Math.abs(before - start) <= 2 * STEP) start = before
        else if (before < start && end - start >= 0.05) start = Math.max(before, grown(a.at, -1) ?? start)
        const more = grown(Math.min(z.at, last), 1)
        if (more !== null && more > end) end = more
        before = end
        const exact = (v, w) => (Math.abs(v - w) < 1e-6 ? w : round6(v))
        return { r, start: exact(start, was.start), end: exact(end, was.end) }
      })
      const longest = Math.max(0, ...spans.map((x) => x.end - x.start))
      const whole = was.end - was.start
      const kept = spans.filter((x) => x.end - x.start >= Math.min(0.02, whole / 2) && (x.end - x.start >= 0.05 || x.end - x.start === longest))
      // The longest part keeps the box's id (and stays selected); the others are new boxes.
      const main = kept.findIndex((x) => x.end - x.start === longest)
      return kept.map((x, n) => {
        let id = o.id
        for (let k = 2; n !== main && taken.has(id); k++) id = `${o.id}-${k}`
        taken.add(id)
        return { ...o, id, start: x.start, end: x.end, ...(keys ? runKeys(keys, x.r) : {}) }
      })
    }
  }
  // The keys for one run of a box's footage: its own keys there, and one on each side of a gap
  // and where the pace changes (a speed section starts or ends), so the box is where it was over
  // each piece that's left.
  const runKeys = (keys, samples) => {
    const pace = (i) => (samples[i + 1].t - samples[i].t) / (samples[i + 1].s - samples[i].s || 1e-9)
    const out = []
    samples.forEach((p, i) => {
      const gap = i === 0 || i === samples.length - 1 || samples[i - 1].i !== p.i - 1 || samples[i + 1].i !== p.i + 1
      const bend = !gap && samples[i + 1].s - p.s > 1e-4 && p.s - samples[i - 1].s > 1e-4 && Math.abs(pace(i) - pace(i - 1)) > 1e-3
      if (!gap && !bend && !p.old) return
      const b = keyedBox(keys, p.s)
      const k = { t: round6(p.t), x: r4(b.x), y: r4(b.y), w: r4(b.w), h: r4(b.h), old: p.old }
      const prev = out[out.length - 1]
      if (prev && Math.abs(prev.t - k.t) < 1e-6) out[out.length - 1] = { ...k, old: k.old || prev.old }
      else out.push(k)
    })
    // A key added at a gap that changes nothing (on the line between its neighbours, or holding
    // the same place as the next one at either end) is left out; the box's own keys all stay.
    const same = (p, q) => ['x', 'y', 'w', 'h'].every((f) => Math.abs(p[f] - q[f]) < 2e-4)
    const lean = out.filter((k, i) => {
      if (k.old || out.length === 1) return true
      if (i === 0) return !same(k, out[1])
      if (i === out.length - 1) return !same(k, out[i - 1])
      return !same(k, keyedBox([out[i - 1], out[i + 1]], k.t))
    })
    // A box that stays still has no key left: one keeps its place.
    const clean = (lean.length ? lean : out.slice(0, 1)).map(({ old: _old, ...k }) => k)
    return { keys: clean, x: clean[0].x, y: clean[0].y, w: clean[0].w, h: clean[0].h }
  }
  const overlays = to.edit.overlays.map(followSpan('overlay', from.edit.overlays))
  const sounds = to.edit.sounds.map((c) => {
    if (keep('sound', c)) return c
    const was = from.edit.sounds.find((x) => x.id === c.id) ?? c
    return { ...c, t: map(was.t) }
  })
  const comments = to.comments.map((c) => {
    const was = from.comments.find((x) => x.id === c.id) ?? c
    return { ...c, t: map(was.t) }
  })
  // Music tracks follow the moment they start on and keep their length (one at 0 stays at 0).
  const fromMusic = Array.isArray(from.edit.music) ? from.edit.music : []
  const music = Array.isArray(to.edit.music)
    ? to.edit.music.map((m) => {
        if (keep('music', m)) return m
        const was = fromMusic.find((x) => x.id === m.id) ?? m
        const start = was.start > 0 ? map(was.start) : was.start
        if (start === m.start && (was.end === undefined || round6(start + was.end - was.start) === m.end)) return m
        return { ...m, start, ...(was.end !== undefined ? { end: round6(start + was.end - was.start) } : {}) }
      })
    : to.edit.music
  // Detached clip audio follows the moment it starts on and keeps its length, like a layer.
  const fromAudio = Array.isArray(from.edit.audio) ? from.edit.audio : []
  const audio = Array.isArray(to.edit.audio)
    ? to.edit.audio.map((c) => {
        if (keep('audio', c)) return c
        const was = fromAudio.find((x) => x.id === c.id) ?? c
        const start = map(was.start)
        if (start === c.start && round6(start + was.end - was.start) === round6(c.end)) return c
        return { ...c, start, end: round6(start + was.end - was.start) }
      })
    : undefined
  const out = { edit: { ...to.edit, overlays, sounds, music, ...(Array.isArray(to.edit.boxes) ? { boxes: to.edit.boxes.flatMap(followBox(from.edit.boxes)) } : {}), ...(audio ? { audio } : {}) }, comments }
  // Layers follow the moment they start on and keep their length, inside the video.
  if (Array.isArray(to.layers)) {
    const fromLayers = Array.isArray(from.layers) ? from.layers : []
    out.layers = to.layers.map((l) => {
      if (keep('layer', l)) return l
      const was = fromLayers.find((x) => x.id === l.id) ?? l
      const len = was.end - was.start
      let start = map(was.start)
      if (start + len > lb.total && lb.total > 0) start = Math.max(0, lb.total - len)
      start = start === was.start ? start : round6(start)
      return start === l.start && round6(start + len) === round6(l.end) ? l : { ...l, start, end: round6(start + len) }
    })
  }
  if (Array.isArray(to.markers)) {
    const fromMarkers = Array.isArray(from.markers) ? from.markers : []
    out.markers = to.markers.map((m) => {
      const was = fromMarkers.find((x) => x.id === m.id) ?? m
      return { ...m, t: map(was.t) }
    })
  }
  return out
}
