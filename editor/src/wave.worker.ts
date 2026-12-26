// Draws and encodes sound waves off the page's own thread: a long project has a hundred of them, and each one's picture
// took long enough to encode that opening the project or letting go of a zoom held up clicks for a moment.
import { drawWave, type WaveJob } from './drawWave'

type Ask = { sound: { media: string; rate: number; peaks: Float32Array } } | { id: number; job: WaveJob }
const sounds = new Map<string, { rate: number; peaks: Float32Array }>()
const post = (m: { id: number; url: string | null }) => (self as unknown as Worker).postMessage(m)

self.onmessage = async (e: MessageEvent<Ask>) => {
  if ('sound' in e.data) return void sounds.set(e.data.sound.media, e.data.sound)
  const { id, job } = e.data
  const s = sounds.get(job.media)
  try {
    if (!s) throw new Error('no sound')
    const canvas = new OffscreenCanvas(job.W, job.H)
    drawWave(canvas.getContext('2d')!, job, s.peaks, s.rate)
    // Its address is made here too: making one waits on the browser, a few milliseconds each time.
    post({ id, url: URL.createObjectURL(await canvas.convertToBlob()) })
  } catch {
    post({ id, url: null })
  }
}
