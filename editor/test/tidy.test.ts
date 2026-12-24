// A project file with a slip in it (editor/src/tidy.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { tidyProject } from '../src/tidy.ts'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const tidy = (edit: object, clip: object = {}, more: object = {}): any => tidyProject({ version: 3, clips: [{ id: 'c1', media: 'a', edit: clip }], edit: { overlays: [], sounds: [], music: [], ...edit }, comments: [], ...more })

test('a file without slips comes back as it was', () => {
  const good = {
    version: 3, status: 'draft', revision: 4, look: { kind: 'solid' }, layers: [], markers: [{ t: 1 }],
    clips: [{ id: 'c1', media: 'a', edit: { trim: { start: 0, end: 6 }, splits: [1, 2], cuts: [{ start: 1, end: 2 }], speeds: [{ start: 3, end: 4, rate: 2, mute: true }], zooms: [{ id: 'z', t: 4, x: 0.2, y: 0.3, level: 2 }] } }, { id: 'c2', media: 'b' }],
    edit: { overlays: [{ id: 't', start: 0, end: 2, text: 'Hi', size: 3 }], sounds: [{ id: 's', t: 1, sound: 'builtin/click', volume: 0.6 }], music: [], boxes: [{ id: 'b' }] },
    comments: [{ id: 'k', t: 1, text: 'Shorter' }],
  }
  assert.deepEqual(tidyProject(good), good)
  assert.equal(JSON.stringify(tidyProject(good)), JSON.stringify(good), 'the same order too, so nothing is saved for nothing')
})

test('texts: missing and written-out times, empty entries, ids', () => {
  const o = tidy({ overlays: [null, { t: 0.5, text: 'A' }, { id: 'x', start: '0.5', end: '0:02', text: 'B' }, { id: 'x', start: 3, end: 4 }] }).edit.overlays
  assert.deepEqual(o.map((x: { start: number; end: number }) => [x.start, x.end]), [[0.5, 2.5], [0.5, 2.5], [3, 4]])
  assert.equal(new Set(o.map((x: { id: string }) => x.id)).size, 3)
})

test('a clip: a speed of 0, a zoom with no time or place, a cut with no end, lists that are not lists', () => {
  const e = tidy({}, { trim: { start: 5, end: 1 }, splits: 'none', cuts: [{ start: 1 }, null, { start: 1, end: 2 }], speeds: [{ start: 1, end: 2, rate: 0 }, { start: 1, end: 2, speed: 2 }], zooms: [{ id: 'a', start: 4 }, { id: 'b', t: 4 }] }).clips[0].edit
  assert.deepEqual(e, { splits: [], cuts: [{ start: 1, end: 2 }], speeds: [], zooms: [{ id: 'b', t: 4, x: 0.5, y: 0.5 }] })
})

test('sounds and comments', () => {
  const p = tidy({ sounds: [null, { at: 1, sound: 'builtin/click' }, { t: 1 }] }, {}, { comments: [{ text: 'Shorter' }, null] })
  assert.deepEqual(p.edit.sounds.map((s: { t: number; volume: number }) => [s.t, s.volume]), [[0, 1]])
  assert.deepEqual(p.comments.map((c: { t: number }) => c.t), [0])
})

test('every project saved in the repo comes back as it was', () => {
  const dir = path.resolve(import.meta.dirname, '../../projects')
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter((x) => x.endsWith('.json')) : []) {
    const raw = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))
    if (raw.version === 3) assert.equal(JSON.stringify(tidyProject(raw)), JSON.stringify(raw), f)
  }
})
