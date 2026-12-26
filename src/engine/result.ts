import { layout, TALLY_ROWS } from './simulate.ts'
import type { SimInput, SimResult, Summary } from './types.ts'

const SAMPLE_PATHS = 25

const toSummary = ([p5, p25, p50, p75, p95, mean]: number[]): Summary => ({ p5, p25, p50, p75, p95, mean })

/** Must run before the rows are sorted, while a column is still one path. */
export function samplePaths(input: SimInput, matrix: Float32Array) {
  const { paths, years } = input
  const rows = layout(years)
  const pick = (first: number) =>
    Array.from({ length: Math.min(SAMPLE_PATHS, paths) }, (_, p) =>
      Array.from({ length: years + 1 }, (_, y) => matrix[(first + y) * paths + p]),
    )
  return { sample: pick(rows.nominal), sampleReal: pick(rows.real) }
}

export function assembleResult(
  input: SimInput,
  matrix: Float32Array,
  tallies: Float64Array[],
  summaries: number[][],
  samples: { sample: number[][]; sampleReal: number[][] },
  elapsedMs: number,
): SimResult {
  const { paths, years } = input
  const rows = layout(years)
  const n = years + 1
  const tally = new Float64Array(TALLY_ROWS * n)
  for (const t of tallies) for (let i = 0; i < t.length; i++) tally[i] += t[i]
  const share = (row: number) => Array.from({ length: n }, (_, y) => tally[row * n + y] / paths)
  const row = (r: number) => toSummary(summaries[r])
  // Copies, because the shared matrix is reused by the next run.
  const copy = (r: number) => Float32Array.from(matrix.subarray(r * paths, (r + 1) * paths))

  return {
    input,
    nominal: Array.from({ length: n }, (_, y) => row(rows.nominal + y)),
    real: Array.from({ length: n }, (_, y) => row(rows.real + y)),
    probPositive: share(0),
    probBeatInflation: share(1),
    paid: share(2),
    paidReal: share(3),
    irr: row(rows.irr),
    irrReal: row(rows.irrReal),
    maxDrawdown: row(rows.drawdown),
    medianWithoutCosts: row(rows.noCosts).p50,
    medianWithoutCostsReal: row(rows.noCostsReal).p50,
    finalSorted: copy(rows.nominal + years),
    finalRealSorted: copy(rows.real + years),
    ...samples,
    elapsedMs,
  }
}
