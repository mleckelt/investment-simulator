import { describe, expect, it } from 'vitest'
import { cholesky, consistentCholesky, nearestCorrelation } from '../src/engine/correlation.ts'
import { fillNormals, seedState } from '../src/engine/rng.ts'
import { annualIrr } from '../src/engine/simulate.ts'
import { runSingle } from '../src/engine/single.ts'
import { TAIL_SCALES } from '../src/engine/tails.ts'
import type { AssetInput, SimInput } from '../src/engine/types.ts'

const equity: AssetInput = { weight: 1, annualReturn: 0.06, volatility: 0.16, ter: 0 }

const base: SimInput = {
  initial: 10_000,
  contribution: 0,
  contributionEvery: 1,
  contributionGrowth: 'fixed',
  contributionGrowthRate: 0,
  years: 20,
  inflationMean: 0,
  inflationVol: 0,
  assets: [equity],
  correlation: [[1]],
  fatTails: false,
  rebalanceEvery: 12,
  paths: 40_000,
  seed: 1,
}
const run = (patch: Partial<SimInput>) => runSingle({ ...base, ...patch })
const last = <T>(xs: T[]) => xs[xs.length - 1]
const zeros = (n: number) => Array.from({ length: n }, () => 0)
const riskless = { ...equity, volatility: 0 }

/** Standard normal CDF (Abramowitz & Stegun 7.1.26). */
function phi(x: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2)
  const poly = t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))))
  const tail = 0.5 * poly * Math.exp((-x * x) / 2)
  return x > 0 ? 1 - tail : tail
}

describe('random numbers', () => {
  it('draws standard normals, including the tails', () => {
    const state = new Int32Array(4)
    const n = 4_000_000
    const z = new Float64Array(n)
    seedState(state, 7, 0, 0)
    fillNormals(state, z, n)
    let [m1, m2, m3, m4, beyond2, beyond4] = [0, 0, 0, 0, 0, 0]
    for (const x of z) {
      m1 += x / n
      m2 += (x * x) / n
      m3 += x ** 3 / n
      m4 += x ** 4 / n
      if (Math.abs(x) > 2) beyond2++
      if (Math.abs(x) > 4) beyond4++
    }
    expect(m1).toBeCloseTo(0, 2)
    expect(m2).toBeCloseTo(1, 2)
    expect(m3).toBeCloseTo(0, 1)
    expect(m4).toBeCloseTo(3, 1)
    expect(beyond2 / n).toBeCloseTo(0.0455, 3)
    expect(beyond4).toBeGreaterThan(180) // expected 253
    expect(beyond4).toBeLessThan(330)
  })

  it('gives neighbouring paths unrelated streams', () => {
    const state = new Int32Array(4)
    const z = new Float64Array(1)
    const n = 200_000
    let [prev, cross, sq] = [0, 0, 0]
    for (let p = 0; p < n; p++) {
      seedState(state, 1, p, 0)
      fillNormals(state, z, 1)
      cross += (z[0] * prev) / n
      sq += z[0] ** 2 / n
      prev = z[0]
    }
    expect(Math.abs(cross)).toBeLessThan(0.01)
    expect(sq).toBeCloseTo(1, 1)
  })

  it('leaves volatility unchanged when tails are fat', () => {
    const mean2 = TAIL_SCALES.reduce((s, x) => s + x * x, 0) / TAIL_SCALES.length
    const mean4 = TAIL_SCALES.reduce((s, x) => s + x ** 4, 0) / TAIL_SCALES.length
    expect(mean2).toBeCloseTo(1, 10)
    // Unbounded t(6) has kurtosis 6; the bounded table comes in a little lower.
    expect(3 * mean4).toBeGreaterThan(5)
    expect(3 * mean4).toBeLessThan(6)
  })
})

