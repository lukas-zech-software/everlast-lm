# Quickstart: Validate Package 4.5.2 Locally

**SRS IDs**: `FR-PL-01..03`, `FR-SI-01`, `FR-SI-03`, `FR-SI-04`, `FR-GC-01..03`, `FR-GC-06`, `FR-UI-01`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01`, `NFR-EVAL-02/04` | **Plan**: [plan.md](plan.md)

Everything runs locally against the PostgreSQL + pgvector container (`pnpm db:test:up`) with deterministic model doubles.

## Verification Sequence

```bash
export TEST_DATABASE_URL="postgres://everlast:everlast@127.0.0.1:54329/everlast"
node scripts/check-spec-integrity.mjs
pnpm check:kpi-sanity --include-specs
pnpm lint
pnpm test:architecture
node scripts/check-architecture.mjs --base-ref release/v4.5
node scripts/check-architecture-artifacts.mjs --base-ref release/v4.5
pnpm typecheck
pnpm --filter @everlast-lm/api build
pnpm --filter @everlast-lm/web build
pnpm db:types:check
pnpm test:unit
pnpm test:web
pnpm test:scripts
pnpm test:integration
pnpm eval:deterministic
E2E_SKIP_BUILD=1 pnpm test:e2e
pnpm type-proofs
```

## Expected Gates

- `pnpm eval:deterministic`: `NFR-EVAL-02` `citation_precision` $= 1.0$, `NFR-EVAL-04` `scoping_leakage_count` $= 0$.
- `pnpm test:e2e`: `WM-E01..E06` (incl. `WM-E05` capacity limit), `UI-E01..E05`, `SI-E01..E07`, `GC-E01..E08`, `GATE-1`, `GATE-3` (`20/20` deterministic scroll/highlight) pass against separately started built `apps/api` and `apps/web`.
- `pnpm type-proofs`: P0 + P1–P7 pass within `<= 300 s`.
- `NFR-EVAL-01`, `NFR-EVAL-03`, and live P95 TTFT: deferred to live `Gate v4.5` in Package 4.5.5 (`UNAVAILABLE` locally without cloud run).
