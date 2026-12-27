import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { passwordMatches, rateLimiter } from '../server/security.ts'

const PASSWORD = 'correct horse battery: staple é'
const basic = (password: string, user = 'anyone') => `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`

let dir: string
let hosted: Server
let local: Server

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sim-'))
  mkdirSync(join(dir, 'dist', 'assets'), { recursive: true })
  writeFileSync(join(dir, 'secret.txt'), 'secret')
  writeFileSync(join(dir, 'dist', 'index.html'), '<p>app</p>')
  writeFileSync(join(dir, 'dist', 'assets', 'a-1.js'), 'x')
  hosted = createApp({ dist: join(dir, 'dist'), password: PASSWORD })
  local = createApp({ dist: join(dir, 'dist'), password: null })
  for (const s of [hosted, local]) await new Promise<void>((done) => s.listen(0, '127.0.0.1', done))
})
afterAll(() => {
  hosted.close()
  local.close()
  rmSync(dir, { recursive: true })
})

/** Raw request, because fetch would tidy up malformed paths before sending them. */
const send = (server: Server, path: string, headers: Record<string, string> = {}, method = 'GET') =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
    const { port } = server.address() as AddressInfo
    const req = request({ host: '127.0.0.1', port, path, headers, method }, (res) => {
      let body = ''
      res.on('data', (d) => (body += d))
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end()
  })
const auth = { authorization: basic(PASSWORD) }

describe('hosted server', () => {
  it.each(['/', '/index.html', '/assets/a-1.js', '/api/lookup?q=A0RPWH&base=CHF', '/missing'])('needs the password for %s', async (path) => {
    for (const headers of [{}, { authorization: basic('wrong') }, { authorization: 'Basic %%%' }, { authorization: 'Bearer x' }]) {
      const r = await send(hosted, path, headers as Record<string, string>)
      expect(r.status).toBe(401)
      expect(r.body).toBe('Password required')
    }
  })

  it('serves the app with the password and protective headers', async () => {
    const r = await send(hosted, '/', auth)
    expect(r.status).toBe(200)
    expect(r.body).toBe('<p>app</p>')
    expect(r.headers['content-security-policy']).toContain("default-src 'none'")
    expect(r.headers['strict-transport-security']).toBeTruthy()
    expect(r.headers['cross-origin-embedder-policy']).toBe('require-corp')
    expect((await send(hosted, '/assets/a-1.js', auth)).headers['cache-control']).toContain('immutable')
  })

  it('answers health checks without revealing anything', async () => {
    expect(await send(hosted, '/healthz')).toMatchObject({ status: 200, body: 'ok' })
  })

  it.each(['/../secret.txt', '/..%2fsecret.txt', '/assets/../../secret.txt', '/%', '/%E0%A4%A', '//', '/index.html%00'])(
    'does not leak files or crash on %s',
    async (path) => {
      expect((await send(hosted, path, auth)).status).toBe(404)
      expect((await send(hosted, '/', auth)).status).toBe(200)
    },
  )

  it('only allows reading', async () => {
    for (const method of ['POST', 'PUT', 'DELETE']) expect((await send(hosted, '/', auth, method)).status).toBe(405)
  })

  it('rejects malformed lookups before contacting anyone', async () => {
    for (const q of ['', '../../etc/passwd', '<script>', 'a'.repeat(41), 'x%0d%0ay'])
      expect((await send(hosted, `/api/lookup?q=${encodeURI(q)}&base=CHF`, auth)).status).toBe(400)
    expect((await send(hosted, '/api/lookup?q=AAPL&base=XXX', auth)).status).toBe(400)
    expect((await send(hosted, '/api/other', auth)).status).toBe(404)
  })
})

describe('local server', () => {
  it('works without a password, but only as localhost', async () => {
    expect((await send(local, '/', { host: 'localhost:5180' })).status).toBe(200)
    expect((await send(local, '/', { host: 'evil.example' })).status).toBe(403)
  })
})

describe('helpers', () => {
  it('compares passwords, including ones with colons and accents', () => {
    expect(passwordMatches(basic(PASSWORD), PASSWORD)).toBe(true)
    expect(passwordMatches(basic(`${PASSWORD} `), PASSWORD)).toBe(false)
    expect(passwordMatches(undefined, PASSWORD)).toBe(false)
  })
  it('limits calls per window', () => {
    let t = 0
    const allow = rateLimiter(2, 1000, () => t)
    expect([allow(), allow(), allow()]).toEqual([true, true, false])
    t = 1001
    expect(allow()).toBe(true)
  })
})
