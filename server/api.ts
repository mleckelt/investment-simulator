import { createHash } from 'node:crypto'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { CURRENCIES, type Currency, type Product } from '../src/model/lookup.ts'
import { lookupProduct } from './lookup.ts'
import { LookupError } from './providers.ts'
import { rateLimiter } from './security.ts'

const CACHE_DIR = join(import.meta.dirname ?? process.cwd(), '..', '.cache')
const DAY = 24 * 3600 * 1000

/** Protects the free data sources, which would block this server if it asked too often. */
const allowLookup = rateLimiter(30, 60_000)

async function cached(query: string, base: Currency): Promise<Product> {
  const key = createHash('sha256').update(`${query.toUpperCase()}|${base}`).digest('hex')
  const file = join(CACHE_DIR, `${key}.json`)
  const info = await stat(file).catch(() => null)
  if (info && Date.now() - info.mtimeMs < DAY) return JSON.parse(await readFile(file, 'utf8')) as Product
  if (!allowLookup()) throw new LookupError('Too many lookups right now. Try again in a minute.', 429)
  const product = await lookupProduct(query, base)
  await mkdir(CACHE_DIR, { recursive: true })
  await writeFile(file, JSON.stringify(product))
  return product
}

/** Handles /api requests; returns false if the request is for something else. */
export async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const [path, search] = (req.url ?? '/').split('?')
  if (!path.startsWith('/api/')) return false
  const params = new URLSearchParams(search)
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
    res.end(JSON.stringify(body))
  }
  const query = params.get('q')?.trim() ?? ''
  const base = params.get('base') as Currency
  // Without a login there is nobody to name; the hosted app answers this itself.
  if (path === '/api/me') send(200, { name: null })
  else if (path !== '/api/lookup') send(404, { error: 'Unknown endpoint.' })
  else if (!/^[\p{L}\p{N} .=^&-]{1,40}$/u.test(query)) send(400, { error: 'Enter an ISIN, WKN or ticker.' })
  else if (!CURRENCIES.includes(base)) send(400, { error: 'Unsupported currency.' })
  else {
    try {
      send(200, await cached(query, base))
    } catch (e) {
      if (!(e instanceof LookupError)) console.error(e)
      send(e instanceof LookupError ? e.status : 500, {
        error: e instanceof LookupError ? e.message : 'The lookup failed unexpectedly. Try again in a minute.',
      })
    }
  }
  return true
}
