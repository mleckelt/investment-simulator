/** Statistics on monthly log returns keyed by month ('2024-03'). */
export type MonthlyReturns = Record<string, number>

export const MIN_MONTHS_FOR_VOLATILITY = 36
export const MIN_MONTHS_FOR_CORRELATION = 36

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length

export function annualVolatility(returns: MonthlyReturns): number {
  const xs = Object.values(returns)
  const m = mean(xs)
  return Math.sqrt((xs.reduce((s, x) => s + (x - m) ** 2, 0) / (xs.length - 1)) * 12)
}

export function annualCompoundReturn(returns: MonthlyReturns): number {
  return Math.expm1(mean(Object.values(returns)) * 12)
}

/** Pearson correlation over shared months, or null if the overlap is too short. */
export function correlation(a: MonthlyReturns, b: MonthlyReturns): { rho: number; months: number } | null {
  const shared = Object.keys(a).filter((k) => k in b)
  if (shared.length < MIN_MONTHS_FOR_CORRELATION) return null
  const ma = mean(shared.map((k) => a[k]))
  const mb = mean(shared.map((k) => b[k]))
  let [sab, saa, sbb] = [0, 0, 0]
  for (const k of shared) {
    sab += (a[k] - ma) * (b[k] - mb)
    saa += (a[k] - ma) ** 2
    sbb += (b[k] - mb) ** 2
  }
  if (saa === 0 || sbb === 0) return null
  return { rho: sab / Math.sqrt(saa * sbb), months: shared.length }
}
