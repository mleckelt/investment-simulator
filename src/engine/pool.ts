import { assembleResult, samplePaths } from './result.ts'
import { layout } from './simulate.ts'
import type { SimInput, SimResult } from './types.ts'
import type { Task } from './worker.ts'

/**
 * Runs simulations across all cores. Workers write into one shared matrix, so no
 * path data is copied between threads.
 */
export class SimulationPool {
  private workers: Worker[] = []
  private buffer: SharedArrayBuffer | null = null

  constructor(size = Math.max(1, Math.min(12, (navigator.hardwareConcurrency || 4) - 1))) {
    for (let i = 0; i < size; i++)
      this.workers.push(new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' }))
  }

  private ask<T>(worker: Worker, task: Task): Promise<T> {
    return new Promise((resolve, reject) => {
      worker.onmessage = (e) => resolve(e.data as T)
      worker.onerror = (e) => reject(new Error(e.message || 'The simulation worker failed.'))
      worker.postMessage(task)
    })
  }

  /** Not re-entrant: wait for one run to finish before starting the next. */
  async run(input: SimInput): Promise<SimResult> {
    const start = performance.now()
    const { paths, years } = input
    const { rows } = layout(years)
    const bytes = rows * paths * Float32Array.BYTES_PER_ELEMENT
    if (!this.buffer || this.buffer.byteLength !== bytes) this.buffer = new SharedArrayBuffer(bytes)
    const buffer = this.buffer
    const matrix = new Float32Array(buffer)
    const count = this.workers.length

    const tallies = await Promise.all(
      this.workers.map((worker, i) =>
        this.ask<Float64Array>(worker, {
          kind: 'simulate',
          input,
          buffer,
          from: Math.floor((i * paths) / count),
          to: Math.floor(((i + 1) * paths) / count),
        }),
      ),
    )
    const samples = samplePaths(input, matrix)

    const summaries = Array.from({ length: rows }, (): number[] => [])
    await Promise.all(
      this.workers.map(async (worker, i) => {
        const mine: number[] = []
        for (let r = i; r < rows; r += count) mine.push(r)
        const done = await this.ask<number[][]>(worker, { kind: 'summarise', buffer, paths, rows: mine })
        mine.forEach((r, k) => (summaries[r] = done[k]))
      }),
    )
    return assembleResult(input, matrix, tallies, summaries, samples, performance.now() - start)
  }

  dispose() {
    for (const w of this.workers) w.terminate()
  }
}
