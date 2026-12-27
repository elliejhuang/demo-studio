// The editor without Vite: the built page, and the same /api routes the dev server has (the plugins in
// editor/vite.config.ts). build.mjs bundles this into studio/editor/server.mjs, beside the built page in dist/.
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import config from '../editor/vite.config.ts'

const DIST = path.join(import.meta.dirname, 'dist')
const PORT = Number(process.env.DEMO_STUDIO_PORT) || 0
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.wav': 'audio/wav',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2', '.json': 'application/json',
}

const routes = []
const middlewares = { use: (fn) => routes.push(fn) }
for (const plugin of config.plugins) plugin?.configureServer?.({ middlewares })

function page(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost')
  let file = DIST
  try {
    file = path.join(DIST, decodeURIComponent(pathname))
  } catch {
    /* a broken address: not found, below */
  }
  if (pathname === '/') file = path.join(DIST, 'index.html')
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.statusCode = 404
    return res.end('Not found')
  }
  res.setHeader('Content-Type', TYPES[path.extname(file)] ?? 'application/octet-stream')
  res.setHeader('Content-Length', fs.statSync(file).size)
  // The names in assets/ change with their contents; the page itself must be the new one after an update.
  res.setHeader('Cache-Control', pathname.startsWith('/assets/') ? 'max-age=31536000, immutable' : 'no-cache')
  fs.createReadStream(file).pipe(res)
}

const server = http.createServer((req, res) => {
  // Any website can send requests to this Mac's own ports. Only the editor's own page gets an answer.
  const mine = [`127.0.0.1:${server.address().port}`, `localhost:${server.address().port}`]
  const { host, origin } = req.headers
  if (!mine.includes(host) || (origin && !mine.some((m) => origin === `http://${m}`)) || req.headers['sec-fetch-site'] === 'cross-site') {
    res.statusCode = 403
    return res.end('Not allowed')
  }
  let i = 0
  const next = (error) => {
    try {
      if (error) throw error
      const route = routes[i++]
      if (route) route(req, res, next)
      else page(req, res)
    } catch (e) {
      console.error(e)
      if (!res.headersSent) res.statusCode = 500
      res.end()
    }
  }
  next()
})
// The usual port, so the editor's settings (kept by the page, per address) are found again. Another one if it's taken.
server.once('error', (e) => {
  if (e.code !== 'EADDRINUSE') throw e
  server.listen(0, '127.0.0.1')
})
server.on('listening', () => console.log(`READY http://127.0.0.1:${server.address().port}`))
server.listen(PORT, '127.0.0.1')

// The app holds this open. When it's gone, however it ended, so is the server.
process.stdin.on('end', () => process.exit(0)).on('error', () => process.exit(0)).resume()
