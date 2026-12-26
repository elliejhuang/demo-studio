// Asks for a tile's sound wave as a picture. A worker draws them (wave.worker.ts), a couple at a time and the newest first;
// one nobody waits for any more is never drawn. Without a worker the page draws them itself, as it used to.
import { drawWave, type WaveJob } from './drawWave'

interface Sound {
  rate: number
  peaks: number[]
}
type Got = (url: string) => void // the caller lets go of it (URL.revokeObjectURL)
type Item = { id: number; job: WaveJob; sound: Sound; got: Got | null }

const AT_ONCE = 2
let worker: Worker | null | undefined
const sent = new Set<string>()
const line: Item[] = []
const out = new Map<number, Item>()
let ids = 0

function start(): Worker | null {
  if (worker !== undefined) return worker
  try {
    if (typeof OffscreenCanvas === 'undefined') throw new Error('no OffscreenCanvas')
    worker = new Worker(new URL('./wave.worker.ts', import.meta.url), { type: 'module' })
    worker.onmessage = (e: MessageEvent<{ id: number; url: string | null }>) => {
      const it = out.get(e.data.id)
      out.delete(e.data.id)
      if (!e.data.url) {
        if (it) onPage(it)
      } else if (it?.got) it.got(e.data.url)
      else URL.revokeObjectURL(e.data.url)
      pump()
    }
    // It couldn't start: whatever it was asked for is drawn here, and so is everything after.
    worker.onerror = () => {
      worker?.terminate()
      worker = null
      const left = [...out.values(), ...line.splice(0)]
      out.clear()
      left.forEach(onPage)
    }
  } catch {
    worker = null
  }
  return worker
}

function onPage(it: Item) {
  if (!it.got) return
  const c = document.createElement('canvas')
  c.width = it.job.W
  c.height = it.job.H
  drawWave(c.getContext('2d')!, it.job, it.sound.peaks, it.sound.rate)
  c.toBlob((b) => b && it.got?.(URL.createObjectURL(b)))
}

function pump() {
  while (worker && out.size < AT_ONCE && line.length) {
    const it = line.pop()!
    if (!it.got) continue
    if (!sent.has(it.job.media)) {
      sent.add(it.job.media)
      worker.postMessage({ sound: { media: it.job.media, rate: it.sound.rate, peaks: Float32Array.from(it.sound.peaks) } })
    }
    out.set(it.id, it)
    worker.postMessage({ id: it.id, job: it.job })
  }
}

// `got` gets the picture; the function returned stops waiting for it.
export function requestWave(job: WaveJob, sound: Sound, got: Got): () => void {
  const it: Item = { id: ++ids, job, sound, got }
  if (start()) {
    line.push(it)
    pump()
  } else onPage(it)
  return () => {
    it.got = null
  }
}
