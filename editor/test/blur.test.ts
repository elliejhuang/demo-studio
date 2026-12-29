// The blur tool: a blur box's shape, strength and keys (masks.ts), how its keys follow their
// footage when clips change (followFootage in sequence.js), and how scripts/review.mjs checks it.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { addKey, blurLook, boxAt, keyNear, normalizeMask, placeAt, removeKey, shiftMask, BLUR_AMOUNT, type MaskBox } from '../src/masks.ts'
import { followFootage, layout, projectTime } from '../src/sequence.js'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b}`)
const nearBox = (a: { x: number; y: number; w: number; h: number }, b: typeof a, eps = 1e-6) => (['x', 'y', 'w', 'h'] as const).forEach((k) => near(a[k], b[k], eps))

// A face walking left to right between 2 s and 6 s, growing a little.
const walker = (): MaskBox => ({
  id: 'f',
  kind: 'blur',
  shape: 'ellipse',
  start: 1,
  end: 8,
  x: 0.1,
  y: 0.2,
  w: 0.1,
  h: 0.2,
  keys: [
    { t: 2, x: 0.1, y: 0.2, w: 0.1, h: 0.2 },
    { t: 6, x: 0.5, y: 0.2, w: 0.2, h: 0.3 },
  ],
})

test('boxAt: straight between keys, held before the first and after the last; no keys is x, y, w, h', () => {
  const m = walker()
  nearBox(boxAt(m, 1), { x: 0.1, y: 0.2, w: 0.1, h: 0.2 })
  nearBox(boxAt(m, 2), { x: 0.1, y: 0.2, w: 0.1, h: 0.2 })
  nearBox(boxAt(m, 4), { x: 0.3, y: 0.2, w: 0.15, h: 0.25 })
  nearBox(boxAt(m, 6), { x: 0.5, y: 0.2, w: 0.2, h: 0.3 })
  nearBox(boxAt(m, 7.5), { x: 0.5, y: 0.2, w: 0.2, h: 0.3 })
  const still: MaskBox = { id: 's', kind: 'blur', start: 0, end: 1, x: 0.3, y: 0.4, w: 0.2, h: 0.1 }
  nearBox(boxAt(still, 0.5), { x: 0.3, y: 0.4, w: 0.2, h: 0.1 })
  // Three keys: the middle segment is its own line.
  const three = { ...m, keys: [...m.keys!, { t: 7, x: 0.5, y: 0.6, w: 0.2, h: 0.3 }] }
  near(boxAt(three, 6.5).y, 0.4)
})

test('normalizeMask: keeps shape, amount, feather and sorted keys; x, y, w, h are the first key', () => {
  const raw = {
    ...walker(),
    amount: 500,
    feather: 0.3,
    keys: [
      { t: 6, x: 0.5, y: 0.2, w: 0.2, h: 0.3 },
      { t: 2, x: 0.1, y: 0.25, w: 0.1, h: 0.2 },
      { t: 4, x: 'no', y: 0, w: 0.1, h: 0.1 },
      { t: 6, x: 0.55, y: 0.2, w: 0.2, h: 0.3 },
    ],
    x: 0.9,
  }
  const m = normalizeMask(raw)!
  assert.equal(m.shape, 'ellipse')
  assert.equal(m.amount, 100) // clamped
  assert.equal(m.feather, 0.3)
  assert.deepEqual(
    m.keys!.map((k) => [k.t, k.x]),
    [
      [2, 0.1],
      [6, 0.55],
    ],
  )
  nearBox(m, { x: 0.1, y: 0.25, w: 0.1, h: 0.2 })
  // A round trip through JSON changes nothing.
  assert.deepEqual(normalizeMask(JSON.parse(JSON.stringify(m))), m)
  // A spotlight takes none of a blur's fields; an unknown shape is left out (a box).
  const s = normalizeMask({ ...raw, kind: 'spotlight' })!
  assert.equal(s.keys, undefined)
  assert.equal(s.shape, undefined)
  assert.equal(normalizeMask({ ...raw, shape: 'blob' })!.shape, undefined)
})

test('placing a box: without keys it moves; with keys it changes or adds the key at the playhead', () => {
  const still: MaskBox = { id: 's', kind: 'blur', start: 0, end: 5, x: 0.3, y: 0.4, w: 0.2, h: 0.1 }
  const moved = placeAt(still, 2, { x: 0.5, y: 0.5, w: 0.2, h: 0.1 })
  assert.equal(moved.keys, undefined)
  nearBox(moved, { x: 0.5, y: 0.5, w: 0.2, h: 0.1 })

  const m = walker()
  // Close to a key (within KEY_SNAP): that key changes.
  const a = placeAt(m, 6.03, { x: 0.6, y: 0.3, w: 0.2, h: 0.3 })
  assert.equal(a.keys!.length, 2)
  assert.equal(a.keys![1].t, 6)
  near(a.keys![1].x, 0.6)
  // Between keys: a new key there; x, y, w, h stay the first key.
  const b = placeAt(m, 4, { x: 0.3, y: 0.6, w: 0.15, h: 0.25 })
  assert.deepEqual(
    b.keys!.map((k) => k.t),
    [2, 4, 6],
  )
  near(boxAt(b, 4).y, 0.6)
  nearBox(b, b.keys![0])
  // Before the first key: the new key becomes the first, and x, y, w, h with it.
  const c = placeAt(m, 1.5, { x: 0, y: 0, w: 0.1, h: 0.1 })
  assert.equal(c.keys![0].t, 1.5)
  near(c.x, 0)

  // Add key here pins where it is now (nothing jumps); Remove key takes it away.
  const d = addKey(still, 2)
  assert.deepEqual(d.keys, [{ t: 2, x: 0.3, y: 0.4, w: 0.2, h: 0.1 }])
  const e = addKey(m, 4)
  nearBox(boxAt(e, 4), boxAt(m, 4))
  assert.ok(keyNear(e, 4))
  assert.equal(addKey(e, 4.01), e) // already one there
  const f = removeKey(e, 4)
  assert.deepEqual(f.keys, m.keys)
  // The last key going leaves the box where it was, with no keys.
  const g = removeKey(d, 2)
  assert.equal(g.keys, undefined)
  nearBox(g, { x: 0.3, y: 0.4, w: 0.2, h: 0.1 })
  // Moved along the timeline, its keys go with it.
  const h = shiftMask(m, 1.5)
  assert.deepEqual(
    h.keys!.map((k) => k.t),
    [3.5, 7.5],
  )
})

test('blurLook: the default is subtle; strength and the soft edge scale with the box; an oval stays solid over the box', () => {
  const m = walker()
  const look = blurLook(m, 2) // twice as wide as tall: the short side is its height (1)
  assert.equal(look.shape, 'ellipse')
  near(look.radius, BLUR_AMOUNT / 100)
  near(look.feather, 0.25)
  // The solid middle of the oval covers the box in both directions.
  near(look.stop, Math.max(2 / 2.5, 1 / 1.5))
  const tall = blurLook({ ...m, amount: 40, feather: 0.5 }, 0.5) // short side is the width
  near(tall.radius, 0.4 * 0.5)
  near(tall.feather, 0.25)
  assert.equal(blurLook({ ...m, shape: undefined }, 1).shape, 'rect')
})

// ---- Following the footage -----------------------------------------------------------------
type Clip = { id: string; media: string; edit: { trim: { start: number; end: number }; cuts: { id: string; start: number; end: number }[]; speeds: { id: string; start: number; end: number; rate: number }[]; splits: number[]; zooms: [] } }
const clip = (id: string, media: string, a: number, b: number, more: Partial<Clip['edit']> = {}): Clip => ({ id, media, edit: { trim: { start: a, end: b }, cuts: [], speeds: [], splits: [], zooms: [], ...more } })
const doc = (clips: Clip[], boxes: MaskBox[]) => ({ clips, edit: { overlays: [], sounds: [], music: [], boxes }, comments: [] })
// Where the box is on the picture when recording time r of clip i plays.
const atFootage = (clips: Clip[], boxes: MaskBox[], i: number, r: number) => boxAt(boxes[0], projectTime(layout(clips as never), clips as never, i, r))
const follow = (from: Clip[], to: Clip[], m = walker()) => {
  const out = followFootage(doc(from, [m]) as never, doc(to, [m]) as never)
  return out.edit.boxes as MaskBox[]
}
// The box is on the same footage after the change, at every recording time listed (a 1/60 s
// sample can be up to a frame out at a gap, so a little slack).
const sameOnFootage = (from: Clip[], to: Clip[], moved: MaskBox[], spots: [number, number, number][], eps = 0.004) => {
  for (const [i, j, r] of spots) nearBox(atFootage(to, moved, j, r), atFootage(from, [walker()], i, r), eps)
}

test('keys follow their footage: a later clip moved, a front trim, a cut in the middle', () => {
  const A = [clip('a', 'A', 0, 10)]
  // Something before it got longer: everything moves 3 s later, keys too.
  const pre = [clip('p', 'P', 0, 3), clip('a', 'A', 0, 10)]
  const later = follow(A, pre)
  assert.deepEqual(
    later[0].keys!.map((k) => k.t),
    [5, 9],
  )
  assert.equal(later[0].start, 4)
  // Nothing about its footage changed: the keys are exactly as they were.
  assert.deepEqual(follow(A, [clip('a', 'A', 0, 10)])[0].keys, walker().keys)

  // The first 3 s trimmed off: the key at 2 s is gone, and the box starts where it was at 3 s.
  const trimmed = [clip('a', 'A', 3, 10)]
  const t = follow(A, trimmed)
  near(t[0].start, 0)
  sameOnFootage(A, trimmed, t, [
    [0, 0, 3],
    [0, 0, 4.5],
    [0, 0, 6],
    [0, 0, 7],
  ])
  assert.ok(t[0].keys!.every((k) => k.t >= 0))

  // 3 to 5 s cut out of the middle of its walk: either side stays on its footage.
  const cut = [clip('a', 'A', 0, 10, { cuts: [{ id: 'c', start: 3, end: 5 }] })]
  const c = follow(A, cut)
  near(c[0].end, 6)
  sameOnFootage(A, cut, c, [
    [0, 0, 2],
    [0, 0, 2.9],
    [0, 0, 5.05],
    [0, 0, 5.5],
    [0, 0, 6],
  ])
  // Applying the same change again changes nothing more.
  assert.deepEqual(follow(cut, cut, c[0]), c)
})

test('a cut that leaves only a still part of a keyed blur keeps it in place (it used to crash the editor)', () => {
  // The face holds still until 2 s, so 1 to 1.5 s has no key of its own and nothing moves in it.
  const left = follow([clip('a', 'A', 0, 10)], [clip('a', 'A', 0, 1.5)])
  assert.equal(left.length, 1)
  assert.equal(left[0].keys?.length, 1)
  nearBox(boxAt(left[0], 1.2), { x: 0.1, y: 0.2, w: 0.1, h: 0.2 })
})

test('keys follow their footage: a speed change, a split, clips reordered', () => {
  const A = [clip('a', 'A', 0, 10)]
  // 2x from 0 to 4 s: the walk's first half plays in half the time.
  const fast = [clip('a', 'A', 0, 10, { speeds: [{ id: 's', start: 0, end: 4, rate: 2 }] })]
  const f = follow(A, fast)
  sameOnFootage(A, fast, f, [
    [0, 0, 2],
    [0, 0, 4],
    [0, 0, 6],
    [0, 0, 7],
  ])

  // Split at 4 s into two clips of the same recording: the box crosses the join on its footage.
  const split = [clip('a', 'A', 0, 4), clip('a2', 'A', 4, 10)]
  const s = follow(A, split)
  sameOnFootage(A, split, s, [
    [0, 0, 2],
    [0, 0, 3],
    [0, 1, 5],
    [0, 1, 6],
  ])

  // Reordered: another clip moved in front of it. It keeps its walk, on its footage.
  const two = [clip('a', 'A', 0, 10), clip('b', 'B', 0, 5)]
  const swapped = [clip('b', 'B', 0, 5), clip('a', 'A', 0, 10)]
  const r = follow(two, swapped)
  sameOnFootage(two, swapped, r, [
    [0, 1, 2],
    [0, 1, 4],
    [0, 1, 6],
  ])
  assert.equal(r[0].start, 6)

  // A blur without keys is unchanged by any of this: no keys appear.
  const plain = followFootage(doc(A, [{ ...walker(), keys: undefined }]) as never, doc(fast, [{ ...walker(), keys: undefined }]) as never).edit.boxes as MaskBox[]
  assert.equal(plain[0].keys, undefined)
})

// ---- The review tool -------------------------------------------------------------------------
// scripts/review.mjs, run in a temporary folder of its own (its projects and recordings), so no
// real project is touched.
const HERE = path.dirname(fileURLToPath(import.meta.url))
const REPO = path.resolve(HERE, '../..')
function reviewRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'blur-review-'))
  fs.mkdirSync(path.join(root, 'scripts'))
  fs.copyFileSync(path.join(REPO, 'scripts/review.mjs'), path.join(root, 'scripts/review.mjs'))
  fs.symlinkSync(path.join(REPO, 'editor'), path.join(root, 'editor'))
  const rec = path.join(root, 'recordings/R')
  fs.mkdirSync(rec, { recursive: true })
  const video = { file: 'recording.mp4', width: 1920, height: 1080, fps: 30, duration: 10, codec: 'h264', cursorInVideo: true, hasAudio: false }
  fs.writeFileSync(path.join(rec, 'events.json'), JSON.stringify({ version: 1, recorder: 'import', source: { kind: 'video', title: 'R', clip: true }, video, events: [] }))
  const proj = { version: 3, status: 'draft', revision: 1, clips: [{ id: 'c1', media: 'R', edit: { trim: { start: 0, end: 10 }, cuts: [], speeds: [], splits: [], zooms: [] } }], edit: { overlays: [], sounds: [], music: [], boxes: [] }, comments: [], markers: [], layers: [] }
  fs.mkdirSync(path.join(root, 'projects/.review'), { recursive: true })
  fs.writeFileSync(path.join(root, 'projects/P.json'), JSON.stringify(proj))
  return { root, proj }
}
const apply = (root: string, draft: unknown) => {
  fs.writeFileSync(path.join(root, 'projects/.review/P.json'), JSON.stringify(draft))
  return spawnSync(process.execPath, [path.join(root, 'scripts/review.mjs'), 'apply', 'P'], { encoding: 'utf8' })
}

test('review.mjs apply: checks a blur’s shape, amount, feather and keys, and refuses edit.blurs', () => {
  const { root, proj } = reviewRoot()
  try {
    const bad = {
      ...proj,
      edit: {
        ...proj.edit,
        blurs: [],
        boxes: [
          { id: 'a', kind: 'blur', start: 1, end: 3, x: 0.1, y: 0.1, w: 0.1, h: 0.1, shape: 'blob', amount: 0, feather: 2, keys: [{ t: 2, x: 0.1, y: 0.1, w: 0.1, h: 0.1 }, { t: 2, x: 0.1, y: 0.1, w: 0, h: 0.1 }, { t: 40, x: 0.1, y: 0.1, w: 0.1, h: 0.1 }] },
          { id: 'b', kind: 'spotlight', start: 1, end: 3, x: 0.1, y: 0.1, w: 0.1, h: 0.1, shape: 'ellipse' },
        ],
      },
    }
    const no = apply(root, bad)
    assert.notEqual(no.status, 0)
    for (const want of ['edit.blurs is not a list', '.shape must be rect, ellipse, pill, heart, star, flower or cloud', '.amount must be 1 to 100', '.feather must be 0 to 1', 'keys[1].t must come after', 'keys[1] needs x, y, w, h', 'keys[2].t must be a time inside the video', 'edit.boxes[1]: shape are for a blur only'])
      assert.ok(no.stderr.includes(want), `missing "${want}" in:\n${no.stderr}`)

    const good = { ...proj, edit: { ...proj.edit, boxes: [{ ...walker(), amount: 35, feather: 0.2 }] } }
    const ok = apply(root, good)
    assert.equal(ok.status, 0, ok.stderr)
    const saved = JSON.parse(fs.readFileSync(path.join(root, 'projects/P.json'), 'utf8'))
    assert.deepEqual(saved.edit.boxes[0].keys, walker().keys)
    assert.equal(saved.edit.boxes[0].shape, 'ellipse')
    // show lists a blur with its look filled in.
    const shown = spawnSync(process.execPath, [path.join(root, 'scripts/review.mjs'), 'show', 'P'], { encoding: 'utf8' })
    assert.equal(shown.status, 0, shown.stderr)
    assert.ok(shown.stdout.includes('"amount": 35') && shown.stdout.includes('"keys"'), shown.stdout.slice(0, 400))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

// 25 Dec 2026, moving a text used to push the blurs off their faces.
test('a blur goes with the clip it covers, and never lands on other footage', () => {
  const m = (id: string, start: number, end: number, more: Partial<MaskBox> = {}): MaskBox => ({ id, kind: 'blur', start, end, x: 0.1, y: 0.1, w: 0.2, h: 0.2, ...more })
  const run = (from: Clip[], to: Clip[], boxes: MaskBox[]) => (followFootage(doc(from, boxes) as never, doc(to, boxes) as never).edit.boxes as MaskBox[]).map((b) => [b.id, b.start, b.end])
  const abc = [clip('a', 'A', 0, 4), clip('b', 'B', 0, 2), clip('c', 'C', 0, 3)]
  const bac = [abc[1], abc[0], abc[2]]
  // Starts a frame before b: moves with b, not with the end of a.
  assert.deepEqual(run(abc, bac, [m('x', 3.983, 6)]), [['x', 0, 2]])
  // Really covers both a and b: each clip keeps its part.
  assert.deepEqual(run(abc, bac, [m('x', 3, 6)]), [['x', 0, 2], ['x-2', 5, 6]].sort((p, q) => Number(q[1]) - Number(p[1])))
  // Its footage trimmed away or its clip deleted: it goes too, instead of piling up at a start.
  const trimmed = [clip('a', 'A', 2, 4), abc[1], abc[2]]
  assert.deepEqual(run(abc, trimmed, [m('gone', 0.5, 1.5), m('part', 1, 3), m('later', 4.5, 5)]), [['part', 0, 1], ['later', 2.5, 3]])
  assert.deepEqual(run(abc, [abc[0], abc[2]], [m('x', 4.2, 5.8)]), [])
  // Nothing changed: exactly as it was, tiny ones too.
  assert.deepEqual(run(abc, abc, [m('x', 1.234567, 1.27), m('y', 3.983, 6)]), [['x', 1.234567, 1.27], ['y', 3.983, 6]])
})

test('trimming one clip leaves the blurs on every other clip exactly as they were, only moved along', () => {
  // A real case: 1.9 s into b there's a cut, and a blur has a key right on that join (736.53 s), where
  // rounding puts the time a hair inside the cut. It used to be dropped.
  const clips = [clip('a', 'one', 0, 734.63), clip('b', 'two', 4973.7, 4990.58, { cuts: [{ id: 'k', start: 4975.6, end: 4982.4 }] }), clip('c', 'three', 0, 10)]
  const key = (t: number, x: number) => ({ t, x, y: 0.2, w: 0.1, h: 0.2 })
  const box = (id: string, keys: MaskBox['keys']): MaskBox => ({ ...walker(), id, start: keys![0].t - 0.013, end: keys!.at(-1)!.t, keys, x: keys![0].x })
  const boxes = [box('onJoin', [key(736.53, 0.1), key(736.863, 0.3), key(737.55, 0.5)]), box('far', [key(741, 0.4), key(742, 0.41), key(743.5, 0.8)]), box('overBoth', [key(744, 0.2), key(744.8, 0.6), key(745.5, 0.1)])]
  for (const less of [1, 0.37, -0]) {
    const to = [clip('a', 'one', 0, 734.63 - less), clips[1], clips[2]]
    const out = followFootage(doc(clips, boxes) as never, doc(to, boxes) as never).edit.boxes as MaskBox[]
    assert.equal(out.length, 3)
    out.forEach((b, i) => {
      assert.equal(b.keys!.length, 3, b.id)
      near(b.start, boxes[i].start - less)
      near(b.end, boxes[i].end - less)
      b.keys!.forEach((k, n) => (near(k.t, boxes[i].keys![n].t - less), nearBox(k, boxes[i].keys![n])))
      nearBox(b, boxes[i])
    })
  }
})
