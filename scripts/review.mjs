#!/usr/bin/env node
// The review agent's tool for reading and changing a video's edit spec safely.
//
//   node scripts/review.mjs list                 videos and their review status
//   node scripts/review.mjs show <name>          everything the agent needs to know (read only)
//   node scripts/review.mjs draft <name>         write an editable copy to projects/.review/<name>.json
//   node scripts/review.mjs apply <name>         check the copy, snapshot the old edit, save the new one
//   node scripts/review.mjs status <name> <s>    set the status (draft, in_review, changes_requested, approved)
//   node scripts/review.mjs search-audio <music|sound> <words>
//                                                find free Creative Commons music or sound effects
//   node scripts/review.mjs add-audio <music|sound> <words> <n>
//                                                add result n of that search to the sound library
//
// The spec format is in docs/edit-spec.md. Works with or without the editor running:
// an open editor notices the new revision and loads it. Older (version 1 and 2) projects are
// read as version 3, the way the editor opens them; `apply` writes version 3.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { CLIP_FITS, LAYER_FITS, LAYOUTS, assignTracks, clipRect, followFootage, frameBounds, isHiddenClick, layout, layoutBoxes, locate, migrateProject, normalizeLayer, openClip } from '../editor/src/sequence.js'

// DEMO_STUDIO_HOME: where the Mac app keeps your files.
const ROOT = process.env.DEMO_STUDIO_HOME || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJECTS = path.join(ROOT, 'projects')
const RECORDINGS = path.join(ROOT, 'recordings')
const DRAFTS = path.join(PROJECTS, '.review')
const STATUSES = ['draft', 'in_review', 'changes_requested', 'approved']
const IMAGE_KEPT = '__image_kept__' // stands in for a large background image in drafts
const CURSOR_SMOOTHINGS = ['off', 'smooth', 'smoother'] // editor/src/cursor.ts
const ZOOM_EASINGS = ['spring', 'smooth', 'snappy', 'linear'] // editor/src/zoom.ts
const AUDIO = path.join(ROOT, 'audio')
const LIBRARY = path.join(AUDIO, 'library.json')
const BUILTIN = ['click', 'favorite-click', 'pop', 'whoosh', 'ding']
// Text overlays: the looks the editor knows (editor/src/overlay.ts), and what it fills in when a field is left out.
const TEXT = {
  presets: { plain: 'white text with a soft shadow', dark: 'white text on a dark label', light: 'dark text on a light label' },
  weights: ['light', 'regular', 'bold'],
  // tracking: letter spacing in em (left out: 0).
  tracking: '-0.05 to 0.5 em of letter spacing, or leave it out',
  leading: '0.9 to 1.6, the line height, or leave it out',
  // font: a family name on this Mac, such as Helvetica Neue. Some have no light weight (Didot, Futura, Georgia, Optima).
  font: 'a font family on this Mac, or leave it out for the system font',
  aligns: ['left', 'center', 'right'],
  defaults: { size: 3, weight: 'bold', preset: 'dark', align: 'center', fadeIn: 0.3, fadeOut: 0.3 },
  // The ready-made titles (the Text button's menu). A template only marks how it was made;
  // 'lower-third' also shows the lines after the first one smaller (a place or role under a name).
  templates: { title: 'big centred title', 'lower-third': 'name and place label, low on the left', note: 'small note in the top corner' },
  // color: any #rrggbb (left out: the preset's own); these are the swatches the editor offers.
  colors: { '#ffffff': 'white', '#1a1a1f': 'black', '#5b5bf0': 'purple', '#ff8a3d': 'orange', '#38b6ff': 'blue' },
  // shadow: false takes away the soft shadow under plain text or around a label (left out: it has one).
  shadow: 'false for none, or leave it out',
  // caption: true marks an auto caption (the editor's Captions button, from the clip's speech).
  // lowercase: true shows the words in lowercase. Captions share one look: clean (preset plain,
  // size 3.4), boxed (preset dark, size 3) or bold (preset plain, size 5), all weight bold.
  caption: 'true on auto captions (made from the speech); keep it on a caption you edit',
  lowercase: 'true shows the text in lowercase, or leave it out',
  captionLooks: { clean: { preset: 'plain', size: 3.4, weight: 'bold' }, boxed: { preset: 'dark', size: 3, weight: 'bold' }, bold: { preset: 'plain', size: 5, weight: 'bold' } },
}
// Vlog tools (editor/src/vlog.ts): transitions on the join before a clip, colour, looks, fades.
const TRANSITIONS = ['dissolve', 'dip']
const COLOR_KEYS = ['brightness', 'contrast', 'saturation', 'warmth']
const LOOKS = ['none', 'warm', 'film', 'clean', 'cool', 'bw']

// Every sound an edit can use: the four built-in ones and everything in the sound library.
function availableSounds() {
  let lib = []
  try {
    lib = JSON.parse(fs.readFileSync(LIBRARY, 'utf8')).filter((i) => fs.existsSync(path.join(AUDIO, i.file)))
  } catch {}
  return [
    ...BUILTIN.map((b) => ({ id: `builtin/${b}`, title: b[0].toUpperCase() + b.slice(1), kind: 'sound' })),
    ...lib.map((i) => ({ id: `library/${i.file}`, title: i.title, kind: i.kind, duration: i.duration, ...(i.credit ? { credit: i.credit } : {}) })),
  ]
}

const die = (msg) => {
  console.error(msg)
  process.exit(1)
}
const checkName = (name) => {
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) die(`Bad video name: ${JSON.stringify(name)}`)
  return name
}
const specPath = (name) => path.join(PROJECTS, `${checkName(name)}.json`)
const draftPath = (name) => path.join(DRAFTS, `${checkName(name)}.json`)
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'))
const writeAtomic = (f, data) => {
  fs.mkdirSync(path.dirname(f), { recursive: true })
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(data, null, 2))
  fs.renameSync(`${f}.tmp`, f)
}

function recording(name) {
  const f = path.join(RECORDINGS, checkName(name), 'events.json')
  if (!fs.existsSync(f)) die(`No recording called "${name}" in recordings/.`)
  return readJson(f)
}
// A recording's events.json, or null when there's no such recording (layers can name any).
function maybeRecording(name) {
  if (typeof name !== 'string' || !name || name.includes('/') || name.includes('\\') || name.startsWith('.')) return null
  const f = path.join(RECORDINGS, name, 'events.json')
  try {
    return fs.existsSync(f) ? readJson(f) : null
  } catch {
    return null
  }
}
// Every recording in recordings/, briefly: what a layer can show.
function allRecordings() {
  if (!fs.existsSync(RECORDINGS)) return []
  return fs
    .readdirSync(RECORDINGS)
    .filter((n) => !n.startsWith('.'))
    .map((n) => [n, maybeRecording(n)])
    .filter(([, r]) => r)
    .map(([n, r]) => ({ media: n, ...brief(r) }))
}
const brief = (rec) => ({
  title: rec.source?.title,
  duration: rec.video.duration,
  width: rec.video.width,
  height: rec.video.height,
  shape: rec.video.width > rec.video.height * 1.05 ? 'landscape' : rec.video.height > rec.video.width * 1.05 ? 'portrait' : 'square',
  imported: rec.recorder === 'import',
  image: rec.source?.kind === 'image',
  hasSound: !!rec.video.hasAudio,
})

