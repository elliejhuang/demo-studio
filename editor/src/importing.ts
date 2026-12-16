// Bringing video and image files in as recordings (an image becomes a still clip). The server
// converts anything the browser can't play smoothly, so a long file can take a little while.

export const MAX_FILES = 50
export const MEDIA_ACCEPT = 'video/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.heic,.heif'
export const MEDIA_HINT = 'Drop a video (mp4, mov, m4v, webm, mkv, avi) or an image (png, jpg, heic, webp, tiff, bmp).'

const isMedia = (f: File) =>
  f.type.startsWith('video/') || f.type.startsWith('image/') || /\.(mp4|mov|m4v|webm|mkv|avi|png|jpe?g|heic|heif|webp|tiff?|bmp)$/i.test(f.name)

// The files to bring in, in file-name order (so "Step 2" comes before "Step 10"), at most 50.
export function pickMedia(files: FileList | File[]): { list: File[]; skipped: number } {
  const all = [...files].filter(isMedia).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
  return { list: all.slice(0, MAX_FILES), skipped: Math.max(0, all.length - MAX_FILES) }
}

// Uploads one file and returns the recording it became, or why it couldn't. A file brought
// in as a clip of a project (asClip) doesn't show in the sidebar as a project of its own.
// `seconds` sets how long an image's still clip is (left out: 10).
export async function importFile(f: File, asClip = false, seconds?: number): Promise<{ name: string } | { error: string }> {
  const res = await fetch(`/api/recordings/import?name=${encodeURIComponent(f.name)}${asClip ? '&clip=1' : ''}${seconds ? `&seconds=${seconds}` : ''}`, { method: 'POST', body: f }).catch(() => null)
  const body = res ? ((await res.json().catch(() => null)) as { name?: string; error?: string } | null) : null
  if (!res || !res.ok || !body?.name) return { error: `Couldn't import "${f.name}". ${body?.error ?? 'Is the editor still running?'}` }
  return { name: body.name }
}
