/** Lower Cholesky factor, or null if the matrix is not positive semi-definite. */
export function cholesky(m: number[][]): number[][] | null {
  const n = m.length
  const l = m.map(() => Array.from({ length: n }, () => 0))
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let sum = m[i][j]
      for (let k = 0; k < j; k++) sum -= l[i][k] * l[j][k]
      if (i === j) {
        if (sum < -1e-9) return null
        l[i][i] = Math.sqrt(Math.max(sum, 0))
      } else if (l[j][j] > 1e-7) {
        l[i][j] = sum / l[j][j]
      } else if (Math.abs(sum) > 1e-6) {
        return null
      }
    }
  }
  return l
}

/** Eigen-decomposition of a symmetric matrix by cyclic Jacobi rotations. */
function eigenSymmetric(m: number[][]): { values: number[]; vectors: number[][] } {
  const n = m.length
  const a = m.map((r) => [...r])
  const v: number[][] = m.map((_, i) => m.map((__, j) => (i === j ? 1 : 0)))
  for (let sweep = 0; sweep < 50; sweep++) {
    let off = 0
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += a[p][q] ** 2
    if (off < 1e-22) break
    for (let p = 0; p < n; p++) {
      for (let q = p + 1; q < n; q++) {
        if (a[p][q] === 0) continue
        const theta = (a[q][q] - a[p][p]) / (2 * a[p][q])
        const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1))
        const c = 1 / Math.sqrt(t * t + 1)
        const s = t * c
        for (let k = 0; k < n; k++) [a[k][p], a[k][q]] = [c * a[k][p] - s * a[k][q], s * a[k][p] + c * a[k][q]]
        for (let k = 0; k < n; k++) [a[p][k], a[q][k]] = [c * a[p][k] - s * a[q][k], s * a[p][k] + c * a[q][k]]
        for (let k = 0; k < n; k++) [v[k][p], v[k][q]] = [c * v[k][p] - s * v[k][q], s * v[k][p] + c * v[k][q]]
      }
    }
  }
  return { values: a.map((r, i) => r[i]), vectors: v }
}

/** Nearest correlation matrix in the Frobenius norm (Higham 2002, alternating projections). */
export function nearestCorrelation(m: number[][]): number[][] {
  const n = m.length
  let y = m.map((r) => [...r])
  let correction = m.map((r) => r.map(() => 0))
  for (let it = 0; it < 500; it++) {
    const r = y.map((row, i) => row.map((x, j) => x - correction[i][j]))
    const { values, vectors } = eigenSymmetric(r)
    const x = r.map((row, i) =>
      row.map((_, j) => {
        let sum = 0
        for (let k = 0; k < n; k++) sum += vectors[i][k] * Math.max(values[k], 0) * vectors[j][k]
        return sum
      }),
    )
    correction = x.map((row, i) => row.map((v, j) => v - r[i][j]))
    let change = 0
    const next = x.map((row, i) => row.map((v, j) => (i === j ? 1 : v)))
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) change = Math.max(change, Math.abs(next[i][j] - y[i][j]))
    y = next
    if (change < 1e-8) break
  }
  return y
}

/**
 * Hand-edited or pairwise-estimated correlations can contradict each other. If so, use
 * the nearest consistent matrix. `maxChange` is the largest change to any one pair.
 */
export function consistentCholesky(m: number[][]): { factor: number[][]; maxChange: number } {
  const direct = cholesky(m)
  if (direct) return { factor: direct, maxChange: 0 }
  const near = nearestCorrelation(m)
  // The projection ends on the edge of validity; a hair of shrinkage absorbs rounding.
  for (let shrink = 1e-7; shrink < 1; shrink *= 10) {
    const fixed = near.map((row, i) => row.map((v, j) => (i === j ? 1 : v * (1 - shrink))))
    const factor = cholesky(fixed)
    if (factor)
      return { factor, maxChange: Math.max(...fixed.flatMap((row, i) => row.map((v, j) => Math.abs(v - m[i][j])))) }
  }
  throw new Error('No consistent correlation matrix found.')
}
