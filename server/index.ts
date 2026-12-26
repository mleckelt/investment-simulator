import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { handleApi, ISOLATION_HEADERS } from './api.ts'

const PORT = Number(process.env.PORT ?? 5180)
const DIST = join(import.meta.dirname, '..', 'dist')
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}

const server = createServer(async (req, res) => {
  // Rejects other hostnames pointed at this machine (DNS rebinding).
  if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) {
    res.writeHead(403).end()
    return
  }
  if (await handleApi(req, res)) return
  const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname))
  const file = join(DIST, path === '/' ? 'index.html' : path)
  try {
    const body = await readFile(file)
    res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', ...ISOLATION_HEADERS })
    res.end(body)
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain' }).end('Not found')
  }
})

server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${PORT} is in use. Try: PORT=5181 npm start` : e.message)
  process.exit(1)
})
server.listen(PORT, '127.0.0.1', () => console.log(`Investment simulator: http://localhost:${PORT}`))
