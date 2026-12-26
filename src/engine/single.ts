import { assembleResult, samplePaths } from './result.ts'
import { layout, simulateChunk, summariseRow } from './simulate.ts'
import type { SimInput, SimResult } from './types.ts'

/** Single-threaded run with the same output as the pool; used by tests and the benchmark. */
export function runSingle(input: SimInput, chunks = 1): SimResult {
  const start = performance.now()
  const { paths, years } = input
  const { rows } = layout(years)
  const matrix = new Float32Array(rows * paths)
  const tallies = Array.from({ length: chunks }, (_, i) =>
    simulateChunk(input, matrix, Math.floor((i * paths) / chunks), Math.floor(((i + 1) * paths) / chunks)),
  )
  const samples = samplePaths(input, matrix)
  const summaries = Array.from({ length: rows }, (_, r) => summariseRow(matrix.subarray(r * paths, (r + 1) * paths)))
  return assembleResult(input, matrix, tallies, summaries, samples, performance.now() - start)
}
