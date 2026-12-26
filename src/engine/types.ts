export type ContributionGrowth = 'fixed' | 'percent' | 'inflation'

export interface AssetInput {
  /** Relative share; the engine normalises weights to sum to 1. */
  weight: number
  /** Expected compound (geometric) return per year before TER, e.g. 0.06. */
  annualReturn: number
  /** Annualised standard deviation of log returns, e.g. 0.15. */
  volatility: number
  /** Total expense ratio per year, e.g. 0.002. */
  ter: number
}

export interface SimInput {
  initial: number
  contribution: number
  /** Months between contributions: 1, 3 or 12. */
  contributionEvery: number
  contributionGrowth: ContributionGrowth
  /** Yearly growth of contributions, used when contributionGrowth is 'percent'. */
  contributionGrowthRate: number
  years: number
  inflationMean: number
  /** Standard deviation of the 12-month inflation rate. */
  inflationVol: number
  assets: AssetInput[]
  correlation: number[][]
  fatTails: boolean
  /** Months between rebalancing; 0 = never. */
  rebalanceEvery: number
  paths: number
  seed: number
}

export const QUANTILES = [0.05, 0.25, 0.5, 0.75, 0.95] as const

export interface Summary {
  p5: number
  p25: number
  p50: number
  p75: number
  p95: number
  mean: number
}

export interface SimResult {
  input: SimInput
  /** Index 0 is the start, index y the end of year y. */
  nominal: Summary[]
  real: Summary[]
  /** Average amount paid in up to each year, nominal and in today's money. */
  paid: number[]
  paidReal: number[]
  /** Share of paths worth more than was paid in, per year. */
  probPositive: number[]
  /** Share of paths worth more than the inflation-adjusted amount paid in. */
  probBeatInflation: number[]
  /** Money-weighted return per year. */
  irr: Summary
  irrReal: Summary
  maxDrawdown: Summary
  /** Median end value if all TERs were zero (same random draws). */
  medianWithoutCosts: number
  medianWithoutCostsReal: number
  /** All end values, ascending. */
  finalSorted: Float32Array
  finalRealSorted: Float32Array
  /** A few individual paths, yearly values. */
  sample: number[][]
  sampleReal: number[][]
  elapsedMs: number
}