// The saved file as it is on disk (raw), and the project read as version 3 with every
// clip's edit filled in the way the editor opens it. `media` has each recording's events.json.
function load(name) {
  const f = specPath(name)
  if (!fs.existsSync(f)) die(`No saved edit for "${name}". Open it in the editor once so it gets saved.`)
  const raw = readJson(f)
  if (![1, 2, 3].includes(raw.version)) die(`Unknown spec version ${raw.version} in ${f}`)
  const legacy = raw.version !== 3
  const media = {}
  const names = legacy ? [name] : (Array.isArray(raw.clips) ? raw.clips : []).map((c) => String(c?.media))
  for (const m of names) media[m] = recording(m)
  // Layers can show any recording; one that's missing is reported by show and apply.
  if (!legacy && Array.isArray(raw.layers)) for (const l of raw.layers) if (typeof l?.media === 'string' && !media[l.media]) media[l.media] = maybeRecording(l.media) ?? undefined
  for (const k of Object.keys(media)) if (!media[k]) delete media[k]
  const spec = migrateProject(raw, name, legacy ? media[name].video.duration : undefined) ?? die(`${f} isn't a project file.`)
  if (!spec.clips.length) die(`"${name}" has no clips.`)
  spec.clips = spec.clips.map((c) => {
    const { useTest, edit } = openClip(c, media[c.media])
    // A clip without its own fit follows the project's (look.fill, left out: blur).
    return { ...c, edit, useTest, fit: CLIP_FITS.includes(c.fit) ? c.fit : CLIP_FITS.includes(spec.look?.fill) ? spec.look.fill : 'blur' }
  })
  if (typeof spec.revision !== 'number') spec.revision = 0
  return { raw, spec, media }
}

function snapshot(name, spec, label) {
  const dir = path.join(PROJECTS, `${name}.versions`)
  const nums = fs.existsSync(dir)
    ? fs
        .readdirSync(dir)
        .map((f) => f.match(/^v(\d+)\.json$/)?.[1])
        .filter(Boolean)
        .map(Number)
    : []
  const n = (nums.length ? Math.max(...nums) : 0) + 1
  writeAtomic(path.join(dir, `v${n}.json`), { n, label, createdAt: new Date().toISOString(), spec })
  return n
}

// The whole output frame in the recording area's fractions (boxes can go anywhere in it),
// rounded down to 4 places so a box right at the edge passes. The area takes the first clip's
// shape; the look's shape and padding set the frame around it.
function frameOf(spec, media) {
  const first = media[spec.clips?.[0]?.media]?.video
  if (!first) return { x0: 0, y0: 0, x1: 1, y1: 1 }
  const b = frameBounds(spec.look, first.width / first.height)
  const r4 = (v) => Math.round(v * 1e4) / 1e4
  return { x0: r4(b.x0), y0: r4(b.y0), x1: r4(b.x1), y1: r4(b.y1) }
}

