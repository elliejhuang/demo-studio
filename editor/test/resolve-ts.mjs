// Lets `node --test` load the editor's TypeScript modules as Vite does: imports like
// './edit' resolve to './edit.ts' (Node strips the types itself).
import { registerHooks } from 'node:module'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

registerHooks({
  resolve(spec, ctx, next) {
    if ((spec.startsWith('./') || spec.startsWith('../')) && !/\.[cm]?[jt]sx?$/.test(spec) && ctx.parentURL) {
      for (const ext of ['.ts', '.tsx', '.js']) {
        const url = new URL(spec + ext, ctx.parentURL)
        if (existsSync(fileURLToPath(url))) return next(url.href, ctx)
      }
    }
    return next(spec, ctx)
  },
})
