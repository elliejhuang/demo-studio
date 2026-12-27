#!/usr/bin/env node
// Watches for videos set to "Changes requested" and has Claude Code apply their comments.
//
//   node scripts/watch-reviews.mjs            keep watching (Ctrl+C to stop)
//   node scripts/watch-reviews.mjs --once     check once, handle what's waiting, then exit
//   node scripts/watch-reviews.mjs --dry-run  say what it would run, without running Claude
//
// It runs Claude Code in headless mode (`claude -p`) with your normal Claude Code login, so
// no API key is needed. Claude may only run scripts/review.mjs and read and edit files here.
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// DEMO_STUDIO_HOME: where the Mac app keeps your files.
const ROOT = process.env.DEMO_STUDIO_HOME || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PROJECTS = path.join(ROOT, 'projects')
const args = new Set(process.argv.slice(2))
const ONCE = args.has('--once')
const DRY = args.has('--dry-run')
const EVERY_MS = 3000
// Changes requested is set by the editor's Send to agent button, once the comments are all in,
// so the watcher acts right away. The short wait only lets a save in progress finish.
const QUIET_MS = 2000

const stamp = () => new Date().toLocaleTimeString()
const log = (msg) => console.log(`[${stamp()}] ${msg}`)

// A revision Claude already tried and couldn't finish isn't retried until someone changes the video again.
const tried = new Map()
let busy = false

function waiting() {
  if (!fs.existsSync(PROJECTS)) return []
  return fs
    .readdirSync(PROJECTS)
    .filter((f) => f.endsWith('.json'))
    .map((f) => {
      try {
        const file = path.join(PROJECTS, f)
        const spec = JSON.parse(fs.readFileSync(file, 'utf8'))
        return { name: f.replace(/\.json$/, ''), spec, quiet: Date.now() - fs.statSync(file).mtimeMs >= QUIET_MS }
      } catch {
        return null
      }
    })
    .filter((x) => x && x.spec.status === 'changes_requested' && (x.spec.comments ?? []).some((c) => !c.resolved))
    .filter((x) => ONCE || x.quiet)
    .filter((x) => tried.get(x.name) !== (x.spec.revision ?? 0))
}

function runClaude(name) {
  const prompt = `Use the apply-comments skill to apply the open review comments on the Demo Studio video named ${JSON.stringify(name)}. Work only through node scripts/review.mjs as the skill describes.`
  const cmd = [
    'claude',
    '-p',
    prompt,
    '--permission-mode',
    'acceptEdits',
    '--allowedTools',
    'Bash(node scripts/review.mjs:*)',
    'Read',
    'Edit',
    'Write',
    'Glob',
    'Grep',
    'Skill',
  ]
  if (DRY) {
    log(`would run: ${cmd.map((c) => (/\s/.test(c) ? JSON.stringify(c) : c)).join(' ')}`)
    return Promise.resolve(0)
  }
  return new Promise((resolve) => {
    const child = spawn(cmd[0], cmd.slice(1), { cwd: ROOT, stdio: ['ignore', 'inherit', 'inherit'] })
    child.on('error', (err) => {
      log(`couldn't start Claude Code (${err.message}). Is the claude command installed and logged in?`)
      resolve(1)
    })
    child.on('exit', (code) => resolve(code ?? 1))
  })
}

async function tick() {
  if (busy) return
  busy = true
  try {
    for (const { name, spec } of waiting()) {
      const open = spec.comments.filter((c) => !c.resolved).length
      log(`"${name}": ${open} open comment${open === 1 ? '' : 's'}, asking Claude Code to apply them…`)
      const code = await runClaude(name)
      let after = null
      try {
        after = JSON.parse(fs.readFileSync(path.join(PROJECTS, `${name}.json`), 'utf8'))
      } catch {
        /* reported below */
      }
      if (DRY) {
        tried.set(name, spec.revision ?? 0)
      } else if (after && after.status !== 'changes_requested') {
        log(`"${name}" is back to ${after.status} (revision ${after.revision}).`)
      } else {
        tried.set(name, after?.revision ?? spec.revision ?? 0)
        log(`"${name}" wasn't finished (Claude exited with ${code}). It'll be tried again once the video changes.`)
      }
    }
  } finally {
    busy = false
  }
}

if (ONCE) {
  await tick()
} else {
  log(`watching ${path.relative(process.cwd(), PROJECTS) || 'projects'} for videos set to Changes requested (Ctrl+C to stop)`)
  await tick()
  setInterval(() => void tick(), EVERY_MS)
}