// Everything that can be wrong with an edited spec, as plain sentences. `current` is the
// saved project (version 3, as load() reads it); `media` has the recordings it uses.
function problems(spec, current, media) {
  const out = []
  const num = (v) => typeof v === 'number' && Number.isFinite(v)
  const inRange = (v, lo, hi) => num(v) && v >= lo - 1e-6 && v <= hi + 1e-6
  if (spec.version !== 3) out.push('version must be 3')
  if (!STATUSES.includes(spec.status)) out.push(`status must be one of ${STATUSES.join(', ')}`)
  // Comments are only answered: never removed, added, reworded or moved.
  if (!Array.isArray(spec.comments)) out.push('comments must be a list')
  else {
    const ids = new Set(spec.comments.map((c) => c.id))
    for (const c of current.comments) if (!ids.has(c.id)) out.push(`comment "${c.text}" was removed; resolve it instead of deleting it`)
    spec.comments.forEach((c, i) => {
      const before = current.comments.find((x) => x.id === c.id)
      if (!before) out.push(`comments[${i}] is new; the agent only answers comments, it doesn't add them`)
      else if (c.text !== before.text || c.t !== before.t || c.x !== before.x || c.y !== before.y)
        out.push(`comments[${i}] changed its text or position; only resolved, reply and resolvedAt may change`)
    })
  }
  const sounds = new Set(availableSounds().map((s) => s.id))
  const soundOk = (id) => typeof id === 'string' && sounds.has(id)
  // A box may go anywhere in the output frame, padding included: in the recording area's
  // fractions that runs from F.x0 to F.x1 (below 0 and past 1 when the frame has padding).
  const F = frameOf(spec, media)
  const boxOk = (b) =>
    b && typeof b === 'object' && inRange(b.x, F.x0, F.x1) && inRange(b.y, F.y0, F.y1) && inRange(b.w, 0.02, F.x1 - F.x0) && inRange(b.h, 0.02, F.y1 - F.y0) && b.x + b.w <= F.x1 + 1e-3 && b.y + b.h <= F.y1 + 1e-3
  const inFrame = `inside the frame (x from ${F.x0} to ${F.x1}, y from ${F.y0} to ${F.y1}, x + w and y + h at most ${F.x1} and ${F.y1}; 0 to 1 is the recording area)`

  // Clips: recordings already in the project, in any order, each with its own edit in its
  // own recording time.
  if (!Array.isArray(spec.clips) || !spec.clips.length) return [...out, 'clips must be a list with at least one clip']
  const ids = new Set()
  spec.clips.forEach((c, i) => {
    const at = `clips[${i}]`
    if (!c || typeof c !== 'object') return out.push(`${at} must be an object`)
    if (typeof c.id !== 'string' || !c.id || ids.has(c.id)) out.push(`${at} needs its own id`)
    ids.add(c.id)
    if (typeof c.media !== 'string' || !media[c.media] || !current.clips.some((x) => x.media === c.media))
      return out.push(`${at}.media must be one of the recordings already in the project's clips (${[...new Set(current.clips.map((x) => x.media))].join(', ')}); new footage can't be added as a clip (show it as a layer instead)`)
    if (c.fit !== undefined && !CLIP_FITS.includes(c.fit)) out.push(`${at}.fit must be one of ${CLIP_FITS.join(', ')}`)
    if (c.useTest !== undefined && typeof c.useTest !== 'boolean') out.push(`${at}.useTest must be true or false`)
    if (c.cover !== undefined && (typeof c.cover !== 'object' || c.cover === null)) out.push(`${at}.cover must be an object`)
    // A device frame around the clip (editor/src/device.ts).
    if (c.device !== undefined && (!c.device || !['iphone', 'ipad'].includes(c.device.kind) || !['light', 'dark'].includes(c.device.color)))
      out.push(`${at}.device must be {kind: iphone or ipad, color: light or dark}, or left out`)
    // The clip's own box on the frame while it plays (left out = the whole recording area).
    // (A box left as it was passes, so a change of the frame's shape can't block other edits.)
    const keptBox = JSON.stringify(current.clips.find((x) => x.id === c.id)?.box) === JSON.stringify(c.box)
    if (c.box !== undefined && !keptBox && !boxOk(c.box)) out.push(`${at}.box must be {x, y, w, h} ${inFrame}, or left out`)
    const duration = media[c.media].video.duration
    const e = c.edit
    if (!e || typeof e !== 'object') return out.push(`${at}.edit is missing`)
    if (!e.trim || !inRange(e.trim.start, 0, duration) || !inRange(e.trim.end, 0, duration) || e.trim.end - e.trim.start < 0.1)
      out.push(`${at}.edit.trim must be {start, end} inside 0 to ${duration} with end after start`)
    if (!Array.isArray(e.splits) || e.splits.some((t) => !inRange(t, 0, duration))) out.push(`${at}.edit.splits must be times inside the recording`)
    // Clicks taken out (no ripple, no click sound, no auto zoom): recording times of clicks.
    if (e.hiddenClicks !== undefined && (!Array.isArray(e.hiddenClicks) || e.hiddenClicks.some((t) => !inRange(t, 0, duration))))
      out.push(`${at}.edit.hiddenClicks must be a list of click times inside the recording`)
    for (const key of ['cuts', 'speeds']) {
      if (!Array.isArray(e[key])) {
        out.push(`${at}.edit.${key} must be a list`)
        continue
      }
      e[key].forEach((s, k) => {
        if (typeof s.id !== 'string' || !inRange(s.start, 0, duration) || !inRange(s.end, 0, duration) || s.end <= s.start)
          out.push(`${at}.edit.${key}[${k}] needs an id and start < end inside the recording`)
        if (key === 'speeds' && !inRange(s.rate, 0.1, 16)) out.push(`${at}.edit.speeds[${k}].rate must be between 0.1 and 16`)
        if (key === 'speeds' && s.mute !== undefined && typeof s.mute !== 'boolean') out.push(`${at}.edit.speeds[${k}].mute must be true (its sound off, a time-lapse) or left out`)
      })
    }
    if (!Array.isArray(e.zooms)) out.push(`${at}.edit.zooms must be a list`)
    else
      e.zooms.forEach((z, k) => {
        if (typeof z.id !== 'string' || !inRange(z.t, 0, duration) || !inRange(z.x, 0, 1) || !inRange(z.y, 0, 1))
          out.push(`${at}.edit.zooms[${k}] needs an id, t inside the recording, and x, y between 0 and 1`)
        if (z.level !== undefined && !inRange(z.level, 0.5, 5)) out.push(`${at}.edit.zooms[${k}].level must be between 0.5 and 5 (below 1 zooms out)`)
        for (const f of ['easeIn', 'hold', 'easeOut']) if (z[f] !== undefined && !inRange(z[f], 0, 30)) out.push(`${at}.edit.zooms[${k}].${f} must be 0 or more seconds`)
        if (z.follow !== undefined && typeof z.follow !== 'boolean') out.push(`${at}.edit.zooms[${k}].follow must be true or false (left out: zoom.follow)`)
        // Pans: points the camera glides to during the zoom's hold, at the same zoom level.
        if (z.pans !== undefined) {
          if (!Array.isArray(z.pans)) return out.push(`${at}.edit.zooms[${k}].pans must be a list`)
          const hold = z.hold ?? spec.zoom?.hold ?? 1
          const seen = new Set()
          z.pans.forEach((q, j) => {
            const pat = `${at}.edit.zooms[${k}].pans[${j}]`
            if (!q || typeof q !== 'object') return out.push(`${pat} must be an object`)
            if (typeof q.id !== 'string' || !q.id || seen.has(q.id)) out.push(`${pat} needs its own id`)
            seen.add(q.id)
            if (!inRange(q.t, z.t, z.t + hold)) out.push(`${pat}.t must be inside the zoom's hold (${z.t} to ${Math.round((z.t + hold) * 1000) / 1000})`)
            if (!inRange(q.x, 0, 1) || !inRange(q.y, 0, 1)) out.push(`${pat} needs x and y between 0 and 1`)
            if (q.glide !== undefined && !inRange(q.glide, 0, 10)) out.push(`${pat}.glide must be 0 to 10 seconds`)
          })
        }
      })
    if (e.clickSound !== undefined) {
      const k = e.clickSound
      if (typeof k?.on !== 'boolean' || !soundOk(k.sound) || !inRange(k.volume, 0, 2))
        out.push(`${at}.edit.clickSound must be {on: true/false, sound: one listed by show, volume 0 to 2}`)
    }
    if (e.videoSound !== undefined) {
      const v = e.videoSound
      if (typeof v?.on !== 'boolean' || !inRange(v.volume, 0, 8)) out.push(`${at}.edit.videoSound must be {on: true/false, volume 0 to 8 (1 is as recorded)}`)
    }
    // A recorder take's mic.wav and system.wav, and the shortcuts taken out (no pill).
    for (const k of ['micSound', 'systemSound']) {
      const v = e[k]
      if (v !== undefined && (typeof v?.on !== 'boolean' || !inRange(v.volume, 0, 1))) out.push(`${at}.edit.${k} must be {on: true/false, volume 0 to 1}`)
    }
    if (e.hiddenKeys !== undefined && (!Array.isArray(e.hiddenKeys) || e.hiddenKeys.some((t) => !inRange(t, 0, duration))))
      out.push(`${at}.edit.hiddenKeys must be a list of shortcut times inside the recording`)
    // Its sound was detached into edit.audio blocks (the clip's own sound stays off).
    if (e.soundDetached !== undefined && e.soundDetached !== true) out.push(`${at}.edit.soundDetached must be true (its sound plays from edit.audio blocks), or left out`)
    // Noise reduction on the clip's sound in the export.
    if (c.cleanVoice !== undefined && typeof c.cleanVoice !== 'boolean') out.push(`${at}.cleanVoice must be true or false`)
    // Its colour: whole numbers -100 to 100, 0 (or left out) changes nothing.
    if (c.color !== undefined) {
      if (!c.color || typeof c.color !== 'object') out.push(`${at}.color must be an object`)
      else
        for (const [k, v] of Object.entries(c.color))
          if (!COLOR_KEYS.includes(k) || !inRange(v, -100, 100)) out.push(`${at}.color may only have ${COLOR_KEYS.join(', ')}, each -100 to 100`)
    }
    // How the join before this clip looks; the first clip has no join before it.
    if (c.transition !== undefined) {
      const t = c.transition
      if (i === 0) out.push(`${at}.transition: the first clip has no join before it (use fades for the start of the video)`)
      else if (!t || !(t.kind === 'cut' || (TRANSITIONS.includes(t.kind) && inRange(t.duration, 0.1, 3))))
        out.push(`${at}.transition must be {kind: ${TRANSITIONS.join(' or ')}, duration 0.1 to 3 seconds} or {kind: "cut"} (with sound shifts), or left out for a straight cut`)
      // J- and L-cuts: the sound of the clip after starts early / of the clip before runs on.
      for (const k of ['soundEarly', 'soundLate']) if (t?.[k] !== undefined && !inRange(t[k], 0, 2)) out.push(`${at}.transition.${k} must be 0 to 2 seconds`)
      if (t?.kind === 'cut' && !(t.soundEarly > 0 || t.soundLate > 0)) out.push(`${at}.transition: a "cut" needs soundEarly or soundLate (or leave the transition out)`)
    }
    if (c.endScreen !== undefined && typeof c.endScreen !== 'boolean') out.push(`${at}.endScreen must be true or left out`)
  })
  if (spec.fades !== undefined) {
    const f = spec.fades
    if (!f || typeof f !== 'object' || (f.in !== undefined && !inRange(f.in, 0, 5)) || (f.out !== undefined && !inRange(f.out, 0, 5)))
      out.push('fades must be {in, out}, each 0 to 5 seconds (0 or left out: no fade)')
  }
  if (spec.loudness !== undefined && typeof spec.loudness !== 'boolean') out.push('loudness must be true or false (left out: true)')
  if (spec.look?.grade !== undefined && !LOOKS.includes(spec.look.grade)) out.push(`look.grade must be one of ${LOOKS.join(', ')}`)
  if (spec.look?.gradeStrength !== undefined && !inRange(spec.look.gradeStrength, 0, 100)) out.push('look.gradeStrength must be 0 to 100 (percent; left out: 100)')
  if (spec.look?.grain !== undefined && typeof spec.look.grain !== 'boolean') out.push('look.grain must be true or false')
  if (spec.look?.fill !== undefined && !CLIP_FITS.includes(spec.look.fill)) out.push(`look.fill must be one of ${CLIP_FITS.join(', ')} (left out: blur)`)
  if (spec.look?.endColor !== undefined && !(typeof spec.look.endColor === 'string' && /^#[0-9a-f]{6}$/i.test(spec.look.endColor))) out.push('look.endColor must be a colour like "#f4c9cf"')
  // The drawn cursor (editor/src/cursor.ts) and the zoom defaults (editor/src/zoom.ts).
  const cur = spec.look?.cursor
  if (cur !== undefined) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur)) out.push('look.cursor must be { smoothing, size, hideIdle, press }')
    else {
      const extra = Object.keys(cur).filter((k) => !['smoothing', 'size', 'hideIdle', 'press'].includes(k))
      if (extra.length) out.push(`look.cursor has unknown fields: ${extra.join(', ')}`)
      if (cur.smoothing !== undefined && !CURSOR_SMOOTHINGS.includes(cur.smoothing)) out.push(`look.cursor.smoothing must be one of ${CURSOR_SMOOTHINGS.join(', ')}`)
      if (cur.size !== undefined && !inRange(cur.size, 0.5, 3)) out.push('look.cursor.size must be between 0.5 and 3')
      for (const f of ['hideIdle', 'press']) if (cur[f] !== undefined && typeof cur[f] !== 'boolean') out.push(`look.cursor.${f} must be true or false`)
    }
  }
  // Shortcut pills (editor/src/recorder.ts).
  const keys = spec.look?.keys
  if (keys !== undefined) {
    if (!keys || typeof keys !== 'object' || Array.isArray(keys)) out.push('look.keys must be { show, size }')
    else {
      const extra = Object.keys(keys).filter((k) => !['show', 'size'].includes(k))
      if (extra.length) out.push(`look.keys has unknown fields: ${extra.join(', ')}`)
      if (keys.show !== undefined && typeof keys.show !== 'boolean') out.push('look.keys.show must be true or false')
      if (keys.size !== undefined && !inRange(keys.size, 0.5, 2)) out.push('look.keys.size must be between 0.5 and 2')
    }
  }
  if (spec.zoom !== undefined) {
    const z = spec.zoom
    if (!z || typeof z !== 'object') out.push('zoom must be an object')
    else {
      if (z.easing !== undefined && !ZOOM_EASINGS.includes(z.easing)) out.push(`zoom.easing must be one of ${ZOOM_EASINGS.join(', ')}`)
      if (z.follow !== undefined && typeof z.follow !== 'boolean') out.push('zoom.follow must be true or false')
      if (z.enabled !== undefined && typeof z.enabled !== 'boolean') out.push('zoom.enabled must be true or false')
      if (z.level !== undefined && !inRange(z.level, 0.5, 5)) out.push('zoom.level must be between 0.5 and 5 (below 1 zooms out)')
      for (const f of ['easeIn', 'hold', 'easeOut']) if (z[f] !== undefined && !inRange(z[f], 0, 30)) out.push(`zoom.${f} must be 0 or more seconds`)
    }
  }
  if (out.length) return out
  const total = layout(spec.clips).total
  if (!(total > 0)) return [...out, 'the clips leave nothing to play']

  // The project's own edit, in project time (0 to the length of the finished video).
  const e = spec.edit
  if (!e || typeof e !== 'object') return [...out, 'edit is missing']
  if (!Array.isArray(e.sounds)) out.push('edit.sounds must be a list')
  else
    e.sounds.forEach((c, i) => {
      if (typeof c.id !== 'string' || !inRange(c.t, 0, total)) out.push(`edit.sounds[${i}] needs an id and t inside the video (0 to ${total.toFixed(2)})`)
      if (!soundOk(c.sound)) out.push(`edit.sounds[${i}].sound must be one of the sounds listed by show`)
      if (!inRange(c.volume, 0, 2)) out.push(`edit.sounds[${i}].volume must be between 0 and 2`)
    })
  // Music: a list of tracks in project time, each from `start` to `end` (left out: the end).
  if (e.music !== undefined && !Array.isArray(e.music)) out.push('edit.music must be a list of tracks ([] for none)')
  else {
    const seen = new Set()
    ;(e.music ?? []).forEach((m, i) => {
      const at = `edit.music[${i}]`
      if (!m || typeof m !== 'object') return out.push(`${at} must be an object`)
      if (typeof m.id !== 'string' || !m.id || seen.has(m.id)) out.push(`${at} needs its own id`)
      seen.add(m.id)
      if (!soundOk(m.sound)) out.push(`${at}.sound must be one of the sounds listed by show`)
      if (!inRange(m.start, 0, total)) out.push(`${at}.start must be inside the video (0 to ${total.toFixed(2)})`)
      if (m.end !== undefined && !(inRange(m.end, 0, total + 1e-3) && m.end > m.start)) out.push(`${at}.end must be after its start and at most ${total.toFixed(2)}, or left out (to the end)`)
      if (!inRange(m.volume, 0, 2)) out.push(`${at}.volume must be between 0 and 2`)
      for (const k of ['fadeIn', 'fadeOut', 'offset']) if (!inRange(m[k], 0, 3600)) out.push(`${at}.${k} must be 0 or more seconds`)
    })
  }
  if (!Array.isArray(e.overlays)) out.push('edit.overlays must be a list')
  else {
    const seen = new Set()
    e.overlays.forEach((o, i) => {
      const at = `edit.overlays[${i}]`
      if (!o || typeof o !== 'object') return out.push(`${at} must be an object`)
      if (typeof o.id !== 'string' || !o.id || seen.has(o.id)) out.push(`${at} needs its own id`)
      seen.add(o.id)
      if (!inRange(o.start, 0, total) || !inRange(o.end, 0, total) || !(o.end > o.start))
        out.push(`${at} needs start < end inside the video (0 to ${total.toFixed(2)})`)
      if (typeof o.text !== 'string' || !o.text.trim()) out.push(`${at}.text must have some words in it`)
      // Text can go anywhere in the frame, out into the padding too (like boxes).
      if (!inRange(o.x, F.x0, F.x1) || !inRange(o.y, F.y0, F.y1)) out.push(`${at} needs x and y inside the frame (x from ${F.x0} to ${F.x1}, y from ${F.y0} to ${F.y1}; 0 to 1 is the recording area)`)
      if (o.preset !== undefined && !(o.preset in TEXT.presets)) out.push(`${at}.preset must be one of ${Object.keys(TEXT.presets).join(', ')}`)
      if (o.weight !== undefined && !TEXT.weights.includes(o.weight) && !inRange(o.weight, 100, 900)) out.push(`${at}.weight must be one of ${TEXT.weights.join(', ')}, or a number from 100 (thinnest) to 900`)
      if (o.tracking !== undefined && !inRange(o.tracking, -0.05, 0.5)) out.push(`${at}.tracking must be -0.05 to 0.5 (letter spacing in em), or left out`)
      if (o.leading !== undefined && !inRange(o.leading, 0.9, 1.6)) out.push(`${at}.leading must be 0.9 to 1.6 (line height), or left out`)
      if (o.font !== undefined && !(typeof o.font === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} .-]{0,59}$/u.test(o.font))) out.push(`${at}.font must be a font's family name (letters, numbers, spaces, dots and dashes), or left out`)
      if (o.align !== undefined && !TEXT.aligns.includes(o.align)) out.push(`${at}.align must be one of ${TEXT.aligns.join(', ')}`)
      if (o.size !== undefined && !inRange(o.size, 0.5, 20)) out.push(`${at}.size must be between 0.5 and 20 (percent of the video's width)`)
      for (const k of ['fadeIn', 'fadeOut']) if (o[k] !== undefined && !inRange(o[k], 0, 5)) out.push(`${at}.${k} must be 0 to 5 seconds`)
      if (o.template !== undefined && !(o.template in TEXT.templates)) out.push(`${at}.template must be one of ${Object.keys(TEXT.templates).join(', ')}, or left out`)
      if (o.color !== undefined && !(typeof o.color === 'string' && /^#[0-9a-f]{6}$/i.test(o.color))) out.push(`${at}.color must be a colour like "#ffffff", or left out`)
      if (o.shadow !== undefined && o.shadow !== false) out.push(`${at}.shadow must be false (no shadow), or left out (a shadow)`)
      if (o.caption !== undefined && o.caption !== true) out.push(`${at}.caption must be true (an auto caption), or left out`)
      if (o.lowercase !== undefined && o.lowercase !== true) out.push(`${at}.lowercase must be true (shown in lowercase), or left out`)
    })
  }
  // Blurs go in edit.boxes; a list anywhere else would be quietly left out of the video.
  if (e.blurs !== undefined) out.push('edit.blurs is not a list Demo Studio reads: put blurs in edit.boxes with kind "blur" (see docs/edit-spec.md, Blur and spotlight boxes)')
  // Blur and spotlight boxes (editor/src/masks.ts): project time, and a box on the clip's picture.
  if (e.boxes !== undefined) {
    if (!Array.isArray(e.boxes)) out.push('edit.boxes must be a list')
    else {
      const seen = new Set()
      e.boxes.forEach((m, i) => {
        const at = `edit.boxes[${i}]`
        if (!m || typeof m !== 'object') return out.push(`${at} must be an object`)
        if (typeof m.id !== 'string' || !m.id || seen.has(m.id)) out.push(`${at} needs its own id`)
        seen.add(m.id)
        if (!['blur', 'spotlight'].includes(m.kind)) out.push(`${at}.kind must be blur or spotlight`)
        if (!inRange(m.start, 0, total) || !inRange(m.end, 0, total) || !(m.end > m.start)) out.push(`${at} needs start < end inside the video (0 to ${total.toFixed(2)})`)
        const placed = (b) => inRange(b.x, -1, 2) && inRange(b.y, -1, 2) && inRange(b.w, 0.01, 3) && inRange(b.h, 0.01, 3)
        if (!placed(m)) out.push(`${at} needs x, y, w, h as fractions of the clip's picture (0 to 1 is the picture)`)
        const blurOnly = ['shape', 'amount', 'feather', 'keys'].filter((k) => m[k] !== undefined)
        if (m.kind !== 'blur' && blurOnly.length) out.push(`${at}: ${blurOnly.join(', ')} are for a blur only`)
        if (m.shape !== undefined && !['rect', 'ellipse', 'pill', 'heart', 'star', 'flower', 'cloud'].includes(m.shape)) out.push(`${at}.shape must be rect, ellipse, pill, heart, star, flower or cloud (left out: rect)`)
        if (m.amount !== undefined && !inRange(m.amount, 1, 100)) out.push(`${at}.amount must be 1 to 100, the blur's radius as a percent of the box's shorter side (left out: 15; a label wants about 35)`)
        if (m.feather !== undefined && !inRange(m.feather, 0, 1)) out.push(`${at}.feather must be 0 to 1, the soft edge outside the box as a fraction of its shorter side (left out: 0.25, or 0.08 for a heart, star, flower or cloud)`)
        if (m.keys !== undefined) {
          if (!Array.isArray(m.keys) || !m.keys.length) out.push(`${at}.keys must be a list of { t, x, y, w, h } (or left out)`)
          else
            m.keys.forEach((k, j) => {
              const kat = `${at}.keys[${j}]`
              if (!k || typeof k !== 'object') return out.push(`${kat} must be an object`)
              if (!inRange(k.t, 0, total)) out.push(`${kat}.t must be a time inside the video (0 to ${total.toFixed(2)})`)
              else if (j > 0 && !(k.t > m.keys[j - 1].t)) out.push(`${kat}.t must come after the key before it (keys in time order, one per moment)`)
              if (!placed(k)) out.push(`${kat} needs x, y, w, h as fractions of the clip's picture (0 to 1 is the picture)`)
            })
        }
      })
    }
  }
  // Detached clip audio (editor/src/detach.ts): a clip's sound as blocks of their own, in project
  // time, each playing its recording from offset at rate.
  if (e.audio !== undefined) {
    if (!Array.isArray(e.audio)) out.push('edit.audio must be a list')
    else {
      const seen = new Set()
      e.audio.forEach((c, i) => {
        const at = `edit.audio[${i}]`
        if (!c || typeof c !== 'object') return out.push(`${at} must be an object`)
        if (typeof c.id !== 'string' || !c.id || seen.has(c.id)) out.push(`${at} needs its own id`)
        seen.add(c.id)
        const rec = media[c.media] ?? maybeRecording(c.media)
        if (!rec) return out.push(`${at}.media must be a recording in recordings/`)
        if (!inRange(c.start, 0, total) || !num(c.end) || !(c.end > c.start)) out.push(`${at} needs start inside the video (0 to ${total.toFixed(2)}) and end after it`)
        if (!inRange(c.offset, 0, rec.video.duration)) out.push(`${at}.offset must be inside its recording (0 to ${rec.video.duration})`)
        if (!inRange(c.rate, 0.1, 16)) out.push(`${at}.rate must be between 0.1 and 16`)
        if (!inRange(c.volume, 0, 8)) out.push(`${at}.volume must be between 0 and 8 (1 is as recorded)`)
        for (const k of ['fadeIn', 'fadeOut']) if (c[k] !== undefined && !inRange(c[k], 0, c.end - c.start)) out.push(`${at}.${k} must be between 0 and its length, or left out (no fade)`)
        if (c.muted !== undefined && c.muted !== true) out.push(`${at}.muted must be true, or left out (it plays)`)
        if (c.track !== undefined && !['mic', 'system'].includes(c.track)) out.push(`${at}.track must be mic or system (a take's sound file), or left out (the video's own sound)`)
      })
    }
  }
  // Markers are the editor's own bookmarks (dropped with M): they follow their footage by
  // themselves, but the agent doesn't add, remove or move them.
  if (spec.markers !== undefined && !Array.isArray(spec.markers)) out.push('markers must be a list')
  else if (JSON.stringify(spec.markers ?? []) !== JSON.stringify(current.markers ?? [])) out.push("markers are the editor's bookmarks; leave them as they are")
  // Layers: recordings shown on top of the main sequence, in project time and a box on the frame.
  if (spec.layers !== undefined) {
    if (!Array.isArray(spec.layers)) out.push('layers must be a list')
    else {
      const seen = new Set()
      spec.layers.forEach((l, i) => {
        const at = `layers[${i}]`
        if (!l || typeof l !== 'object') return out.push(`${at} must be an object`)
        if (typeof l.id !== 'string' || !l.id || seen.has(l.id)) out.push(`${at} needs its own id`)
        seen.add(l.id)
        const rec = media[l.media] ?? maybeRecording(l.media)
        if (!rec) return out.push(`${at}.media must be a recording in recordings/ (show lists them under recordings)`)
        if (!inRange(l.start, 0, total) || !num(l.end) || !(l.end > l.start + 0.05)) out.push(`${at} needs start inside the video (0 to ${total.toFixed(2)}) and end after it`)
        if (l.end > total + 1e-3) out.push(`${at}.end must be at most the video's length (${total.toFixed(2)}); layers don't make the video longer`)
        if (l.offset !== undefined && !inRange(l.offset, 0, rec.video.duration)) out.push(`${at}.offset must be inside its recording (0 to ${rec.video.duration})`)
        if (l.rate !== undefined && !inRange(l.rate, 0.1, 16)) out.push(`${at}.rate must be between 0.1 and 16`)
        if (l.layout !== undefined && !LAYOUTS.includes(l.layout)) out.push(`${at}.layout must be one of ${LAYOUTS.join(', ')}`)
        if (l.box === undefined && l.layout === undefined) out.push(`${at} needs a box, or a layout to make one`)
        const was = (current.layers ?? []).find((x) => x.id === l.id)
        const kept = (k) => !!was && JSON.stringify(was[k]) === JSON.stringify(l[k])
        if (l.box !== undefined && !kept('box') && !boxOk(l.box)) out.push(`${at}.box must be {x, y, w, h} ${inFrame}`)
        if (l.mainBox !== undefined && l.mainBox !== null && !kept('mainBox') && !boxOk(l.mainBox)) out.push(`${at}.mainBox must be {x, y, w, h} ${inFrame}, or left out`)
        if (l.fit !== undefined && !LAYER_FITS.includes(l.fit)) out.push(`${at}.fit must be one of ${LAYER_FITS.join(', ')}`)
        if (l.track !== undefined && !(Number.isInteger(l.track) && l.track >= 0 && l.track <= 50)) out.push(`${at}.track must be a whole number from 0 (just above the main video) to 50`)
        if (l.radius !== undefined && !inRange(l.radius, 0, 20)) out.push(`${at}.radius must be 0 to 20 (percent of the frame's width)`)
        if (l.shadow !== undefined && !inRange(l.shadow, 0, 1)) out.push(`${at}.shadow must be 0 to 1`)
        if (l.opacity !== undefined && !inRange(l.opacity, 0, 1)) out.push(`${at}.opacity must be 0 to 1`)
        if (l.color !== undefined && (!l.color || typeof l.color !== 'object' || !Object.entries(l.color).every(([k, v]) => COLOR_KEYS.includes(k) && inRange(v, -100, 100))))
          out.push(`${at}.color may only have ${COLOR_KEYS.join(', ')}, each -100 to 100`)
        if (l.sound !== undefined && (typeof l.sound !== 'object' || typeof l.sound.on !== 'boolean' || !inRange(l.sound.volume, 0, 1)))
          out.push(`${at}.sound must be {on: true/false, volume 0 to 1}`)
        // A camera bubble plays in step with a take that's one of the clips.
        if (l.follow !== undefined && (!l.follow || typeof l.follow !== 'object' || !spec.clips.some((c) => c.media === l.follow.media) || !inRange(l.follow.start, 0, 3600)))
          out.push(`${at}.follow must be {media: one of the clips' recordings, start: 0 or more seconds}, or left out`)
      })
    }
  }
  return out
}

