import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { keepBefore, outdated, sizeOf } from '../server/autoVersions.ts'

const MIN = 60e3
const DAY = 86400e3
const home = () => fs.mkdtempSync(path.join(os.tmpdir(), 'auto-versions-'))
const read = (h: string, n: number) => JSON.parse(fs.readFileSync(path.join(h, 'P.versions', `v${n}.json`), 'utf8'))
const files = (h: string) => fs.readdirSync(path.join(h, 'P.versions')).sort()

test('keeps the file as it was before the first edit, then once every 10 minutes', () => {
  const h = home()
  const t = Date.parse('2026-12-28T12:00:00Z')
  keepBefore(h, 'P', { revision: 1 }, t)
  keepBefore(h, 'P', { revision: 2 }, t + 5 * MIN)
  assert.deepEqual(files(h), ['v1.json'])
  keepBefore(h, 'P', { revision: 9 }, t + 11 * MIN)
  assert.deepEqual(files(h), ['v1.json', 'v2.json'])
  assert.equal(read(h, 1).spec.revision, 1)
  assert.equal(read(h, 2).spec.revision, 9)
  assert.equal(read(h, 2).auto, true)
})

test('never takes the number of a version saved by hand, and never removes one', () => {
  const h = home()
  const dir = path.join(h, 'P.versions')
  fs.mkdirSync(dir)
  fs.writeFileSync(path.join(dir, 'v1.json'), JSON.stringify({ n: 1, label: 'mine', createdAt: '2020-01-01T00:00:00Z', spec: {} }))
  const t = Date.parse('2026-12-28T00:00:00Z')
  for (let i = 0; i < 60; i++) keepBefore(h, 'P', { revision: i }, t + i * 11 * MIN)
  assert.equal(read(h, 1).label, 'mine')
  assert.ok(files(h).length <= 1 + 20 + 2, `${files(h).length} files`)
  assert.equal(read(h, 61).spec.revision, 59)
})

test('a broken version file, or a folder that cannot be written, never stops a save', () => {
  const h = home()
  fs.mkdirSync(path.join(h, 'P.versions'))
  fs.writeFileSync(path.join(h, 'P.versions', 'v4.json'), '{oops')
  keepBefore(h, 'P', { revision: 1 })
  assert.ok(files(h).includes('v5.json'))
  fs.writeFileSync(path.join(h, 'Q.versions'), 'a file where the folder should be')
  const was = console.error
  console.error = () => {}
  assert.doesNotThrow(() => keepBefore(h, 'Q', {}))
  console.error = was
})

test('old ones thin out to the last of each day, for two weeks', () => {
  const now = new Date(2026, 11, 28, 12).getTime()
  const list = Array.from({ length: 100 }, (_, i) => ({ n: 100 - i, at: now - i * DAY * 0.25 }))
  const gone = new Set(outdated(list, now))
  const left = list.filter((v) => !gone.has(v.n))
  assert.ok(left.length >= 20 && left.length <= 20 + 14, `${left.length} left`)
  assert.ok(list.slice(0, 20).every((v) => !gone.has(v.n)))
  assert.ok(left.every((v) => now - v.at < 15 * DAY))
})

test('a project renamed to a name used before keeps its own versions, saved by hand too', () => {
  const h = home()
  const t = Date.parse('2026-12-28T00:00:00Z')
  const dir = (n: string) => path.join(h, `${n}.versions`)
  for (let i = 0; i < 25; i++) keepBefore(h, 'P', { from: 'first', i }, t + i * 11 * MIN)
  // Another project, with 25 versions saved by hand, takes the name over.
  fs.renameSync(dir('P'), dir('P (draft)'))
  fs.mkdirSync(dir('P'))
  for (let n = 1; n <= 25; n++) fs.writeFileSync(path.join(dir('P'), `v${n}.json`), JSON.stringify({ n, label: `mine ${n}`, createdAt: '2026-12-01T00:00:00Z', spec: {} }))
  keepBefore(h, 'P', { from: 'second' }, t + 24 * 11 * MIN + MIN)
  assert.equal(read(h, 26).spec.from, 'second', 'kept as it was before the first edit')
  for (let i = 1; i < 30; i++) keepBefore(h, 'P', { from: 'second', i }, t + (24 + i) * 11 * MIN + MIN)
  for (let n = 1; n <= 25; n++) assert.equal(read(h, n).label, `mine ${n}`)
})

test('a version says its length and its number of clips', () => {
  const edit = { trim: { start: 2, end: 8 }, splits: [], cuts: [], speeds: [] }
  assert.deepEqual(sizeOf({ clips: [{ edit }, { edit }] }), { clips: 2, seconds: 12 })
  assert.deepEqual(sizeOf({ clips: [{ edit }, {}] }), { clips: 2 })
  assert.deepEqual(sizeOf(null), {})
})

test('what a restore writes over is kept, however soon it comes', () => {
  const h = home()
  const t = Date.parse('2026-12-28T12:00:00Z')
  keepBefore(h, 'P', { revision: 1 }, t)
  keepBefore(h, 'P', { revision: 8 }, t + 9 * MIN, true)
  assert.deepEqual(files(h), ['v1.json', 'v2.json'])
  assert.equal(read(h, 2).spec.revision, 8)
})
