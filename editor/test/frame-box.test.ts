// Single-box rule: with a device frame the frame carries the radius and shadow; the box around it paints nothing.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { boxPaints } from '../src/frameBox.ts'

test('single-box: Browser, iPad and iPhone clips leave the surrounding box unpainted', () => {
  assert.equal(boxPaints({ cover: { enabled: true } }), false)
  assert.equal(boxPaints({ cover: { enabled: false }, device: { kind: 'ipad' } }), false)
  assert.equal(boxPaints({ cover: { enabled: false }, device: { kind: 'iphone' } }), false)
})
test('single-box: with no frame the box paints the radius and shadow', () => {
  assert.equal(boxPaints({ cover: { enabled: false } }), true)
})
