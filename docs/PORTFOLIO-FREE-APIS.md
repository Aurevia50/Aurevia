# Portfolio free market APIs

Portfolio valuation uses configured providers first, then public fallback APIs so marks stay available inside the website:

| Source | Use | Endpoint (server-side) |
|--------|-----|------------------------|
| Binance | Crypto USDT pairs | `api.binance.com/api/v3/ticker/price` |
| CoinGecko Demo | Crypto USD | `api.coingecko.com/api/v3/simple/price` |
| Frankfurter | FX | `api.frankfurter.app/latest` |
| Yahoo Finance | Equities / indices / metals futures | `query1.finance.yahoo.com/v8/finance/chart` |
| Instrument book | Last platform price | Database `instrument.price` |

Fallback order per position: configured env providers → free APIs → instrument book price.

Internal route: `GET /api/market/free-quote?symbol=BTC` (authenticated).

CoinGecko requires `COINGECKO_API_KEY` from the Pro plan. Without it, that fallback is skipped; other public providers remain available.
