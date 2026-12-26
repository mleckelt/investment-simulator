const whole = new Intl.NumberFormat('de-CH', { maximumFractionDigits: 0 })
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** Rounds to three or four significant digits: more would suggest false precision. */
export function money(x: number, currency?: string): string {
  const digits = Math.max(0, Math.floor(Math.log10(Math.abs(x) || 1)) - 3)
  const rounded = Math.round(x / 10 ** digits) * 10 ** digits
  return (currency ? `${currency} ` : '') + whole.format(rounded)
}
export const exact = (x: number) => whole.format(x)
export const short = (x: number) => (Math.abs(x) < 10_000 ? whole.format(x) : compact.format(x))
export const percent = (x: number, digits = 1) => (Number.isFinite(x) ? `${(x * 100).toFixed(digits)}%` : '–')

/** Whole percentages, without ever rounding a possible outcome to certainty. */
export function chance(p: number): string {
  if (p > 0.995 && p < 1) return '>99%'
  if (p > 0 && p < 0.005) return '<1%'
  return `${Math.round(p * 100)}%`
}

/** Round axis ticks from 0 up to at least `max`. */
export function ticks(max: number, count = 5): number[] {
  if (!(max > 0)) return [0, 1]
  const raw = max / count
  const mag = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].find((s) => s * mag >= raw)! * mag
  return Array.from({ length: Math.ceil(max / step - 1e-9) + 1 }, (_, i) => i * step)
}
