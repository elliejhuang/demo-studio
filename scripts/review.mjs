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
// an open editor notices the new revision and loads it.
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJECTS = path.join(ROOT, 'projects')
const RECORDINGS = path.join(ROOT, 'recordings')
const DRAFTS = path.join(PROJECTS, '.review')
const STATUSES = ['draft', 'in_review', 'changes_requested', 'approved']
const IMAGE_KEPT = '__image_kept__' // stands in for a large background image in drafts
const AUDIO = path.join(ROOT, 'audio')
const LIBRARY = path.join(AUDIO, 'library.json')
const BUILTIN = ['click', 'pop', 'whoosh', 'ding']
// Text overlays: the looks the editor knows (editor/src/overlay.ts), and what it fills in when a field is left out.
const TEXT = {
  presets: { plain: 'white text with a soft shadow', dark: 'white text on a dark label', light: 'dark text on a light label' },
  weights: ['regular', 'bold'],
  aligns: ['left', 'center', 'right'],
  defaults: { size: 3, weight: 'bold', preset: 'dark', align: 'center', fadeIn: 0.3, fadeOut: 0.3 },
}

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

function load(name) {
  const f = specPath(name)
  if (!fs.existsSync(f)) die(`No saved edit for "${name}". Open it in the editor once so it gets saved.`)
  const spec = readJson(f)
  if (spec.version !== 1 && spec.version !== 2) die(`Unknown spec version ${spec.version} in ${f}`)
  spec.version = 2
  if (!STATUSES.includes(spec.status)) spec.status = 'draft'
  if (!Array.isArray(spec.comments)) spec.comments = []
  if (typeof spec.revision !== 'number') spec.revision = 0
  return spec
}

