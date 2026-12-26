import { consistentCholesky } from './correlation.ts'
import { fillNormals, nextInt32, seedState } from './rng.ts'
import { TAIL_BITS, TAIL_SCALES } from './tails.ts'
import { QUANTILES, type SimInput } from './types.ts'

/** Inflation shocks fade with a half-life of one year. */
const INFLATION_PERSISTENCE = 0.5 ** (1 / 12)

/**
 * Results live in one matrix of shape rows × paths:
 * nominal value per year, real value per year, then one row per path statistic.
 */
export function layout(years: number) {
  const n = years + 1
  return {
    nominal: 0,
    real: n,
    irr: 2 * n,
    irrReal: 2 * n + 1,
    drawdown: 2 * n + 2,
    noCosts: 2 * n + 3,
    noCostsReal: 2 * n + 4,
    rows: 2 * n + 5,
  }
}

/** Per-year totals over paths: ahead of paid in, ahead of inflation, paid in, paid in (real). */
export const TALLY_ROWS = 4

/** Monthly inflation shock size such that the 12-month rate has the requested SD. */
export function monthlyInflationSd(annualSd: number): number {
  let v = 12
  for (let k = 1; k < 12; k++) v += 2 * (12 - k) * INFLATION_PERSISTENCE ** k
  return annualSd / Math.sqrt(v)
}

/**
 * Money-weighted monthly log return x solving Σ flow[m]·e^(x·(M−m)) = value.
 * Newton on the log of the sum, which is close to linear in x, so it converges in a
 * few steps. Returns the annualised rate, or NaN if it is undefined.
 */
export function annualIrr(flows: Float64Array, months: number, value: number): number {
  if (!(value > 0)) return NaN
  const target = Math.log(value)
  let x = 0
  for (let it = 0; it < 50; it++) {
    const q = Math.exp(x)
    let f = 0
    let df = 0
    for (let m = 0; m <= months; m++) {
      df = df * q + f
      f = f * q + flows[m]
    }
    const slope = (df * q) / f
    if (!(slope > 1e-9)) return NaN
    const step = (Math.log(f) - target) / slope
    x -= step
    // Convergence is quadratic: a step this small leaves an error below 1e-8.
    if (Math.abs(step) < 1e-5) break
  }
  return Math.expm1(12 * x)
}

