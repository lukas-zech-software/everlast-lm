# Type-Chain Contract: Generated Types and Proofs P0–P7 (Package 4.5.2)

**SRS IDs**: `FR-PL-03`, `Gate v4.5` (#4 prepared) | **Plan**: [../plan.md](../plan.md)

## Chain Extended for 4.5.2

```text
migrations ──kysely-codegen──▶ packages/db/src/generated/db.ts
   ──Kysely queries──▶ packages/db/src/{workspace,sources,chat}/*-repository.ts
   ──typed mappers──▶ packages/db/src/{workspace,sources,chat}/*-mappers.ts ──▶ packages/contracts
   ──ENDPOINTS manifest──▶ apps/api controllers (EndpointResponse<N>) & apps/web client (CallOptions<N>)
   ──typed formatters / assertNever──▶ apps/web/src/features/{home,sign-in,sources,chat}/**
```

## Proofs (`FR-PL-03`)

`scripts/type-proofs.mjs` preserves P0–P5 from 4.5.1 and adds P6 and P7 covering Package 4.5.2 DB → Contract → React UI types (total wall clock budget unchanged `<= 300 s`):

| Proof | Patch | Mutation | Expected failing file(s) |
| :- | :- | :- | :- |
| P0 | — | none | none (type-check passes) |
| P1–P5 | `P1`..`P5` (4.5.1) | notebook/auth types | `notebook-mappers.ts`, `notebook-card.tsx`, `notebook-counter.tsx`, `sign-in-screen.tsx` |
| P6 | `P6-source-column-rename.patch` | `Sources.title` → `Sources.name` in `packages/db/src/generated/db.ts` | `packages/db/src/sources/source-mappers.ts` |
| P7 | `P7-source-status-variant.patch` | add `"Archived"` to `SourceStatusSchema` in `packages/contracts/src/package-v1-2.ts` | `apps/web/src/features/sources/source-status-badge.tsx` (`assertNever`) |
