// Smoke tests for the editor's pure logic. Run with `npm test` in editor/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as pauses from '../src/pauses.ts'
import * as scenes from '../src/scenes.ts'

test('pause and scene modules load and export functions', () => {
  assert.ok(Object.values(pauses).some((v) => typeof v === 'function'))
  assert.ok(Object.values(scenes).some((v) => typeof v === 'function'))
})
