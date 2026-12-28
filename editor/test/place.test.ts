import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { keepPlace, placeOf } from '../src/place.ts'

const store = new Map<string, string>()
beforeEach(() => {
  store.clear()
  globalThis.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } as never as Storage
})

test('a project opens where it was left, each its own', () => {
  keepPlace('A', { at: 300, view: { vs: 280, len: 60 } })
  assert.deepEqual(placeOf('A', 790), { at: 300, view: { vs: 280, len: 60 } })
  assert.equal(placeOf('B', 790), null)
  keepPlace('A', { at: 0, view: null })
  assert.equal(store.size, 0)
})

test('left at the end, or in a part that is gone now, it opens at the start', () => {
  keepPlace('A', { at: 789.9, view: null })
  assert.equal(placeOf('A', 790), null)
  keepPlace('A', { at: 700, view: { vs: 690, len: 20 } })
  assert.equal(placeOf('A', 400), null)
  keepPlace('A', { at: 100, view: { vs: 390, len: 60 } }) // the view had scrolled away from the playhead
  assert.deepEqual(placeOf('A', 400), { at: 100, view: null })
})

test('broken storage opens at the start', () => {
  store.set('studio-place:A', '{oops'); assert.equal(placeOf('A', 790), null)
  store.set('studio-place:A', '{"at":"x"}'); assert.equal(placeOf('A', 790), null)
  globalThis.localStorage = { getItem: () => { throw new Error('off') }, setItem: () => { throw new Error('off') } } as never as Storage
  keepPlace('A', { at: 5, view: null }); assert.equal(placeOf('A', 790), null)
})

test('a short video opens at the start, all of it in view', () => {
  keepPlace('A', { at: 6, view: { vs: 5, len: 3 } })
  assert.equal(placeOf('A', 12), null)
  assert.equal(placeOf('A', 119), null)
})
