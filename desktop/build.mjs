// Builds the Mac app. On a Mac: `npm run build` makes dist/Demo Studio.zip. `--bundle` stops once the app's files are ready in
// build/studio, which is all `npm start` needs (and works on Linux, without the recorder).
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'

const HERE = import.meta.dirname
const ROOT = path.resolve(HERE, '..')
const EDITOR = path.join(ROOT, 'editor')
const STUDIO = path.join(HERE, 'build/studio')
const MAC = process.platform === 'darwin'
const require = createRequire(import.meta.url)
const run = (cmd, args, cwd = ROOT) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })
const copy = (from, to) => fs.cpSync(path.join(ROOT, from), path.join(STUDIO, to ?? from), { recursive: true })

if (!process.argv.includes('--bundle') && !MAC) throw new Error('The app can only be built on a Mac. Use --bundle to prepare its files.')

fs.rmSync(STUDIO, { recursive: true, force: true })
fs.mkdirSync(path.join(STUDIO, 'bin'), { recursive: true })

// The page, and the server that replaces Vite.
run('npm', ['run', 'build'], EDITOR)
copy('editor/dist')
const { rolldown } = await import(createRequire(path.join(EDITOR, 'package.json')).resolve('rolldown'))
const bundle = await rolldown({
  input: path.join(HERE, 'server.mjs'),
  platform: 'node',
  external: ['playwright-core'],
  resolve: { alias: { vite: path.join(HERE, 'stubs.mjs'), '@vitejs/plugin-react': path.join(HERE, 'stubs.mjs') } },
})
await bundle.write({ file: path.join(STUDIO, 'editor/server.mjs'), format: 'esm', codeSplitting: false })

// Files the server and Claude's tools read as they are. (The export stamps its kept pieces with the code in src/ and server/.)
for (const f of ['editor/src', 'editor/server', 'editor/vite.config.ts', 'editor/package.json', 'editor/public/sounds', 'editor/node_modules/playwright-core', 'scripts/review.mjs', 'scripts/watch-reviews.mjs', 'docs/edit-spec.md', '.claude/skills/apply-comments/SKILL.md', 'LICENSE']) copy(f)

// The video tools. ffmpeg is a program of its own under the GPL, so its license goes with it.
const tool = (from, name) => {
  fs.copyFileSync(from, path.join(STUDIO, 'bin', name))
  fs.chmodSync(path.join(STUDIO, 'bin', name), 0o755)
}
const ffmpeg = require('ffmpeg-static')
tool(ffmpeg, 'ffmpeg')
tool(require('ffprobe-static').path, 'ffprobe')
tool(path.join(HERE, 'node.sh'), 'node')
for (const f of ['ffmpeg.LICENSE', 'ffmpeg.README']) fs.copyFileSync(path.join(path.dirname(ffmpeg), f), path.join(STUDIO, 'bin', f))
if (MAC) {
  run('./scripts/build-recorder.sh', [])
  tool(path.join(ROOT, 'bin/demo-recorder'), 'demo-recorder')
}
console.log(`Ready: ${path.relative(process.cwd(), STUDIO)}`)
if (process.argv.includes('--bundle')) process.exit(0)

const { packager } = await import('@electron/packager')
const usage = {
  NSMicrophoneUsageDescription: 'Demo Studio records your voice when Microphone is on in the Record menu.',
  NSCameraUsageDescription: 'Demo Studio records your camera when Camera is on in the Record menu.',
  NSAudioCaptureUsageDescription: 'Demo Studio records your Mac’s sound when Computer Sound is on in the Record menu.',
}
const [folder] = await packager({
  dir: HERE,
  out: path.join(HERE, 'dist'),
  overwrite: true,
  name: 'Demo Studio',
  appBundleId: 'com.elliejhuang.demo-studio',
  platform: 'darwin',
  arch: process.arch,
  asar: true,
  prune: true,
  ignore: [/^\/(build|dist|test)(\/|$)/, /^\/(build|server|stubs)\.mjs$/, /^\/node\.sh$/],
  extraResource: [STUDIO],
  extendInfo: { LSMinimumSystemVersion: '13.0', ...usage },
})
const bundled = path.join(folder, 'Demo Studio.app')
// Apple Silicon refuses an app with no signature. "-" is a signature that names nobody: it runs, but macOS warns the first
// time. With an Apple Developer ID in SIGN_AS it's signed properly (it still has to be notarized by Apple).
const id = process.env.SIGN_AS || '-'
const hardened = id === '-' ? [] : ['--options', 'runtime', '--timestamp', '--entitlements', path.join(HERE, 'entitlements.plist')]
for (const t of ['ffmpeg', 'ffprobe', 'demo-recorder']) run('codesign', ['--force', '--sign', id, ...hardened, path.join(bundled, 'Contents/Resources/studio/bin', t)])
run('codesign', ['--force', '--deep', '--sign', id, ...hardened, bundled])
run('codesign', ['--verify', '--deep', '--strict', bundled])
const zip = path.join(HERE, 'dist', `Demo-Studio-${process.arch}.zip`)
fs.rmSync(zip, { force: true })
run('ditto', ['-c', '-k', '--keepParent', bundled, zip])
console.log(`Built ${path.relative(process.cwd(), zip)}`)
