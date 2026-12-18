# PayLink backend setup

## Requirements
- Node.js 26 (matches the project CI image)
- npm
- Docker Desktop / Docker Compose

## Start the complete local stack

1. Extract the archive and open a terminal in the `paylink` folder.
2. Install dependencies: `npm install` (the PostgreSQL driver `pg` and its TypeScript types are now required). This refreshes `package-lock.json` for the added driver.
3. Start PostgreSQL and the API: `docker compose up --build`.
4. The NestJS app listens on `http://localhost:3000`.

The API container connects to the `db` service using the Compose environment variables. On startup, `PostgresDatabase` runs the idempotent SQL schema migration at `src/database/migrations/001_initial_schema.sql`. For a local database outside Docker, set `PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGPASSWORD` or `DATABASE_URL` before starting the app.

## Database architecture

- PostgreSQL 17 is used with the `pg` driver and parameterized SQL.
- `PostgresWalletPersistence` implements wallet persistence with a single SQL transaction, `SELECT ... FOR UPDATE`, and optimistic `version` checks.
- Payment inquiries, payments, wallets, holds, ledger entries, biller catalog/fee policy, fraud velocity attempts, notification outbox logs, settlement files, discrepancies, and audit logs are persisted in PostgreSQL.
- Existing NestJS business services continue to depend on ports. `AppModule` binds those ports to PostgreSQL adapters.
- `available_balance` and `held_balance` are cached projections. Ledger entries are immutable and are written in the same transaction as wallet balance changes. Active holds explain the held-balance projection.

## Schema notes and compatibility additions

The supplied ERD is represented by the migration. A few supporting fields/tables are added because the existing application code needs them for correctness:

- `ledger_entries.direction` and `idempotency_key` support debit/credit accounting and safe replay.
- `bill_inquiries` stores the five-minute inquiry created before a payment.
- `payment_velocity_attempts` persists fraud velocity windows.
- `notification_logs` has recipient/content/retry/lease metadata for the existing notification outbox worker.
- `biller_services.name`, `accounts.push_token`, and settlement processing/report fields support existing application contracts.
- `payment_transactions.inquiry_id`, `reason`, and `completed_at` preserve the existing payment lifecycle data.

The migration provisions a zero-balance development treasury account and wallet with IDs:
- Treasury account: `00000000-0000-0000-0000-000000000001`
- Treasury wallet: `00000000-0000-0000-0000-000000000002`

Set `TREASURY_WALLET_ID` to the intended wallet UUID in production. Do not use the development Compose credentials in production.

## Required application data

The `commission_rate` field is interpreted as a percentage (for example `40.0000` means 40%); if null, the existing 40% default is used. Agent IDs supplied on payment requests must refer to active accounts with role `AGENT`.

The migration intentionally does not invent customer accounts, biller names, service codes, service fee configurations, or biller credentials. Create account and wallet rows through your account-provisioning workflow, and populate `billers` / `biller_services` with the real provider configuration before making payments. For local coursework use, Docker Compose enables `BILLER_DEMO_MODE=true`: ElectroCo returns a deterministic sample electricity bill and immediate payment confirmation; AquaCo simulates its slower SOAP-style response and a sample water bill. When the corresponding real provider URL is configured, the adapter uses that provider instead of its demo response. Set `BILLER_DEMO_MODE=false` and configure real credentials/endpoints for production. TopUpNet still requires its REST endpoint and webhook secret for the real asynchronous callback workflow.

Notification delivery is configured through `SMS_GATEWAY_URL`, `SMS_GATEWAY_TOKEN`, `PUSH_GATEWAY_URL`, and `PUSH_GATEWAY_TOKEN`. Without these credentials, notifications remain retryable and eventually become `UNDELIVERED`; payment processing itself is not rolled back by notification failures.

## Useful commands

- `npm run start:dev` — run the API in watch mode (ensure PostgreSQL is already running).
- `npm run build` — compile the NestJS app.
- `npm test` — run unit tests.
- `npm run db:migrate` — manually apply the SQL migration using `psql` and `DATABASE_URL`.

