// What the Export panel says it will make (src/exportFor.ts). Run: npm test
import assert from 'node:assert/strict'
import test from 'node:test'
import { exportFiles, goLabel } from '../src/exportFor.ts'

test('X gets the video alone; YouTube lists everything it saves', () => {
  const o = { gif: false, width: 1920, srt: true, chapters: true }
  assert.deepEqual(exportFiles({ ...o, to: 'x' as const }), ['Video, 1080p MP4'])
  assert.deepEqual(exportFiles({ ...o, to: 'youtube' as const }), ['Video, 1080p MP4', 'Thumbnail, the frame at the playhead', 'Description with your chapters', 'Captions file (.srt)'])
  assert.deepEqual(exportFiles({ ...o, to: 'youtube', gif: true }), ['GIF, loops with no sound'])
})
test('the button says where it goes', () => {
  assert.deepEqual([goLabel(false, 1920), goLabel(false, 3840, 'youtube'), goLabel(false, 1920, 'x'), goLabel(true, 800, 'x')], ['YouTube 1080p', 'YouTube 4K', 'Export for X', 'GIF'])
})
