import { readdirSync, readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { extname, join, relative, sep } from 'node:path'
import { endSessionCookie, sessionCookie, userForCode, userForCookie, type User } from './access.ts'
import { handleApi } from './api.ts'
import { LOGIN_CSP, loginPage } from './loginPage.ts'
import { SECURITY_HEADERS } from './security.ts'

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
  /** People with access. Null means no login, and the app then only answers as localhost. */
  users: User[] | null
}

const MAX_FORM_BYTES = 1024

/** Reads a small form, or returns null if it is too large. */
async function readForm(req: IncomingMessage): Promise<URLSearchParams | null> {
  let body = ''
  for await (const chunk of req) {
    body += chunk
    if (body.length > MAX_FORM_BYTES) return null
  }
  return new URLSearchParams(body)
}

export function createApp({ dist, users }: AppOptions): Server {
  const files = loadFiles(dist)

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(name, value)
    if (users) res.setHeader('Strict-Transport-Security', 'max-age=31536000')
    const plain = (status: number, text: string) => {
      res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' })
      res.end(text)
    }

    const redirect = (cookie: string) => {
      res.writeHead(303, { Location: '/', 'Set-Cookie': cookie, 'Cache-Control': 'no-store' })
      res.end()
    }
    const showLogin = (failed: boolean) => {
      res.writeHead(401, {
        'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': LOGIN_CSP, 'Cache-Control': 'no-store',
      })
      res.end(loginPage(failed))
    }

    const path = (req.url ?? '/').split('?')[0]
    // For the hosting platform; reveals nothing.
    if (path === '/healthz') return plain(200, 'ok')

    if (users && req.method === 'POST' && (path === '/login' || path === '/logout')) {
      // Other websites must not be able to log a visitor in or out.
      const site = req.headers['sec-fetch-site']
      if (site && site !== 'same-origin') return plain(403, 'Forbidden')
      if (path === '/logout') return redirect(endSessionCookie)
      const form = await readForm(req)
      if (!form) {
        res.setHeader('Connection', 'close')
        return plain(413, 'Too large')
      }
      const user = userForCode(users, form.get('code') ?? '')
      console.log(user ? `Login: ${user.name}` : 'Login failed: unknown code')
      return user ? redirect(sessionCookie(user)) : showLogin(true)
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.setHeader('Allow', 'GET, HEAD')
      return plain(405, 'Method not allowed')
    }

    if (users) {
      const user = userForCookie(users, req.headers.cookie)
      if (!user) return path === '/' || path === '/login' ? showLogin(false) : plain(401, 'Login required')
      if (path === '/login') {
        res.writeHead(303, { Location: '/', 'Cache-Control': 'no-store' })
        res.end()
        return
      }
      if (path === '/api/me') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
        res.end(JSON.stringify({ name: user.name }))
        return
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
