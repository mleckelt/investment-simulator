import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchProduct, Portfolio } from './components/Portfolio.tsx'
import { AssumptionInputs, SavingsInputs } from './components/PlanInputs.tsx'
import { Results } from './components/Results.tsx'
import type { Currency } from './model/lookup.ts'
import { defaultPlan, INFLATION, loadPlan, refreshHolding, savePlan, toSimInput, type Plan } from './model/plan.ts'
import { useSimulation } from './useSimulation.ts'

export function App() {
  const [plan, setPlan] = useState<Plan>(loadPlan)
  const [notice, setNotice] = useState<string | null>(null)
  const input = useMemo(() => toSimInput(plan), [plan])
  const { result, error } = useSimulation(input)
  const latestCurrency = useRef(plan.currency)

  useEffect(() => savePlan(plan), [plan])

  // Only the hosted app has logins; locally the name is null.
  const [userName, setUserName] = useState<string | null>(null)
  useEffect(() => {
    fetch('/api/me')
      .then((r) => r.json())
      .then((me: { name: string | null }) => setUserName(me.name))
      .catch(() => {})
  }, [])

  const update = (patch: Partial<Plan>) => setPlan((p) => ({ ...p, ...patch }))

  /** Real products need new volatilities and correlations, because currency risk changes. */
  const setCurrency = async (currency: Currency) => {
    latestCurrency.current = currency
    setNotice(null)
    setPlan((p) => ({
      ...p,
      currency,
      inflationMean: INFLATION[currency].mean,
      inflationVol: INFLATION[currency].vol,
      holdings: p.holdings.map((h) => refreshHolding(h, currency)),
    }))
    const failed: string[] = []
    await Promise.all(
      plan.holdings.map(async (h) => {
        if (!h.product) return
        try {
          const product = await fetchProduct(h.product.isin ?? h.product.query, currency)
          if (latestCurrency.current !== currency) return
          setPlan((p) => ({ ...p, holdings: p.holdings.map((x) => (x.id === h.id ? refreshHolding(x, currency, product) : x)) }))
        } catch {
          failed.push(h.name)
        }
      }),
    )
    if (failed.length > 0 && latestCurrency.current === currency)
      setNotice(`Could not reload ${failed.join(', ')} in ${currency}. The volatility shown is still in the previous currency.`)
  }

  return (
    <div className="page">
      <header>
        <h1>Investment simulator</h1>
        <div className="account">
          <button
            type="button" className="quiet"
            onClick={() => {
              if (confirm('Replace all inputs with the starting example?')) {
                const fresh = defaultPlan()
                latestCurrency.current = fresh.currency
                setNotice(null)
                setPlan(fresh)
              }
            }}
          >Reset inputs</button>
          {userName && (
            <form method="post" action="/logout">
              <button className="quiet">Log out {userName}</button>
            </form>
          )}
        </div>
      </header>
      <div className="columns">
        <div className="inputs">
          <SavingsInputs plan={plan} update={update} setCurrency={setCurrency} />
          <Portfolio plan={plan} setPlan={setPlan} notice={notice} />
          <AssumptionInputs plan={plan} update={update} />
        </div>
        <main>
          {error && <p className="error" role="alert">{error}</p>}
          {!input ? (
            <p className="empty">Enter a starting capital or contribution, and a product with a weight, to see results.</p>
          ) : (
            result && <Results result={result} currency={plan.currency} />
          )}
        </main>
      </div>
    </div>
  )
}
