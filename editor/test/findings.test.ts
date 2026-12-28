import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportChecks } from '../src/findings.ts'

type Doc = Parameters<typeof exportChecks>[0]
const clip = (id: string, start: number, end: number, more = {}) =>
  ({ id, media: 'A', edit: { trim: { start, end }, cuts: [], speeds: [], zooms: [], ...more } }) as unknown as Doc['clips'][number]
const doc = (clips: Doc['clips'], edit = {}) => ({ clips, edit: { overlays: [], music: [], boxes: [], ...edit } }) as unknown as Doc
const said = (d: Doc) => exportChecks(d).map((f) => `${f.t.toFixed(2)} ${f.what}`)

test('a tidy video has nothing to look at', () => {
  const z = { zooms: [{ id: 'z', t: 10, x: 0.5, y: 0.5, easeIn: 0 }] }
  const e = { boxes: [{ id: 'b', kind: 'blur', start: 5, end: 8 }], overlays: [{ id: 't', text: 'gym', start: 1, end: 2 }], music: [{ id: 'm', start: 0, end: 6, fadeOut: 1.5 }] }
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 10, 13, z)], e)), [])
})

test('a shot that flashes by, also one left between two cuts', () => {
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 10, 10.2), clip('c', 20, 25)])), ['5.00 Shot is only 0.2 s long'])
  assert.deepEqual(said(doc([clip('a', 0, 5, { cuts: [{ id: 'k', start: 2, end: 3 }, { id: 'l', start: 3.1, end: 4 }] })])), ['2.00 Shot is only 0.1 s long'])
})

test('a clip that was only split is still one shot', () => {
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 5, 5.2), clip('c', 5.2, 9)])), [])
})

test('a border or a blur that misses its cut by a few frames', () => {
  const z = { zooms: [{ id: 'z', t: 10.08, x: 0.5, y: 0.5, easeIn: 0 }] }
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 10, 13, z)])), ['5.00 Zoom or border starts just after the cut'])
  const b = (start: number, end: number) => ({ boxes: [{ id: 'b', kind: 'blur', start, end }] })
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 10, 13)], b(5.06, 8))), ['5.00 Blur starts just after the cut'])
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 10, 13)], b(1, 4.93))), ['4.93 Blur ends just before the cut'])
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 10, 13)], b(2, 4))), [], 'on purpose, in the middle of a shot')
})

test('a zoom that eases in, or comes later in the shot, is on purpose', () => {
  const z = (t: number, easeIn: number) => clip('b', 10, 13, { zooms: [{ id: 'z', t, x: 0.5, y: 0.5, easeIn }] })
  assert.deepEqual(said(doc([clip('a', 0, 5), z(10.08, 0.6)])), [])
  assert.deepEqual(said(doc([clip('a', 0, 5), z(11, 0)])), [])
})

test('text too fast to read, and music that breaks off', () => {
  assert.deepEqual(said(doc([clip('a', 0, 9)], { overlays: [{ id: 't', text: 'way worse than\nbrownie batter', start: 3, end: 3.8 }] })), ['3.00 Text goes by fast: “way worse than brownie batter”'])
  assert.deepEqual(said(doc([clip('a', 0, 9)], { music: [{ id: 'm', start: 0, end: 6, fadeOut: 0.1 }] })), ['5.00 Music stops suddenly'])
  assert.deepEqual(said(doc([clip('a', 0, 9)], { music: [{ id: 'm', start: 0, fadeOut: 0 }] })), [], 'it ends with the video')
})

test('the same thing at the same cut is said once', () => {
  const b = (id: string, end: number) => ({ id, kind: 'blur', start: 1, end })
  assert.deepEqual(said(doc([clip('a', 0, 5), clip('b', 10, 13)], { boxes: [b('x', 4.95), b('y', 4.93), b('z', 5)] })), ['4.93 Blur ends just before the cut'])
})

const at = (t: number, more = {}) => ({ zooms: [{ id: 'z', t, x: 0.5, y: 0.5, easeIn: 0, easeOut: 0, hold: 5, ...more }] })
const rest = { overlays: [], music: [], boxes: [] }

