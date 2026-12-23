import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderInOrder, workerCount } from '../server/exportPool.ts'

const later = (ms: number) => new Promise((r) => setTimeout(r, ms))

// Runs a job whose frames finish at uneven speeds and returns what was written, and by whom.
async function run(total: number, workers: number, block: number, ahead: number) {
  const written: number[] = []
  const by: number[] = []
  let furthest = 0
  await renderInOrder({
    total,
    workers,
    block,
    ahead,
    cancelled: () => false,
    render: async (w, i) => {
      furthest = Math.max(furthest, i - written.length)
      by[i] = w
      await later((w * 3 + i) % 4)
      return i * 10
    },
    write: async (i, v) => {
      assert.equal(v, i * 10)
      written.push(i)
    },
  })
  return { written, by, furthest }
}

const upTo = (n: number) => Array.from({ length: n }, (_, i) => i)

test('frames are written once each, in order, when workers finish out of order', async () => {
  const { written, by } = await run(50, 4, 6, 100)
  assert.deepEqual(written, upTo(50))
  assert.equal(new Set(by).size, 4)
  // A block is one worker's, and the last one is short.
  assert.equal(new Set(by.slice(0, 6)).size, 1)
  assert.equal(new Set(by.slice(48)).size, 1)
})

test('fewer frames than workers, and no frames at all', async () => {
  assert.deepEqual((await run(2, 5, 15, 150)).written, [0, 1])
  assert.deepEqual((await run(0, 3, 15, 90)).written, [])
})

test('no worker renders further ahead of the written frame than allowed', async () => {
  const { written, furthest } = await run(60, 4, 5, 8)
  assert.deepEqual(written, upTo(60))
  assert.ok(furthest < 8, String(furthest))
})

test('a cancel ends the job, also with workers waiting for room', async () => {
  let cancelled = false
  let written = 0
  await assert.rejects(
    renderInOrder({
      total: 500,
      workers: 4,
      block: 10,
      ahead: 4,
      cancelled: () => cancelled,
      render: async (_, i) => {
        await later(1)
        return i
      },
      write: async () => {
        if (++written === 12) cancelled = true
      },
    }),
    /cancelled/,
  )
  assert.equal(written, 12)
})

test("one worker's error ends the job even if another never returns", async () => {
  await assert.rejects(
    renderInOrder({
      total: 40,
      workers: 2,
      block: 10,
      ahead: 40,
      cancelled: () => false,
      render: async (w, i) => {
        if (w === 0) return new Promise<number>(() => {})
        await later(1)
        if (i === 13) throw new Error('page closed')
        return i
      },
      write: async () => {},
    }),
    /page closed/,
  )
})

test('a failed write ends the job', async () => {
  await assert.rejects(
    renderInOrder({ total: 30, workers: 3, block: 5, ahead: 10, cancelled: () => false, render: async (_, i) => i, write: async (i) => { if (i === 7) throw new Error('ffmpeg failed') } }),
    /ffmpeg failed/,
  )
})

test('the number of pages follows the cores and the load', () => {
  assert.equal(workerCount(30, 10, 0), 1)
  assert.equal(workerCount(1000, 10, 0), 5)
  assert.equal(workerCount(1000, 10, 4), 4)
  assert.equal(workerCount(1000, 10, 80), 3)
  assert.equal(workerCount(1000, 4, 0), 2)
  assert.equal(workerCount(1000, 1, 0), 1)
})
