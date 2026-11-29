# Redacted credential exposure inventory

Assessment date: 2026-11-29

This inventory records variable names only. It contains no credential values.
Historical `.env` snapshots and the exposed commit are treated as public. A
non-empty historical value is not proof that a credential is currently valid.
No provider or Render access was available to create, configure, or verify
replacements.

| Variable | Provider/service | Referenced by app/runtime/config | Replacement required | Replacement verified |
|---|---|---:|---|---|
| `ADMIN_PASSWORD` | Aurevia administrator authentication | Yes | Yes, if still active | No — awaiting operator access |
| `AI_SECRETS_ENCRYPTION_KEY` | Aurevia encrypted AI credentials | Yes | Yes; only after key-version migration | No — not safe to rotate yet |
| `AKEDLY_API_KEY` | Akedly identity/email integration | Yes | Yes, if still active | No — awaiting provider access |
| `AKEDLY_WEBHOOK_SECRET` | Akedly webhook verification | Yes | Yes, if still active | No — awaiting provider access |
| `AKEDLY_WIDGET_SECRET` | Akedly widget integration | Yes | Yes, if still active | No — awaiting provider access |
| `ALPACA_API_KEY` | Alpaca brokerage | No runtime reference found | Yes, if active; otherwise revoke after owner review | No — provider access unavailable |
| `ALPACA_SECRET_KEY` | Alpaca brokerage | No runtime reference found | Yes, if active; otherwise revoke after owner review | No — provider access unavailable |
| `ALPHA_VANTAGE_API_KEY` | Alpha Vantage market data | Yes | Yes, if still active | No — awaiting provider access |
| `BINANCE_API_KEY` | Binance market data/account access | Yes | Yes, if still active; restrict to read-only | No — awaiting provider access |
| `BREVO_API_KEY` | Brevo email delivery | Yes | Yes, if still active | No — awaiting provider access |
| `COINGECKO_API_KEY` | CoinGecko market data | Yes | Yes, if still active | No — awaiting provider access |
| `CRON_SECRET` | Aurevia scheduled-job authentication | Yes | Yes | No — awaiting operator access |
| `DIDIT_API_KEY` | Didit identity verification | No runtime reference found | Yes, if active; otherwise revoke after owner review | No — provider access unavailable |
| `DIDIT_WEBHOOK_SECRET` | Didit webhook verification | No runtime reference found | Yes, if active; otherwise revoke after owner review | No — provider access unavailable |
| `FINNHUB_API_KEY` | Finnhub market data | Yes | Yes, if still active | No — awaiting provider access |
| `FMP_API_KEY` | Financial Modeling Prep market data | Yes | Yes, if still active | No — awaiting provider access |
| `GEMINI_API_KEY` | Google Gemini | Yes | Yes, if still active | No — awaiting provider access |
| `GNEWS_API_KEY` | GNews | Yes | Yes, if still active | No — awaiting provider access |
| `GROQ_API_KEY` | Groq | Yes | Yes, if still active | No — awaiting provider access |
| `KYC_ENCRYPTION_KEY` | Aurevia encrypted KYC identity data | Yes | Yes; only after key-version migration | No — not safe to rotate yet |
| `KYC_SUPABASE_SERVICE_ROLE_KEY` | Supabase KYC storage/service role | Yes | Yes, if still active | No — awaiting provider access |
| `MARKET_DATA_API_KEY` | Legacy/general market-data integration | No runtime reference found | Verify owner/use; rotate if active, otherwise revoke | No — external use unknown |
| `NEXTAUTH_SECRET` | Aurevia authentication sessions | Yes | Yes; plan for session invalidation | No — awaiting operator access |
| `OPENAI_API_KEY` | OpenAI | Yes | Yes, if still active | No — awaiting provider access |
| `OPENROUTER_API_KEY` | OpenRouter | Yes | Yes, if still active | No — awaiting provider access |
| `POSTGRES_PASSWORD` | PostgreSQL/database access | Yes, in deployment configuration | Yes, if still active | No — awaiting database operator |
| `PUSH_DELIVERY_CRON_SECRET` | Aurevia push-delivery worker | Yes | Yes | No — awaiting operator access |
| `PUSH_SUBSCRIPTION_ENCRYPTION_KEY` | Aurevia encrypted push subscriptions | Yes | Yes; only after key-version migration | No — not safe to rotate yet |
| `QVERIS_API_KEY` | Qveris integration | No runtime reference found | Verify owner/use; rotate if active, otherwise revoke | No — external use unknown |
| `RESEND_API_KEY` | Resend email delivery | No runtime reference found | Verify owner/use; rotate if active, otherwise revoke | No — external use unknown |
| `SMTP_PASSWORD` | SMTP email delivery | Yes | Yes, if still active | No — awaiting provider access |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase privileged service role | Yes | Yes, if still active | No — awaiting provider access |
| `TOTP_ENCRYPTION_KEY` | Aurevia authenticator secrets | Yes | Yes; only after key-version migration | No — not safe to rotate yet |
| `TWELVE_DATA_API_KEY` | Twelve Data market data | Yes | Yes, if still active | No — awaiting provider access |
| `TWILIO_AUTH_TOKEN` | Twilio messaging | No runtime reference found | Verify owner/use; rotate if active, otherwise revoke | No — external use unknown |
| `VAPID_PRIVATE_KEY` | Web Push signing | Yes | Yes; rotate with public key and plan resubscription | No — awaiting operator access |
| `VERIFICATION_CODE_SECRET` | Aurevia verification codes | Yes | Yes | No — awaiting operator access |
| `WITHDRAWAL_DESTINATION_ENCRYPTION_KEY` | Aurevia encrypted withdrawal destinations | Yes | Yes; only after key-version migration | No — not safe to rotate yet |
| `DATABASE_URL` | PostgreSQL/Supabase connection | Yes | Yes; rotate the underlying database credential first | No — awaiting database operator |
| `DIRECT_URL` | PostgreSQL/Supabase direct connection | Yes | Yes; rotate the underlying database credential first | No — awaiting database operator |
| `STAGING_DATABASE_URL` | Staging database connection | No runtime reference found | Yes, if active; otherwise revoke after owner review | No — external use unknown |
| `STAGING_DIRECT_URL` | Staging direct database connection | No runtime reference found | Yes, if active; otherwise revoke after owner review | No — external use unknown |
| `AUREVIA_E2E_DATABASE_URL` | E2E database connection | Yes, in Prisma/test configuration | Yes if it contains a reusable credential; prefer disposable credentials | No — operator review required |
| `AUREVIA_E2E_DIRECT_URL` | E2E direct database connection | No runtime reference found | Yes if it contains a reusable credential; prefer disposable credentials | No — operator review required |
| `AKEDLY_PUBLIC_KEY` | Akedly public integration identifier | Yes | No automatic rotation; confirm provider semantics | N/A — public identifier |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anonymous client key | Yes | No automatic rotation; verify RLS and project policy | N/A — public-role key |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | Web Push public key | Yes | Rotate only as a VAPID pair when authorized | No — paired private key unverified |
| `STAGING_SUPABASE_ANON_KEY` | Staging Supabase anonymous key | No runtime reference found | No automatic rotation; verify staging RLS and external use | N/A — public-role key |

## Required operator actions

1. In each official provider console, identify whether the listed credential is
   active and provision a replacement before changing or revoking the old one.
2. Configure only the corresponding replacement in Render's environment
   settings. Never paste secret values into chat, tickets, or source files.
3. Verify the new credential using the provider's supported test/read-only
   operation and the application's protected integration status.
4. Revoke the old credential only after replacement use is confirmed. Disable
   or revoke credentials that are not used after confirming no external
   consumer depends on them.
5. Restrict Binance/Alpaca credentials to the minimum required read-only
   permissions. Do not grant order or withdrawal permissions.
6. For database URLs, rotate the database user/password first, update each
   dependent connection setting, verify connections, then retire the old
   credential.
7. Do not rotate encryption keys until the versioned-key rollout, encrypted
   record inventory, verified backup, and re-encryption/rollback procedure are
   approved and tested.
8. Treat the exposed Git history as compromised until all applicable
   replacements are verified. History rewriting requires collaborator
   coordination and explicit approval before any remote update.
