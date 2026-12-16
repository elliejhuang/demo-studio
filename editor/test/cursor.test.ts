// The drawn cursor: smoothing, hide when idle, press (editor/src/cursor.ts).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cursorPos, cursorSettingsOf, cursorState, idleOpacity, idleSpans, pressScale, rawAt, DEFAULT_CURSOR, PLAIN_CURSOR, PRESS_SCALE, type Sample } from '../src/cursor.ts'
import { lookSettingsOf } from '../src/look.ts'

// A repeatable pseudo-random number generator, so the jitter is the same every run.
function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
}

// A cursor gliding left to right along y = 0.5 at 120 Hz, with hand shake on top, and clicks.
function shakyLine(clicks: number[] = []) {
  const r = rng(7)
  const s: Sample[] = []
  for (let i = 0; i <= 360; i++) {
    const t = i / 120
    s.push({ t, type: 'move', x: 0.1 + 0.25 * t + (r() - 0.5) * 0.01, y: 0.5 + (r() - 0.5) * 0.01 })
    for (const c of clicks) if (Math.abs(t - c) < 1e-9) s.push({ t, type: 'down', x: s[s.length - 1].x, y: s[s.length - 1].y })
  }
  return s
}

const err = (s: Sample[], mode: 'off' | 'smooth' | 'smoother') => {
  let sum = 0
  let n = 0
  for (let t = 0.3; t < 2.7; t += 1 / 97) {
    const p = cursorPos(s, t, mode)!
    sum += Math.hypot(p.x - (0.1 + 0.25 * t), p.y - 0.5)
    n++
  }
  return sum / n
}

test('smoothing takes out most of the jitter', () => {
  const s = shakyLine()
  const raw = err(s, 'off')
  const smooth = err(s, 'smooth')
  const smoother = err(s, 'smoother')
  console.log(`  mean distance from the true path: raw ${raw.toFixed(5)}, smooth ${smooth.toFixed(5)}, smoother ${smoother.toFixed(5)}`)
  assert.ok(smooth < raw * 0.5, 'Smooth at least halves the jitter')
  assert.ok(smoother < smooth, 'Smoother is smoother still')
})

test('smoothing does not lag: the smoothed cursor keeps up with a steady glide', () => {
  const s = shakyLine()
  const p = cursorPos(s, 1.5, 'smoother')!
  assert.ok(Math.abs(p.x - (0.1 + 0.25 * 1.5)) < 0.005, `x ${p.x} should be close to ${0.1 + 0.25 * 1.5}`)
})

test('a click lands on the exact spot at the click time', () => {
  const clicks = [0.75, 1.5, 2.25]
  const s = shakyLine(clicks)
  for (const mode of ['smooth', 'smoother'] as const)
    for (const c of clicks) {
      const down = s.find((e) => e.type === 'down' && e.t === c)!
      const p = cursorPos(s, c, mode)!
      assert.ok(Math.abs(p.x - down.x) < 1e-12 && Math.abs(p.y - down.y) < 1e-12, `${mode} at ${c}: ${p.x},${p.y} vs ${down.x},${down.y}`)
    }
})

test('Off is the raw path, exactly as before', () => {
  const s = shakyLine([1])
  for (let t = -0.1; t < 3.2; t += 0.0137) assert.deepEqual(cursorPos(s, t, 'off'), rawAt(s, t))
})

test('the same moment always gives the same cursor, in any order', () => {
  const s = shakyLine([1])
  const times = [2.1, 0.4, 1.33, 2.9, 0.01]
  const a = times.map((t) => cursorPos(s, t, 'smooth'))
  const b = [...times].reverse().map((t) => cursorPos(s, t, 'smooth')).reverse()
  assert.deepEqual(a, b)
})

test('hide when idle: fades out after 1.5 s still, back in as it moves again', () => {
  const s: Sample[] = [
    { t: 0, type: 'move', x: 0.2, y: 0.2 },
    { t: 0.5, type: 'move', x: 0.3, y: 0.2 },
    { t: 1.0, type: 'move', x: 0.4, y: 0.2 }, // then still for 4 s
    { t: 5.0, type: 'move', x: 0.5, y: 0.2 },
    { t: 5.5, type: 'move', x: 0.6, y: 0.2 }, // a 1 s pause: too short to hide
    { t: 6.5, type: 'down', x: 0.6, y: 0.2 },
    { t: 6.6, type: 'up', x: 0.6, y: 0.2 },
  ]
  assert.deepEqual(idleSpans(s), [
    { from: 2.5, to: 5.0 },
    { from: 8.1, to: Infinity },
  ])
  assert.equal(idleOpacity(s, 0.7), 1)
  assert.equal(idleOpacity(s, 2.4), 1, 'still shown just before 1.5 s idle')
  const fading = idleOpacity(s, 2.65)
  assert.ok(fading > 0 && fading < 1, `fading out at 2.65 s: ${fading}`)
  assert.equal(idleOpacity(s, 3.5), 0, 'hidden while still')
  const back = idleOpacity(s, 4.9)
  assert.ok(back > 0 && back < 1, `fading back in just before it moves: ${back}`)
  assert.equal(idleOpacity(s, 5.0), 1, 'fully back as it moves')
  assert.equal(idleOpacity(s, 6.3), 1, 'a short pause never hides it')
  assert.equal(idleOpacity(s, 7.5), 1, 'a click counts as activity')
  assert.equal(idleOpacity(s, 9), 0, 'hidden after the last move')
  // Off: cursorState ignores idling.
  assert.ok(cursorState(s, [], 3.5, { ...DEFAULT_CURSOR, hideIdle: false }))
  assert.equal(cursorState(s, [], 3.5, { ...DEFAULT_CURSOR, hideIdle: true }), null)
})

test('press: shrinks to 0.85 on the click, back to full size after', () => {
  assert.equal(pressScale([1], 1), PRESS_SCALE)
  assert.equal(pressScale([1], 0.5), 1)
  assert.equal(pressScale([1], 1.5), 1)
  const mid = pressScale([1], 1.1)
  assert.ok(mid > PRESS_SCALE && mid < 1)
})

test('settings: a project saved before keeps the plain cursor, a new one gets the new defaults', () => {
  assert.deepEqual(cursorSettingsOf(undefined), PLAIN_CURSOR)
  assert.deepEqual(cursorSettingsOf({ size: 9, smoothing: 'wobbly' as never }), { ...PLAIN_CURSOR, size: 3 })
  assert.deepEqual(lookSettingsOf(undefined).cursor, DEFAULT_CURSOR)
  assert.deepEqual(lookSettingsOf({ padding: 4 }).cursor, PLAIN_CURSOR)
  assert.deepEqual(lookSettingsOf({ cursor: { ...DEFAULT_CURSOR, size: 2 } }).cursor, { ...DEFAULT_CURSOR, size: 2 })
})
