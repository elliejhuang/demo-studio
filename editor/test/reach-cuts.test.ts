// A blur that stops a hair before a cut must not leave the clip's last frame uncovered.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { boxAt, maskOpacity, reachCuts, type MaskBox } from '../src/masks.ts'

const slots = [{ start: 0, end: 10.0167 }, { start: 10.0167, end: 20 }]
const blur = (start: number, end: number, extra: Partial<MaskBox> = {}): MaskBox => ({ id: 'b', kind: 'blur', start, end, x: 0.1, y: 0.1, w: 0.2, h: 0.2, ...extra })

test('every frame up to the cut is covered, and none after it', () => {
  const [m] = reachCuts([blur(2, 10)], slots)
  const frames = Array.from({ length: 600 }, (_, i) => i / 30).filter((t) => t >= 2)
  for (const t of frames) assert.equal(maskOpacity(m, t), t < 10.0167 ? 1 : 0, `${t}`)
})
test('a blur that starts just after a cut covers the first frame', () => {
  assert.equal(reachCuts([blur(10.03, 15)], slots)[0].start, 10.0167)
})
test('one that stops well before a cut, or a spotlight, is left alone', () => {
  const far = blur(2, 9.9), spot = blur(2, 10, { kind: 'spotlight' })
  assert.deepEqual(reachCuts([far, spot], slots), [far, spot])
})
test('a moving blur holds its last place to the cut', () => {
  const [m] = reachCuts([blur(2, 10, { keys: [{ t: 2, x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, { t: 10, x: 0.5, y: 0.1, w: 0.2, h: 0.2 }] as MaskBox['keys'] })], slots)
  assert.equal(boxAt(m, 10.01).x, 0.5)
})
