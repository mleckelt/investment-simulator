import { createHash, timingSafeEqual } from 'node:crypto'

export const MIN_PASSWORD_LENGTH = 16

/** Shared memory for the workers needs these two headers. */
export const ISOLATION_HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Embedder-Policy': 'require-corp',
}

export const SECURITY_HEADERS = {
  ...ISOLATION_HEADERS,
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; font-src 'self'; " +
    "img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
}

const digest = (s: string) => createHash('sha256').update(s).digest()

/** Checks an HTTP Basic header. Any user name is accepted; only the password counts. */
export function passwordMatches(header: string | undefined, password: string): boolean {
  const encoded = header?.match(/^Basic ([A-Za-z0-9+/=]+)$/i)?.[1]
  if (!encoded) return false
  const decoded = Buffer.from(encoded, 'base64').toString('utf8')
  const colon = decoded.indexOf(':')
  // Equal-length digests let the comparison take the same time for every guess.
  return colon >= 0 && timingSafeEqual(digest(decoded.slice(colon + 1)), digest(password))
}

/** Allows `limit` calls in any window of `windowMs`. */
export function rateLimiter(limit: number, windowMs: number, now: () => number = Date.now) {
  let calls: number[] = []
  return () => {
    const t = now()
    calls = calls.filter((c) => c > t - windowMs)
    if (calls.length >= limit) return false
    calls.push(t)
    return true
  }
}
