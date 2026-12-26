import { describe, expect, it } from 'vitest'
import { monthlyReturns, pickListing, staleness } from '../server/lookup.ts'
import { parseChart, parseFundProfile, type History } from '../server/providers.ts'
import { WKN_TO_ISIN } from '../server/wknTable.ts'
import { ASSET_CLASSES, classCorrelation, guessClass } from '../src/model/assetClasses.ts'
import { cholesky } from '../src/engine/correlation.ts'
import { classifyQuery, germanIsinFromWkn, isValidIsin } from '../src/model/identifiers.ts'
import { annualCompoundReturn, annualVolatility, correlation } from '../src/model/series.ts'

/** `count` months of prices ending in `lastYear`-12. */
const history = (patch: Partial<History>, count = 60, price = (i: number) => 100 + i, lastYear = 2025): History => ({
  symbol: 'X', name: null, currency: 'EUR', exchange: 'XETRA', instrumentType: 'ETF',
  closes: Object.fromEntries(
    Array.from({ length: count }, (_, i) => {
      const month = lastYear * 12 + 12 - count + i
      return [`${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}`, price(i)]
    }),
  ),
  ...patch,
})

describe('identifiers', () => {
  it('checks ISIN check digits', () => {
    expect(isValidIsin('IE00B4L5Y983')).toBe(true)
    expect(isValidIsin('US0378331005')).toBe(true)
    expect(isValidIsin('IE00B4L5Y984')).toBe(false)
    for (const isin of Object.values(WKN_TO_ISIN)) expect(isValidIsin(isin), isin).toBe(true)
  })
  it('derives German ISINs from WKNs', () => {
    expect(germanIsinFromWkn('716460')).toBe('DE0007164600')
    expect(germanIsinFromWkn('A0F5UH')).toBe('DE000A0F5UH1')
  })
  it('tells ISIN, WKN and ticker apart', () => {
    expect(classifyQuery(' ie00b4l5y983 ')).toEqual({ kind: 'isin', value: 'IE00B4L5Y983' })
    expect(classifyQuery('a0rpwh').kind).toBe('wkn')
    expect(classifyQuery('716460').kind).toBe('wkn')
    expect(classifyQuery('VWRA.L').kind).toBe('symbol')
    expect(classifyQuery('AAPL').kind).toBe('symbol')
  })
})

describe('price history', () => {
  it('labels bars by local month and drops the unfinished one', () => {
    const ts = (s: string) => Date.parse(s) / 1000
    const h = parseChart(
      {
        chart: {
          result: [{
            meta: { currency: 'GBp', symbol: 'A.L' },
            timestamp: [ts('2026-09-30T23:00Z'), ts('2026-10-31T23:00Z'), ts('2026-12-23T16:00Z')],
            indicators: { quote: [{ close: [1, 2, 3] }], adjclose: [{ adjclose: [10, 11, 12] }] },
          }],
        },
      },
      new Date('2026-12-27T10:00Z'),
    )!
    expect(h.closes).toEqual({ '2026-10': 10, '2026-11': 11 })
    expect(h.currency).toBe('GBP')
  })
  it('converts returns and never bridges gaps', () => {
    const closes = { '2024-11': 100, '2024-12': 110, '2025-01': 110, '2025-03': 120 }
    const fx = { '2024-11': 1, '2024-12': 0.9, '2025-01': 0.9, '2025-03': 0.9 }
    const r = monthlyReturns(closes, fx)
    expect(Object.keys(r)).toEqual(['2024-12', '2025-01'])
    expect(r['2024-12']).toBeCloseTo(Math.log(0.99), 10)
  })
  it('computes volatility, compound return and correlation', () => {
    const a = Object.fromEntries(Array.from({ length: 48 }, (_, i) => [`m${i}`, i % 2 ? 0.03 : -0.01]))
    const b = Object.fromEntries(Object.entries(a).map(([k, v]) => [k, -v]))
    expect(annualVolatility(a)).toBeCloseTo(0.02 * Math.sqrt(48 / 47) * Math.sqrt(12), 10)
    expect(annualCompoundReturn(a)).toBeCloseTo(Math.exp(0.12) - 1, 10)
    expect(correlation(a, b)!.rho).toBeCloseTo(-1, 10)
    expect(correlation(a, { m0: 1 })).toBeNull()
  })
})

describe('choosing a listing', () => {
  it('prefers the base currency among similarly long histories', () => {
    const chosen = pickListing([history({ symbol: 'A.L', currency: 'USD' }), history({ symbol: 'A.DE' }, 55)], 'EUR')
    expect(chosen!.symbol).toBe('A.DE')
  })
  it('avoids over-the-counter and untraded listings even if they are longer', () => {
    const stale = history({ symbol: 'STALE' }, 120, (i) => 100 + Math.floor(i / 6))
    expect(staleness(stale)).toBeGreaterThan(0.5)
    const chosen = pickListing([stale, history({ symbol: 'OTC', exchange: 'OTC Markets OTCPK' }, 100), history({ symbol: 'OK' })], 'CHF')
    expect(chosen!.symbol).toBe('OK')
  })
})

describe('discontinued listings', () => {
  it('are passed over for one that is still quoted', () => {
    const old = history({ symbol: 'OLD', currency: 'CHF' }, 120, undefined, 2020)
    expect(pickListing([old, history({ symbol: 'NOW' })], 'CHF')!.symbol).toBe('NOW')
    expect(pickListing([old], 'CHF')!.symbol).toBe('OLD')
  })
})

describe('fund data', () => {
  it('reads TER and focus from a profile page', () => {
    const html = `<td><div class="val" data-testid="tl_etf-basics_value_investment-focus">Equity, World</div> </td>
      <td> <div class="val" data-testid="tl_etf-basics_value_ter"> <span data-testid="tl_etf-basics_value_ter">0.20% p.a.</span> </div> </td>`
    expect(parseFundProfile(html)).toEqual({ ter: 0.002, focus: 'Equity, World' })
    expect(parseFundProfile('<html></html>')).toEqual({ ter: null, focus: null })
  })
  it('guesses the asset class', () => {
    expect(guessClass('Equity, World', 'FUND')).toBe('equityWorld')
    expect(guessClass('Equity, Emerging Markets', 'FUND')).toBe('equityEm')
    expect(guessClass('Bonds, World, Aggregate', 'FUND')).toBe('bondsGov')
    expect(guessClass('Bonds, EUR, Corporate', 'FUND')).toBe('bondsCorp')
    expect(guessClass('Precious Metals, Gold', 'FUND')).toBe('gold')
    expect(guessClass('Equity, World, Gold Mining', 'FUND')).toBe('equityWorld')
    expect(guessClass('Xtrackers II EUR Overnight Rate Swap', 'FUND')).toBe('cash')
    expect(guessClass('SAP SE', 'EQUITY')).toBe('stock')
  })
  it('has a consistent default correlation matrix', () => {
    const ids = ASSET_CLASSES.map((c) => c.id)
    expect(cholesky(ids.map((a) => ids.map((b) => (a === b ? 1 : classCorrelation(a, b)))))).not.toBeNull()
  })
})
