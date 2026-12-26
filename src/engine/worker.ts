import { simulateChunk, summariseRow } from './simulate.ts'
import type { SimInput } from './types.ts'

export type Task =
  | { kind: 'simulate'; input: SimInput; buffer: SharedArrayBuffer; from: number; to: number }
  | { kind: 'summarise'; buffer: SharedArrayBuffer; paths: number; rows: number[] }

self.onmessage = ({ data }: MessageEvent<Task>) => {
  const matrix = new Float32Array(data.buffer)
  if (data.kind === 'simulate') {
    self.postMessage(simulateChunk(data.input, matrix, data.from, data.to))
  } else {
    const { rows, paths } = data
    self.postMessage(rows.map((r) => summariseRow(matrix.subarray(r * paths, (r + 1) * paths))))
  }
}