/** Simulates paths [from, to) into `out` and returns the per-year tallies. */
export function simulateChunk(input: SimInput, out: Float32Array, from: number, to: number): Float64Array {
  const { initial, contribution, contributionEvery, contributionGrowth, years, paths, fatTails, rebalanceEvery } = input
  const n = input.assets.length
  const months = years * 12
  const rows = layout(years)
  const stride = years + 1
  const tally = new Float64Array(TALLY_ROWS * stride)

  const weightSum = input.assets.reduce((s, a) => s + a.weight, 0)
  const w = Float64Array.from(input.assets, (a) => (weightSum > 0 ? a.weight / weightSum : 1 / n))
  // Drift is set on the log scale, so annualReturn is the compound (median) return.
  const mu = Float64Array.from(input.assets, (a) => Math.log1p(a.annualReturn) / 12)
  const keep = Float64Array.from(input.assets, (a) => (1 - a.ter) ** (1 / 12))
  const { factor } = consistentCholesky(input.correlation)
  const load = new Float64Array(n * n)
  for (let i = 0; i < n; i++)
    for (let j = 0; j <= i; j++) load[i * n + j] = (factor[i][j] * input.assets[i].volatility) / Math.sqrt(12)

  const inflMu = Math.log1p(input.inflationMean) / 12
  const inflSd = monthlyInflationSd(input.inflationVol)
  const inflShock = inflSd * Math.sqrt(1 - INFLATION_PERSISTENCE ** 2)

  const yearlyAmount = new Float64Array(years)
  for (let y = 0; y < years; y++)
    yearlyAmount[y] = contribution * (contributionGrowth === 'percent' ? (1 + input.contributionGrowthRate) ** y : 1)
  const indexed = contributionGrowth === 'inflation'

  const state = new Int32Array(4)
  const mixState = new Int32Array(4)
  const width = n + 1
  const z = new Float64Array(months * width + 1)
  const held = new Float64Array(n)
  const heldNoCosts = new Float64Array(n)
  const flows = new Float64Array(months + 1)
  const flowsReal = new Float64Array(months + 1)
  flows[0] = initial
  flowsReal[0] = initial

  for (let p = from; p < to; p++) {
    seedState(state, input.seed, p, 0)
    fillNormals(state, z, months * width + 1)
    if (fatTails) seedState(mixState, input.seed, p, 1)

    for (let i = 0; i < n; i++) held[i] = heldNoCosts[i] = w[i] * initial
    let total = initial
    let totalNoCosts = initial
    let paid = initial
    let paidReal = initial
    let prices = 1
    let pricesAtYearStart = 1
    let inflDev = inflSd * z[0]
    let index = 1
    let peak = 1
    let drawdown = 0

    out[rows.nominal * paths + p] = initial
    out[rows.real * paths + p] = initial
    tally[2 * stride] += initial
    tally[3 * stride] += initial

    let zi = 1
    for (let m = 1; m <= months; m++) {
      const scale = fatTails ? TAIL_SCALES[nextInt32(mixState) >>> (32 - TAIL_BITS)] : 1
      inflDev = INFLATION_PERSISTENCE * inflDev + inflShock * z[zi]
      prices *= Math.exp(inflMu + inflDev)

      const before = total
      total = 0
      totalNoCosts = 0
      for (let i = 0; i < n; i++) {
        let shock = 0
        const row = i * n
        for (let j = 0; j <= i; j++) shock += load[row + j] * z[zi + 1 + j]
        const growth = Math.exp(mu[i] + scale * shock)
        held[i] *= growth * keep[i]
        heldNoCosts[i] *= growth
        total += held[i]
        totalNoCosts += heldNoCosts[i]
      }
      zi += width

      if (before > 0) {
        index *= total / before
        if (index > peak) peak = index
        else if (1 - index / peak > drawdown) drawdown = 1 - index / peak
      }

      const year = ((m - 1) / 12) | 0
      if (m % contributionEvery === 0) {
        const amount = indexed ? contribution * pricesAtYearStart : yearlyAmount[year]
        for (let i = 0; i < n; i++) {
          held[i] += amount * w[i]
          heldNoCosts[i] += amount * w[i]
        }
        total += amount
        totalNoCosts += amount
        paid += amount
        paidReal += amount / prices
        flows[m] = amount
        flowsReal[m] = amount / prices
      }

      if (rebalanceEvery > 0 && m % rebalanceEvery === 0) {
        for (let i = 0; i < n; i++) {
          held[i] = total * w[i]
          heldNoCosts[i] = totalNoCosts * w[i]
        }
      }

      if (m % 12 === 0) {
        const y = year + 1
        const real = total / prices
        out[(rows.nominal + y) * paths + p] = total
        out[(rows.real + y) * paths + p] = real
        // The tolerance keeps rounding from deciding a zero-return, zero-risk tie.
        if (total > paid * (1 + 1e-9)) tally[y]++
        if (real > paidReal * (1 + 1e-9)) tally[stride + y]++
        tally[2 * stride + y] += paid
        tally[3 * stride + y] += paidReal
        pricesAtYearStart = prices
      }
    }

    out[rows.irr * paths + p] = annualIrr(flows, months, total)
    out[rows.irrReal * paths + p] = annualIrr(flowsReal, months, total / prices)
    out[rows.drawdown * paths + p] = drawdown
    out[rows.noCosts * paths + p] = totalNoCosts
    out[rows.noCostsReal * paths + p] = totalNoCosts / prices
  }
  return tally
}

/** Sorts one row in place and returns [quantiles…, mean], ignoring undefined values. */
export function summariseRow(values: Float32Array): number[] {
  values.sort()
  let n = values.length
  while (n > 0 && Number.isNaN(values[n - 1])) n--
  if (n === 0) return [...QUANTILES.map(() => NaN), NaN]
  let sum = 0
  for (let i = 0; i < n; i++) sum += values[i]
  return [...QUANTILES.map((q) => quantileSorted(values, q, n)), sum / n]
}

export function quantileSorted(sorted: ArrayLike<number>, q: number, n = sorted.length): number {
  const pos = q * (n - 1)
  const lo = Math.floor(pos)
  const hi = Math.min(lo + 1, n - 1)
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}
