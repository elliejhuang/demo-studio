// The sidebar's folders (editor/src/folders.ts) and which frame a project's thumbnail shows.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanFolders, folderOf, freeName, groupProjects, moveProject, renameInFolders } from '../src/folders.ts'
import { soundMediaOf, thumbClip } from '../projectList.server.ts'

const F = () => [
  { id: 'b', name: 'Work', projects: ['P1', 'P2'] },
  { id: 'a', name: 'joy', projects: ['P3'] },
]

test('a project is in one folder at a time, and null takes it out', () => {
  const moved = moveProject(F(), 'P1', 'a')
  assert.deepEqual(moved.map((f) => f.projects), [['P2'], ['P3', 'P1']])
  assert.equal(folderOf(moveProject(moved, 'P1', null), 'P1'), undefined)
  assert.deepEqual(moveProject(F(), 'P3', 'a')[1].projects, ['P3'])
})

// Folders used to go by name. The last edited one now comes first, by request.
test('the folder last worked in is first, projects in list order, no project lost or shown twice', () => {
  const projects = ['P4', 'P2', 'P3', 'P1'].map((name) => ({ name }))
  const { groups, loose } = groupProjects(projects, F())
  assert.deepEqual(groups.map((g) => [g.folder.name, g.items.map((p) => p.name)]), [['Work', ['P2', 'P1']], ['joy', ['P3']]])
  assert.deepEqual(loose.map((p) => p.name), ['P4'])
})

test('empty folders come last, by name', () => {
  const { groups } = groupProjects([{ name: 'P3' }], [{ id: '1', name: 'Zed', projects: [] }, { id: '2', name: 'abc', projects: [] }, ...F()])
  assert.deepEqual(groups.map((g) => g.folder.name), ['joy', 'abc', 'Work', 'Zed'])
})

test('a project that is gone is not shown, and an empty folder stays', () => {
  const { groups } = groupProjects([{ name: 'P1' }], F())
  assert.deepEqual(groups.map((g) => g.items.length), [1, 0])
})

test('a renamed project stays in its folder', () => {
  assert.equal(folderOf(renameInFolders(F(), 'P2', 'New'), 'New')?.id, 'b')
})

test('bad saved data becomes valid folders', () => {
  assert.deepEqual(cleanFolders(null), [])
  assert.deepEqual(cleanFolders([{ id: 'x', name: '  ', projects: ['A', 'A', 3] }, { id: 'x', name: 'again' }, { id: 'y', name: 'Y', projects: ['A', 'B'] }, 5]), [
    { id: 'x', name: 'Folder', projects: ['A'] },
    { id: 'y', name: 'Y', projects: ['B'] },
  ])
  assert.equal(freeName([{ id: '1', name: 'new folder', projects: [] }]), 'New folder 2')
})

test('the thumbnail comes from the longest clip, a quarter in', () => {
  const clips = [
    { media: 'title', edit: { trim: { start: 0, end: 3 } } },
    { media: 'film', edit: { trim: { start: 10, end: 30 } } },
  ]
  const r = thumbClip(clips, () => 60)
  assert.equal(r?.clip.media, 'film')
  assert.equal(r?.t, 15)
  assert.equal(thumbClip([{ media: 'whole' }], () => 8)?.t, 2)
  assert.equal(thumbClip([], () => 8), null)
})

test('a recording used only for its sound counts as used', () => {
  const spec = { version: 3, clips: [{ media: 'Picture' }], edit: { audio: [{ media: 'Voice' }, { media: 'Voice' }, { from: 'c1' }, null, { media: 4 }] } }
  assert.deepEqual(soundMediaOf(spec), ['Voice'])
  for (const none of [null, {}, { edit: {} }, { edit: { audio: 'x' } }]) assert.deepEqual(soundMediaOf(none), [])
})
