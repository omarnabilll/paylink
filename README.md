# PayLink

NestJS backend for bill payments, wallet ledger/holds, fraud checks, fees, biller integrations, notifications, and settlement reconciliation.

## Run locally

```bash
npm install
docker compose up --build
```

The Compose stack starts PostgreSQL 17 and the API. The API connects to PostgreSQL and applies the schema migration on startup. See [BACKEND_SETUP.md](BACKEND_SETUP.md) for environment variables, database schema notes, provider configuration, and API routes.

## Browser demo

Run `docker compose up --build`, then open **http://localhost:3000/app**. The demo supports customer registration (with automatic wallet creation), account lookup by phone number, wallet balance lookup, test top-ups, biller/service discovery, bill inquiry, and payment confirmation. Docker Compose enables local demo adapters for ElectroCo and AquaCo, so those bill inquiries work without real provider credentials. The startup SQL migration initializes ElectroCo, AquaCo, TopUpNet, and NetCo. See [BACKEND_SETUP.md](BACKEND_SETUP.md) for biller behaviour, endpoints, provider configuration, and the NetCo batch limitation.
