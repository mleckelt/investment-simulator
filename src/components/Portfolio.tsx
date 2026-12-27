import { useId, useState, type FormEvent } from 'react'
import { consistentCholesky } from '../engine/correlation.ts'
import { percent } from '../format.ts'
import { ASSET_CLASSES, type ClassId } from '../model/assetClasses.ts'
import type { Currency, Product } from '../model/lookup.ts'
import { fictionalHolding, pairCorrelation, pairKey, productHolding, toSimInput, totalWeight, type Holding, type Plan } from '../model/plan.ts'
import { annualCompoundReturn, MIN_MONTHS_FOR_VOLATILITY } from '../model/series.ts'
import { NumberField } from './fields.tsx'

export async function fetchProduct(query: string, base: Currency): Promise<Product> {
  let res: Response
  try {
    res = await fetch(`/api/lookup?${new URLSearchParams({ q: query, base })}`)
  } catch {
    throw new Error('The server is not responding. Try again in a minute.')
  }
  if (res.status === 401) throw new Error('Your login has expired. Reload the page and enter the password again.')
  const body = (await res.json().catch(() => ({}))) as Product & { error?: string }
  if (!res.ok) throw new Error(body.error ?? 'The lookup failed.')
  return body
}

type SetPlan = (f: (p: Plan) => Plan) => void

export function Portfolio({ plan, setPlan, notice }: { plan: Plan; setPlan: SetPlan; notice: string | null }) {
  const total = totalWeight(plan)
  const change = (id: string, patch: Partial<Holding>, edited: Holding['edited'] = {}) =>
    setPlan((p) => ({
      ...p,
      holdings: p.holdings.map((h) => (h.id === id ? { ...h, ...patch, edited: { ...h.edited, ...edited } } : h)),
    }))
  const remove = (id: string) =>
    setPlan((p) => ({
      ...p,
      holdings: p.holdings.filter((h) => h.id !== id),
      correlations: Object.fromEntries(Object.entries(p.correlations).filter(([k]) => !k.split('|').includes(id))),
    }))

  return (
    <section>
      <h2>Portfolio</h2>
      {notice && <p className="error" role="alert">{notice}</p>}
      {plan.holdings.length === 0 && <p className="hint">Add a product below to start the simulation.</p>}
      {plan.holdings.map((h) => (
        <HoldingRow key={h.id} holding={h} change={change} remove={remove} />
      ))}
      {plan.holdings.length > 0 && Math.abs(total - 100) > 0.01 && (
        <p className="hint spaced">
          {total > 0
            ? `Weights add up to ${Number(total.toFixed(2))}%, so they are scaled to 100% for the simulation.`
            : 'All weights are zero. Give at least one product a weight.'}
        </p>
      )}
      <AddProduct plan={plan} setPlan={setPlan} />
      {plan.holdings.length > 1 && <Correlations plan={plan} setPlan={setPlan} />}
    </section>
  )
}

function HoldingRow({ holding: h, change, remove }: {
  holding: Holding
  change: (id: string, patch: Partial<Holding>, edited?: Holding['edited']) => void
  remove: (id: string) => void
}) {
  const p = h.product
  const months = p ? Object.keys(p.returns) : []
  return (
    <div className="holding">
      <div className="holding-head">
        <input className="name" aria-label="Product name" value={h.name} title={h.name} onChange={(e) => change(h.id, { name: e.target.value })} />
        <button type="button" className="quiet" aria-label={`Remove ${h.name}`} onClick={() => remove(h.id)}>Remove</button>
      </div>
      <div className="grid4">
        <NumberField label="Weight" value={h.weight} unit="%" min={0} max={1000} onChange={(weight) => change(h.id, { weight })} />
        <NumberField label="Return p.a." value={h.annualReturn} scale={100} unit="%" min={-0.5} max={1} onChange={(annualReturn) => change(h.id, { annualReturn }, { annualReturn: true })} />
        <NumberField label="Volatility" value={h.volatility} scale={100} unit="%" min={0} max={2} onChange={(volatility) => change(h.id, { volatility }, { volatility: true })} />
        <NumberField label="TER" value={h.ter} scale={100} unit="%" min={0} max={0.2} onChange={(ter) => change(h.id, { ter }, { ter: true })} />
      </div>
      {p && (
        <p className="hint">
          {[p.isin, p.symbol].filter(Boolean).join(', ')}.{' '}
          {months.length >= MIN_MONTHS_FOR_VOLATILITY
            ? `Volatility in ${p.base} from ${months[0].slice(0, 4)} to ${months[months.length - 1].slice(0, 4)}. Return over that period: ${percent(annualCompoundReturn(p.returns))} a year after costs.`
            : `Only ${months.length} months of history, so volatility is an asset-class assumption.`}
        </p>
      )}
      {p?.warnings.filter((w) => !(h.edited.ter && w.startsWith('No TER'))).map((w) => <p className="error" key={w}>{w}</p>)}
    </div>
  )
}

