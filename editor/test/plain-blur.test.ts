// The fast export route never takes a frame from the recording that a blur is drawn on, at any frame rate.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { reachCuts, type MaskBox } from '../src/masks.ts'
import { plainRuns, type PlainInput } from '../src/plainFrames.ts'
import { fillClipEdit, layout } from '../src/sequence.js'

test('a blur that is drawn from the cut is never skipped', () => {
  const clip = (id: string, start: number, end: number) => ({ id, media: 'M', edit: { ...fillClipEdit({ zooms: [] }, 100), trim: { start, end } }, fit: 'blur', useTest: false, cover: { enabled: false } })
  const clips = [clip('a', 0, 4), clip('b', 4, 8)], lay = layout(clips as never)
  for (const fps of [24, 30, 60]) for (const at of [4.01, 4.03, 4.045, 4.06]) {
    const boxes = [{ id: 'x', kind: 'blur', start: at, end: 8, x: 0.4, y: 0.4, w: 0.1, h: 0.1 }] as MaskBox[]
    const frames = Array.from({ length: 8 * fps }, (_, k) => ({ c: k / fps < 4 ? 0 : 1, t: k / fps }))
    const runs = plainRuns({ frames, fps, doc: { clips, layers: [], edit: { overlays: [], sounds: [], music: null, boxes } }, look: { radius: 0, grain: 0, grade: 'none', gradeStrength: 0 }, lay, screenW: 1, rate: () => 1, scale: () => 1, full: () => true, marks: () => ({ clicks: [], pointer: [], keys: false, still: false }) } as never as PlainInput)
    const from = reachCuts(boxes, lay.slots)[0].start
    assert.deepEqual(frames.map((_, k) => k).filter((k) => k / fps >= from && runs.some((r) => k >= r.from && k < r.to)), [], `${fps} fps, blur from ${at}`)
    assert.ok(runs.some((r) => r.from === 0), 'the frames before it are still taken straight from the recording')
  }
})
