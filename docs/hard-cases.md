# Phase 2 hard-case acceptance evidence

Source: Student Brief section 2.7. The unit suite passed 127 tests across 34 suites. The PostgreSQL acceptance flow passed separately. These results establish the tested scenarios listed below. Items in the last column remain open.

| Case | Automated evidence | Result and remaining verification |
| --- | --- | --- |
| 1. Duplicate payment | `src/payments/payments-outcomes.spec.ts` — returns the original result for a repeated key; `test/paylink-postgres.e2e-spec.ts` — repeats a payment | Sequential replay passed. Concurrent duplicate requests against PostgreSQL remain to be verified. |
| 2. Slow biller | `src/payments/payments-outcomes.spec.ts` — keeps funds held on timeout | Unknown and retained funds passed using a simulated timeout. The real 10-second timeout and 1, 5, 15-minute re-queries remain to be verified. |
| 3. AquaCo refusal | `src/billers/biller-responses.spec.ts` — reads an XML refusal; `src/payments/payments-outcomes.spec.ts` — releases the hold on refusal | Adapter parsing and payment release passed separately. Verify the refusal reason in the delivered notification. |
| 4. Concurrent wallet payments | `src/wallet/fund-hold.service.spec.ts` — allows only one of two payments when the wallet covers one | Passed with an in-memory test setup. Verify concurrent PostgreSQL transactions and nonnegative balances. |
| 5. SMS provider outage | `src/notifications/notifications.service.spec.ts` — retries an unavailable SMS provider without changing a completed payment | Passed with a simulated provider. Verify the running worker delivers retries and records UNDELIVERED. |
| 6. Duplicate TopUpNet callback | `src/payments/payments-outcomes.spec.ts` — does not settle a repeated callback twice | Sequential duplicate handling passed. Confirm callback logging and concurrent delivery against PostgreSQL. |
| 7. Settlement mismatch | `src/reconciliation/reconciliation.service.spec.ts` — flags a locally failed payment listed as paid | Passed in the unit test. Verify the persisted report in the running stack. |
| 8. New biller | `src/billers/biller-adapter.registry.spec.ts` — routes a new biller through its adapter | Passed in the unit test. Review the actual integration and configuration changes to confirm module isolation. |

## Verification

Run `npm.cmd test -- --runInBand` for the unit evidence. Run `npm.cmd run test:e2e -- --runInBand` with PostgreSQL running and `PAYLINK_TEST_DATABASE_URL` set for the database acceptance test. Without that variable the PostgreSQL suite is skipped. Record new results here when the remaining checks have actually been run.
