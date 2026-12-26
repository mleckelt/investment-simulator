import { lookupProduct } from '../server/lookup.ts'
import { annualCompoundReturn, annualVolatility } from '../src/model/series.ts'

// Manual check against the real sources: node tests/live.ts [identifier…]
const queries = process.argv.slice(2)
const pct = (x: number | null) => (x === null ? '–' : `${(x * 100).toFixed(2)}%`)
await Promise.all(
  (queries.length ? queries : ['IE00B4L5Y983', 'A2PKXG', '716460', 'IE00B3F81409', 'CH0237935652']).map(async (q) => {
    try {
      const p = await lookupProduct(q, 'CHF')
      const keys = Object.keys(p.returns)
      console.log(
        `${q}: ${p.name} | ${p.symbol} ${p.exchange} ${p.currency} | ${p.isin} ${p.classId} TER ${pct(p.ter)} | ` +
          `${keys[0]}–${keys.at(-1)} n=${keys.length} vol ${pct(annualVolatility(p.returns))} return ${pct(annualCompoundReturn(p.returns))} | ${p.warnings.join(' ')}`,
      )
    } catch (e) {
      console.log(`${q}: ${(e as Error).message}`)
    }
  }),
)
