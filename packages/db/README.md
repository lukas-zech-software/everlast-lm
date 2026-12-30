# Database (`@everlast-lm/db`)

The PostgreSQL + `pgvector` persistence layer for Everlast LM (`D3`, `D31`, `CC-09`). It owns SQL migrations, Kysely generated schema types, transaction helpers, atomic quota/slot reservation, outbox job storage, scoped retrieval (`C-02`), and all domain repositories.

## Purpose and responsibilities

- **Schema and migrations:** Versioned SQL migrations under [`migrations/`](migrations/) (`0001_baseline.sql`, `0002_guest_access.sql`, `0003_drop_unused_vector_index.sql`), runner (`src/migrate.ts`), and CLI (`src/cli/migrate.ts`, invoked via `pnpm db:migrate`).
- **Typed query layer:** Kysely instance wrapper (`src/kysely.ts`), generated table types (`src/generated/db.ts`, verified with `pnpm db:types:check`), and transaction utilities (`src/transaction.ts`).
- **Strict SQL ownership (`D31`):** All production SQL literals and Kysely builders live exclusively in this package (enforced by the `no-sql-outside-db` architecture rule).
- **Grounded retrieval & scoping (`C-02`):** Implements `scoped-context.ts`, `scoped-corpus.ts`, and `scope-guard.ts` so source reads combine PostgreSQL full-text search and `pgvector` similarity via reciprocal rank fusion strictly within the pinned `(source_id, revision)` scope.
- **Atomic invariants:** Provides row-locked source slot reservation (`quota.ts`), durable ingestion/re-sync publishing with lease fencing (`ingestion.ts`, `source-sync.ts`), outbox job queue (`jobs.ts`), deletion cleanup tracking (`cleanup.ts`), Studio artifact leases (`studio-artifacts.ts`), and guest AI quota reservation/settlement (`guest/quota-repository.ts`).
- **Test-only database helpers (`./testing`):** Creates isolated, freshly migrated temporary PostgreSQL databases, test users, seeded `Ready` sources, seeded guest invitations, and in-memory Studio/learning-progress repository doubles.

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | `.` (`src/index.ts`) for production persistence; `./testing` (`src/testing.ts`) strictly for test and evaluation harnesses (`no-production-testkit` / `no-production-harness-import`). |
| Allowed dependencies | `@everlast-lm/contracts`, `@everlast-lm/telemetry`, `kysely`, `pg`, `google-auth-library`. (`@everlast-lm/cloud` is in `devDependencies` only.) |
| Forbidden dependencies | Must never import deployment applications (`apps/*`) or browser code. Consumers outside `@everlast-lm/db` must not embed SQL or Kysely builders. |
| Failure behavior | `./testing` fails loudly with `UNAVAILABLE` if `TEST_DATABASE_URL` is unset rather than silently skipping tests (Constitution II). |

## Structure

| Path | Responsibility |
| :--- | :--- |
| [`migrations/`](migrations/) | SQL schema migrations (`0001_baseline.sql`, `0002_guest_access.sql`, `0003_drop_unused_vector_index.sql`) |
| [`src/cli/`](src/cli/) | `migrate.ts` (`pnpm db:migrate`) and `ensure-database.ts` |
| [`src/generated/db.ts`](src/generated/db.ts) | `kysely-codegen` generated schema types (`pnpm db:types` / `pnpm db:types:check`) |
| [`src/workspace/`](src/workspace/), [`src/sources/`](src/sources/), [`src/chat/`](src/chat/), [`src/chat-control/`](src/chat-control/) | Repositories and mappers for users, notebooks, sources, chat history and chat control |
| [`src/connections/`](src/connections/), [`src/guides/`](src/guides/), [`src/notes/`](src/notes/), [`src/preferences/`](src/preferences/) | Repositories and mappers for Drive OAuth/tickets, Source Guides, notes and preferences |
| [`src/studio/`](src/studio/) & [`src/studio-artifacts.ts`](src/studio-artifacts.ts) | Studio artifact persistence, lease fencing and DTO mappers |
| [`src/guest/`](src/guest/) | Guest invitation, session/lockout, and atomic AI quota repositories |
| [`src/scoped-context.ts`](src/scoped-context.ts), [`src/scoped-corpus.ts`](src/scoped-corpus.ts), [`src/scope-guard.ts`](src/scope-guard.ts) | Scoped `C-02` retrieval and authorization/revision guards |
| [`src/ingestion.ts`](src/ingestion.ts), [`src/source-sync.ts`](src/source-sync.ts), [`src/quota.ts`](src/quota.ts), [`src/jobs.ts`](src/jobs.ts), [`src/cleanup.ts`](src/cleanup.ts) | Atomic quota reservation, ingestion/re-sync publication, outbox queue and cleanup |
| [`src/code-execution.ts`](src/code-execution.ts), [`src/note-sources.ts`](src/note-sources.ts), [`src/learning-progress.ts`](src/learning-progress.ts), [`src/guide-admission.ts`](src/guide-admission.ts) | Domain persistence for sandbox turns, note-source provenance, learning progress and guide admission |
| [`src/testing.ts`](src/testing.ts) | Test-only database factory, seeders and in-memory repository doubles |

## Commands and tests

From the repository root:

```sh
pnpm db:test:up
export TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast
pnpm db:migrate
pnpm db:types:check
pnpm --filter @everlast-lm/db typecheck
pnpm --filter @everlast-lm/db test
```

## Related documents

- [SQL ownership and domain-named contracts (`D31`)](../../docs/solution-architecture.md#d31--sql-ownership-domain-named-contracts-and-merge-gates-2026-12-22)
- [Architecture rule: `no-sql-outside-db`](../../docs/architecture-rules/no-sql-outside-db.md)
- [Guest invitation and quota architecture (`D32`)](../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)