describe('simulation against closed-form results', () => {
  it('matches the lognormal median, mean, quantiles and loss probability', () => {
    const r = run({})
    const sd = 0.16 * Math.sqrt(20)
    const median = 10_000 * 1.06 ** 20
    const end = last(r.nominal)
    expect(end.p50 / median).toBeCloseTo(1, 1)
    expect(Math.abs(end.p50 / median - 1)).toBeLessThan(0.015)
    expect(Math.abs(end.mean / (median * Math.exp(sd ** 2 / 2)) - 1)).toBeLessThan(0.02)
    expect(Math.abs(end.p5 / (median * Math.exp(-1.6449 * sd)) - 1)).toBeLessThan(0.03)
    expect(Math.abs(end.p95 / (median * Math.exp(1.6449 * sd)) - 1)).toBeLessThan(0.03)
    expect(last(r.probPositive)).toBeCloseTo(phi((20 * Math.log(1.06)) / sd), 2)
  })

  it('compounds fixed contributions exactly when there is no risk', () => {
    const r = run({ assets: [riskless], contribution: 500, paths: 4 })
    const q = 1.06 ** (1 / 12)
    const expected = 10_000 * 1.06 ** 20 + (500 * (q ** 240 - 1)) / (q - 1)
    expect(last(r.nominal).p50 / expected).toBeCloseTo(1, 5)
    expect(last(r.paid)).toBeCloseTo(130_000, 4)
    expect(r.irr.p50).toBeCloseTo(0.06, 5)
  })

  it('raises contributions by a yearly percentage or with inflation', () => {
    const flat = { ...riskless, annualReturn: 0 }
    const pct = run({ assets: [flat], contribution: 100, contributionGrowth: 'percent', contributionGrowthRate: 0.1, years: 3, paths: 2 })
    expect(last(pct.paid)).toBeCloseTo(10_000 + 1200 * (1 + 1.1 + 1.21), 4)
    const infl = run({ assets: [flat], contribution: 100, contributionGrowth: 'inflation', inflationMean: 0.05, years: 3, paths: 2 })
    expect(last(infl.paid)).toBeCloseTo(10_000 + 1200 * (1 + 1.05 + 1.05 ** 2), 4)
  })

  it.each([3, 12])('pays in the full yearly amount when contributing every %i months', (every) => {
    const r = run({ assets: [riskless], contribution: 300, contributionEvery: every, years: 2, paths: 2 })
    expect(last(r.paid)).toBeCloseTo(10_000 + 300 * (24 / every), 4)
  })

  it('charges the TER', () => {
    const r = run({ assets: [{ ...riskless, ter: 0.01 }], paths: 2 })
    expect(last(r.nominal).p50 / (10_000 * (1.06 * 0.99) ** 20)).toBeCloseTo(1, 5)
    expect(r.medianWithoutCosts / (10_000 * 1.06 ** 20)).toBeCloseTo(1, 5)
  })

  it('compares against inflation in real terms', () => {
    const lagging = run({ assets: [{ ...riskless, annualReturn: 0.01 }], contribution: 100, inflationMean: 0.02, paths: 2 })
    expect(last(lagging.probPositive)).toBe(1)
    expect(last(lagging.probBeatInflation)).toBe(0)
    expect(lagging.irrReal.p50).toBeCloseTo(1.01 / 1.02 - 1, 4)
  })

  it('does not count a tie as a gain', () => {
    const r = run({ assets: [{ ...riskless, annualReturn: 0 }], contribution: 33.33, paths: 2 })
    expect(last(r.probPositive)).toBe(0)
  })

  it('gives 12-month inflation the requested mean and spread', () => {
    // A riskless zero-return asset makes the real value the inverse price level.
    const r = run({ assets: [{ ...riskless, annualReturn: 0 }], inflationMean: 0.02, inflationVol: 0.015, years: 1 })
    const rates = Array.from(r.finalRealSorted, (v) => Math.log(10_000 / v))
    const mean = rates.reduce((s, x) => s + x, 0) / rates.length
    const sd = Math.sqrt(rates.reduce((s, x) => s + (x - mean) ** 2, 0) / rates.length)
    expect(mean).toBeCloseTo(Math.log(1.02), 3)
    expect(sd).toBeCloseTo(0.015, 3)
  })

  it('keeps the median but widens the short-run extremes with fat tails', () => {
    const thin = run({ years: 1 })
    const fat = run({ years: 1, fatTails: true })
    expect(Math.abs(last(fat.nominal).p50 / last(thin.nominal).p50 - 1)).toBeLessThan(0.01)
    const sd = (xs: Float32Array) => {
      const logs = Array.from(xs, Math.log)
      const m = logs.reduce((s, x) => s + x, 0) / logs.length
      return Math.sqrt(logs.reduce((s, x) => s + (x - m) ** 2, 0) / logs.length)
    }
    expect(sd(fat.finalSorted)).toBeCloseTo(0.16, 2)
    expect(fat.finalSorted[20]).toBeLessThan(thin.finalSorted[20])
  })

  it('diversifies according to the correlation', () => {
    const two = [{ ...equity, weight: 50 }, { ...equity, weight: 50 }]
    const spread = (rho: number) => {
      const r = run({ assets: two, correlation: [[1, rho], [rho, 1]], years: 1, rebalanceEvery: 1 })
      return Math.log(last(r.nominal).p95 / last(r.nominal).p5) / (2 * 1.6449)
    }
    expect(spread(1)).toBeCloseTo(0.16, 2)
    expect(spread(0)).toBeCloseTo(0.16 / Math.SQRT2, 2)
    // Not zero: cosh(x) − 1 ≈ x²/2 remains each month, with SD σ²/12·√2/2.
    expect(spread(-1)).toBeCloseTo(((0.16 ** 2 / 12) * Math.SQRT2 * Math.sqrt(12)) / 2, 3)
  })

  it('lets weights drift without rebalancing and restores them with it', () => {
    const assets = [
      { ...riskless, weight: 1, annualReturn: 0.1 },
      { ...riskless, weight: 1, annualReturn: 0 },
    ]
    const correlation = [[1, 0], [0, 1]]
    const never = run({ assets, correlation, rebalanceEvery: 0, paths: 2 })
    const yearly = run({ assets, correlation, rebalanceEvery: 12, paths: 2 })
    expect(last(never.nominal).p50 / (5000 * 1.1 ** 20 + 5000)).toBeCloseTo(1, 5)
    expect(last(yearly.nominal).p50 / (10_000 * 1.05 ** 20)).toBeCloseTo(1, 5)
  })
})

