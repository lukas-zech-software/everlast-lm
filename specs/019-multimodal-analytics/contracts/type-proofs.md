# Type-Chain Contract: Proofs P10–P11 (Package 4.5.4)

**SRS IDs**: `FR-PL-03`, `Gate v4.5` (#4 prepared) | **Plan**: [../plan.md](../plan.md) | **Research**: R7

## Chain extended for 4.5.4

```text
migrations (0017_v45_oauth_start_tickets.sql) ──kysely-codegen──▶ packages/db/src/generated/db.ts
   ──Kysely queries──▶ packages/db/src/connections/oauth-ticket-repository.ts
   ──typed mappers──▶ packages/db/src/connections/connections-repository.ts ──▶ packages/contracts/src/{connections,sources,studio}.ts
   ──ENDPOINTS manifest──▶ apps/api controllers & apps/web client
   ──assertNever / typed props──▶ apps/web/src/features/{sources,chat,studio}/**
```

## Proofs

`scripts/type-proofs.mjs` keeps P0–P9 and adds:

| Proof | Patch | Mutation | Expected failing file(s) |
| :- | :- | :- | :- |
| P10 | `P10-oauth-ticket-column-rename.patch` | `OauthStartTickets.ticket_hash` → `OauthStartTickets.token_hash` in `packages/db/src/generated/db.ts` | `packages/db/src/connections/oauth-ticket-repository.ts` |
| P11 | `P11-mindmap-export-format-variant.patch` | add `"pdf"` to `MindmapExportFormatSchema` in `packages/contracts/src/package-v3-3.ts` | `apps/web/src/features/studio/mindmap-viewer.tsx` (`assertNever`) |

A proof passes only if type-checking fails in every expected file; P0 must pass unmutated first. Total proof job `<= 5 min` (`<= 300 s`) in CI (`FR-PL-03`).
