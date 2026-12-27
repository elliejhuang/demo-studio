import assert from 'node:assert/strict'
import { test } from 'node:test'
import { commentsText } from '../src/commentsText.ts'

const c = (t: number, text: string, resolved = false) => ({ id: `c${t}`, t, x: 0.5, y: 0.5, text, resolved, createdAt: '' }) as never

test('open comments only, in video order, with their times', () => {
  assert.equal(commentsText('My week', [c(72.04, 'cut this'), c(5, 'done', true), c(0.5, 'louder\nplease')]), 'Comments on "My week" in Demo Studio (2 open):\n1. 0:00.5 louder / please\n2. 1:12.0 cut this')
})
test('a time never reads as 60 seconds', () => {
  assert.match(commentsText('v', [c(59.97, 'x')]), /1\. 1:00\.0 x/)
})
test('nothing open gives nothing to paste', () => {
  assert.equal(commentsText('v', [c(1, 'x', true)]), '')
})
