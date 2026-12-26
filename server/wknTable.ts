/**
 * WKNs of common non-German funds. OpenFIGI resolves any WKN to a ticker but not to an
 * ISIN, which the TER lookup needs. Each pair was checked on 2026-12-27: both ids map to
 * the same share class in OpenFIGI. German WKNs need no entry, their ISIN is derived.
 */
export const WKN_TO_ISIN: Record<string, string> = {
  A0RPWH: 'IE00B4L5Y983', // iShares Core MSCI World
  A2PKXG: 'IE00BK5BQT80', // Vanguard FTSE All-World, accumulating
  A1JX52: 'IE00B3RBWM25', // Vanguard FTSE All-World, distributing
  A12CX1: 'IE00BKX55T58', // Vanguard FTSE Developed World
  A1T8FV: 'IE00B8GKDB10', // Vanguard FTSE All-World High Dividend Yield
  A1JX53: 'IE00B3XXRP09', // Vanguard S&P 500
  A0YEDG: 'IE00B5BMR087', // iShares Core S&P 500
  A0RPWJ: 'IE00B4L5YC18', // iShares MSCI EM
  A111X9: 'IE00BKM4GZ66', // iShares Core MSCI EM IMI
  A1XB5U: 'IE00BJ0KDQ92', // Xtrackers MSCI World
  A2DWBY: 'IE00BF4RFH31', // iShares MSCI World Small Cap
  DBX0AN: 'LU0290358497', // Xtrackers EUR Overnight Rate Swap
}
