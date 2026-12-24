// E: picking what is at the playhead without a mouse (editor/src/pickAt.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { ClipState } from '../src/clipOps.ts'
import { nextThing, thingsAt } from '../src/pickAt.ts'
import { fillClipEdit, layout } from '../src/sequence.js'
import type { ProjectEdit } from '../src/types.ts'
import { DEFAULT_ZOOM, type Zoom } from '../src/zoom.ts'

const zoom = { id: 'z', t: 2, x: 0.5, y: 0.5, level: 2, easeIn: 0.5, hold: 1, easeOut: 0.5 } as Zoom
const clip = (id: string, zooms: Zoom[] = []): ClipState => ({ id, media: id, edit: { ...fillClipEdit({ zooms: [] }, 4), zooms }, fit: 'blur', useTest: false, cover: {} as ClipState['cover'] })
const clips = [clip('a', [zoom]), clip('b')]
const edit = { overlays: [{ id: 't', start: 1, end: 5, text: 'A title   that goes on for quite a while' }], sounds: [{ id: 's', t: 2.1, sound: 'x', volume: 1 }], music: [{ id: 'm', sound: 'x', start: 0, volume: 1 }] } as unknown as ProjectEdit
const at = (T: number) => { const i = T < 4 ? 0 : 1; return thingsAt({ clips, edit, layers: [], markers: [{ id: 'k', t: 6 }], lay: layout(clips), zoom: DEFAULT_ZOOM, i, r: T - i * 4, T }) }
const ids = (T: number) => at(T).map((x) => x.sel.id)

test('what is at the playhead, in the timeline’s order', () => {
  assert.deepEqual(ids(2), ['a#0', 'z', 't', 's', 'm'])
  assert.deepEqual(ids(0.5), ['a#0', 'm'])
  assert.deepEqual(ids(6), ['b#0', 'm', 'k'])
})
test('at a join it is the clip about to play', () => assert.equal(ids(4)[0], 'b#0'))
test('a zoom says which clip it is in, and long words are cut short', () => {
  assert.equal(at(2)[1].sel.clip, 'a')
  assert.equal(at(2)[2].name, 'Text, “A title that goes on fo…”')
})
test('E goes round, ⇧E goes back, and something picked elsewhere starts it again', () => {
  const l = at(2)
  assert.equal(nextThing(l, null), 0)
  assert.equal(nextThing(l, l[0].sel), 1)
  assert.equal(nextThing(l, l[4].sel), 0)
  assert.equal(nextThing(l, l[0].sel, true), 4)
  assert.equal(nextThing(l, { kind: 'text', id: 'other' }), 0)
})