The SQL migration is applied automatically at application startup unless `DB_AUTO_MIGRATE=false`. For production deployments, run migrations as a dedicated deployment job, then set `DB_AUTO_MIGRATE=false` and use a least-privilege application database role rather than allowing every application replica to run DDL.

## Connected API routes

- `GET /` — basic API response.
- `GET /billers` — active billers from PostgreSQL.
- `GET /billers/:billerCode/services` — active services and their input definitions.
- `POST /payments/inquiries` — creates a persisted five-minute bill inquiry.
- `POST /payments` — executes a payment; accepts optional `agentId` for an active agent account that has a wallet.
- `GET /payments/:transactionId` — reads the persisted payment.
- `POST /billers/:billerCode/callback` — authenticated/normalized provider callback (adapter support varies by biller).
- `POST /reconciliation/files` — parses and reconciles a settlement file; currently the CSV parser is registered.

The payment API expects `customerId`, `serviceId`, `agentId` (when supplied), and transaction identifiers to be UUIDs matching database records. The browser UI hides the UUID requirement by looking up the account from its phone number, then using the returned account ID for wallet and payment requests. The phone-number lookup is a demo convenience, not secure authentication; add OTP or another authentication mechanism before production use.

## Built-in billers and browser UI

The startup migration now seeds these four billers and one service for each, idempotently:

| Biller | Service | Protocol / processing | Behaviour |
|---|---|---|---|
| ElectroCo | Electricity | REST/JSON, synchronous | Meter-number inquiry; adapter times out at 900 ms; immediate payment result. |
| AquaCo | Water | SOAP-style XML over HTTP, synchronous | Adapter allows up to 5 seconds for the provider's usual 2-4 second response; parses provider XML fields and rejects unsupported/refused responses. |
| TopUpNet | Mobile top-up | REST/JSON, asynchronous | `ACCEPTED` / `PENDING` leaves the payment awaiting callback; callback accepts `SUCCESS` / `FAILED` as well as `PAID` / `REFUSED` and verifies the HMAC signature. |
| NetCo | Internet | CSV, daily batch | Catalog entry is seeded and identified as batch-only; it is intentionally excluded from live inquiry in the demo UI. The existing reconciliation endpoint handles inbound settlement/result CSVs. |

The seeded services use a demonstration fixed fee of EGP 2.50 and generic service input validation. Replace these values and the sample input formats with the actual biller contracts before production use. Provider URLs and webhook secret remain environment configuration; no real external provider credentials or endpoints are included.

Open `http://localhost:3000/app` for the browser UI. It uses the API to register a customer (wallet created atomically), find an existing account by phone number, view wallet balance, top up a wallet, list the seeded billers, inquire about an electricity/water bill, and confirm payment. API documentation remains at `http://localhost:3000/docs`.

### Main endpoints used by the UI

- `POST /accounts` — register a customer and create its wallet in one database transaction.
- `GET /accounts/by-phone/:phoneNumber` — find a customer account and its wallet using the registered phone number.
- `GET /accounts/:id` — retrieve account information by UUID.
- `GET /wallets/:accountId` — retrieve wallet balances.
- `GET /wallets/:accountId/transactions` — wallet ledger history.
- `POST /wallets/:accountId/topups` — add demonstration funds.
- `GET /billers` and `GET /billers/:billerCode/services` — read the initialized catalog.
- `POST /payments/inquiries` — inquire using `customerId`, `serviceId`, and `serviceInputs`.
- `POST /payments` — execute using `customerId`, `inquiryId`, and `idempotencyKey`.
- `POST /billers/TOPUPNET/callback` — receive the asynchronous provider callback with `x-topup-signature`.
- `POST /reconciliation/files` — process a biller settlement/result file.

**NetCo limitation:** the current application has an inbound CSV reconciliation parser, but does not yet implement a scheduled outbound NetCo payment-file generator or a live payment lifecycle for batch-only internet payments. The demo UI therefore correctly does not present NetCo as a live-payable service. That outbound batch workflow is a separate implementation task requiring the agreed NetCo CSV schema, cut-off time, and result-file format.

**Security note:** these sample account/top-up/operations routes are suitable for a local coursework demo, not a public deployment. Add authentication, authorization, rate limits, and a controlled funding/admin workflow before exposing them.
