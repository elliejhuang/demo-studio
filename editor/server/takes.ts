// The dev server's side of a recorder take's extra files (docs/recorder-events.md): which sound
// a take's waveform and pauses come from, and its camera as a recording a layer can show.
import fs from 'node:fs'
import path from 'node:path'

type Ev = {
  video: { file: string; hasAudio?: boolean; fps?: number }
  source?: { title?: string }
  audio?: { file: string; source: string; start: number; duration: number }[]
  camera?: { file: string; start: number; duration: number; width: number; height: number }
}

const read = (dir: string): Ev | null => {
  try {
    return JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as Ev
  } catch {
    return null
  }
}
// A file inside the recording's folder, or null.
const inside = (dir: string, file: unknown) => {
  if (typeof file !== 'string' || !file || file.includes('/') || file.includes('\\') || file.startsWith('.')) return null
  const f = path.join(dir, file)
  return fs.existsSync(f) ? f : null
}
const folder = (recordings: string, name: string) => {
  if (!name || name.includes('/') || name.includes('\\') || name.startsWith('.')) return null
  const dir = path.join(recordings, name)
  return dir.startsWith(recordings + path.sep) && fs.existsSync(dir) ? dir : null
}

// The sound to listen to for a recording's talking: its mic.wav when it has one (`start`: the
// recording time the file begins at), else its video file when that has sound.
export function voiceOf(recordings: string, name: string): { file: string; start: number } | null {
  const dir = folder(recordings, name)
  const ev = dir ? read(dir) : null
  if (!dir || !ev) return null
  const mic = (ev.audio ?? []).find((a) => a?.source === 'mic')
  const mf = mic && inside(dir, mic.file)
  if (mf) return { file: mf, start: Math.max(0, Number(mic.start) || 0) }
  const vf = ev.video.hasAudio ? inside(dir, ev.video.file) : null
  return vf ? { file: vf, start: 0 } : null
}

// A take's sound file (mic.wav, system.wav) for the export, or null.
export const takeFile = (recordings: string, name: string, file: string) => {
  const dir = folder(recordings, name)
  return dir ? inside(dir, file) : null
}

// The take's camera.mp4 as a recording of its own, "<take> camera", so it can be an ordinary
// layer: the same file (hard-linked, or copied where that can't be), an events.json marked as
// a clip (not a project in the sidebar). Made once; replies its name.
export function cameraRecording(recordings: string, name: string): string {
  const dir = folder(recordings, name)
  const ev = dir ? read(dir) : null
  const cam = ev?.camera
  const src = dir && cam ? inside(dir, cam.file) : null
  if (!dir || !ev || !cam || !src) throw new Error('No camera in this recording')
  const out = `${name.slice(0, 80)} camera`
  const to = path.join(recordings, out)
  if (fs.existsSync(path.join(to, 'events.json'))) return out
  fs.mkdirSync(to, { recursive: true })
  const mp4 = path.join(to, 'recording.mp4')
  if (!fs.existsSync(mp4)) {
    try {
      fs.linkSync(src, mp4)
    } catch {
      fs.copyFileSync(src, mp4)
    }
  }
  const events = {
    version: 1,
    video: { file: 'recording.mp4', width: cam.width, height: cam.height, fps: 30, duration: cam.duration, codec: 'h264', hasAudio: false },
    source: { kind: 'camera', title: `${ev.source?.title || name} (camera)`, of: name, clip: true },
    stats: { clicks: 0, cursorSamples: 0, clickSource: 'none', droppedFrames: 0 },
    events: [],
  }
  fs.writeFileSync(path.join(to, 'events.json'), JSON.stringify(events, null, 2))
  return out
}
