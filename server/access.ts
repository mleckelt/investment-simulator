import { createHash, createHmac, randomInt, timingSafeEqual } from 'node:crypto'

/**
 * Personal access codes. The server only knows a hash of each code, set in APP_USERS as
 * `name:hash` entries. Codes are generated with 100 random bits, so a plain fast hash is
 * enough and guessing is hopeless.
 */
export interface User {
  name: string
  hash: string
}

export const SESSION_DAYS = 30
const COOKIE = '__Host-session'
// No I, L, O or U, which are easily misread.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CODE_LENGTH = 20
const NAME = /^[\p{L}\p{N}_-]{1,40}$/u

export const isValidName = (name: string) => NAME.test(name)

export function newCode(): string {
  const chars = Array.from({ length: CODE_LENGTH }, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
  return chars.match(/.{5}/g)!.join('-')
}

/** Forgives lower case, missing dashes and misread characters. */
const normalise = (code: string) =>
  code.toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1')

export const hashCode = (code: string) => createHash('sha256').update(normalise(code)).digest('hex')

export function parseUsers(text: string | undefined): User[] {
  const users = (text ?? '').split(/[\s,]+/).filter(Boolean).map((entry, i) => {
    const [name, hash, ...rest] = entry.split(':')
    if (!isValidName(name) || !/^[0-9a-f]{64}$/.test(hash ?? '') || rest.length > 0)
      throw new Error(`Entry ${i + 1} in APP_USERS is not valid. Create entries with: npm run access -- name`)
    return { name, hash }
  })
  const names = new Set(users.map((u) => u.name))
  if (names.size !== users.length) throw new Error('APP_USERS contains the same name twice.')
  return users
}

function same(a: string, b: string): boolean {
  const [x, y] = [Buffer.from(a), Buffer.from(b)]
  return x.length === y.length && timingSafeEqual(x, y)
}

export function userForCode(users: User[], code: string): User | null {
  const hash = hashCode(code)
  return users.find((u) => same(u.hash, hash)) ?? null
}

/** Signed with the person's own hash, so removing or replacing a code ends their sessions. */
const sign = (user: User, expires: number) => createHmac('sha256', user.hash).update(`${user.name}|${expires}`).digest('hex')

export function sessionCookie(user: User, now = Date.now()): string {
  const expires = now + SESSION_DAYS * 86_400_000
  const value = `${encodeURIComponent(user.name)}.${expires}.${sign(user, expires)}`
  return `${COOKIE}=${value}; Path=/; Max-Age=${SESSION_DAYS * 86_400}; HttpOnly; Secure; SameSite=Lax`
}

export const endSessionCookie = `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`

export function userForCookie(users: User[], header: string | undefined, now = Date.now()): User | null {
  const value = header?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1)
  const [name, expires, signature] = value?.split('.') ?? []
  if (!signature || !(Number(expires) > now)) return null
  const user = users.find((u) => encodeURIComponent(u.name) === name)
  return user && same(signature, sign(user, Number(expires))) ? user : null
}
