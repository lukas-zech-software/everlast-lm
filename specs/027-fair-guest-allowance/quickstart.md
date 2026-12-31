# Quickstart: Fair Guest Allowance

All checks run locally with stand-ins for the AI services and cost nothing (`D24`).

```bash
docker start everlast-pg-test
export TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast
```

| Check | Command | Expected | SRS ID |
| :--- | :--- | :--- | :--- |
| Answers after one real upload | `pnpm vitest run apps/api/test/guest/guest-allowance.acceptance.integration.test.ts` | 13 before the change, 30 after it | `FR-GA-07`, `Gate v4.7` #1 |
| Simultaneous calls | `pnpm vitest run packages/db/test/guest-allowance.integration.test.ts` | Neither limit exceeded | `FR-GA-05`, `Gate v4.7` #2 |
| Every AI adapter counts | `pnpm vitest run packages/cloud/test/guest-meter.test.ts` | No call without a reservation | `FR-GA-05` |
| Scans and recordings | `pnpm vitest run apps/worker/test/guest-worker.integration.test.ts` | 0 paid recognition calls | `FR-GA-05`, `Gate v4.7` #3 |
| Display | `pnpm vitest run apps/web/test/guest-allowance.test.tsx` | Number, warning and notice | `FR-GA-07` |
| Everything | `pnpm lint && pnpm test && pnpm build` | Pass | `Gate v4.7` #4 |

A live check on `dev` belongs to the deployment and is not part of this package.
