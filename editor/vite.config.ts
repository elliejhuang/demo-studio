import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

const RECORDINGS = path.resolve(__dirname, '../recordings')

function recordingsPlugin(): Plugin {
  return {
    name: 'demo-studio-recordings',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = new URL(req.url ?? '/', 'http://localhost')
        if (url.pathname === '/api/recordings') {
          const names = fs.existsSync(RECORDINGS)
            ? fs
                .readdirSync(RECORDINGS)
                .filter((n) => fs.existsSync(path.join(RECORDINGS, n, 'events.json')))
                .sort()
                .reverse()
            : []
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(names))
          return
        }
        const del = url.pathname.match(/^\/api\/recordings\/([^/]+)$/)
        if (del && req.method === 'DELETE') {
          const dir = path.join(RECORDINGS, decodeURIComponent(del[1]))
          if (!dir.startsWith(RECORDINGS + path.sep) || !fs.existsSync(dir)) {
            res.statusCode = 404
            res.end('Not found')
            return
          }
          const trash = path.join(os.homedir(), '.Trash')
          let dest = path.join(trash, path.basename(dir))
          if (fs.existsSync(dest)) dest += `-${Date.now()}`
          fs.renameSync(dir, dest)
          res.statusCode = 204
          res.end()
          return
        }
        const m = url.pathname.match(/^\/recordings\/([^/]+)\/([^/]+)$/)
        if (!m) return next()
        const file = path.join(RECORDINGS, decodeURIComponent(m[1]), decodeURIComponent(m[2]))
        if (!file.startsWith(RECORDINGS + path.sep) || !fs.existsSync(file)) {
          res.statusCode = 404
          res.end('Not found')
          return
        }
        const size = fs.statSync(file).size
        const type = file.endsWith('.mp4') ? 'video/mp4' : 'application/json'
        const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/)
        res.setHeader('Content-Type', type)
        res.setHeader('Accept-Ranges', 'bytes')
        if (range) {
          const start = range[1] ? parseInt(range[1], 10) : 0
          const end = range[2] ? parseInt(range[2], 10) : size - 1
          res.statusCode = 206
          res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`)
          res.setHeader('Content-Length', end - start + 1)
          fs.createReadStream(file, { start, end }).pipe(res)
        } else {
          res.setHeader('Content-Length', size)
          fs.createReadStream(file).pipe(res)
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), recordingsPlugin()],
})
