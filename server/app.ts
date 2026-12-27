import { readdirSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, relative, sep } from 'node:path'
import { handleApi } from './api.ts'
import { passwordMatches, SECURITY_HEADERS } from './security.ts'

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2',
}

/** Reads the whole build once. Requests only ever look up this map, never the disk. */
function loadFiles(dir: string): Map<string, Buffer> {
  const files = new Map<string, Buffer>()
  for (const entry of readdirSync(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    files.set(`/${relative(dir, path).split(sep).join('/')}`, readFileSync(path))
  }
  return files
}

export interface AppOptions {
  dist: string
  /** With a password the app may be public; without one it only answers as localhost. */
  password: string | null
}

export function createApp({ dist, password }: AppOptions): Server {
  const files = loadFiles(dist)

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value)
    if (password) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    const plain = (status: number, text: string) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(text)
    }

    const path = (req.url ?? '/').split('?')[0]
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      return plain(405, 'Method not allowed')
    }
    // For the hosting platform; reveals nothing.
    if (path === '/healthz') return plain(200, 'ok')

    if (password) {
      if (!passwordMatches(req.headers.authorization, password)) {
        res.setHeader('WWW-Authenticate', 'Basic realm="Investment simulator", charset="UTF-8"')
        return plain(401, 'Password required')
      }
    } else if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '')) {
      // Rejects other hostnames pointed at this machine (DNS rebinding).
      return plain(403, 'Forbidden')
    }

    if (await handleApi(req, res)) return
    const name = path === '/' ? '/index.html' : path
    const body = files.get(name)
    if (!body) return plain(404, 'Not found')
    res.writeHead(200, {
      'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream',
      'Content-Length': body.length,
      // Built assets carry a content hash in their name, so they never change.
      'Cache-Control': name.startsWith('/assets/') ? 'private, max-age=31536000, immutable' : 'no-cache',
    })
    res.end(body)
  }

  return createServer((req, res) => {
    handle(req, res).catch((e) => {
      console.error(e)
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
  })
}