function recording(name) {
  const f = path.join(RECORDINGS, checkName(name), 'events.json')
  if (!fs.existsSync(f)) die(`No recording called "${name}" in recordings/.`)
  return readJson(f)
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

// Whether any of an overlay's time is in footage that's kept (inside the trim, not cut).
function shows(edit, o) {
  const a = Math.max(o.start, edit.trim?.start ?? 0)
  const b = Math.min(o.end, edit.trim?.end ?? Infinity)
  if (!(b > a)) return false
  const cuts = [...(edit.cuts ?? [])].sort((x, y) => x.start - y.start)
  let t = a
  for (const c of cuts) {
    if (c.end <= t || c.start >= b) continue
    if (c.start > t + 1e-3) return true
    t = Math.max(t, c.end)
  }
  return t < b - 1e-3
}

// Everything that can be wrong with an edited spec, as plain sentences.
function problems(spec, current, duration) {
  const out = []
  const num = (v) => typeof v === 'number' && Number.isFinite(v)
  const inRange = (v, lo, hi) => num(v) && v >= lo - 1e-6 && v <= hi + 1e-6
  if (spec.version !== 2) out.push('version must be 2')
  if (!STATUSES.includes(spec.status)) out.push(`status must be one of ${STATUSES.join(', ')}`)
  const e = spec.edit
  if (!e || typeof e !== 'object') return [...out, 'edit is missing']
  if (!e.trim || !inRange(e.trim.start, 0, duration) || !inRange(e.trim.end, 0, duration) || e.trim.end - e.trim.start < 0.1)
    out.push(`edit.trim must be {start, end} inside 0 to ${duration} with end after start`)
  if (!Array.isArray(e.splits) || e.splits.some((t) => !inRange(t, 0, duration))) out.push('edit.splits must be times inside the recording')
  for (const key of ['cuts', 'speeds']) {
    if (!Array.isArray(e[key])) {
      out.push(`edit.${key} must be a list`)
      continue
    }
    e[key].forEach((s, i) => {
      if (typeof s.id !== 'string' || !inRange(s.start, 0, duration) || !inRange(s.end, 0, duration) || s.end <= s.start)
        out.push(`edit.${key}[${i}] needs an id and start < end inside the recording`)
      if (key === 'speeds' && !inRange(s.rate, 0.1, 16)) out.push(`edit.speeds[${i}].rate must be between 0.1 and 16`)
    })
  }
  if (!Array.isArray(e.zooms)) out.push('edit.zooms must be a list')
  else
    e.zooms.forEach((z, i) => {
      if (typeof z.id !== 'string' || !inRange(z.t, 0, duration) || !inRange(z.x, 0, 1) || !inRange(z.y, 0, 1))
        out.push(`edit.zooms[${i}] needs an id, t inside the recording, and x, y between 0 and 1`)
      if (z.level !== undefined && !inRange(z.level, 1, 5)) out.push(`edit.zooms[${i}].level must be between 1 and 5`)
      for (const k of ['easeIn', 'hold', 'easeOut']) if (z[k] !== undefined && !inRange(z[k], 0, 30)) out.push(`edit.zooms[${i}].${k} must be 0 or more seconds`)
    })
  const sounds = new Set(availableSounds().map((s) => s.id))
  const soundOk = (id) => typeof id === 'string' && sounds.has(id)
  if (e.sounds !== undefined) {
    if (!Array.isArray(e.sounds)) out.push('edit.sounds must be a list')
    else
      e.sounds.forEach((c, i) => {
        if (typeof c.id !== 'string' || !inRange(c.t, 0, duration)) out.push(`edit.sounds[${i}] needs an id and t inside the recording`)
        if (!soundOk(c.sound)) out.push(`edit.sounds[${i}].sound must be one of the sounds listed by show`)
        if (!inRange(c.volume, 0, 2)) out.push(`edit.sounds[${i}].volume must be between 0 and 2`)
      })
  }
  if (e.music !== undefined && e.music !== null) {
    const m = e.music
    if (!soundOk(m.sound)) out.push('edit.music.sound must be one of the sounds listed by show')
    if (!inRange(m.volume, 0, 2)) out.push('edit.music.volume must be between 0 and 2')
    for (const k of ['fadeIn', 'fadeOut', 'offset']) if (!inRange(m[k], 0, 3600)) out.push(`edit.music.${k} must be 0 or more seconds`)
  }
  if (e.clickSound !== undefined) {
    const c = e.clickSound
    if (typeof c?.on !== 'boolean' || !soundOk(c.sound) || !inRange(c.volume, 0, 2))
      out.push('edit.clickSound must be {on: true/false, sound: one listed by show, volume 0 to 2}')
  }
  if (e.videoSound !== undefined) {
    const v = e.videoSound
    if (typeof v?.on !== 'boolean' || !inRange(v.volume, 0, 1)) out.push('edit.videoSound must be {on: true/false, volume 0 to 1}')
  }
  if (e.overlays !== undefined) {
    if (!Array.isArray(e.overlays)) out.push('edit.overlays must be a list')
    else {
      const seen = new Set()
      e.overlays.forEach((o, i) => {
        const at = `edit.overlays[${i}]`
        if (!o || typeof o !== 'object') return out.push(`${at} must be an object`)
        if (typeof o.id !== 'string' || !o.id || seen.has(o.id)) out.push(`${at} needs its own id`)
        seen.add(o.id)
        if (!inRange(o.start, 0, duration) || !inRange(o.end, 0, duration) || !(o.end > o.start))
          out.push(`${at} needs start < end inside the recording (0 to ${duration})`)
        if (typeof o.text !== 'string' || !o.text.trim()) out.push(`${at}.text must have some words in it`)
        if (!inRange(o.x, 0, 1) || !inRange(o.y, 0, 1)) out.push(`${at} needs x and y between 0 and 1`)
        if (o.preset !== undefined && !(o.preset in TEXT.presets)) out.push(`${at}.preset must be one of ${Object.keys(TEXT.presets).join(', ')}`)
        if (o.weight !== undefined && !TEXT.weights.includes(o.weight)) out.push(`${at}.weight must be one of ${TEXT.weights.join(', ')}`)
        if (o.align !== undefined && !TEXT.aligns.includes(o.align)) out.push(`${at}.align must be one of ${TEXT.aligns.join(', ')}`)
        if (o.size !== undefined && !inRange(o.size, 0.5, 20)) out.push(`${at}.size must be between 0.5 and 20 (percent of the video's width)`)
        for (const k of ['fadeIn', 'fadeOut']) if (o[k] !== undefined && !inRange(o[k], 0, 5)) out.push(`${at}.${k} must be 0 to 5 seconds`)
      })
    }
  }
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
  return out
}

const [cmd, name, arg] = process.argv.slice(2)

if (cmd === 'list') {
  const files = fs.existsSync(PROJECTS) ? fs.readdirSync(PROJECTS).filter((f) => f.endsWith('.json')) : []
  if (!files.length) console.log('No saved edits yet.')
  for (const f of files.sort()) {
    const spec = readJson(path.join(PROJECTS, f))
    const open = (spec.comments ?? []).filter((c) => !c.resolved).length
    console.log(`${f.replace(/\.json$/, '')}\t${spec.status ?? 'draft'}\trevision ${spec.revision ?? 0}\t${open} open comment${open === 1 ? '' : 's'}`)
  }
} else if (cmd === 'show') {
  const spec = load(name)
  const rec = recording(name)
  const clicks = rec.events.filter((e) => e.type === 'down').map((e) => ({ t: e.t, x: e.x, y: e.y }))
  const shown = structuredClone(spec)
  if (typeof shown.look?.image === 'string' && shown.look.image.length > 200) shown.look.image = `<background image, ${Math.round(shown.look.image.length / 1024)} KB>`
  console.log(
    JSON.stringify(
      {
        name,
        recording: { duration: rec.video.duration, width: rec.video.width, height: rec.video.height, fps: rec.video.fps, app: rec.source?.app, title: rec.source?.title, imported: rec.source?.kind === 'import', hasSound: !!rec.video.hasAudio },
        clicks,
        sounds: availableSounds(),
        textOverlays: (spec.edit?.overlays ?? []).map((o) => ({
          id: o.id,
          start: o.start,
          end: o.end,
          text: o.text,
          x: o.x,
          y: o.y,
          preset: o.preset ?? TEXT.defaults.preset,
          ...(shows(spec.edit, o) ? {} : { note: 'never shows: it is all in trimmed or cut footage' }),
        })),
        textStyles: TEXT,
        openComments: spec.comments.filter((c) => !c.resolved),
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
  const spec = load(name)
  const copy = structuredClone(spec)
  if (typeof copy.look?.image === 'string' && copy.look.image.length > 200) copy.look.image = IMAGE_KEPT
  writeAtomic(draftPath(name), copy)
  console.log(path.relative(ROOT, draftPath(name)))
} else if (cmd === 'apply') {
  const current = load(name)
  const rec = recording(name)
  const f = draftPath(name)
  if (!fs.existsSync(f)) die(`No draft at ${path.relative(ROOT, f)}. Run: node scripts/review.mjs draft "${name}"`)
  const next = readJson(f)
  if (next.revision !== current.revision)
    die(`The edit changed since the draft was made (draft is revision ${next.revision}, the saved edit is ${current.revision}). Make a new draft and apply the comments again.`)
  if (next.look?.image === IMAGE_KEPT) next.look.image = current.look.image
  const list = problems(next, current, rec.video.duration)
  if (list.length) die(`Not applied. Fix these in ${path.relative(ROOT, f)}:\n- ${list.join('\n- ')}`)
  const now = new Date().toISOString()
  for (const c of next.comments) {
    const before = current.comments.find((x) => x.id === c.id)
    if (c.resolved && !before?.resolved && !c.resolvedAt) c.resolvedAt = now
  }
  if (arg !== '--keep-status') next.status = 'in_review'
  const n = snapshot(name, current, `Before agent changes (revision ${current.revision})`)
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
  const spec = load(name)
  spec.status = arg
  spec.revision += 1
  spec.updatedAt = new Date().toISOString()
  writeAtomic(specPath(name), spec)
  console.log(`"${name}" is now ${arg} (revision ${spec.revision}).`)
} else {
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).join('\n').replace(/^\/\/ ?/gm, ''))
  process.exit(cmd ? 1 : 0)
}
