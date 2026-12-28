// The folder your files are in, and what Claude Code finds there to apply comments with.
import fs from 'node:fs'
import path from 'node:path'

const put = (file, text) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  if (!fs.existsSync(file) || fs.readFileSync(file, 'utf8') !== text) fs.writeFileSync(file, text)
}

// `studio` is the app's own copy of the repo's files.
export function prepareHome(home, studio) {
  for (const d of ['recordings', 'projects', 'outputs', 'audio', 'models']) fs.mkdirSync(path.join(home, d), { recursive: true })
  const copy = (file) => put(path.join(home, file), fs.readFileSync(path.join(studio, file), 'utf8'))
  copy('.claude/skills/apply-comments/SKILL.md')
  copy('docs/edit-spec.md')
  // The skill runs `node scripts/review.mjs` in this folder. The real one is in the app, so it's always the app's version.
  put(
    path.join(home, 'scripts/review.mjs'),
    `// Made by Demo Studio each time it opens. The real script is inside the app.\n` +
      `import path from 'node:path'\n` +
      `import { pathToFileURL } from 'node:url'\n` +
      `process.env.DEMO_STUDIO_HOME = path.resolve(import.meta.dirname, '..')\n` +
      `await import(pathToFileURL(${JSON.stringify(path.join(studio, 'scripts/review.mjs'))}))\n`,
  )
}

// An app opened from the Finder isn't given Terminal's PATH, so the usual places are added. `first`: the app's own tools.
export function toolPath(first, shellPath, userHome) {
  const usual = [path.join(userHome, '.local/bin'), path.join(userHome, '.claude/local'), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
  return [...new Set([first, ...shellPath.split(':'), ...usual].filter(Boolean))].join(':')
}

export const findOn = (PATH, cmd) =>
  PATH.split(':').map((d) => path.join(d, cmd)).find((f) => {
    try {
      fs.accessSync(f, fs.constants.X_OK)
      return fs.statSync(f).isFile()
    } catch {
      return false
    }
  }) ?? null

// The screens to choose from, the main one first. A display's id is the number the recorder knows it by.
export const screenList = (displays, main) =>
  [...displays].sort((a, b) => (b.id === main) - (a.id === main)).map((d, i) => ({ id: `screen:${d.id}`, display_id: String(d.id), name: d.label || `Screen ${i + 1}` }))

// What the recorder is asked for: a screen or window from Electron's list, and the switches in the Record menu.
export function recordArgs(sourceId, displayId, home, { mic, sound, camera }) {
  const [kind, id] = sourceId.split(':')
  const target = kind === 'window' ? ['--window', id] : ['--display', displayId]
  return ['record', ...target, '--out', path.join(home, 'recordings'), ...(mic ? ['--mic'] : []), ...(sound ? ['--system-audio'] : []), ...(camera ? ['--camera'] : [])]
}
