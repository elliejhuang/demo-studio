// How an export is shared out (server/exportPieces.ts) and when a finished piece may be used again (src/drawnFrom.ts).
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test } from 'node:test'
import { drawers, keep, keyOf, planPieces, pool, takeKept, tidyStore } from '../server/exportPieces.ts'
import { drawnFrom } from '../src/drawnFrom.ts'

const run = (from: number, to: number, t = 0, rate = 1) => ({ from, to, media: 'a', t, rate })
const whole = (pieces: { from: number; to: number }[], total: number) => {
  assert.equal(pieces[0].from, 0)
  assert.equal(pieces.at(-1)!.to, total)
  for (let k = 1; k < pieces.length; k++) assert.equal(pieces[k].from, pieces[k - 1].to)
  for (const p of pieces) assert.ok(p.to > p.from)
}

test('pieces cover every frame once, in order, whatever is plain', () => {
  for (const runs of [[], [run(0, 5000)], [run(100, 130), run(130, 4000), run(4100, 4999)], [run(3, 9)]]) whole(planPieces(runs, 5000, 30), 5000)
  assert.ok(!planPieces([run(3, 9)], 5000, 30).some((p) => p.run), 'a few plain frames are drawn')
})

test('a long plain stretch is split with each part starting at its own moment, sped-up footage too', () => {
  const p = planPieces([run(30, 4000, 10, 2)], 4000, 30).filter((x) => x.run)
  assert.deepEqual(p.map((x) => [x.from, x.to, x.run!.t]), [[30, 1830, 10], [1830, 3630, 130], [3630, 4000, 250]])
})

test('a plain stretch that gets longer keeps its first pieces', () => {
  const key = (x: { run?: { t: number }; from: number; to: number }) => `${x.run!.t}|${x.to - x.from}`
  const a = planPieces([run(0, 4000, 5)], 4000, 30).map(key)
  const b = planPieces([run(0, 4500, 5)], 4500, 30).map(key)
  assert.deepEqual(a.slice(0, 2), b.slice(0, 2))
})

test('browsers: none too many for a small video, a small Mac or little memory', () => {
  assert.equal(drawers(30, 10, 24), 1)
  assert.equal(drawers(5000, 10, 24), 4)
  assert.equal(drawers(5000, 10, 8), 1)
  assert.equal(drawers(5000, 4, 32), 2)
  assert.equal(drawers(0, 10, 24), 1)
})

test('pool: every job once, never more at a time than asked, and the first failure is thrown and stops new ones', async () => {
  let on = 0, most = 0
  const seen: number[] = []
  await pool([...Array(20).keys()], 3, async (n) => {
    most = Math.max(most, ++on)
    await new Promise((r) => setTimeout(r, 1))
    seen.push(n)
    on--
  })
  assert.equal(most, 3)
  assert.deepEqual(seen.sort((a, b) => a - b), [...Array(20).keys()])
  const begun: number[] = []
  await assert.rejects(pool([1, 2, 3, 4, 5, 6], 2, async (n) => { begun.push(n); if (n === 1) throw new Error('no') ; await new Promise((r) => setTimeout(r, 5)) }), /no/)
  assert.ok(begun.length <= 3)
})

test('the store: gives back what was kept, survives being cleared while in use, and drops the oldest first', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pieces-'))
  try {
    const store = path.join(dir, 'store')
    const [k1, k2] = [keyOf('one'), keyOf('two')]
    fs.writeFileSync(path.join(dir, 'a.mp4'), 'x'.repeat(100))
    keep(store, k1, path.join(dir, 'a.mp4'))
    assert.ok(takeKept(store, k1, path.join(dir, 'b.mp4')))
    assert.ok(!takeKept(store, k2, path.join(dir, 'c.mp4')))
    fs.writeFileSync(path.join(dir, 'd.mp4'), 'y'.repeat(100))
    keep(store, k2, path.join(dir, 'd.mp4'))
    fs.utimesSync(path.join(store, `${k1}.mp4`), 1, 1)
    fs.writeFileSync(path.join(store, 'hers.txt'), 'not a piece')
    tidyStore(store, 150, 0)
    assert.deepEqual(fs.readdirSync(store).sort(), [`${k2}.mp4`, 'hers.txt'].sort())
    assert.equal(fs.readFileSync(path.join(dir, 'b.mp4'), 'utf8').length, 100, 'the copy in use is still whole')
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

// A piece is used again only when nothing that shows in it changed.
const base = () => ({
  frames: Array.from({ length: 300 }, (_, k) => ({ c: k < 150 ? 0 : 1, t: k / 30 })), fps: 30, look: { padding: 0 }, zoom: {},
  lay: { slots: [{ index: 0, id: 'a', start: 0, end: 5 }, { index: 1, id: 'b', start: 5, end: 10 }, { index: 2, id: 'c', start: 10, end: 12 }, { index: 3, id: 'd', start: 12, end: 14 }], total: 14 },
  doc: { clips: ['m1', 'm2', 'm3', 'm4'].map((media) => ({ media, edit: { trim: 1 } as Record<string, unknown> })), layers: [], comments: [] as unknown[], markers: [], fades: { in: 0.2, out: 1 },
    edit: { overlays: [{ id: 't1', start: 1, end: 2, text: 'hi' }, { id: 't2', start: 8, end: 9, text: 'far' }], boxes: [{ id: 'b1', start: 1, end: 3, x: 0.1 }], music: [{ volume: 1 }], sounds: [] } },
})
const fp = (change: (o: ReturnType<typeof base>) => void, from = 30, to = 90) => {
  const o = base()
  change(o)
  return JSON.stringify(drawnFrom({ ...o, from, to } as never))
}
test('a drawn piece is made again when anything that shows in it changes', () => {
  const same = fp(() => {})
  const changes: [string, (o: ReturnType<typeof base>) => void][] = [
    ['its text', (o) => (o.doc.edit.overlays[0].text = 'ho')],
    ['a blur box moved', (o) => (o.doc.edit.boxes[0].x = 0.2)],
    ['a blur box added', (o) => o.doc.edit.boxes.push({ id: 'n', start: 2, end: 2.5, x: 0 })],
    ['a blur box taken out', (o) => (o.doc.edit.boxes = [])],
    ['the look', (o) => (o.look.padding = 4)],
    ['its clip', (o) => (o.doc.clips[0].edit.trim = 2)],
    ['the clip after it', (o) => (o.doc.clips[1].edit.trim = 2)],
    ['which frames of the recording', (o) => (o.frames[40].t += 0.1)],
    ['a setting nobody listed', (o) => ((o.doc as unknown as Record<string, unknown>).new = 1)],
  ]
  for (const [what, f] of changes) assert.notEqual(fp(f), same, what)
  assert.notEqual(fp(() => {}, 31, 91), same, 'where it is in the video')
})
test('and kept when only something else did', () => {
  const same = fp(() => {})
  const changes: [string, (o: ReturnType<typeof base>) => void][] = [
    ['text much later', (o) => (o.doc.edit.overlays[1].text = 'gone')],
    ['a clip much later', (o) => (o.doc.clips[3].edit.trim = 2)],
    ['music', (o) => (o.doc.edit.music[0].volume = 0.2)],
    ['a comment', (o) => o.doc.comments.push({})],
    ['the length of the end', (o) => (o.lay.total = 20)],
  ]
  for (const [what, f] of changes) assert.equal(fp(f), same, what)
  assert.notEqual(fp((o) => (o.doc.fades.in = 2), 0, 60), fp(() => {}, 0, 60), 'a fade that shows')
})
