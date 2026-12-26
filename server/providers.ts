import { CURRENCIES } from '../src/model/lookup.ts'

/**
 * Thin clients for the public sources. Only the product identifier leaves this
 * machine; no plan data is ever sent.
 */
const UA = { 'User-Agent': 'Mozilla/5.0' }
const YAHOO = 'https://query2.finance.yahoo.com'

export class LookupError extends Error {
  status: number
  constructor(message: string, status = 404) {
    super(message)
    this.status = status
  }
}

async function get(source: string, url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, { ...init, headers: { ...UA, ...init.headers }, signal: AbortSignal.timeout(12_000) })
  } catch {
    throw new LookupError(`${source} could not be reached. Check your internet connection and try again.`, 502)
  }
}

export async function searchYahoo(query: string): Promise<{ symbol: string; name: string | null }[]> {
  const res = await get('Yahoo Finance', `${YAHOO}/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=4&newsCount=0`)
  if (!res.ok) throw new LookupError(`Yahoo Finance search failed (HTTP ${res.status}). Try again in a minute.`, 502)
  const body = (await res.json()) as { quotes?: { symbol?: string; longname?: string; shortname?: string }[] }
  return (body.quotes ?? [])
    .filter((q) => q.symbol)
    .map((q) => ({ symbol: q.symbol!, name: q.longname ?? q.shortname ?? null }))
}

/** Bloomberg exchange code to Yahoo ticker suffix, for the listings worth trying. */
const SUFFIX: Record<string, string> = {
  GY: '.DE', GR: '.DE', LN: '.L', SW: '.SW', SE: '.SW', NA: '.AS', FP: '.PA', IM: '.MI', AV: '.VI', US: '',
}

/** Resolves an ISIN or WKN to likely Yahoo tickers through the official OpenFIGI API. */
export async function tickersFromFigi(kind: 'isin' | 'wkn', value: string): Promise<string[]> {
  const res = await get('OpenFIGI', 'https://api.openfigi.com/v3/mapping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify([{ idType: kind === 'isin' ? 'ID_ISIN' : 'ID_WERTPAPIER', idValue: value }]),
  })
  if (!res.ok) throw new LookupError(`OpenFIGI lookup failed (HTTP ${res.status}). Try again in a minute.`, 502)
  const body = (await res.json()) as { data?: { ticker: string; exchCode: string }[] }[]
  const symbols = (body[0]?.data ?? [])
    .filter((d) => d.exchCode in SUFFIX)
    .map((d) => d.ticker.replace('/', '-') + SUFFIX[d.exchCode])
  return [...new Set(symbols)]
}

export interface History {
  symbol: string
  name: string | null
  currency: string
  exchange: string
  instrumentType: string
  /** Dividend-adjusted closing price per completed month. */
  closes: Record<string, number>
}

interface ChartBody {
  chart: {
    result?: {
      meta: Record<string, string | undefined>
      timestamp?: number[]
      indicators: { quote: { close?: (number | null)[] }[]; adjclose?: { adjclose?: (number | null)[] }[] }
    }[] | null
  }
}

export function parseChart(body: ChartBody, now: Date): History | null {
  const r = body.chart.result?.[0]
  if (!r?.timestamp || !r.meta.currency || (r.meta.dataGranularity ?? '1mo') !== '1mo') return null
  const prices = r.indicators.adjclose?.[0]?.adjclose ?? r.indicators.quote[0].close ?? []
  // London quotes in pence; the scale cancels in returns, the currency does not.
  const pence = r.meta.currency === 'GBp'
  const closes: Record<string, number> = {}
  const currentMonth = now.toISOString().slice(0, 7)
  r.timestamp.forEach((t, i) => {
    // Bars are stamped at local midnight on the 1st, which can be the previous day in UTC.
    const month = new Date((t + 12 * 3600) * 1000).toISOString().slice(0, 7)
    const price = prices[i]
    if (price && price > 0 && month < currentMonth) closes[month] = price
  })
  return {
    symbol: r.meta.symbol!,
    name: r.meta.longName ?? r.meta.shortName ?? null,
    currency: pence ? 'GBP' : r.meta.currency,
    exchange: r.meta.fullExchangeName ?? r.meta.exchangeName ?? '',
    instrumentType: r.meta.instrumentType ?? '',
    closes,
  }
}

export async function fetchHistory(symbol: string): Promise<History | null> {
  // Explicit dates: with range=max Yahoo silently returns quarterly bars for long histories.
  const span = `period1=0&period2=${Math.floor(Date.now() / 1000)}`
  const res = await get('Yahoo Finance', `${YAHOO}/v8/finance/chart/${encodeURIComponent(symbol)}?${span}&interval=1mo`)
  if (res.status === 404 || res.status === 400) return null
  if (!res.ok) throw new LookupError(`Yahoo Finance history failed (HTTP ${res.status}). Try again in a minute.`, 502)
  return parseChart((await res.json()) as ChartBody, new Date())
}

/** Exchange rates as units of `to` per unit of `from`, or null when no conversion is needed. */
export async function fetchFx(from: string, to: (typeof CURRENCIES)[number]): Promise<Record<string, number> | null> {
  if (from === to) return null
  const h = await fetchHistory(`${from}${to}=X`)
  if (!h) throw new LookupError(`No exchange rate history for ${from} to ${to}.`)
  return h.closes
}

export interface FundProfile {
  ter: number | null
  focus: string | null
}

const cell = (html: string, id: string) =>
  html
    .match(new RegExp(`data-testid="tl_etf-basics_value_${id}">([\\s\\S]*?)</td>`))?.[1]
    .replace(/<[^>]*>/g, ' ')
    .trim() ?? null

export function parseFundProfile(html: string): FundProfile {
  const ter = cell(html, 'ter')?.match(/([\d.]+)\s*%/)
  return { ter: ter ? Number(ter[1]) / 100 : null, focus: cell(html, 'investment-focus') }
}

/** TER and focus from the public justETF profile page. Missing data is not an error. */
export async function fetchFundProfile(isin: string): Promise<FundProfile> {
  try {
    const res = await get('justETF', `https://www.justetf.com/en/etf-profile.html?isin=${isin}`, { redirect: 'manual' })
    return res.ok ? parseFundProfile(await res.text()) : { ter: null, focus: null }
  } catch {
    return { ter: null, focus: null }
  }
}
