import { guessClass } from '../src/model/assetClasses.ts'
import { classifyQuery, germanIsinFromWkn, isValidIsin } from '../src/model/identifiers.ts'
import type { Currency, Product } from '../src/model/lookup.ts'
import type { MonthlyReturns } from '../src/model/series.ts'
import { fetchFundProfile, fetchFx, fetchHistory, LookupError, searchYahoo, tickersFromFigi, type History } from './providers.ts'
import { WKN_TO_ISIN } from './wknTable.ts'

const nextMonth = (m: string) => {
  const [y, mo] = m.split('-').map(Number)
  return mo === 12 ? `${y + 1}-01` : `${y}-${String(mo + 1).padStart(2, '0')}`
}

/** Monthly log returns, converted with `fx` when given. Gaps are skipped, never bridged. */
export function monthlyReturns(closes: Record<string, number>, fx: Record<string, number> | null): MonthlyReturns {
  const value = (m: string) => (fx ? closes[m] * fx[m] : closes[m])
  const out: MonthlyReturns = {}
  for (const m of Object.keys(closes).sort()) {
    const r = Math.log(value(nextMonth(m)) / value(m))
    if (Number.isFinite(r)) out[nextMonth(m)] = r
  }
  return out
}

const isOtc = (h: History) => /otc|pink|other/i.test(h.exchange)
const months = (h: History) => Object.keys(h.closes).length

/** Share of months without any price change: a sign of an untraded listing. */
export function staleness(h: History): number {
  const p = Object.keys(h.closes).sort().map((m) => h.closes[m])
  return p.length < 2 ? 1 : p.filter((x, i) => i > 0 && x === p[i - 1]).length / (p.length - 1)
}

const lastMonth = (h: History) => Object.keys(h.closes).sort().at(-1) ?? ''
const monthIndex = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7))

/**
 * Chooses the listing to use: still quoted, traded, not over the counter, and with the
 * longest history. Within a year of the longest, the base currency and then source order win.
 */
export function pickListing(candidates: History[], base: Currency): History | null {
  const quoted = candidates.filter((h) => months(h) > 1)
  const newest = Math.max(...quoted.map((h) => monthIndex(lastMonth(h))))
  const usable = quoted.filter((h) => monthIndex(lastMonth(h)) >= newest - 3)
  const good = usable.filter((h) => !isOtc(h) && staleness(h) < 0.1)
  const pool = good.length > 0 ? good : usable
  if (pool.length === 0) return null
  const longest = Math.max(...pool.map(months))
  const close = pool.filter((h) => months(h) >= longest - 12)
  return close.find((h) => h.currency === base) ?? close[0]
}

export async function lookupProduct(rawQuery: string, base: Currency): Promise<Product> {
  const { kind, value } = classifyQuery(rawQuery)
  if (kind === 'isin' && !isValidIsin(value))
    throw new LookupError(`${value} is not a valid ISIN: the check digit does not match. Check for a typo.`, 400)

  let isin = kind === 'isin' ? value : null
  let symbols: string[]
  let listedName: string | null = null
  if (kind === 'symbol') {
    const direct = await searchYahoo(value)
    symbols = direct.slice(0, 1).map((q) => q.symbol)
    listedName = direct[0]?.name ?? null
  } else {
    if (kind === 'wkn') isin = WKN_TO_ISIN[value] ?? null
    const [figi, yahoo] = await Promise.all([
      tickersFromFigi(kind, value),
      searchYahoo(isin ?? germanIsinFromWkn(value)),
    ])
    // A hit on the constructed German ISIN confirms it.
    if (!isin && yahoo.length > 0) isin = germanIsinFromWkn(value)
    listedName = yahoo[0]?.name ?? null
    symbols = [...new Set([...yahoo.map((q) => q.symbol), ...figi])].slice(0, 8)
  }

  const [histories, profile] = await Promise.all([
    Promise.all(symbols.map(fetchHistory)),
    isin ? fetchFundProfile(isin) : { ter: null, focus: null },
  ])
  const listing = pickListing(histories.filter((h) => h !== null), base)
  if (!listing)
    throw new LookupError(`No price history found for ${value}. Add it as a fictional product and enter the figures yourself.`)

  const returns = monthlyReturns(listing.closes, await fetchFx(listing.currency, base))
  const isStock = listing.instrumentType === 'EQUITY' && profile.ter === null
  const name = listing.name ?? listedName ?? listing.symbol
  const classId = guessClass(profile.focus ? `${profile.focus} ${name}` : name, isStock ? 'EQUITY' : listing.instrumentType === 'CRYPTOCURRENCY' ? 'CRYPTOCURRENCY' : 'FUND')

  const warnings: string[] = []
  if (!isStock && profile.ter === null)
    warnings.push(isin ? 'No TER found. Enter it from the fund’s factsheet.' : 'No TER found. Look the fund up by ISIN, or enter the TER yourself.')
  if (isOtc(listing) || staleness(listing) >= 0.1)
    warnings.push('This listing rarely trades, so its volatility may be wrong.')
  const age = monthIndex(new Date().toISOString().slice(0, 7)) - monthIndex(lastMonth(listing))
  if (age > 4) warnings.push(`The available price history ends in ${lastMonth(listing)}, so recent years are missing.`)
  const limit = classId === 'crypto' || classId === 'stock' ? 1.5 : 0.5
  const jump = Object.entries(returns).find(([, r]) => Math.abs(r) > limit)
  if (jump) warnings.push(`The price jumped by ${Math.round(Math.expm1(jump[1]) * 100)}% in ${jump[0]}, which may be a data error.`)

  return {
    query: value, name, symbol: listing.symbol, exchange: listing.exchange, isin,
    currency: listing.currency, base, classId, ter: isStock ? 0 : profile.ter, returns, warnings,
  }
}
