/**
 * xoshiro128** generator plus a 128-layer ziggurat for standard normals.
 *
 * Every path gets its own stream derived from (seed, path), so results do not
 * depend on how paths are split across workers, and moving a slider re-uses the
 * same random draws. That keeps the charts from jittering between runs.
 */
const LAYERS = 128
const R = 3.442619855899
const V = 9.91256303526217e-3

const X = new Float64Array(LAYERS + 1)
const RATIO = new Float64Array(LAYERS)
{
  let f = Math.exp(-0.5 * R * R)
  X[0] = V / f
  X[1] = R
  for (let i = 2; i < LAYERS; i++) {
    X[i] = Math.sqrt(-2 * Math.log(V / X[i - 1] + f))
    f = Math.exp(-0.5 * X[i] * X[i])
  }
  X[LAYERS] = 0
  for (let i = 0; i < LAYERS; i++) RATIO[i] = X[i + 1] / X[i]
}

function mix32(x: number): number {
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b)
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35)
  return x ^ (x >>> 16)
}

export function seedState(state: Int32Array, seed: number, path: number, stream: number): void {
  let x = mix32(mix32(seed | 0) + Math.imul(path + 1, 0x9e3779b1)) ^ mix32(Math.imul(stream + 1, 0x7f4a7c15))
  for (let i = 0; i < 4; i++) {
    x = (x + 0x9e3779b9) | 0
    state[i] = mix32(x)
  }
  if ((state[0] | state[1] | state[2] | state[3]) === 0) state[0] = 1
}

/** One raw 32-bit draw (signed). */
export function nextInt32(state: Int32Array): number {
  const s1 = state[1]
  const m = Math.imul(s1, 5)
  const result = Math.imul((m << 7) | (m >>> 25), 9)
  const t = s1 << 9
  state[2] ^= state[0]
  state[3] ^= s1
  state[1] ^= state[2]
  state[0] ^= state[3]
  state[2] ^= t
  const s3 = state[3]
  state[3] = (s3 << 11) | (s3 >>> 21)
  return result
}

const uniform = (state: Int32Array) => ((nextInt32(state) >>> 0) + 0.5) / 4294967296

function slowNormal(state: Int32Array, layer: number, u: number): number {
  for (;;) {
    if (Math.abs(u) < RATIO[layer]) return u * X[layer]
    if (layer === 0) {
      let x: number
      let y: number
      do {
        x = Math.log(uniform(state)) / R
        y = Math.log(uniform(state))
      } while (-2 * y < x * x)
      return u < 0 ? x - R : R - x
    }
    const x = u * X[layer]
    const f0 = Math.exp(-0.5 * (X[layer] * X[layer] - x * x))
    const f1 = Math.exp(-0.5 * (X[layer + 1] * X[layer + 1] - x * x))
    if (f1 + uniform(state) * (f0 - f1) < 1) return x
    const bits = nextInt32(state)
    layer = bits & 127
    u = (bits >> 7) / 16777216
  }
}

export function fillNormals(state: Int32Array, out: Float64Array, count: number): void {
  for (let i = 0; i < count; i++) {
    const bits = nextInt32(state)
    // Layer and position come from disjoint bits of the same draw.
    const layer = bits & 127
    const u = (bits >> 7) / 16777216
    out[i] = Math.abs(u) < RATIO[layer] ? u * X[layer] : slowNormal(state, layer, u)
  }
}
