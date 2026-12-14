#!/usr/bin/env node
// The review agent's tool for reading and changing a video's edit spec safely.
//
//   node scripts/review.mjs list                 videos and their review status
//   node scripts/review.mjs show <name>          everything the agent needs to know (read only)
//   node scripts/review.mjs draft <name>         write an editable copy to projects/.review/<name>.json
//   node scripts/review.mjs apply <name>         check the copy, snapshot the old edit, save the new one
//   node scripts/review.mjs status <name> <s>    set the status (draft, in_review, changes_requested, approved)
//
// The spec format is in docs/edit-spec.md. Works with or without the editor running:
// an open editor notices the new revision and loads it.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJECTS = path.join(ROOT, 'projects')
const RECORDINGS = path.join(ROOT, 'recordings')
const DRAFTS = path.join(PROJECTS, '.review')
const STATUSES = ['draft', 'in_review', 'changes_requested', 'approved']
const IMAGE_KEPT = '__image_kept__' // stands in for a large background image in drafts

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
        recording: { duration: rec.video.duration, width: rec.video.width, height: rec.video.height, fps: rec.video.fps, app: rec.source?.app, title: rec.source?.title },
        clicks,
        openComments: spec.comments.filter((c) => !c.resolved),
        spec: shown,
      },
      null,
      2,
    ),
  )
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
  console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 11).join('\n').replace(/^\/\/ ?/gm, ''))
  process.exit(cmd ? 1 : 0)
}
