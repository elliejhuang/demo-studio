// One frame for every clip (src/frameAll.ts). Run: npm test
import assert from 'node:assert/strict'
import test from 'node:test'
import type { ClipState } from '../src/clipOps.ts'
import { frameOf, joinFrame, withCover, withFrame, withoutFrame } from '../src/frameAll.ts'

const clip = (id: string, more: Partial<ClipState> = {}) => ({ id, media: id, cover: { enabled: false, height: 10, theme: 'light', label: id, url: '' }, ...more }) as ClipState
const kinds = (cs: ClipState[]) => cs.map(frameOf)

test('an iPhone picked on one clip goes on every clip but the end screen', () => {
  const cs = [clip('a'), clip('b', { device: { kind: 'ipad', color: 'light' } }), clip('end', { endScreen: true })]
  const out = withFrame(cs, 'a', true, 'iphone')
  assert.deepEqual(kinds(out), ['iphone', 'iphone', 'none'])
  assert.deepEqual(kinds(cs), ['none', 'ipad', 'none'])
  assert.deepEqual(kinds(withFrame(out, 'a', true, 'none')), ['none', 'none', 'none'])
  assert.ok(!('device' in withFrame(out, 'a', true, 'browser')[1]))
})
test('"This clip" changes only that clip, and an end screen can be framed on its own', () => {
  assert.deepEqual(kinds(withFrame([clip('a'), clip('b')], 'b', false, 'iphone')), ['none', 'iphone'])
  assert.deepEqual(kinds(withFrame([clip('a'), clip('end', { endScreen: true })], 'end', false, 'ipad')), ['none', 'ipad'])
})
test('a dark bar is shared; a tab title is not; a height only with clips of the same size', () => {
  const cs = [clip('a'), clip('b'), clip('tall')]
  const size = (c: ClipState) => (c.id === 'tall' ? '9x16' : '16x9')
  assert.deepEqual(withCover(cs, 'a', true, (c) => ({ ...c, theme: 'dark' }), 'theme', size).map((c) => c.cover.theme), ['dark', 'dark', 'dark'])
  assert.deepEqual(withCover(cs, 'a', true, (c) => ({ ...c, label: 'Hi' }), 'label', size).map((c) => c.cover.label), ['Hi', 'b', 'tall'])
  assert.deepEqual(withCover(cs, 'a', true, (c) => ({ ...c, height: 14 }), 'height', size).map((c) => c.cover.height), [14, 14, 10])
  assert.deepEqual(withCover(cs, 'a', false, (c) => ({ ...c, theme: 'dark' }), 'theme', size).map((c) => c.cover.theme), ['dark', 'light', 'light'])
})
test('a clip added later takes the frame all the others share, and none when they differ', () => {
  const phones = withFrame([clip('a'), clip('b')], 'a', true, 'iphone', 'light')
  assert.deepEqual(joinFrame(clip('new'), phones).device, { kind: 'iphone', color: 'light' })
  assert.equal(frameOf(joinFrame(clip('new'), [...phones, clip('bare')])), 'none')
  assert.equal(frameOf(joinFrame(clip('new'), [])), 'none')
})
test('Reset clears every clip', () => {
  const cs = withFrame([clip('a'), clip('b')], 'a', true, 'iphone')
  assert.deepEqual(kinds(withoutFrame(cs, 'a', true, (c) => ({ ...c.cover, enabled: false }))), ['none', 'none'])
})
