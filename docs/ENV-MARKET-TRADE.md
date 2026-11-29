# Env configuration — market, trade, admin

These variables are read by `lib/config/env.ts` / `lib/market-env.ts`.  
Trade and market UIs must use app API routes; those routes use these keys.

## Market data providers

```bash
TWELVE_DATA_API_KEY=
TWELVE_DATA_BASE_URL=https://api.twelvedata.com
FINNHUB_API_KEY=
ALPHA_VANTAGE_API_KEY=
FMP_API_KEY=
COINGECKO_API_KEY=
COINMARKETCAP_API_KEY=
MASSIVE_API_KEY=
MARKET_DATA_DISPLAY_LICENSES_CONFIRMED=false
MARKET_TICK_MS=1000
```

CoinGecko is configured for the Pro plan: requests use
`https://api.coingecko.com/api/v3` with the server-only `x-cg-demo-api-key` header for a compatible Demo API credential.
Coin IDs are resolved through CoinGecko search before price or history requests.

## Execution

```bash
# Aurevia-owned internal wallet, ledger, and virtual-fund trading
INTERNAL_TRADING_ENABLED=true
INTERNAL_WALLET_ENABLED=true
VIRTUAL_FUNDS_ENABLED=true

# Retained for compatibility; external execution is hard-disabled regardless of this value.
REAL_EXECUTION_ENABLED=false
```

Internal orders use Aurevia's simulated ledger. Market-data quotes are references, not executable
exchange prices. No broker or exchange adapter is registered; broker credentials do not enable
execution. `LIVE_BROKER_EXECUTION_ENABLED` and `LIVE_EXCHANGE_EXECUTION_ENABLED` are not used by this
architecture.

The internal trading, wallet, and virtual-fund switches default to enabled when unset and can each be
set to `false` to disable the related internal workflow. `REAL_EXECUTION_ENABLED` is always reported as
disabled and cannot enable an external execution path.

## Admin access

```bash
# Values already consumed by getServerConfiguration().auth
# Admin login form: "Configured admin username or email"
NEXTAUTH_SECRET=
NEXTAUTH_URL=
# Admin username / email / password as already defined in your env.ts auth block
```

## Support / complaints (existing)

```bash
# support.supportEmail, support.complaintsEmail, support.supportPhone
```

Do not put provider API keys in client bundles. Only `NEXT_PUBLIC_*` values are public.

The production server reads these values from `process.env`, including Render's service environment. At startup it logs only whether each provider is configured and whether the production licensing flag is set; it never logs API-key values.
