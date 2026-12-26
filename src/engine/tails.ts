/**
 * Fat tails as a normal variance mixture: a month's shocks are all multiplied by
 * one common scale. With scale² = ν/χ²(ν) that is a multivariate Student-t, so
 * extreme months hit every asset at once.
 *
 * The scale is drawn from a table of equally likely quantiles. That is fast, and it
 * bounds the scale, which keeps the mean of exp(return) finite (it is infinite for
 * an unbounded t). The table is normalised so that volatility is unchanged.
 */
export const TAIL_BITS = 12
const SIZE = 1 << TAIL_BITS

/** CDF of the χ² distribution with 6 degrees of freedom (closed form). */
const chi2cdf6 = (x: number) => 1 - Math.exp(-x / 2) * (1 + x / 2 + (x * x) / 8)

function buildScales(): Float64Array {
  const scales = new Float64Array(SIZE)
  let meanSquare = 0
  for (let i = 0; i < SIZE; i++) {
    const p = (i + 0.5) / SIZE
    let lo = 0
    let hi = 60
    for (let k = 0; k < 60; k++) {
      const mid = (lo + hi) / 2
      if (chi2cdf6(mid) < p) lo = mid
      else hi = mid
    }
    scales[i] = Math.sqrt(6 / ((lo + hi) / 2))
    meanSquare += scales[i] ** 2 / SIZE
  }
  return scales.map((s) => s / Math.sqrt(meanSquare))
}

export const TAIL_SCALES = buildScales()
