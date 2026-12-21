// What a YouTube upload needs next to the MP4 (Y1, Y2): a 1280x720 thumbnail.png of the frame at
// the playhead, and a description.txt with the project's name and its chapters (from the markers).
// The captions' .srt is written by server/captions.ts. Names follow the MP4's: "<name>-thumbnail.png",
// "<name>-description.txt", "<name>.srt".

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { chapters } from '../src/chapters.ts'

const THUMB_W = 1280
const THUMB_H = 720
const THUMB_MAX = 1_900_000 // YouTube takes up to 2 MB

// The export page (already open at the export size) drawn at project time t, saved as a PNG.
export async function grabFrame(page: { evaluate(s: string): Promise<unknown>; screenshot(o: { type: 'png'; path: string }): Promise<unknown> }, t: number, file: string) {
  await page.evaluate(`window.__studio.renderAt(${Math.max(0, t)})`)
  await page.screenshot({ type: 'png', path: file })
}

// Fits a frame inside 1280x720 (a tall frame gets black bars) and writes it as `<mp4 stem>-thumbnail.png`.
// A PNG over the limit is written again with a reduced palette. Returns the file's name.
export function writeThumbnail(frame: string, mp4: string): string | null {
  const out = mp4.replace(/\.mp4$/, '-thumbnail.png')
  const fit = `scale=${THUMB_W}:${THUMB_H}:force_original_aspect_ratio=decrease,pad=${THUMB_W}:${THUMB_H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1`
  const run = (vf: string) => execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', frame, '-vf', vf, '-frames:v', '1', out], { stdio: 'ignore' })
  try {
    run(fit)
    if (fs.statSync(out).size > THUMB_MAX) run(`${fit},split[a][b];[a]palettegen[p];[b][p]paletteuse`)
    return path.basename(out)
  } catch {
    return null
  } finally {
    fs.rmSync(frame, { force: true })
  }
}

// `<mp4 stem>-description.txt`: the project's name, a blank line, then the chapter list when the
// project has markers ("0:00 Intro" first). Returns the file's name.
export function writeDescription(projectFile: string, name: string, mp4: string, total: number): string | null {
  try {
    let markers: { t: number; label?: string }[] = []
    try {
      markers = (JSON.parse(fs.readFileSync(projectFile, 'utf8')) as { markers?: typeof markers }).markers ?? []
    } catch {
      /* a recording opened without a project has no markers */
    }
    const lines = [name, '']
    if (markers.length) lines.push(chapters(markers, total).text)
    const file = mp4.replace(/\.mp4$/, '-description.txt')
    fs.writeFileSync(file, `${lines.join('\n')}\n`)
    return path.basename(file)
  } catch {
    return null
  }
}
