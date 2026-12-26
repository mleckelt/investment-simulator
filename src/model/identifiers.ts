export type QueryKind = 'isin' | 'wkn' | 'symbol'

/** Validates an ISIN including its check digit (Luhn over the letter-expanded digits). */
export function isValidIsin(isin: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return false
  const digits = [...isin].map((c) => parseInt(c, 36).toString()).join('')
  let sum = 0
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i])
    if (i % 2 === 1) d = d * 2 > 9 ? d * 2 - 9 : d * 2
    sum += d
  }
  return sum % 10 === 0
}

/** German securities embed the WKN: DE000 + WKN + check digit. */
export function germanIsinFromWkn(wkn: string): string {
  for (let d = 0; d < 10; d++) if (isValidIsin(`DE000${wkn}${d}`)) return `DE000${wkn}${d}`
  throw new Error(`Not a WKN: ${wkn}`)
}

export function classifyQuery(raw: string): { kind: QueryKind; value: string } {
  const value = raw.trim().toUpperCase().replace(/\s+/g, '')
  if (/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(value)) return { kind: 'isin', value }
  // WKNs never contain I or O. A six-letter word without digits is more likely a ticker.
  if (/^[A-HJ-NP-Z0-9]{6}$/.test(value) && /[0-9]/.test(value)) return { kind: 'wkn', value }
  return { kind: 'symbol', value }
}
