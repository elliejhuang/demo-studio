// Where your files are: recordings/, projects/, outputs/, audio/ and models/. That's the Demo Studio folder itself, unless
// DEMO_STUDIO_HOME names another (the Mac app does: its own folder can't be written to).
import path from 'node:path'

export const HOME = process.env.DEMO_STUDIO_HOME || path.resolve(import.meta.dirname, '../..')
