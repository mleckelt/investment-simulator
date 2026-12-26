import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import { CURRENCIES, type Currency, type Product } from '../src/model/lookup.ts'
import { lookupProduct } from './lookup.ts'
import { LookupError } from './providers.ts'

const CACHE_DIR = join(import.meta.dirname ?? process.cwd(), '..', '.cache')
const DAY = 24 * 3600 * 1000

/** Shared memory for the workers needs these two headers. */
export const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

async function cached(query: string, base: Currency): Promise<Product> {
  const file = join(CACHE_DIR, `${encodeURIComponent(query.trim().toUpperCase()).replace(/[^A-Z0-9%.=-]/g, '_')}_${base}.json`)
  const info = await stat(file).catch(() => null)
  if (info && Date.now() - info.mtimeMs < DAY) return JSON.parse(await readFile(file, 'utf8')) as Product
  const product = await lookupProduct(query, base)
  await mkdir(CACHE_DIR, { recursive: true })
  await writeFile(file, JSON.stringify(product))
  return product
}

/** Handles /api requests; returns false if the request is for something else. */
export async function handleApi(req: IncomingMessage, res: ServerResponse): Promise<boolean> {
  const url = new URL(req.url ?? '/', 'http://localhost')
  if (!url.pathname.startsWith('/api/')) return false
  const send = (status: number, body: unknown) => {
    res.writeHead(status, { 'Content-Type': 'application/json', ...ISOLATION_HEADERS })
    res.end(JSON.stringify(body))
  }
  const query = url.searchParams.get('q')?.trim() ?? ''
  const base = url.searchParams.get('base') as Currency
  if (url.pathname !== '/api/lookup') send(404, { error: 'Unknown endpoint.' })
  else if (!query || query.length > 40) send(400, { error: 'Enter an ISIN, WKN or ticker.' })
  else if (!CURRENCIES.includes(base)) send(400, { error: `Unsupported currency: ${base}.` })
  else {
    try {
      send(200, await cached(query, base))
    } catch (e) {
      if (!(e instanceof LookupError)) console.error(e)
      send(e instanceof LookupError ? e.status : 500, {
        error: e instanceof LookupError ? e.message : 'The lookup failed unexpectedly. Details are in the terminal.',
      })
    }
  }
  return true
}
