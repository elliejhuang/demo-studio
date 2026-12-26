// The export's sound: each clip cut on its own, then added up (server/mixSound.ts). Run: npm test
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { addTogether, sourcePiece, splitSource } from '../server/mixSound.ts'

const runs = (n: number) => Array.from({ length: n }, (_, i) => ({ a: 100 + i * 10, b: 104 + i * 10, rate: i % 2 ? 2 : 1 }))

test('a much-cut clip is split, and every part starts where the one before ends', () => {
  const parts = splitSource({ at: 5, volume: 1, runs: runs(50), fadeIn: 1, fadeOut: 1 })
  assert.deepEqual(parts.map((p) => p.runs.length), [20, 20, 10])
  assert.deepEqual(parts.map((p) => p.at), [5, 65, 125])
  assert.deepEqual(parts.map((p) => [p.fadeIn, p.fadeOut]), [[1, undefined], [undefined, undefined], [undefined, 1]])
})
test('cleaned-up voice and a mic file of its own stay whole', () => {
  assert.equal(splitSource({ at: 0, volume: 1, runs: runs(50), clean: true }).length, 1)
  assert.equal(splitSource({ at: 0, volume: 1, runs: runs(50), start: 0 }).length, 1)
})
test('only the part of the recording a clip uses is read', () => {
  const p = sourcePiece({ at: 0, volume: 1, runs: [{ a: 4540.3, b: 4541.5, rate: 1 }], file: 'x.mp4' })!
  assert.deepEqual(p.args, ['-ss', '4538', '-t', '6', '-i', 'x.mp4'])
  assert.match(p.graph, /atrim=start=2\.300:end=3\.500/)
})
test('sounds land on their sample, overlap by adding, and the end is cut to the video', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mix-'))
  const put = (name: string, v: number, n: number) => {
    const f = path.join(dir, name)
    fs.writeFileSync(f, Buffer.from(new Float32Array(n * 2).fill(v).buffer))
    return f
  }
  const got: Buffer[] = []
  await addTogether([{ file: put('a', 0.25, 48000), at: 0.5 }, { file: put('b', 0.5, 96000), at: 1 }], 2, async (b) => void got.push(b), 7001)
  fs.rmSync(dir, { recursive: true })
  const all = Buffer.concat(got)
  const s = new Float32Array(all.buffer, all.byteOffset, all.length / 4)
  assert.equal(s.length, 2 * 48000 * 2)
  const at = (frame: number) => [s[frame * 2], s[frame * 2 + 1]]
  assert.deepEqual([23999, 24000, 47999, 48000, 71999, 72000, 95999].map(at), [[0, 0], [0.25, 0.25], [0.25, 0.25], [0.75, 0.75], [0.75, 0.75], [0.5, 0.5], [0.5, 0.5]])
})
