import { CURRENCIES } from '../model/lookup.ts'
import type { Plan } from '../model/plan.ts'
import { NumberField, Select } from './fields.tsx'

type Update = (patch: Partial<Plan>) => void
const PER = { 1: 'per month', 3: 'per quarter', 12: 'per year' }

export function SavingsInputs({ plan, update, setCurrency }: { plan: Plan; update: Update; setCurrency: (c: Plan['currency']) => void }) {
  return (
    <section>
      <h2>Savings plan</h2>
      <div className="grid2">
        <NumberField label="Starting capital" value={plan.initial} min={0} max={1e9} unit={plan.currency} onChange={(initial) => update({ initial })} />
        <Select label="Currency" value={plan.currency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} onChange={setCurrency} />
        <NumberField
          label="Contribution" value={plan.contribution} min={0} max={1e7} unit={plan.currency}
          slider={{ min: 0, max: plan.contributionEvery === 12 ? 24_000 : plan.contributionEvery === 3 ? 6000 : 3000, step: 50 }}
          onChange={(contribution) => update({ contribution })}
        />
        <Select
          label="How often" value={plan.contributionEvery}
          options={([1, 3, 12] as const).map((v) => ({ value: v, label: PER[v] }))}
          onChange={(contributionEvery) => update({ contributionEvery })}
        />
        <Select
          label="Contributions over time" value={plan.contributionGrowth}
          options={[
            { value: 'fixed', label: 'Stay the same' },
            { value: 'percent', label: 'Rise by a fixed %' },
            { value: 'inflation', label: 'Rise with inflation' },
          ]}
          onChange={(contributionGrowth) => update({ contributionGrowth })}
        />
        {plan.contributionGrowth === 'percent' ? (
          <NumberField
            label="Yearly rise" value={plan.contributionGrowthRate} scale={100} unit="%" min={-0.2} max={0.3}
            onChange={(contributionGrowthRate) => update({ contributionGrowthRate })}
          />
        ) : <span />}
      </div>
      <NumberField
        label="Years" value={plan.years} min={1} max={60} slider={{ min: 1, max: 60, step: 1 }}
        onChange={(years) => update({ years: Math.round(years) })}
      />
    </section>
  )
}

export function AssumptionInputs({ plan, update }: { plan: Plan; update: Update }) {
  return (
    <section>
      <h2>Inflation and simulation</h2>
      <div className="grid2">
        <NumberField
          label="Inflation per year" value={plan.inflationMean} scale={100} unit="%" min={-0.02} max={0.2}
          slider={{ min: 0, max: 0.08, step: 0.001 }} onChange={(inflationMean) => update({ inflationMean })}
        />
        <NumberField
          label="Inflation variability" value={plan.inflationVol} scale={100} unit="%" min={0} max={0.1}
          slider={{ min: 0, max: 0.05, step: 0.001 }} onChange={(inflationVol) => update({ inflationVol })}
        />
        <Select
          label="Rebalancing" value={plan.rebalanceEvery}
          options={[{ value: 12, label: 'Yearly' }, { value: 1, label: 'Monthly' }, { value: 0, label: 'Never' }]}
          onChange={(rebalanceEvery) => update({ rebalanceEvery })}
        />
        <Select
          label="Extreme months" value={plan.fatTails ? 'fat' : 'normal'}
          options={[{ value: 'fat', label: 'Realistic (fat tails)' }, { value: 'normal', label: 'Normal distribution' }]}
          onChange={(v) => update({ fatTails: v === 'fat' })}
        />
        <Select
          label="Simulated paths" value={plan.paths}
          options={[10_000, 25_000, 50_000, 100_000].map((v) => ({ value: v, label: v.toLocaleString('de-CH') }))}
          onChange={(paths) => update({ paths })}
        />
        <div className="field end">
          <button type="button" onClick={() => update({ seed: plan.seed + 1 })}>Draw new paths</button>
        </div>
      </div>
      <p className="hint">Variability is the standard deviation of the yearly inflation rate.</p>
    </section>
  )
}
