// The export's short cut: frames that are the recording as it is come straight from its file, and only the others are drawn by the page.
import { execFile } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { PlainRun } from '../src/plainRun.ts'

export const MIN_RUN = 15 // shorter stretches aren't worth starting a program for: they are drawn
export const MIN_SHARE = 0.1 // of the video: under this, everything is drawn, as before

// Whether a recording's own pictures can go into a W x H export untouched: the same size, and ordinary HD video labelled as such.
export function usable(file: string, W: number, H: number): Promise<boolean> {
  return new Promise((resolve) =>
    execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', file], (e, out) => {
      if (e) return resolve(false)
      const s = JSON.parse(out).streams?.[0] ?? {}
      const square = !s.sample_aspect_ratio || s.sample_aspect_ratio === '1:1' || s.sample_aspect_ratio === 'N/A'
      const turned = (s.side_data_list ?? []).some((d: { rotation?: number }) => d.rotation)
      const hd = s.color_range === 'tv' && s.color_space === 'bt709' && s.color_transfer === 'bt709' && s.color_primaries === 'bt709'
      const interlaced = s.field_order && s.field_order !== 'progressive' && s.field_order !== 'unknown'
      resolve(s.width === W && s.height === H && s.pix_fmt === 'yuv420p' && square && !turned && hd && !interlaced && Math.abs(Number(s.start_time) || 0) < 1e-3)
    }),
  )
}

// The recording's video file, or null when it isn't one inside the recordings folder.
export function videoFile(recordings: string, media: string): string | null {
  try {
    const dir = path.join(recordings, media)
    const ev = JSON.parse(fs.readFileSync(path.join(dir, 'events.json'), 'utf8')) as { video: { file: string } }
    const f = path.join(dir, ev.video.file)
    return dir.startsWith(recordings + path.sep) && f.startsWith(dir + path.sep) && fs.existsSync(f) ? f : null
  } catch {
    return null
  }
}

// ffmpeg's arguments for a stretch as raw pictures: for each moment, the frame on screen then. It starts half a second early, so the
// frame already showing at the first moment is among them. Half a millisecond of slack for a moment that falls exactly on a frame.
export function footageArgs(file: string, run: PlainRun, fps: number): string[] {
  const pre = Math.min(0.5, run.t)
  return ['-nostdin', '-loglevel', 'error', '-ss', (run.t - pre).toFixed(6), '-i', file, '-an',
    '-vf', `setpts=(PTS-${(pre + 0.0005).toFixed(6)}/TB)/${run.rate},fps=${fps}:round=up:start_time=0,tpad=stop_mode=clone:stop_duration=1`,
    '-frames:v', String(run.to - run.from), '-pix_fmt', 'yuv420p', '-f', 'rawvideo', '-']
}

// The video in order, as stretches to take from the footage (`run`) and stretches to draw.
export type Piece = { from: number; to: number; run?: PlainRun }
export function pieces(runs: PlainRun[], total: number): Piece[] {
  const out: Piece[] = []
  let at = 0
  for (const run of runs) {
    if (run.to - run.from < MIN_RUN) continue
    if (run.from > at) out.push({ from: at, to: run.from })
    out.push({ from: run.from, to: run.to, run })
    at = run.to
  }
  if (at < total) out.push({ from: at, to: total })
  return out
}
