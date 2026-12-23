// Frame rendering for the export, on several pages at once. Each worker takes the next run of
// neighbouring frames (neighbours share a clip and a keyframe, so seeks stay cheap), and the
// results are handed on strictly in frame order, so one encoder gets the same stream as before.

export interface PoolJob<T> {
  total: number
  workers: number
  block: number // frames a worker takes at a time
  ahead: number // how far past the last written frame a worker may render (memory limit)
  render: (worker: number, frame: number) => Promise<T>
  write: (frame: number, result: T) => Promise<void>
  cancelled: () => boolean
}

export async function renderInOrder<T>({ total, workers, block, ahead, render, write, cancelled }: PoolJob<T>): Promise<void> {
  const ready = new Map<number, T>()
  let next = 0
  let written = 0
  let failed: { error: unknown } | null = null
  let waiting: (() => void)[] = []
  const wake = () => {
    const list = waiting
    waiting = []
    for (const w of list) w()
  }
  const sleep = () => new Promise<void>((resolve) => waiting.push(resolve))
  // True once the job is over for any reason. A cancel wakes everyone who is waiting.
  const stopped = () => {
    if (!failed && cancelled()) {
      failed = { error: new Error('cancelled') }
      wake()
    }
    return !!failed
  }

  const worker = async (w: number) => {
    while (next < total) {
      const from = next
      const to = (next = Math.min(total, from + Math.max(1, block)))
      for (let i = from; i < to; i++) {
        while (!stopped() && i >= written + Math.max(1, ahead)) await sleep()
        if (stopped()) return
        ready.set(i, await render(w, i))
        wake()
      }
    }
  }
  const writer = async () => {
    while (written < total && !stopped()) {
      if (!ready.has(written)) {
        await sleep()
        continue
      }
      const result = ready.get(written) as T
      ready.delete(written)
      await write(written, result)
      written++
      wake()
    }
  }
  // The first error ends it at once: the others may be stuck in a page that is about to close.
  const guard = (p: Promise<void>) =>
    p.catch((error: unknown) => {
      failed ??= { error }
      wake()
      throw failed.error
    })
  await Promise.all([guard(writer()), ...Array.from({ length: Math.max(1, Math.min(workers, total)) }, (_, w) => guard(worker(w)))])
  if (failed) throw (failed as { error: unknown }).error
}

// How many pages to render with: more on an idle machine with many cores, one or two on a small
// one. A busy machine still gets three, since a page spends much of its time waiting for the
// screen rather than computing. One page when the video is too short to be worth opening more.
export function workerCount(frames: number, cores: number, load: number): number {
  if (frames < 60) return 1
  const max = Math.max(1, Math.min(5, Math.floor(cores / 2)))
  const n = Math.round((cores - Math.max(0, load)) * 0.6)
  return Math.min(max, Math.max(3, n))
}