// A draft's layers as they'll be saved: a layer given a layout but no box gets that layout's
// boxes (and fit, corners and shadow where it didn't say), and every field is filled in.
function fillLayers(spec, media) {
  if (!Array.isArray(spec.layers)) return
  const first = media[spec.clips[0].media].video
  const area = first.width / first.height
  spec.layers = spec.layers.map((l) => {
    if (l.box !== undefined || !LAYOUTS.includes(l.layout)) return normalizeLayer(l, spec.clips) ?? l
    const rec = media[l.media] ?? maybeRecording(l.media)
    const b = layoutBoxes(l.layout, area, rec.video.width / rec.video.height)
    const made = { fit: b.fit, radius: b.radius, shadow: b.shadow, ...l, box: b.box }
    if (b.mainBox && l.mainBox === undefined) made.mainBox = b.mainBox
    if (!b.mainBox) delete made.mainBox
    return normalizeLayer(made, spec.clips) ?? l
  })
}

// Where a comment is: which clip, the recording time there, and its spot on that clip's
// picture (null when the spot is outside it, on the blurred fill or the bars).
function onClip(spec, media, lay, c) {
  const { index, r } = locate(lay, spec.clips, c.t)
  const clip = spec.clips[index]
  if (!clip) return {}
  const first = media[spec.clips[0].media].video
  const v = media[clip.media].video
  const rect = clipRect(first.width / first.height, v.width / v.height, clip.fit ?? spec.look?.fill)
  const round = (n) => Math.round(n * 1000) / 1000
  const x = (c.x - rect.x) / rect.w
  const y = (c.y - rect.y) / rect.h
  const inside = typeof c.x === 'number' && typeof c.y === 'number' && x >= 0 && x <= 1 && y >= 0 && y <= 1
  return { clip: index + 1, clipId: clip.id, recordingTime: round(r), spotOnClip: inside ? { x: round(x), y: round(y) } : null }
}

