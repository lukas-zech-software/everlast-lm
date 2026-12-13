# Quickstart / validation (4.5.5)

Prerequisite: `export TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast`

```sh
pnpm typecheck && pnpm build
pnpm test                                  # unit, web, integration, deterministic evals
pnpm test:e2e
pnpm lint && pnpm test:architecture
node scripts/check-spec-integrity.mjs && pnpm check:kpi-sanity
pnpm db:types:check
pnpm infra:fmt:check && pnpm infra:init:local && pnpm infra:validate
```

Story checks: [spec.md](spec.md#user-scenarios--testing-mandatory). Deploy and live gate are owner-run: `docs/deploy-v4.5-cutover.md`.
