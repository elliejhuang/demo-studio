// Bringing video and image files in as recordings (an image becomes a still clip). The server
// converts anything the browser can't play smoothly, so a long file can take a little while.

export const MAX_FILES = 50
export const MEDIA_ACCEPT = 'video/*,image/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.heic,.heif,.gif,.avif,.svg'
export const MEDIA_HINT = 'Drop a video (mp4, mov, m4v, webm, mkv, avi) or an image (png, jpg, heic, webp, gif, avif, svg, tiff, bmp).'

// What the server takes as it is. Any other picture the browser can show (a GIF, an AVIF, an
// SVG, an image dragged in from a web page with no proper name) is turned into a PNG here first.
const SERVER_EXT = /\.(mp4|mov|m4v|webm|mkv|avi|png|jpe?g|heic|heif|webp|tiff?|bmp)$/i
const IMAGE_ONLY_HERE = /\.(gif|avif|svg|ico)$/i

const noExt = (name: string) => !/\.[^./]+$/.test(name)
const isMedia = (f: File) => f.type.startsWith('video/') || f.type.startsWith('image/') || SERVER_EXT.test(f.name) || IMAGE_ONLY_HERE.test(f.name) || (!f.type && noExt(f.name))

// A picture the server wouldn't know by its name, as a PNG it will (its first frame, for a GIF).
// Anything else comes back as it is.
export async function asServerFile(f: File): Promise<File> {
  if (SERVER_EXT.test(f.name)) return f
  // A video with no usable name ending: name it by its type.
  const vext = ({ 'video/mp4': '.mp4', 'video/quicktime': '.mov', 'video/webm': '.webm', 'video/x-matroska': '.mkv', 'video/x-m4v': '.m4v' } as Record<string, string>)[f.type]
  if (vext) return new File([f], `${f.name.replace(/\.[^.]*$/, '') || 'Video'}${vext}`, { type: f.type })
  // A file with no name ending: tried as a picture (if it isn't one, the server says so).
  const image = f.type.startsWith('image/') || IMAGE_ONLY_HERE.test(f.name) || noExt(f.name)
  if (!image) return f
  const url = URL.createObjectURL(f)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const w = img.naturalWidth || 1920
    const h = img.naturalHeight || 1080
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    c.getContext('2d')!.drawImage(img, 0, 0, w, h)
    const blob = await new Promise<Blob | null>((resolve) => c.toBlob(resolve, 'image/png'))
    if (!blob) return f
    const base = f.name.replace(/\.[^.]*$/, '') || 'Image'
    return new File([blob], `${base}.png`, { type: 'image/png' })
  } catch {
    return f
  } finally {
    URL.revokeObjectURL(url)
  }
}

// The files to bring in, in file-name order (so "Step 2" comes before "Step 10"), at most 50.
export function pickMedia(files: FileList | File[]): { list: File[]; skipped: number } {
  const all = [...files].filter(isMedia).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }))
  return { list: all.slice(0, MAX_FILES), skipped: Math.max(0, all.length - MAX_FILES) }
}

// Uploads one file and returns the recording it became, or why it couldn't. A file brought
// in as a clip of a project (asClip) doesn't show in the sidebar as a project of its own.
// `seconds` sets how long an image's still clip is (left out: 10).
export async function importFile(original: File, asClip = false, seconds?: number): Promise<{ name: string } | { error: string }> {
  const f = await asServerFile(original)
  const res = await fetch(`/api/recordings/import?name=${encodeURIComponent(f.name)}${asClip ? '&clip=1' : ''}${seconds ? `&seconds=${seconds}` : ''}`, { method: 'POST', body: f }).catch(() => null)
  const body = res ? ((await res.json().catch(() => null)) as { name?: string; error?: string } | null) : null
  if (!res || !res.ok || !body?.name) return { error: `Couldn't import "${original.name}". ${body?.error ?? 'Is the editor still running?'}` }
  return { name: body.name }
}
