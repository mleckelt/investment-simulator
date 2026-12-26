import { runSingle } from '../src/engine/single.ts'

const input = {
  initial: 10_000, contribution: 500, contributionEvery: 1, contributionGrowth: 'fixed' as const, contributionGrowthRate: 0,
  years: 30, inflationMean: 0.01, inflationVol: 0.01,
  assets: [
    { weight: 80, annualReturn: 0.06, volatility: 0.15, ter: 0.002 },
    { weight: 20, annualReturn: 0.018, volatility: 0.05, ter: 0.001 },
  ],
  correlation: [[1, 0.15], [0.15, 1]],
  fatTails: true, rebalanceEvery: 12, seed: 1,
}
for (const paths of [10_000, 10_000, 100_000])
  console.log(`${paths} paths, 30 years, 2 assets, one thread: ${runSingle({ ...input, paths }).elapsedMs.toFixed(0)} ms`)
