// A change that never reached the disk comes back, but never over a newer file.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dropUnsaved, keepUnsaved, stampOf, takeUnsaved } from '../src/unsaved.ts'

const store = new Map<string, string>()
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) } })

const at = (revision: number, updatedAt = '2026-01-01') => stampOf({ revision, updatedAt })

test('kept for the revision it was made on, per project', () => {
  keepUnsaved('a', at(3), 'x')
  assert.equal(takeUnsaved('b', at(3)), null)
  assert.equal(takeUnsaved('a', at(3)), 'x')
  dropUnsaved('a')
  assert.equal(takeUnsaved('a', at(3)), null)
})

test('a file that has moved on wins, and the old change goes', () => {
  keepUnsaved('a', at(3), 'x')
  assert.equal(takeUnsaved('a', at(4)), null)
  assert.equal(takeUnsaved('a', at(3)), null)
})

test('a change made while a save was on its way goes with what that save wrote', () => {
  keepUnsaved('P', '3 a', 'second', 'first')
  assert.equal(takeUnsaved('P', '4 b', 'first'), 'second') // that save got there
  assert.equal(takeUnsaved('P', '3 a', 'zero'), 'second') // it did not
  assert.equal(takeUnsaved('P', '4 b', 'theirs'), null) // someone else's did
  keepUnsaved('P', '3 a', 'second')
  assert.equal(takeUnsaved('P', '4 b', undefined), null)
})

test('broken or full storage never throws', () => {
  store.set('studio-unsaved:a', '{oops')
  assert.equal(takeUnsaved('a', at(3)), null)
  localStorage.setItem = () => { throw new Error('full') }
  keepUnsaved('a', at(3), 'x')
  assert.equal(takeUnsaved('a', at(3)), null)
})

test('another file with the same revision number is another file', () => {
  keepUnsaved('b', at(3), 'x')
  assert.equal(takeUnsaved('b', at(3, '2026-01-02')), null)
  assert.equal(stampOf(null), stampOf({ revision: 0 }))
})
