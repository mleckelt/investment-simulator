import type { ClassId } from './assetClasses.ts'
import type { MonthlyReturns } from './series.ts'

export const CURRENCIES = ['CHF', 'EUR', 'USD'] as const
export type Currency = (typeof CURRENCIES)[number]

/** What the local server returns for one real product. */
export interface Product {
  query: string
  name: string
  symbol: string
  exchange: string
  isin: string | null
  /** Currency the listing trades in. */
  currency: string
  /** Currency the returns below are expressed in. */
  base: Currency
  classId: ClassId
  /** Per year, or null if no source had it. */
  ter: number | null
  /** Monthly total returns (log) in the base currency, after the fund's costs. */
  returns: MonthlyReturns
  warnings: string[]
}
