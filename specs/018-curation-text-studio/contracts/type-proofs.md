# Type-Chain Contract: Proofs P8–P9 (Package 4.5.3)

**SRS IDs**: `FR-PL-03`, `Gate v4.5` (#4 prepared) | **Plan**: [../plan.md](../plan.md) | **Research**: R5, R11

## Chain extended for 4.5.3

```text
migrations (0015_v45_curation.sql) ──kysely-codegen──▶ packages/db/src/generated/db.ts
   ──Kysely queries──▶ packages/db/src/{preferences,guides,chat-control,notes,studio}/*-repository.ts
   ──typed mappers──▶ packages/db/src/{…}/*-mappers.ts ──▶ packages/contracts/src/{preferences,guides,chat-control,notes,studio}.ts
   ──ENDPOINTS manifest──▶ apps/api controllers & apps/web client
   ──typed formatters / assertNever──▶ apps/web/src/features/{home,notes,studio,chat,sources,preferences}/**
```

## Proofs

`scripts/type-proofs.mjs` keeps P0–P7 and adds:

| Proof | Patch | Mutation | Expected failing file(s) |
| :- | :- | :- | :- |
| P8 | `P8-note-column-rename.patch` | `Notes.content_md` → `Notes.body_md` in `packages/db/src/generated/db.ts` | `packages/db/src/notes/note-mappers.ts` |
| P9 | `P9-studio-status-variant.patch` | add `"Paused"` to the Studio artifact status enum in `packages/contracts` | `apps/web/src/features/studio/artifact-status-badge.tsx` (`assertNever`) |

A proof passes only if type-checking fails in every expected file; P0 must pass unmutated first. Total proof job
`≤ 5 min` in CI (`FR-PL-03`).

Note: the `C-03` lifecycle enum is frozen; P9 mutates it only inside the throwaway proof worktree.

Note ([018-curation-text-studio] T087): US7 split the notebook DTO into `NotebookCoreDtoSchema` (workspace.ts) and
the extended `NotebookDtoSchema` (notebooks.ts, + workspace metadata). The P2/P5 mutations now target the core
schema the extended DTO derives from; P2's hunk header was rebased accordingly, its expected file is unchanged.
