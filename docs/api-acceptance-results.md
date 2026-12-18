# API acceptance results

The PostgreSQL acceptance test covers registration, account details, repeated top-ups, catalog creation and browsing, bill inquiry, payment replay, wallet balances and ledger history. It checks successful responses against the OpenAPI schemas used by those routes. The ElectroCo adapter is replaced with a deterministic test double, so this does not verify a running biller.

The test passed against PostgreSQL 17.12 in a separate working copy. TypeScript and lint checks passed for the new test files. Full-stack biller integration and the remaining hard cases still need separate verification.

## Run locally

Start PostgreSQL using the project's Compose file. In PowerShell, from the project folder, run

```powershell
docker compose up -d db
$env:PAYLINK_TEST_DATABASE_URL = 'postgresql://paylink:paylink_dev_password@localhost:5432/paylink'
npm.cmd run test:e2e -- --runInBand paylink-postgres.e2e-spec.ts
Remove-Item Env:PAYLINK_TEST_DATABASE_URL
```

The test creates a uniquely named schema and removes it afterward. Use a disposable development database with permission to create schemas. Without `PAYLINK_TEST_DATABASE_URL`, the test is skipped. The existing `app.e2e-spec.ts` also needs PostgreSQL configured through the normal `PG*` or `DATABASE_URL` variables.