test('music that was split, or handed over to another song, plays on', () => {
  const m = (...music: object[]) => said(doc([clip('a', 0, 20)], { music }))
  assert.deepEqual(m({ id: '1', start: 0, end: 8, fadeOut: 0 }, { id: '2', start: 8, offset: 8, fadeOut: 1 }), [], 'split')
  assert.deepEqual(m({ id: '1', start: 0, end: 10, fadeOut: 0 }, { id: '2', start: 8, fadeOut: 1 }), [], 'handed over')
  assert.deepEqual(m({ id: '1', start: 0, end: 10, fadeOut: 0, volume: 0 }), [], 'silent')
  assert.deepEqual(m({ id: '1', start: 25, end: 19, fadeOut: 0 }), [], 'after the end')
  assert.deepEqual(m({ id: '1', start: 0, end: 10, fadeOut: 0 }, { id: '2', start: 8, end: 15, fadeOut: 1, volume: 0 }), ['9.00 Music stops suddenly'], 'a silent song covers nothing')
})

test('a text that was split is read as one, captions follow the voice, and text past the end is left alone', () => {
  const o = (...overlays: object[]) => said(doc([clip('a', 0, 9)], { overlays }))
  const t = { text: 'a line of thirty-one characters', x: 0.5, y: 0.5 }
  assert.deepEqual(o({ ...t, id: '1', start: 1, end: 2 }, { ...t, id: '2', start: 2, end: 3 }), [])
  assert.equal(o({ ...t, id: '1', start: 1, end: 1.5 }, { ...t, id: '2', start: 1.5, end: 2 }).length, 1, 'still too fast: said once')
  assert.deepEqual(o({ id: '1', text: 'No.', start: 1, end: 1.4, caption: true }), [])
  assert.deepEqual(o({ id: '1', text: 'hi', start: 40, end: 40.1 }), [])
})

test('a blur the export already stretches to the cut is fine', () => {
  const b = (start: number, end: number) => said(doc([clip('a', 0, 5), clip('b', 10, 13)], { boxes: [{ id: 'b', kind: 'blur', start, end }] }))
  assert.deepEqual(b(5.03, 7), [])
  assert.deepEqual(b(1, 4.97), [])
})

test('a border that ends just before a cut, or starts just before one', () => {
  assert.deepEqual(said(doc([clip('b', 10, 13, at(11, { hold: 1.92 })), clip('c', 0, 3)])), ['2.92 Zoom or border ends just before the cut'])
  assert.deepEqual(said(doc([clip('a', 0, 5, at(4.92)), clip('b', 10, 13)])), ['4.92 Zoom or border starts just before the cut'])
  assert.deepEqual(said(doc([clip('b', 10, 13, at(11, { hold: 5 })), clip('c', 0, 3)])), [], 'held to the cut')
  assert.deepEqual(said({ ...doc([clip('a', 0, 5), clip('b', 10, 13, at(10.08))]), zoom: { enabled: false } } as unknown as Doc), [], 'zooms are off')
})

test('layers: a flash under a full-screen one is not seen, a layer that flashes is', () => {
  const l = (clips: Doc['clips'], ...layers: object[]) => said({ clips, edit: rest, layers } as unknown as Doc)
  const full = { id: 'l', media: 'L', offset: 0, rate: 1, opacity: 1, radius: 0, box: { x: 0, y: 0, w: 1, h: 1 } }
  const cut = [clip('a', 0, 5), clip('b', 10, 10.2), clip('c', 0, 5)]
  assert.deepEqual(l(cut, { ...full, start: 4, end: 7 }), [])
  assert.deepEqual(l(cut, { ...full, start: 4, end: 7, box: { x: 0.6, y: 0, w: 0.4, h: 0.4 } }), ['5.00 Shot is only 0.2 s long'])
  assert.deepEqual(l([clip('a', 0, 9)], { ...full, start: 4, end: 4.1 }), ['4.00 Shot on top is only 0.1 s long'])
  assert.deepEqual(l([clip('a', 0, 9)], { ...full, start: 4, end: 4.1 }, { ...full, id: 'm', start: 4.1, offset: 0.1, end: 6 }), [], 'only split')
})
