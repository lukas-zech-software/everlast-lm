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

`node scripts/type-proofs.mjs` (CI job `type-proofs`). One throwaway worktree, real `pnpm typecheck --force` (build
mode's time-stamp up-to-date check does not see edits in another package's sources, so every proof re-checks all projects), one committed patch
per proof in `scripts/type-proofs/`. A proof passes only when type-checking fails **and** every expected file has at least
one diagnostic; diagnostics in other files are listed but allowed. P0 runs first and must pass unmutated. Total wall
clock `<= 300 s` or the job fails.

| Proof | Patch | Mutation | Expected failing file(s) |
| :- | :- | :- | :- |
| P0 | — | none | none (type-check passes) |
| P1 | `P1-column-rename.patch` | `Notebooks.title` → `Notebooks.name` in `packages/db/src/generated/db.ts` | `packages/db/src/workspace/notebook-mappers.ts` |
| P2 | `P2-contract-field-rename.patch` | `NotebookDtoSchema.title` → `name` in `packages/contracts/src/workspace.ts` | `apps/web/src/features/home/notebook-card.tsx` |
| P3 | `P3-scalar-change.patch` | `notebooks_used: z.number()` → `z.string()` in `packages/contracts/src/notebooks.ts` | `apps/web/src/features/home/notebook-counter.tsx` |
| P4 | `P4-union-variant.patch` | add `{ kind: "passkey" }` to `SignInMethodSchema` in `packages/contracts/src/auth.ts` | `apps/web/src/features/sign-in/sign-in-screen.tsx` |
| P5 | `P5-field-type-change.patch` | `NotebookDtoSchema.updated_at` → `z.number()` | `packages/db/src/workspace/notebook-mappers.ts`, `apps/web/src/features/home/notebook-card.tsx` |

Output: one line per proof `P<n> PASS|FAIL expected=[…] failed=[…] <seconds>s`, then the total.
A patch that no longer applies fails its proof (the chain moved and the patch must be updated with it).
