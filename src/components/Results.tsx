import { useState } from 'react'
import type { SimResult } from '../engine/types.ts'
import { chance, exact, money, percent } from '../format.ts'
import type { Currency } from '../model/lookup.ts'
import { ChanceChart, FanChart, OutcomeChart } from './charts.tsx'
import { Segmented } from './fields.tsx'

export function Results({ result, currency }: { result: SimResult; currency: Currency }) {
  const [view, setView] = useState<'nominal' | 'real'>('nominal')
  const [showPaths, setShowPaths] = useState(false)
  const real = view === 'real'
  const { years, paths } = result.input
  const rows = real ? result.real : result.nominal
  const end = rows[years]
  const paid = (real ? result.paidReal : result.paid)[years]
  const irr = real ? result.irrReal : result.irr
  const costs = (real ? result.medianWithoutCostsReal : result.medianWithoutCosts) - end.p50
  const positive = result.probPositive[years]
  const beat = result.probBeatInflation[years]
  // Worst case for a share is 50%, so this bounds the sampling error of both.
  const margin = (1.96 * Math.sqrt(0.25 / paths) * 100).toFixed(1)
  const period = years === 1 ? 'one year' : `${years} years`

  return (
    <>
      <div className="toolbar">
        <Segmented
          label="Show amounts" value={view} onChange={setView}
          options={[{ value: 'nominal', label: 'Future money' }, { value: 'real', label: 'Today’s money' }]}
        />
        <label className="check">
          <input type="checkbox" checked={showPaths} onChange={(e) => setShowPaths(e.target.checked)} />
          Show single paths
        </label>
        <span className="hint">{exact(paths)} paths in {Math.round(result.elapsedMs)} ms</span>
      </div>

      <dl className="figures">
        <div className="hero">
          <dt>Median value after {period}</dt>
          <dd>{money(end.p50, currency)}</dd>
          <p>You pay in {money(paid, currency)}</p>
        </div>
        <div>
          <dt>Chance of a gain</dt>
          <dd>{chance(positive)}</dd>
          <p>More than you paid in</p>
        </div>
        <div>
          <dt>Chance of beating inflation</dt>
          <dd>{chance(beat)}</dd>
          <p>More buying power than you paid in</p>
        </div>
        <div>
          <dt>Median return per year</dt>
          <dd>{percent(irr.p50)}</dd>
          <p>{real ? 'After costs and inflation' : 'After costs, before inflation'}</p>
        </div>
      </dl>

      <FanChart result={result} real={real} showPaths={showPaths} />

      <div className="pair-charts">
        <ChanceChart result={result} />
        <OutcomeChart result={result} real={real} />
      </div>

      <section>
        <h2>More about the range</h2>
        <table className="facts">
          <tbody>
            <tr><th scope="row">Average value</th><td>{money(end.mean, currency)}</td><td>Above the median because a few paths do very well</td></tr>
            <tr><th scope="row">Middle 90% of values</th><td>{money(end.p5)} to {money(end.p95)}</td><td>One path in 20 ends below, one in 20 above</td></tr>
            <tr><th scope="row">Middle 90% of returns</th><td>{percent(irr.p5)} to {percent(irr.p95)}</td><td>Per year, weighted by when money was paid in</td></tr>
            <tr><th scope="row">Largest drop on the way</th><td>{percent(result.maxDrawdown.p50, 0)}</td><td>Median fall from a peak, monthly values. In one path in 20 it exceeds {percent(result.maxDrawdown.p95, 0)}</td></tr>
            <tr><th scope="row">Cost of the TER</th><td>{money(costs, currency)}</td><td>How much higher the median would be without it</td></tr>
          </tbody>
        </table>
        <p className="hint">With {exact(paths)} paths, the chances shown are accurate to within ±{margin} percentage points. That covers sampling error only, not whether your assumptions hold.</p>
      </section>

      <details>
        <summary>Values by year</summary>
        <div className="scroll">
          <table className="years">
            <thead>
              <tr>
                <th scope="col">Year</th><th scope="col">Paid in</th><th scope="col">5th pct.</th><th scope="col">25th</th><th scope="col">Median</th>
                <th scope="col">75th</th><th scope="col">95th</th><th scope="col">Gain</th><th scope="col">Beats inflation</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, y) => (
                <tr key={y}>
                  <th scope="row">{y}</th>
                  {[(real ? result.paidReal : result.paid)[y], r.p5, r.p25, r.p50, r.p75, r.p95].map((v, i) => <td key={i}>{money(v)}</td>)}
                  <td>{y ? percent(result.probPositive[y]) : '–'}</td>
                  <td>{y ? percent(result.probBeatInflation[y]) : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <details>
        <summary>How the simulation works</summary>
        <ul className="notes">
          <li>Each path is simulated month by month. Contributions arrive at the end of the month and are split by your target weights.</li>
          <li>“Return p.a.” is the compound return before costs. The TER is deducted monthly on top.</li>
          <li>Volatility is the yearly standard deviation of log returns. With realistic extremes, months follow a Student t distribution with 6 degrees of freedom, scaled to the same volatility. Bad months hit all products at once.</li>
          <li>Inflation varies around your average, and a shock halves within a year. It is independent of investment returns.</li>
          <li>For real products, volatility and correlations come from monthly prices with dividends reinvested, converted to your currency. The expected return is a long-run assumption for the asset class, not the product’s past return.</li>
          <li>Taxes, trading fees and spreads are not included.</li>
        </ul>
      </details>
    </>
  )
}
