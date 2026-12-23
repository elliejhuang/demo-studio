import { test } from 'node:test'
import assert from 'node:assert/strict'
import { PITCH, specks } from '../src/texture.ts'

test('the backdrop texture is the same every time, so the preview and the export match', () => {
  assert.deepEqual(specks(16 / 9), specks(16 / 9))
})

test('the texture covers the whole frame, wide or tall, with more light specks than dark', () => {
  for (const aspect of [16 / 9, 1, 9 / 16]) {
    const all = specks(aspect)
    const h = 1 / aspect
    for (const [x, y] of [[0, 0], [0.9, 0], [0, h * 0.9], [0.9, h * 0.9]])
      assert.ok(all.some((s) => s.x >= x && s.x < x + 0.1 && s.y >= y && s.y < y + h * 0.1), `${aspect}: ${x},${y}`)
    const dark = all.filter((s) => s.dark).length / all.length
    assert.ok(dark > 0.25 && dark < 0.45)
    assert.ok(all.every((s) => s.w < PITCH && s.h < PITCH))
  }
})
