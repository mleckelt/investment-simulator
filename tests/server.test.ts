import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createApp } from '../server/app.ts'
import { hashCode, newCode, parseUsers, sessionCookie, userForCode, userForCookie, type User } from '../server/access.ts'
import { rateLimiter } from '../server/security.ts'

const CODE = newCode()
const anna: User = { name: 'anna', hash: hashCode(CODE) }
const ben: User = { name: 'Zoë', hash: hashCode(newCode()) }
const cookie = (user: User, now?: number) => ({ cookie: sessionCookie(user, now).split(';')[0] })
const DAY = 86_400_000

let dir: string
let hosted: Server
let local: Server

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'sim-'))
  mkdirSync(join(dir, 'dist', 'assets'), { recursive: true })
  writeFileSync(join(dir, 'secret.txt'), 'secret')
  writeFileSync(join(dir, 'dist', 'index.html'), '<p>app</p>')
  writeFileSync(join(dir, 'dist', 'assets', 'a-1.js'), 'x')
  hosted = createApp({ dist: join(dir, 'dist'), users: [anna, ben] })
  local = createApp({ dist: join(dir, 'dist'), users: null })
  for (const s of [hosted, local]) await new Promise<void>((done) => s.listen(0, '127.0.0.1', done))
})
afterAll(() => {
  hosted.close()
  local.close()
  rmSync(dir, { recursive: true })
})

/** Raw request, because fetch would tidy up malformed paths before sending them. */
const send = (server: Server, path: string, headers: Record<string, string> = {}, method = 'GET', form = '') =>
  new Promise<{ status: number; headers: Record<string, unknown>; body: string }>((resolve, reject) => {
    const { port } = server.address() as AddressInfo
    const req = request({ host: '127.0.0.1', port, path, headers, method }, (res) => {
      let body = ''
      res.on('data', (d) => (body += d))
      res.on('end', () => resolve({ status: res.statusCode!, headers: res.headers, body }))
    })
    req.on('error', reject)
    req.end(form)
  })
const auth = cookie(anna)

describe('hosted server', () => {
  it.each(['/', '/index.html', '/assets/a-1.js', '/api/lookup?q=A0RPWH&base=CHF', '/api/me', '/missing'])('needs a login for %s', async (path) => {
    const forged = sessionCookie({ name: 'anna', hash: hashCode('guess') }).split(';')[0]
    const valid = auth.cookie
    const renamed = valid.replace('anna', encodeURIComponent('Zoë'))
    const extended = valid.replace(/\.(\d+)\./, (_, t) => `.${Number(t) + DAY}.`)
    for (const c of ['', forged, renamed, extended, cookie(anna, Date.now() - 31 * DAY).cookie, '__Host-session=a.b', '__Host-session=%', `${valid.slice(0, -1)}é`]) {
      const r = await send(hosted, path, { cookie: c })
      expect(r.status).toBe(401)
      expect(r.body).not.toContain('<p>app</p>')
    }
  })

  it('logs in with a code, names the person, and logs out', async () => {
    expect((await send(hosted, '/')).body).toContain('name="code"')
    const messy = ` ${CODE.toLowerCase().replaceAll('-', ' ').replaceAll('0', 'o')}`
    const r = await send(hosted, '/login', {}, 'POST', new URLSearchParams({ code: messy }).toString())
    expect(r.status).toBe(303)
    const set = String(r.headers['set-cookie'])
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) expect(set).toContain(flag)
    const session = { cookie: set.split(';')[0] }
    expect((await send(hosted, '/', session)).body).toBe('<p>app</p>')
    expect((await send(hosted, '/api/me', session)).body).toBe('{"name":"anna"}')
    const out = await send(hosted, '/logout', session, 'POST')
    expect(String(out.headers['set-cookie'])).toContain('Max-Age=0')
  })

  it('refuses wrong codes, oversized forms and logins sent by other sites', async () => {
    for (const code of ['', 'wrong', anna.hash, '<script>']) {
      const r = await send(hosted, '/login', {}, 'POST', new URLSearchParams({ code }).toString())
      expect(r.status).toBe(401)
      expect(r.headers['set-cookie']).toBeUndefined()
      expect(r.body).not.toContain('<script>')
    }
    expect((await send(hosted, '/login', {}, 'POST', `code=${'a'.repeat(5000)}`)).status).toBe(413)
    expect((await send(hosted, '/login', { 'sec-fetch-site': 'cross-site' }, 'POST', `code=${CODE}`)).status).toBe(403)
  })

  it('serves the app after login with protective headers', async () => {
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
  it('ends sessions when a person is removed or gets a new code', () => {
    const header = auth.cookie
    expect(userForCookie([anna, ben], header)?.name).toBe('anna')
    expect(userForCookie([ben], header)).toBeNull()
    expect(userForCookie([{ name: 'anna', hash: hashCode(newCode()) }], header)).toBeNull()
    expect(userForCookie([ben], cookie(ben).cookie)?.name).toBe('Zoë')
  })
  it('reads APP_USERS and rejects mistakes without repeating them', () => {
    expect(parseUsers(`anna:${anna.hash}\n Zoë:${ben.hash} `)).toEqual([anna, ben])
    expect(parseUsers(undefined)).toEqual([])
    for (const bad of ['anna', `anna:${CODE}`, `a:b:${anna.hash}`]) {
      expect(() => parseUsers(bad)).toThrow('Entry 1')
      expect(() => parseUsers(bad)).not.toThrow(CODE)
    }
    expect(() => parseUsers(`anna:${anna.hash},anna:${ben.hash}`)).toThrow('twice')
  })
  it('creates distinct, readable codes', () => {
    expect(CODE).toMatch(/^([0-9A-HJKMNP-TV-Z]{5}-){3}[0-9A-HJKMNP-TV-Z]{5}$/)
    expect(new Set(Array.from({ length: 500 }, newCode)).size).toBe(500)
    expect(userForCode([anna], CODE)).toBe(anna)
  })
  it('limits calls per window', () => {
    let t = 0
    const allow = rateLimiter(2, 1000, () => t)
    expect([allow(), allow(), allow()]).toEqual([true, true, false])
    t = 1001
    expect(allow()).toBe(true)
  })
})
