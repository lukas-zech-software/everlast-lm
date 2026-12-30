# Type-Chain Contract: Generated Types and Proofs P0–P5 (Package 4.5.1)

**SRS IDs**: `FR-PL-03`, `Gate v4.5` (#4 prepared) | **Plan**: [../plan.md](../plan.md)

## Chain

```text
migrations ──kysely-codegen──▶ packages/db/src/generated/db.ts (committed)
   ──Kysely queries──▶ packages/db/src/workspace/notebook-repository.ts
   ──typed mappers──▶ packages/db/src/workspace/notebook-mappers.ts ──▶ contract types (packages/contracts)
   ──ENDPOINTS manifest──▶ apps/api controllers (return types)  and  apps/web/src/lib/api/client.ts (response types)
   ──typed formatters / assertNever──▶ apps/web/src/features/** views
```

## Generated-type check (`FR-031`)

`node scripts/db-types.mjs --check` (CI integration job, needs `TEST_DATABASE_URL`): creates a scratch database, applies
`packages/db/migrations`, runs `kysely-codegen` (dialect `postgres`, excluding `schema_migrations`), formats with
Prettier, and compares with the committed file. Missing or different → exit 1 with a unified diff.
`--write` regenerates the committed file.

## Proofs (`FR-032`)

The [proof catalogue](../../../scripts/type-proofs.md) defines P0–P12, their source declarations and the required consumers.
The CLI `pnpm type-proofs` runs `pnpm typecheck --force` once. P0 must pass before any compiler check runs.
The `type-proofs` job in [CI](../../../.github/workflows/ci.yml) runs on every configured CI event. Judged release evaluations depend on its success. Use the `type-proofs` adapter for local release verification. All paths invoke the same CLI.
The CI job requires all consumers to pass within 300 seconds including P0. Each result names the proof ID,
expected files, failed files and duration. Failures include the missing dependency.

The Compiler API checks supersede the original mutation procedure for all v4.5 packages. The [historical comparison](../../../scripts/type-proofs-comparison.md) documents the counterexamples that informed the current rules.
P1 verifies the generated row, P2 the shared title, P3 the numeric formatter, P4 the exhaustive sign-in switch and P5 both timestamp consumers.
[Regression fixtures](../../../scripts/test/type-proofs.test.mjs) exercise disconnected consumers that still compile.
