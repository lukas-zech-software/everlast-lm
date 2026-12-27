# Notes (`@everlast-lm/notes`)

Shared domain library for converting notebook notes into grounded `C-01` sources (`FR-NM-03`, `FR-NM-04`, `FR-WM-07`, `FR-SI-01`). It gives [`apps/api`](../../apps/api/README.md) and evaluation harnesses one canonical path for normalizing, chunking, reserving slots, ingesting, and reusing note-sources in PostgreSQL.

## Purpose and responsibilities

- **Markdown normalization (`src/normalizer.ts`):** Normalizes combined note Markdown into deterministic canonical content before chunking and word counting.
- **Chunking (`src/chunker.ts`):** Splits normalized note Markdown into `C-01`-compatible chunks with deterministic locators.
- **Atomic note-source ingestion (`src/note-source-ingest.ts`, `src/note-sources.ts`):** Reuses the same slot reservation (`reserveSources` under the notebook row lock) as file uploads. Records provenance so duplicate conversions can be reused, ingests immediately, and on failure marks the source `Failed` (releasing its slot) and throws a sanitized `NoteSourceIngestionError` with no upstream detail (`NFR-SEC-01`).
- **Store port (`src/note-source-store.ts`):** Defines the `NoteSourceStore` interface consumed by callers.

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | Declared explicitly in `package.json`: `.`, `./normalizer`, `./chunker`, `./note-source-ingest`, `./note-source-store`, `./note-sources`. |
| Allowed dependencies | `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`. |
| Forbidden dependencies | Never imports `apps/*`, HTTP/NestJS transport code, or test harnesses. |
| Quota invariant | Note-to-source conversion must never bypass atomic source-slot reservation (`FR-WM-07`). |

## Files

| File | Responsibility |
| :--- | :--- |
| [`src/index.ts`](src/index.ts) | Root export barrel |
| [`src/normalizer.ts`](src/normalizer.ts) | Deterministic note Markdown normalization |
| [`src/chunker.ts`](src/chunker.ts) | Note-to-`C-01` chunking |
| [`src/note-source-ingest.ts`](src/note-source-ingest.ts) | Embedding and publication pipeline for note-sources |
| [`src/note-source-store.ts`](src/note-source-store.ts) | Store port interface |
| [`src/note-sources.ts`](src/note-sources.ts) | PostgreSQL-backed note-source orchestration, slot reservation and provenance reuse |

## Build and test

From the repository root:

```sh
pnpm --filter @everlast-lm/notes typecheck
pnpm --filter @everlast-lm/notes test
```

## Related documents

- [Database layer (`@everlast-lm/db`)](../db/README.md)
- [Shared contracts (`@everlast-lm/contracts`)](../contracts/README.md)
- [API notes module](../../apps/api/src/notes/)
