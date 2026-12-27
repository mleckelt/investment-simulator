# Investment simulator

A local dashboard that simulates how a savings plan could develop. It runs 10,000 to
100,000 paths and shows the range of end values, the chance of a gain, and the chance of
beating inflation. Products can be fictional or looked up by ISIN, WKN or ticker.

```sh
npm install
npm start        # builds and opens a server on http://localhost:5180
```

Needs Node 22.18 to 26. Use `PORT=5181 npm start` if the port is taken.

## Inputs

- Starting capital and contributions (monthly, quarterly or yearly). Contributions stay
  the same, rise by a fixed percentage, or rise with simulated inflation.
- A portfolio of weighted products, each with return, volatility and TER.
- Correlations, prefilled from price history or from asset-class assumptions.
- Average inflation and its variability, rebalancing, and the number of paths.
- Base currency: CHF, EUR or USD.

Inputs are saved in the browser.

## Model

| Topic | Choice |
|---|---|
| Time step | Monthly; contributions at month end, split by target weights |
| Return p.a. | Compound (geometric) return before costs, so it sets the median of a single product, not the mean |
| Volatility | Annualised SD of monthly log returns |
| Fat tails | Multivariate Student t (6 df) as a variance mixture, scaled to the same volatility; one shared scale per month |
| Inflation | AR(1) around the average, half-life one year, SD defined on the 12-month rate, independent of returns |
| Chance of a gain | End value above the sum of contributions |
| Chance of beating inflation | Deflated end value above the sum of contributions, each deflated from its own payment date |
| Return per year in results | Money-weighted (IRR), per path |
| Contradictory correlations | Replaced by the nearest correlation matrix (Higham 2002) |

Taxes, trading fees and spreads are not modelled.

Default returns, volatilities and correlations in `src/model/assetClasses.ts` are rounded
assumptions, not estimates or forecasts. Change them there or in the app.

## Real products

The expected return is always the asset-class assumption, never the product's own past.
Volatility and correlations come from its monthly history, converted to the base currency,
so currency risk is included.

| Source | Used for |
|---|---|
| Yahoo Finance (unofficial endpoints) | Search, monthly prices with dividends reinvested, exchange rates |
| OpenFIGI (official API) | ISIN or WKN to ticker |
| justETF profile pages | TER and investment focus |

Only the identifier you type is sent out, never your plan. Results are cached in `.cache/`
for a day. These sources can change without notice; if one fails, enter the values by hand.

- A WKN does not reveal the ISIN, which the TER lookup needs. German WKNs are converted;
  for others, `server/wknTable.ts` lists common funds. Otherwise search by ISIN.
- Exchange rate history starts in 2003, which limits histories in a foreign currency.

## Sharing it on Render

`render.yaml` describes the whole setup, and the free plan is enough because simulations
run in each visitor's browser.

1. In the [Render dashboard](https://dashboard.render.com), choose **New > Blueprint** and
   connect this GitHub repository.
2. Confirm with **Apply**. Render builds the app and generates a password.
3. Open the service, go to **Environment**, and copy `APP_PASSWORD`.
4. Send people the `onrender.com` address and, separately, the password. The user name can be
   anything.

To lock everyone out, change `APP_PASSWORD` there. Each push to `main` deploys again. After 15
minutes without visitors the free plan pauses the app, and the next visit takes about a minute.

How it is protected:

- Without `APP_PASSWORD` the server only listens on this computer, and on Render it refuses to
  start. Passwords need at least 16 characters.
- Every page and lookup needs the password. Only `/healthz` is open, and it just says "ok".
- Visitors' plans stay in their own browser. The server only sees product identifiers.
- Only files from the build are served. A strict content security policy blocks outside code.
- Lookups are limited to 30 a minute in total, to avoid being blocked by the data sources.

## Development

```sh
npm run dev      # hot reload on http://localhost:5179
npm test
npm run bench    # single-thread speed
npm run lint
node tests/live.ts IE00B4L5Y983 A2PKXG   # manual check against the live sources
```

- `src/engine/` is the simulation. It has no dependencies and no UI code. Workers write into
  one shared matrix, so nothing is copied between threads. This needs cross-origin
  isolation headers, which both servers set.
- Each path has its own random stream, so results do not depend on the number of cores and
  charts do not jitter when an input changes.
- `server/` handles product lookups and serves the built app.
