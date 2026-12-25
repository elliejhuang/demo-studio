// Where an export is going (YouTube or X), and what that makes, in words.
export type ExportFor = 'youtube' | 'x'
// Where each project's exports go, remembered on this Mac. A new one starts on YouTube.
const forKey = (name: string) => `demo-studio:export-for:${name}`
export const exportForOf = (name: string): ExportFor => (localStorage.getItem(forKey(name)) === 'x' ? 'x' : 'youtube')
export const keepExportFor = (name: string, to: ExportFor) => (to === 'x' ? localStorage.setItem(forKey(name), to) : localStorage.removeItem(forKey(name)))

const sizeName = (width: number) => (width >= 3840 ? '4K' : width >= 2560 ? '1440p' : width >= 1920 ? '1080p' : '720p')
// The primary button's label for the chosen place, format and size.
export const goLabel = (gif: boolean, width: number, to: ExportFor = 'youtube') => (gif ? 'GIF' : to === 'x' ? 'Export for X' : `YouTube ${sizeName(width)}`)
// X takes 2 min 20 s from a free account; Premium takes longer ones.
export const X_FREE = 140
// The files an export makes, in words.
export function exportFiles(o: { gif: boolean; width: number; to: ExportFor; srt: boolean; chapters: boolean }): string[] {
  if (o.gif) return ['GIF, loops with no sound']
  const video = `Video, ${sizeName(o.width)} MP4`
  if (o.to === 'x') return [video]
  return [video, 'Thumbnail, the frame at the playhead', o.chapters ? 'Description with your chapters' : 'Description', ...(o.srt ? ['Captions file (.srt)'] : [])]
}
