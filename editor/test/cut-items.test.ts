// Cutting and speeding up overlays, detached audio, music, titles and blurs (editor/src/cutItems.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { cutItems, speedable, speedItems } from '../src/cutItems'
import { boxAt } from '../src/masks'
import type { GroupDoc } from '../src/groupSel'
import type { Sel } from '../src/Timeline'

const doc = () =>
  ({
    markers: [],
    layers: [{ id: 'l1', media: 'r', start: 2, end: 6, offset: 1, rate: 2, track: 0 }, { id: 'l2', media: 'r', start: 6, end: 8, offset: 0, rate: 1, track: 0 }, { id: 'pic', media: 'photo', start: 1, end: 3, offset: 0.5, rate: 1, track: 1 }],
    edit: {
      overlays: [{ id: 't', start: 1, end: 5, fadeIn: 0.3, fadeOut: 0.4 }],
      sounds: [{ id: 's', t: 2, sound: 'x', volume: 1 }],
      music: [{ id: 'm', start: 1, sound: 'x', volume: 1, fadeIn: 1, fadeOut: 2, offset: 3 }],
      boxes: [{ id: 'b', kind: 'blur', start: 0, end: 4, x: 0, y: 0, w: 0.2, h: 0.2, keys: [{ t: 0, x: 0, y: 0, w: 0.2, h: 0.2 }, { t: 4, x: 0.4, y: 0.4, w: 0.2, h: 0.2 }] }],
      audio: [{ id: 'a', media: 'r', start: 2, end: 6, offset: 1, rate: 1, volume: 1, fadeIn: 3 }],
    },
  }) as unknown as GroupDoc
const all: Sel = { kind: 'many', id: 'many', items: [{ kind: 'layer', id: 'l1' }, { kind: 'text', id: 't' }, { kind: 'music', id: 'm' }, { kind: 'mask', id: 'b' }, { kind: 'audio', id: 'a' }, { kind: 'layer', id: 'pic' }] }
const still = (m: string) => m === 'photo'

test('cuts everything picked at one moment, each half playing on from where it was', () => {
  const { doc: d, cut } = cutItems(doc(), all, 2.5, 20, still)
  assert.equal(cut, 6)
  const l = d.layers.filter((x) => x.media === 'r' && x.start < 6)
  assert.deepEqual(l.map((x) => [x.start, x.end, x.offset]), [[2, 2.5, 1], [2.5, 6, 2]])
  assert.deepEqual(d.edit.audio!.map((x) => [x.start, x.end, x.offset, x.fadeIn]), [[2, 2.5, 1, 0.5], [2.5, 6, 1.5, undefined]])
  assert.deepEqual(d.edit.overlays.map((x) => [x.start, x.end, x.fadeIn, x.fadeOut]), [[1, 2.5, 0.3, 0], [2.5, 5, 0, 0.4]])
  assert.deepEqual(d.edit.music.map((x) => [x.start, x.end, x.offset, x.fadeIn, x.fadeOut]), [[1, 2.5, 3, 1, 0], [2.5, undefined, 4.5, 0, 2]])
  assert.deepEqual(d.layers.filter((x) => x.media === 'photo').map((x) => x.offset), [0.5, 0.5])
  assert.equal(new Set([...d.layers, ...d.edit.music, ...d.edit.audio!, ...d.edit.overlays].map((x) => x.id)).size, 11)
})

test('a moving blur goes on exactly where it was', () => {
  const was = doc().edit.boxes![0]
  for (const T of [0.5, 1.7, 2.5, 3.98 - 0.1]) {
    const [a, b] = cutItems(doc(), all, T, 20).doc.edit.boxes!
    for (let t = 0; t <= 4; t += 0.1) {
      const now = boxAt(t < T ? a : b, t)
      assert.ok(Math.abs(now.x - boxAt(was, t).x) < 0.0005, `${t} after a cut at ${T}`)
    }
    assert.ok(a.keys!.every((k) => k.t <= a.end) && b.keys!.every((k) => k.t >= b.start))
  }
})

test('leaves alone what isn’t under the playhead, and says when it is too close to an edge', () => {
  const d = doc()
  assert.deepEqual(cutItems(d, { kind: 'layer', id: 'l2' }, 3, 20), { doc: d, cut: 0, edge: false })
  assert.deepEqual(cutItems(d, { kind: 'layer', id: 'l1' }, 2.05, 20), { doc: d, cut: 0, edge: true })
  assert.equal(cutItems(d, { kind: 'sound', id: 's' }, 2, 20).cut, 0)
  assert.equal(cutItems(d, null, 3, 20).cut, 0)
})

test('speed keeps the same footage: faster is shorter, slower is longer and never over another overlay', () => {
  const ids = new Set(['l1', 'a'])
  const fast = speedItems(doc(), ids, 4, 20)
  assert.deepEqual([fast.layers[0].start, fast.layers[0].end, fast.layers[0].offset, fast.layers[0].track], [2, 4, 1, 0])
  assert.deepEqual([fast.edit.audio![0].end, fast.edit.audio![0].fadeIn], [3, 1])
  const slow = speedItems(doc(), ids, 1, 20)
  assert.deepEqual([slow.layers[0].end, slow.layers[0].track], [10, 2])
  assert.equal(slow.layers[1].track, 0)
  assert.equal(speedItems(doc(), ids, 0.5, 9).layers[0].end, 9)
})

test('pictures, and a mix with main clips, have no Speed of their own', () => {
  assert.deepEqual(speedable(doc(), all, still).map((x) => x.id), ['l1', 'a'])
  assert.deepEqual(speedable(doc(), { ...all, items: [...all.items!, { kind: 'clip', id: 'c#0' }] }, still), [])
})