describe('run properties', () => {
  it('does not depend on how paths are split across workers', () => {
    const input = { ...base, contribution: 200, fatTails: true, inflationMean: 0.02, inflationVol: 0.01, paths: 5000 }
    const one = runSingle(input, 1)
    const seven = runSingle(input, 7)
    expect(seven.nominal).toEqual(one.nominal)
    expect(seven.real).toEqual(one.real)
    expect(seven.probBeatInflation).toEqual(one.probBeatInflation)
  })

  it('keeps earlier years identical when the horizon is extended', () => {
    const short = run({ years: 10, paths: 2000 })
    const long = run({ years: 30, paths: 2000 })
    expect(long.nominal[10]).toEqual(short.nominal[10])
  })

  it('works with contributions only', () => {
    const r = run({ initial: 0, contribution: 100, paths: 2000 })
    expect(last(r.nominal).p50).toBeGreaterThan(24_000)
    expect(Number.isFinite(r.irr.p50)).toBe(true)
    expect(Number.isFinite(r.maxDrawdown.p50)).toBe(true)
  })
})

describe('helpers', () => {
  it('solves the money-weighted return', () => {
    expect(annualIrr(Float64Array.from([100, ...zeros(12)]), 12, 110)).toBeCloseTo(0.1, 8)
    expect(annualIrr(Float64Array.from([100, ...zeros(12)]), 12, 20)).toBeCloseTo(-0.8, 8)
    expect(annualIrr(Float64Array.from([0, ...zeros(11), 50]), 12, 50)).toBeNaN()
  })

  it('repairs contradictory correlations and leaves valid ones alone', () => {
    const bad = [[1, 0.9, -0.9], [0.9, 1, 0.9], [-0.9, 0.9, 1]]
    expect(cholesky(bad)).toBeNull()
    expect(consistentCholesky(bad).maxChange).toBeGreaterThan(0)
    expect(consistentCholesky([[1, 0.5], [0.5, 1]]).maxChange).toBe(0)
  })

  it('finds the nearest correlation matrix (example from Higham 2002)', () => {
    const near = nearestCorrelation([[1, 1, 0], [1, 1, 1], [0, 1, 1]])
    expect(near[0][1]).toBeCloseTo(0.7607, 3)
    expect(near[1][2]).toBeCloseTo(0.7607, 3)
    expect(near[0][2]).toBeCloseTo(0.1573, 3)
  })
})