const [cmd, name, arg] = process.argv.slice(2)

if (cmd === 'list') {
  const files = fs.existsSync(PROJECTS) ? fs.readdirSync(PROJECTS).filter((f) => f.endsWith('.json') && !f.startsWith('.')) : []
  if (!files.length) console.log('No saved edits yet.')
  for (const f of files.sort()) {
    const spec = readJson(path.join(PROJECTS, f))
    const open = (spec.comments ?? []).filter((c) => !c.resolved).length
    const clips = spec.version === 3 && Array.isArray(spec.clips) ? spec.clips.length : 1
    console.log(`${f.replace(/\.json$/, '')}\t${spec.status ?? 'draft'}\trevision ${spec.revision ?? 0}\t${clips} clip${clips === 1 ? '' : 's'}\t${open} open comment${open === 1 ? '' : 's'}`)
  }
} else if (cmd === 'show') {
  const { spec, media } = load(name)
  const lay = layout(spec.clips)
  const shown = structuredClone(spec)
  if (typeof shown.look?.image === 'string' && shown.look.image.length > 200) shown.look.image = `<background image, ${Math.round(shown.look.image.length / 1024)} KB>`
  const round = (n) => Math.round(n * 1000) / 1000
  console.log(
    JSON.stringify(
      {
        name,
        length: round(lay.total),
        // Where boxes (a clip's box, a layer's box and mainBox) can go: the whole output frame,
        // in the recording area's fractions. 0 to 1 is the recording area; past it is the
        // frame's padding.
        frame: frameOf(spec, media),
        clips: spec.clips.map((c, i) => {
          const rec = media[c.media]
          return {
            clip: i + 1,
            id: c.id,
            media: c.media,
            plays: { from: round(lay.slots[i].start), to: round(lay.slots[i].end) },
            ...(c.box ? { box: c.box } : {}),
            ...(c.device ? { device: c.device } : {}),
            sound: c.edit.videoSound ?? { on: true, volume: 1 },
            ...(c.edit.soundDetached ? { soundDetached: "its sound plays from clipAudio blocks" } : {}),
            ...(c.cleanVoice ? { cleanVoice: true } : {}),
            ...(c.color ? { color: c.color } : {}),
            ...(i > 0 ? { joinBefore: c.transition ?? 'straight cut' } : {}),
            recording: {
              duration: rec.video.duration,
              width: rec.video.width,
              height: rec.video.height,
              fps: rec.video.fps,
              app: rec.source?.app,
              title: rec.source?.title,
              imported: rec.recorder === 'import',
              image: rec.source?.kind === 'image',
              hasSound: !!rec.video.hasAudio,
              // A recorder take's extras (docs/recorder-events.md): its sound files, camera and shortcuts.
              ...(Array.isArray(rec.audio) && rec.audio.length ? { soundFiles: rec.audio.map((a) => ({ source: a.source, start: a.start, duration: a.duration })) } : {}),
              ...(rec.camera ? { camera: { start: rec.camera.start, duration: rec.camera.duration } } : {}),
            },
            ...(Array.isArray(rec.audio) && rec.audio.length
              ? { takeSound: Object.fromEntries(rec.audio.map((a) => [a.source, c.edit[a.source === 'mic' ? 'micSound' : 'systemSound'] ?? { on: true, volume: 1 }])) }
              : {}),
            ...(Array.isArray(rec.keys) && rec.keys.length
              ? { shortcuts: rec.keys.map((k) => ({ t: k.t, label: k.label, ...((c.edit.hiddenKeys ?? []).some((x) => Math.round(x * 1000) === Math.round(k.t * 1000)) ? { hidden: true } : {}) })) }
              : {}),
            clicks: rec.events
              .filter((e) => e.type === 'down')
              .map((e) => ({ t: e.t, x: e.x, y: e.y, ...(isHiddenClick(c.edit, e.t) ? { hidden: true } : {}) })),
          }
        }),
        sounds: availableSounds(),
        textOverlays: spec.edit.overlays.map((o) => ({
          id: o.id,
          start: o.start,
          end: o.end,
          text: o.text,
          x: o.x,
          y: o.y,
          weight: o.weight ?? TEXT.defaults.weight,
          ...(o.tracking ? { tracking: o.tracking } : {}),
          ...(o.leading ? { leading: o.leading } : {}),
          ...(o.font ? { font: o.font } : {}),
          preset: o.preset ?? TEXT.defaults.preset,
          ...(o.template ? { template: o.template } : {}),
          ...(o.color ? { color: o.color } : {}),
          ...(o.shadow === false ? { shadow: false } : {}),
          ...(o.caption === true ? { caption: true } : {}),
          ...(o.lowercase === true ? { lowercase: true } : {}),
          ...(o.start >= lay.total ? { note: 'never shows: it starts after the video ends' } : {}),
        })),
        textStyles: TEXT,
        // Blur hides what's under the box; spotlight dims everything outside it. x, y, w, h are
        // fractions of the clip's picture, so zooms move the box with the picture.
        // A blur can be an oval (shape), stronger or weaker (amount), softer (feather), and move
        // between keys (straight lines, held before the first and after the last).
        boxes: (spec.edit.boxes ?? []).map((m) => ({
          id: m.id, kind: m.kind, start: m.start, end: m.end, x: m.x, y: m.y, w: m.w, h: m.h,
          ...(m.kind === 'blur' ? { shape: m.shape ?? 'rect', amount: m.amount ?? 15, feather: m.feather ?? 0.25 } : {}),
          ...(m.keys ? { keys: m.keys } : {}),
        })),
        // Clips' sound detached into blocks: each plays its recording from `recordingFrom` at `rate`.
        clipAudio: (spec.edit.audio ?? []).map((c) => ({ id: c.id, media: c.media, plays: { from: c.start, to: c.end }, recordingFrom: c.offset, rate: c.rate, volume: c.volume, ...(c.fadeIn ? { fadeIn: c.fadeIn } : {}), ...(c.fadeOut ? { fadeOut: c.fadeOut } : {}), ...(c.muted ? { muted: true } : {}), ...(c.track ? { track: c.track } : {}) })),
        finish: {
          fades: spec.fades ?? {},
          loudness: spec.loudness !== false ? 'evened out to -14 LUFS on export' : 'as mixed',
          look: spec.look?.grade ?? 'none',
          looks: LOOKS,
          transitions: TRANSITIONS,
          colorKeys: COLOR_KEYS,
        },
        layers: assignTracks(spec.layers ?? []).map((l, i) => ({
          layer: i + 1,
          id: l.id,
          media: l.media,
          track: l.track ?? 0,
          shows: { from: l.start, to: Math.min(l.end, round(lay.total)) },
          recordingFrom: l.offset,
          rate: l.rate,
          layout: l.layout ?? null,
          box: l.box,
          ...(l.mainBox ? { mainBox: l.mainBox } : {}),
          sound: l.sound,
          recording: media[l.media] ? brief(media[l.media]) : 'missing from recordings/',
        })),
        layouts: LAYOUTS,
        recordings: allRecordings(),
        openComments: spec.comments.filter((c) => !c.resolved).map((c) => ({ ...c, ...onClip(spec, media, lay, c) })),
        spec: shown,
      },
      null,
      2,
    ),
  )
} else if (cmd === 'search-audio' || cmd === 'add-audio') {
  // Free audio from Openverse, limited to CC0 and CC BY like the editor's search.
  const kind = name === 'sound' ? 'sound' : name === 'music' ? 'music' : die('Say music or sound.')
  const words = String(arg ?? '').trim() || die('Give some words to search for.')
  const query = async (words, opts) => {
    const api = new URL('https://api.openverse.org/v1/audio/')
    api.searchParams.set('q', words)
    api.searchParams.set('license', 'cc0,by')
    api.searchParams.set('page_size', '10')
    for (const [k, v] of Object.entries(opts)) api.searchParams.set(k, v)
    const r = await fetch(api, { headers: { Accept: 'application/json' } })
    if (!r.ok) die(`The search service answered ${r.status}.`)
    return (await r.json()).results ?? []
  }
  let raw = kind === 'sound' ? await query(words, { source: 'freesound' }) : await query(words, { category: 'music' })
  if (kind === 'music' && raw.length < 5) {
    const seen = new Set(raw.map((x) => x.url))
    raw = [...raw, ...(await query(`${words} music`, { source: 'freesound' })).filter((x) => !seen.has(x.url))].slice(0, 10)
  }
  const results = raw
    .filter((x) => typeof x.url === 'string' && x.url.startsWith('https://'))
    .map((x) => {
      const lname = `${{ cc0: 'CC0', by: 'CC BY' }[x.license] ?? x.license}${x.license_version ? ` ${x.license_version}` : ''}`
      return {
        title: x.title || 'Untitled',
        creator: x.creator,
        license: x.license,
        duration: typeof x.duration === 'number' ? Math.round(x.duration / 100) / 10 : null,
        url: x.url,
        sourceUrl: x.foreign_landing_url,
        credit:
          x.license === 'cc0'
            ? undefined
            : `"${x.title}"${x.creator ? ` by ${x.creator}` : ''}, ${lname}${x.license_url ? ` (${x.license_url})` : ''}${x.foreign_landing_url ? `, ${x.foreign_landing_url}` : ''}`,
      }
    })
  if (cmd === 'search-audio') {
    if (!results.length) console.log('Nothing found.')
    results.forEach((x, i) => console.log(`${i + 1}. ${x.title}${x.creator ? ` by ${x.creator}` : ''} · ${x.duration ?? '?'}s · ${x.license}`))
  } else {
    const n = Number(process.argv[5])
    const pick = results[n - 1] ?? die(`No result ${process.argv[5]}. Run search-audio first and pick a number from its list.`)
    const res = await fetch(pick.url, { redirect: 'follow' })
    if (!res.ok) die(`The file answered ${res.status}.`)
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length > 60 * 1024 * 1024) die('That file is too big (the limit is 60 MB).')
    const type = (res.headers.get('content-type') ?? '').split(';')[0]
    const ext = { 'audio/wav': '.wav', 'audio/x-wav': '.wav', 'audio/ogg': '.ogg', 'audio/flac': '.flac', 'audio/mp4': '.m4a' }[type] ?? '.mp3'
    fs.mkdirSync(AUDIO, { recursive: true })
    const base = pick.title.replace(/[^\w\- ]+/g, '').trim().slice(0, 60) || 'sound'
    let file = `${base}${ext}`
    for (let i = 2; fs.existsSync(path.join(AUDIO, file)); i++) file = `${base}-${i}${ext}`
    fs.writeFileSync(path.join(AUDIO, file), bytes)
    const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(AUDIO, file)], { encoding: 'utf8' })
    const duration = parseFloat(probe.stdout)
    if (probe.status !== 0 || !(duration > 0)) {
      fs.rmSync(path.join(AUDIO, file), { force: true })
      die("That file doesn't look like audio.")
    }
    let lib = []
    try {
      lib = JSON.parse(fs.readFileSync(LIBRARY, 'utf8'))
    } catch {}
    const item = { file, title: pick.title, kind, duration: Math.round(duration * 100) / 100, license: pick.license, creator: pick.creator, credit: pick.credit, sourceUrl: pick.sourceUrl }
    writeAtomic(LIBRARY, [...lib, item])
    console.log(`Added. Use it as "library/${file}"${pick.credit ? ' (needs a credit; it is saved next to the export automatically)' : ''}.`)
  }
} else if (cmd === 'draft') {
  const { spec } = load(name)
  const copy = structuredClone(spec)
  if (typeof copy.look?.image === 'string' && copy.look.image.length > 200) copy.look.image = IMAGE_KEPT
  writeAtomic(draftPath(name), copy)
  console.log(path.relative(ROOT, draftPath(name)))
} else if (cmd === 'apply') {
  const { raw, spec: current, media } = load(name)
  const f = draftPath(name)
  if (!fs.existsSync(f)) die(`No draft at ${path.relative(ROOT, f)}. Run: node scripts/review.mjs draft "${name}"`)
  const next = readJson(f)
  if (next.revision !== current.revision)
    die(`The edit changed since the draft was made (draft is revision ${next.revision}, the saved edit is ${current.revision}). Make a new draft and apply the comments again.`)
  if (next.look?.image === IMAGE_KEPT) next.look.image = current.look.image
  const list = problems(next, current, media)
  if (list.length) die(`Not applied. Fix these in ${path.relative(ROOT, f)}:\n- ${list.join('\n- ')}`)
  fillLayers(next, media)
  // When clips are trimmed, cut, sped up, reordered or removed, the text, sounds and comments
  // the draft didn't touch stay on the footage they were on. Ones it changed are taken as written.
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const before = { overlay: current.edit.overlays, sound: current.edit.sounds, music: current.edit.music ?? [], layer: current.layers ?? [], box: current.edit.boxes ?? [], audio: current.edit.audio ?? [] }
  const moved = followFootage(current, next, { keep: (kind, item) => !same(item, before[kind].find((x) => x.id === item.id)) })
  next.edit = moved.edit
  next.comments = moved.comments
  if (moved.markers) next.markers = moved.markers
  if (moved.layers) next.layers = moved.layers
  const now = new Date().toISOString()
  for (const c of next.comments) {
    const was = current.comments.find((x) => x.id === c.id)
    if (c.resolved && !was?.resolved && !c.resolvedAt) c.resolvedAt = now
  }
  if (arg !== '--keep-status') next.status = 'in_review'
  // The file exactly as it was (an older version 1 or 2 file stays restorable as it was).
  const n = snapshot(name, raw, `Before agent changes (revision ${current.revision})`)
  next.revision = current.revision + 1
  next.updatedAt = now
  writeAtomic(specPath(name), next)
  fs.rmSync(f)
  const resolved = next.comments.filter((c) => c.resolved && !current.comments.find((x) => x.id === c.id)?.resolved).length
  const stillOpen = next.comments.filter((c) => !c.resolved).length
  console.log(
    `Saved revision ${next.revision} of "${name}" (status ${next.status}). Resolved ${resolved} comment${resolved === 1 ? '' : 's'}, ${stillOpen} still open. The previous edit is version ${n}, so it can be restored from the Versions menu.`,
  )
} else if (cmd === 'status') {
  if (!STATUSES.includes(arg)) die(`Status must be one of ${STATUSES.join(', ')}`)
  // Only the status changes, so the file keeps its version (an older file isn't upgraded).
  const { raw, spec } = load(name)
  raw.status = arg
  raw.revision = spec.revision + 1
  raw.updatedAt = new Date().toISOString()
  writeAtomic(specPath(name), raw)
  spec.revision = raw.revision
  console.log(`"${name}" is now ${arg} (revision ${spec.revision}).`)
} else {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).join('\n').replace(/^\/\/ ?/gm, ''))
  process.exit(cmd ? 1 : 0)
}
