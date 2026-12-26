/**
 * Starting values for fictional products, and the return assumption for real ones.
 *
 * `realReturn` is a rounded long-run assumption for the compound return above
 * inflation, before costs. These are judgement calls, not forecasts; every value
 * can be edited in the app.
 */
export interface AssetClass {
  id: ClassId
  label: string
  exampleName: string
  realReturn: number
  volatility: number
  ter: number
}

export type ClassId =
  | 'equityWorld' | 'equityEm' | 'stock' | 'bondsGov' | 'bondsCorp'
  | 'realEstate' | 'gold' | 'commodities' | 'cash' | 'crypto'

const define = (id: ClassId, label: string, exampleName: string, realReturn: number, volatility: number, ter: number) => ({
  id, label, exampleName, realReturn, volatility, ter,
})

export const ASSET_CLASSES: AssetClass[] = [
  define('equityWorld', 'Equities, developed markets', 'World equity ETF', 0.05, 0.15, 0.002),
  define('equityEm', 'Equities, emerging markets', 'Emerging markets ETF', 0.05, 0.2, 0.0018),
  define('stock', 'Single stock', 'Single stock', 0.05, 0.3, 0),
  define('bondsGov', 'Bonds, government and aggregate', 'Global bond ETF, hedged', 0.0075, 0.05, 0.001),
  define('bondsCorp', 'Bonds, corporate', 'Corporate bond ETF', 0.015, 0.07, 0.0015),
  define('realEstate', 'Real estate', 'Real estate ETF', 0.04, 0.18, 0.0025),
  define('gold', 'Gold', 'Gold ETC', 0.01, 0.16, 0.0012),
  define('commodities', 'Commodities', 'Commodity ETF', 0.01, 0.18, 0.002),
  define('cash', 'Money market', 'Money market fund', 0, 0.005, 0.001),
  define('crypto', 'Crypto', 'Bitcoin ETP', 0.05, 0.7, 0.005),
]

export const assetClass = (id: ClassId) => ASSET_CLASSES.find((c) => c.id === id)!

// Rounded assumptions, same order as ASSET_CLASSES; the diagonal is two different
// products of the same class.
const CORRELATION: number[][] = [
  [0.95],
  [0.75, 0.95],
  [0.6, 0.45, 0.35],
  [0.1, 0.1, 0.05, 0.9],
  [0.4, 0.4, 0.25, 0.7, 0.9],
  [0.75, 0.6, 0.45, 0.25, 0.45, 0.9],
  [0.1, 0.2, 0.05, 0.25, 0.2, 0.15, 0.98],
  [0.35, 0.4, 0.2, -0.1, 0.15, 0.25, 0.35, 0.9],
  [0, 0, 0, 0.1, 0.1, 0, 0, 0, 0.9],
  [0.35, 0.35, 0.25, 0.05, 0.15, 0.25, 0.1, 0.15, 0, 0.95],
]

export function classCorrelation(a: ClassId, b: ClassId): number {
  const i = ASSET_CLASSES.findIndex((c) => c.id === a)
  const j = ASSET_CLASSES.findIndex((c) => c.id === b)
  return CORRELATION[Math.max(i, j)][Math.min(i, j)]
}

/** Best guess of the class from a fund's stated focus or, failing that, its name. */
export function guessClass(text: string, instrumentType: string): ClassId {
  if (instrumentType === 'EQUITY') return 'stock'
  if (instrumentType === 'CRYPTOCURRENCY') return 'crypto'
  const t = text.toLowerCase()
  const has = (re: RegExp) => re.test(t)
  if (has(/money market|overnight|geldmarkt|€str|saron/)) return 'cash'
  if (has(/bitcoin|ethereum|crypto/)) return 'crypto'
  if (has(/\bgold\b/) && !has(/miner|equity/)) return 'gold'
  if (has(/real estate|reit|property|immobilien/)) return 'realEstate'
  if (has(/bond|treasur|\bgovt\b|gilt|bund|anleihe|aggregate|fixed income/))
    return has(/corporate|corp\b|high yield/) ? 'bondsCorp' : 'bondsGov'
  if (has(/commodit|precious metal|silver|platinum/)) return 'commodities'
  if (has(/emerging|\bem\b|china|india|brazil/)) return 'equityEm'
  return 'equityWorld'
}
