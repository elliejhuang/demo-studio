// Keys for the timeline pictures kept between visits (frameCache.ts). Run with `npm test` in editor/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cacheKey, stampFrom } from '../src/frameCache.ts'

test('a replaced recording never shows the old pictures', () => {
  const a = stampFrom(true, '100', 'Mon')
  const b = stampFrom(true, '100', 'Tue')
  assert.notEqual(cacheKey('/r/a.mp4', a!, 1, 88), cacheKey('/r/a.mp4', b!, 1, 88))
  assert.notEqual(cacheKey('/r/a.mp4', a!, 1, 88), cacheKey('/r/a.mp4', a!, 1.5, 88))
  assert.notEqual(cacheKey('/r/a.mp4', a!, 1, 88), cacheKey('/r/a.mp4', a!, 1, 96))
})

test('nothing is kept when the file cannot be told apart from an older one', () => {
  assert.equal(stampFrom(true, '100', null), null)
  assert.equal(stampFrom(true, null, 'Mon'), null)
  assert.equal(stampFrom(false, '100', 'Mon'), null)
})
