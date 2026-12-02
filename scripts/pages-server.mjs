// Serves dist/ the way GitHub Pages serves the live site, for the smoke test and for a look at the build:
// the site lives at /lid-trainer/, /x is x.html, a directory without its slash is a 301, and an unknown path is
// 404.html with status 404 (no SPA fallback). Usage: node scripts/pages-server.mjs [port]   (default 4174)
import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { resolvePath } from './pages-resolve.mjs'

const ROOT = '/lid-trainer/'
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.webmanifest': 'application/manifest+json', '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpeg': 'image/jpeg', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
}

export const startPagesServer = (port = 0, dist = join(import.meta.dirname, '..', 'dist')) => new Promise(done => {
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const send = (status, file) => {
      res.writeHead(status, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'max-age=0' })
      res.end(req.method === 'HEAD' ? undefined : readFileSync(file))
    }
    if (url.pathname === ROOT.slice(0, -1)) {
      res.writeHead(301, { Location: ROOT + url.search }).end()
      return
    }
    if (!url.pathname.startsWith(ROOT)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found')
      return
    }
    let rel
    try { rel = decodeURIComponent(url.pathname.slice(ROOT.length)) } catch { return send(404, join(dist, '404.html')) }
    const hit = resolvePath(dist, rel)
    if (hit.status === 301) res.writeHead(301, { Location: ROOT + hit.location + url.search }).end()
    else send(hit.status, hit.file)
  })
  server.listen(port, '127.0.0.1', () => done(server))
})

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = await startPagesServer(Number(process.argv[2] ?? 4174))
  console.log(`Serving dist/ like GitHub Pages at http://localhost:${server.address().port}${ROOT}`)
}
