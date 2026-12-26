// The export's Chromes: replaced after so many pictures, and once when one dies or hangs (server/exportPages.ts).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportPages, steady, withStallCheck } from '../server/exportPages.ts'
import { pool } from '../server/exportPieces.ts'

const later = (ms: number) => new Promise((r) => setTimeout(r, ms))
const never = () => new Promise<never>(() => {})

// Pretend Chromes, numbered as they open.
function chromes(more: { pictures?: number; stall?: number; cancelled?: () => boolean; launch?: (id: number) => Promise<unknown>; load?: (id: number) => Promise<unknown> } = {}) {
  const open = new Set<number>()
  let made = 0
  const pages = exportPages({
    cancelled: () => false,
    ...more,
    launch: async () => {
      const id = ++made
      await more.launch?.(id)
      open.add(id)
      return { id, close: async () => void open.delete(id) }
    },
    load: async (b) => {
      await more.load?.(b.id)
      return b.id
    },
  })
  return { ...pages, open, made: () => made }
}

test('a Chrome is replaced after its pictures, and never in the middle of a frame', async () => {
  const c = chromes({ pictures: 4 })
  const by: number[] = []
  for (let i = 0; i < 6; i++)
    by.push(await c.use(0, async (id, drew) => {
      for (let k = 0; k < 3; k++) drew() // three pictures a frame, as with motion blur
      return id
    }))
  assert.deepEqual(by, [1, 1, 2, 2, 3, 3])
  assert.deepEqual([...c.open], [3])
  await c.close()
  assert.equal(c.open.size, 0)
})

test('a dead Chrome is replaced and its frame drawn again, so every frame is written once and in order', async () => {
  const c = chromes({ pictures: 10 })
  const written: number[][] = []
  let died = 0
  await pool(Array.from({ length: 10 }, (_, k) => k * 10), 3, async (from, w) => {
    const piece: number[] = []
    for (let i = from; i < from + 10; i++)
      piece.push(await c.use(w, async (_, drew) => {
        await later(i % 3)
        if (i === 47 && !died++) throw new Error('Target crashed')
        drew()
        return i
      }))
    written[from / 10] = piece
  })
  assert.equal(died, 2)
  assert.deepEqual(written.flat(), Array.from({ length: 100 }, (_, i) => i))
  await c.close()
  assert.equal(c.open.size, 0)
})

test('failing twice ends it; a planned change of Chrome gives the retry back', async () => {
  const c = chromes({ pictures: 2 })
  const fail = async () => { throw new Error('Target crashed') }
  let tries = 0
  await assert.rejects(c.use(0, () => (tries++, fail())), /failed twice.*Target crashed/)
  assert.equal(tries, 2)
  const d = chromes({ pictures: 2 })
  const draw = async (_: number, drew: () => void) => drew()
  const once = () => { let n = 0; return async (p: number, drew: () => void) => (n++ ? draw(p, drew) : fail()) }
  await d.use(0, once())
  await d.use(0, draw)
  await d.use(0, once()) // on the third Chrome: allowed again
  await assert.rejects(d.use(0, once()), /failed twice/)
})

test('a Chrome that fails to open is tried once more', async () => {
  const c = chromes({ load: async (id) => { if (id === 1) throw new Error('Timeout') } })
  assert.equal(await c.use(0, async (id) => id), 2)
  assert.deepEqual([...c.open], [2])
})

test('a hung Chrome is replaced, and what it says later is ignored', async () => {
  const c = chromes({ stall: 1 })
  let late: (() => void) | undefined
  assert.equal(await c.use(0, async (id, drew) => {
    if (id > 1) return id
    late = drew
    return never()
  }), 2)
  assert.throws(() => late!(), /given up/)
  assert.deepEqual([...c.open], [2])
})

test('slow work that keeps going is not a hang', async () => {
  await withStallCheck(async (beat) => {
    for (let i = 0; i < 6; i++) {
      await later(300)
      beat()
    }
  }, () => false, 2)
})

test('Cancel works on a hung Chrome, without a retry', async () => {
  let cancelled = false
  const c = chromes({ cancelled: () => cancelled })
  const job = c.use(0, never)
  cancelled = true
  await assert.rejects(job, /cancelled/)
  assert.equal(c.made(), 1)
})

test('a Chrome still starting when the export ends is closed, not left running', async () => {
  const c = chromes({ launch: () => later(50) })
  const job = assert.rejects(c.use(0, async () => 1), /ended/)
  await c.close()
  await job
  await later(0)
  assert.equal(c.made(), 1)
  assert.equal(c.open.size, 0)
})

test('a picture that is still changing is taken again until two in a row match', async () => {
  const from = (list: string[]) => { let n = 0; return { shoot: async () => Buffer.from(list[Math.min(n++, list.length - 1)]), taken: () => n } }
  const right = from(['new'])
  assert.equal(String(await steady(right.shoot)), 'new')
  assert.equal(right.taken(), 2)
  assert.equal(String(await steady(from(['old', 'new']).shoot)), 'new')
  let k = 0
  await steady(async () => Buffer.from(String(k++))) // never settles: it stops trying
  assert.equal(k, 6)
})
