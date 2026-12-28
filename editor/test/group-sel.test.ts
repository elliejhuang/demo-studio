// Several things picked together (editor/src/groupSel.ts), and a sound block's fades (detach.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { sourceGainAt } from '../src/audio'
import { audioFades, clipAudioSources, normalizeClipAudio } from '../src/detach'
import { lenText } from '../src/edit'
import { copyGroup, dropFromEdit, isGroup, isPicked, itemsOf, moveGroup, ownTracks, pickKey, selOf, toggleItem, unpickKey } from '../src/groupSel'
import type { Sel } from '../src/Timeline'
import type { Layer, ProjectEdit } from '../src/types'

const T = (id: string): Sel => ({ kind: 'text', id })
const edit = () =>
  ({
    overlays: [{ id: 'a', start: 1, end: 2 }, { id: 'b', start: 3, end: 5 }],
    sounds: [{ id: 's', t: 2.5, sound: 'x', volume: 1 }],
    music: [{ id: 'm', start: 4, sound: 'x', volume: 1, fadeIn: 0, fadeOut: 0, offset: 0 }],
    boxes: [{ id: 'k', kind: 'blur', start: 1.5, end: 2.5, x: 0, y: 0, w: 1, h: 1, keys: [{ t: 1.5, x: 0, y: 0, w: 1, h: 1 }, { t: 2, x: 0, y: 0, w: 1, h: 1 }] }],
    audio: [{ id: 'au', media: 'r', start: 6, end: 8, offset: 1, rate: 1, volume: 1 }],
  }) as unknown as ProjectEdit
const layers = [{ id: 'l1', start: 2, end: 4, track: 0 }, { id: 'l2', start: 5, end: 7, track: 0 }] as unknown as Layer[]

test('a selection of one kind of clip or layer keeps its own shape; a mix is a group', () => {
  assert.deepEqual(selOf([{ kind: 'clip', id: 'c#0' }, { kind: 'clip', id: 'c#1' }]), { kind: 'clip', id: 'c#0', ids: ['c#0', 'c#1'] })
  assert.deepEqual(selOf([{ kind: 'layer', id: 'l1' }], true), { kind: 'layer', id: 'l1' })
  assert.deepEqual(selOf([T('a')]), T('a'))
  assert.equal(selOf([T('a')], true)!.kind, 'many')
  assert.equal(selOf([]), null)
  const mix = selOf([T('a'), { kind: 'clip', id: 'c#0' }])
  assert.ok(isGroup(mix) && isPicked(mix, 'clip', 'c#0') && !isPicked(mix, 'clip', 'c#1'))
  assert.ok(isGroup({ kind: 'text', id: 'a', ids: ['a', 'b'] }) && !isGroup({ kind: 'clip', id: 'x', ids: ['x', 'y'] }) && !isGroup(T('a')))
})

test('Shift-click adds and takes out; a join is never part of a group', () => {
  const two = toggleItem(T('a'), T('b'))
  assert.deepEqual(itemsOf(two).map((x) => x.id), ['b', 'a'])
  assert.deepEqual(toggleItem(two, T('b')), T('a'))
  assert.deepEqual(toggleItem({ kind: 'join', id: 'c#1' }, T('a')), T('a'))
  const z: Sel = { kind: 'zoom', id: 'z|1', clip: 'c' }
  assert.deepEqual(unpickKey(pickKey(z)), z)
})

test('a group moves by one amount, held inside the video, and blurs keep their keys', () => {
  const sel = selOf([T('a'), T('b'), { kind: 'sound', id: 's' }, { kind: 'mask', id: 'k' }, { kind: 'layer', id: 'l1' }, { kind: 'marker', id: 'mk' }, { kind: 'clip', id: 'c#0' }])
  const doc = { edit: edit(), layers, markers: [{ id: 'mk', t: 3 }] }
  const r = moveGroup(doc, sel, 2, 20)
  assert.equal(r.d, 2)
  assert.deepEqual(r.edit.overlays.map((x) => [x.start, x.end]), [[3, 4], [5, 7]])
  assert.equal(r.edit.sounds[0].t, 4.5)
  assert.deepEqual([r.edit.boxes![0].start, r.edit.boxes![0].end, ...r.edit.boxes![0].keys!.map((k) => k.t)], [3.5, 4.5, 3.5, 4])
  assert.deepEqual([r.layers[0].start, r.layers[1].start, r.markers[0].t, r.edit.music[0].start], [4, 5, 5, 4])
  assert.equal(moveGroup(doc, sel, -9, 20).d, -1)
  assert.equal(moveGroup(doc, sel, 9, 6).d, 1)
  assert.equal(moveGroup(doc, selOf([{ kind: 'clip', id: 'c#0' }]), 3, 20).d, 0)
  // Landing on another layer of its track, it gets its own.
  assert.equal(ownTracks(r.layers, new Set(['l1'])).find((l) => l.id === 'l1')!.track, 1)
})

test('Delete and Copy take what is picked', () => {
  const left = dropFromEdit(edit(), selOf([T('a'), { kind: 'audio', id: 'au' }, { kind: 'music', id: 'm' }]))
  assert.deepEqual([left.overlays.length, left.audio!.length, left.music.length, left.sounds.length, left.boxes!.length], [1, 0, 0, 1, 1])
  assert.equal(copyGroup(edit(), selOf([T('a'), T('b')]))!.items.length, 2)
  assert.equal(copyGroup(edit(), selOf([T('a'), { kind: 'sound', id: 's' }])), null)
})

test('a sound block fades in and out, in the plan and after a reload', () => {
  const a = { ...edit().audio![0], fadeIn: 1, fadeOut: 0.5 }
  assert.deepEqual(normalizeClipAudio(JSON.parse(JSON.stringify([a]))), [a])
  assert.ok(!('fadeIn' in normalizeClipAudio([edit().audio![0]])[0]))
  const [s] = clipAudioSources([a], 20, () => ({ hasSound: true, tracks: [], duration: 30 }))
  assert.deepEqual([6, 6.5, 7, 7.75, 8].map((t) => sourceGainAt(s, t)), [0, 0.5, 1, 0.5, 0])
  // Trimmed shorter than its fades, they still fit.
  assert.deepEqual(audioFades({ fadeIn: 3, fadeOut: 3 }, 4), { fadeIn: 3, fadeOut: 1 })
})

test('a length reads in seconds, then minutes', () => assert.deepEqual([lenText(2.25), lenText(64.5)], ['2.25s', '1:04.50']))
