import type { ContributionGrowth, SimInput } from '../engine/types.ts'
import { assetClass, classCorrelation, type ClassId } from './assetClasses.ts'
import type { Currency, Product } from './lookup.ts'
import { annualVolatility, correlation, MIN_MONTHS_FOR_VOLATILITY } from './series.ts'

export interface Holding {
  id: string
  name: string
  classId: ClassId
  /** Percent. */
  weight: number
  annualReturn: number
  volatility: number
  ter: number
  /** Edited values survive a change of base currency. */
  edited: { annualReturn?: boolean; volatility?: boolean; ter?: boolean }
  product?: Product
}

export interface Plan {
  currency: Currency
  initial: number
  contribution: number
  contributionEvery: 1 | 3 | 12
  contributionGrowth: ContributionGrowth
  contributionGrowthRate: number
  years: number
  inflationMean: number
  inflationVol: number
  holdings: Holding[]
  /** Hand-set correlations by pairKey. */
  correlations: Record<string, number>
  fatTails: boolean
  rebalanceEvery: 0 | 1 | 12
  paths: number
  seed: number
}

/** Starting assumptions per currency: average inflation and SD of the yearly rate. */
export const INFLATION: Record<Currency, { mean: number; vol: number }> = {
  CHF: { mean: 0.01, vol: 0.01 },
  EUR: { mean: 0.02, vol: 0.015 },
  USD: { mean: 0.025, vol: 0.015 },
}

const round = (x: number, digits: number) => Number(x.toFixed(digits))

/** Long-run real return of the class plus the currency's inflation assumption. */
export const defaultReturn = (id: ClassId, currency: Currency) =>
  round((1 + assetClass(id).realReturn) * (1 + INFLATION[currency].mean) - 1, 3)

export function fictionalHolding(classId: ClassId, currency: Currency, weight: number): Holding {
  const c = assetClass(classId)
  return {
    id: crypto.randomUUID(),
    name: c.exampleName,
    classId,
    weight,
    annualReturn: defaultReturn(classId, currency),
    volatility: c.volatility,
    ter: c.ter,
    edited: {},
  }
}

const productVolatility = (p: Product) =>
  Object.keys(p.returns).length >= MIN_MONTHS_FOR_VOLATILITY
    ? round(annualVolatility(p.returns), 3)
    : assetClass(p.classId).volatility

export function productHolding(p: Product, weight: number): Holding {
  return {
    id: crypto.randomUUID(),
    name: p.name,
    classId: p.classId,
    weight,
    annualReturn: defaultReturn(p.classId, p.base),
    volatility: productVolatility(p),
    ter: p.ter ?? 0,
    edited: {},
    product: p,
  }
}

/** Applies a fresh lookup (for example in a new currency) without losing manual edits. */
export function refreshHolding(h: Holding, currency: Currency, product = h.product): Holding {
  return {
    ...h,
    product,
    annualReturn: h.edited.annualReturn ? h.annualReturn : defaultReturn(h.classId, currency),
    volatility: product && !h.edited.volatility ? productVolatility(product) : h.volatility,
  }
}

export function defaultPlan(): Plan {
  return {
    currency: 'CHF',
    initial: 10_000,
    contribution: 500,
    contributionEvery: 1,
    contributionGrowth: 'fixed',
    contributionGrowthRate: 0.02,
    years: 20,
    inflationMean: INFLATION.CHF.mean,
    inflationVol: INFLATION.CHF.vol,
    holdings: [fictionalHolding('equityWorld', 'CHF', 80), fictionalHolding('bondsGov', 'CHF', 20)],
    correlations: {},
    fatTails: true,
    rebalanceEvery: 12,
    paths: 10_000,
    seed: 1,
  }
}

export const pairKey = (a: Holding, b: Holding) => [a.id, b.id].sort().join('|')

export interface Pair {
  rho: number
  source: 'edited' | 'history' | 'assumption'
  months?: number
}

export function pairCorrelation(plan: Plan, a: Holding, b: Holding): Pair {
  const edited = plan.correlations[pairKey(a, b)]
  if (edited !== undefined) return { rho: edited, source: 'edited' }
  if (a.product && b.product && a.product.base === b.product.base) {
    const c = correlation(a.product.returns, b.product.returns)
    if (c) return { rho: c.rho, source: 'history', months: c.months }
  }
  return { rho: classCorrelation(a.classId, b.classId), source: 'assumption' }
}

export const totalWeight = (plan: Plan) => plan.holdings.reduce((s, h) => s + h.weight, 0)

/** Null if there is nothing to simulate. */
export function toSimInput(plan: Plan): SimInput | null {
  const { holdings } = plan
  if (totalWeight(plan) <= 0 || (plan.initial <= 0 && plan.contribution <= 0)) return null
  return {
    initial: plan.initial,
    contribution: plan.contribution,
    contributionEvery: plan.contributionEvery,
    contributionGrowth: plan.contributionGrowth,
    contributionGrowthRate: plan.contributionGrowthRate,
    years: plan.years,
    inflationMean: plan.inflationMean,
    inflationVol: plan.inflationVol,
    assets: holdings.map(({ weight, annualReturn, volatility, ter }) => ({ weight, annualReturn, volatility, ter })),
    correlation: holdings.map((a) => holdings.map((b) => (a === b ? 1 : pairCorrelation(plan, a, b).rho))),
    fatTails: plan.fatTails,
    rebalanceEvery: plan.rebalanceEvery,
    paths: plan.paths,
    seed: plan.seed,
  }
}

const KEY = 'investment-simulator.plan.v1'

export function loadPlan(): Plan {
  try {
    const saved = localStorage.getItem(KEY)
    return saved ? { ...defaultPlan(), ...(JSON.parse(saved) as Plan) } : defaultPlan()
  } catch {
    return defaultPlan()
  }
}

export const savePlan = (plan: Plan) => localStorage.setItem(KEY, JSON.stringify(plan))