function AddProduct({ plan, setPlan }: { plan: Plan; setPlan: SetPlan }) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const add = (make: (weight: number, currency: Currency) => Holding) =>
    setPlan((p) => ({
      ...p,
      // Fill what is missing to 100%, or start at 10% if the portfolio is already full.
      holdings: [...p.holdings, make(totalWeight(p) < 100 ? 100 - totalWeight(p) : 10, p.currency)],
    }))

  const lookUp = async (e: FormEvent) => {
    e.preventDefault()
    if (!query.trim() || busy) return
    setBusy(true)
    setError(null)
    try {
      const product = await fetchProduct(query, plan.currency)
      add((weight) => productHolding(product, weight))
      setQuery('')
    } catch (err) {
      setError((err as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="add">
      <form onSubmit={lookUp} className="field">
        <label htmlFor={`${id}-q`}>Add a real product</label>
        <div className="row">
          <input id={`${id}-q`} placeholder="ISIN, WKN or ticker" value={query} spellCheck={false} autoComplete="off" onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" disabled={busy || !query.trim()}>{busy ? 'Looking up…' : 'Look up'}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      <div className="field">
        <label htmlFor={`${id}-f`}>Add a fictional product</label>
        <select
          id={`${id}-f`} value=""
          onChange={(e) => {
            const classId = e.target.value as ClassId
            if (classId) add((weight, currency) => fictionalHolding(classId, currency, weight))
          }}
        >
          <option value="">Choose a type…</option>
          {ASSET_CLASSES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </div>
    </div>
  )
}

const SOURCE = { edited: 'set by you', history: 'from history', assumption: 'assumption' }

function Correlations({ plan, setPlan }: { plan: Plan; setPlan: SetPlan }) {
  const pairs = plan.holdings.flatMap((a, i) => plan.holdings.slice(i + 1).map((b) => ({ a, b, key: pairKey(a, b) })))
  const input = toSimInput(plan)
  const maxChange = input ? consistentCholesky(input.correlation).maxChange : 0
  return (
    <details>
      <summary>Correlations</summary>
      {pairs.map(({ a, b, key }) => {
        const pair = pairCorrelation(plan, a, b)
        return (
          <div className="pair" key={key}>
            <span>{a.name} and {b.name}</span>
            <NumberField
              label={`Correlation of ${a.name} and ${b.name}`} hideLabel value={Number(pair.rho.toFixed(2))} min={-1} max={1}
              onChange={(rho) => setPlan((p) => ({ ...p, correlations: { ...p.correlations, [key]: rho } }))}
            />
            {pair.source === 'edited' ? (
              <button
                type="button" className="quiet"
                onClick={() => setPlan((p) => ({ ...p, correlations: Object.fromEntries(Object.entries(p.correlations).filter(([k]) => k !== key)) }))}
              >Reset</button>
            ) : (
              <span className="hint">{SOURCE[pair.source]}</span>
            )}
          </div>
        )
      })}
      {maxChange >= 0.005 && (
        <p className="hint spaced">
          These values contradict each other, so the simulation uses the nearest consistent set. No pair changes by more than {maxChange.toFixed(2)}.
        </p>
      )}
    </details>
  )
}
