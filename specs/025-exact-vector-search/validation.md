# Validation: Exact vector search

**Date**: 2026-12-30 | **Base**: `main` at `f6bbda21` | **Database**: PostgreSQL 16.15 with pgvector 0.8.7 in Docker

## The index was not used

Setup: 20,040 chunks with random embeddings of 768 dimensions. One notebook holds 15,030 of them, another 5,010. The HNSW index existed (78 MB), `ANALYZE` had run,
and both `SET LOCAL hnsw.*` lines were active. The plans come from the statement the application sends, with `EXPLAIN (ANALYZE, BUFFERS)`. Shown is the vector part,
without costs and buffers and with shortened values.

**15,030 chunks in scope: every chunk is read and sorted (122 ms with `EXPLAIN`)**

```text
->  Subquery Scan on vec  (actual time=113.546..113.582 rows=40 loops=1)
      ->  Limit  (actual time=113.545..113.577 rows=40 loops=1)
            ->  WindowAgg  (actual time=113.544..113.573 rows=40 loops=1)
                  ->  Sort  (actual time=113.526..113.547 rows=40 loops=1)
                        Sort Key: ((c_1.embedding <=> $4)), c_1.chunk_id
                        Sort Method: quicksort  Memory: 1089kB
                        ->  Hash Join  (actual time=0.318..108.062 rows=15030 loops=1)
                              Hash Cond: ((c_1.source_id = s.source_id) AND (c_1.revision = s.revision))
                              ->  Seq Scan on chunks c_1  (actual time=0.005..6.856 rows=15030 loops=1)
                                    Filter: (notebook_id = $1::uuid)
                                    Rows Removed by Filter: 5010
                              ->  Hash  (actual time=0.017..0.019 rows=30 loops=1)
                                    ->  CTE Scan on scope s  (actual time=0.006..0.012 rows=30 loops=1)
```

**501 chunks in scope: found by the unique index on notebook, source, revision and sequence (12 ms)**

```text
->  Subquery Scan on vec  (actual time=11.395..11.432 rows=40 loops=1)
      ->  Limit  (actual time=11.394..11.424 rows=40 loops=1)
            ->  WindowAgg  (actual time=11.393..11.418 rows=40 loops=1)
                  ->  Sort  (actual time=11.384..11.396 rows=40 loops=1)
                        Sort Key: ((c_1.embedding <=> $4)), c_1.chunk_id
                        Sort Method: quicksort  Memory: 48kB
                        ->  Nested Loop  (actual time=8.106..11.115 rows=501 loops=1)
                              ->  CTE Scan on scope s  (actual time=0.005..0.008 rows=1 loops=1)
                              ->  Bitmap Heap Scan on chunks c_1  (actual time=7.693..7.846 rows=501 loops=1)
                                    Recheck Cond: ((notebook_id = $1::uuid) AND (source_id = s.source_id) AND (revision = s.revision))
                                    Heap Blocks: exact=24
                                    ->  Bitmap Index Scan on chunks_sequence_unique  (actual time=7.682..7.682 rows=501 loops=1)
                                          Index Cond: ((notebook_id = $1::uuid) AND (source_id = s.source_id) AND (revision = s.revision))
```

A plain `ORDER BY embedding <=> $1, chunk_id LIMIT 40` with the same filters did not use the HNSW index either (63 ms). The due diligence saw it used on
pgvector 0.6, with other data and without the tie order.

## Time without the index

25 complete searches per size through `retrieveScopedChunks`, with other work running on the computer:

| Chunks in scope | Median | P95 |
| --: | --: | --: |
| 1,000 | 6 ms | 8 ms |
| 5,000 | 20 ms | 22 ms |
| 10,000 | 30 ms | 31 ms |
| 15,000 | 39 ms | 40 ms |
| 30,000 | 100 ms | 107 ms |
| 45,000 | 153 ms | 157 ms |

Cloud SQL: UNAVAILABLE, not measured. Larger sizes were not measured either, so `D35` says to look again above 45,000 chunks.

## Tests before and after the change

The new tests were committed before the code. PLAN-01 and PLAN-02 failed, because the index and the two settings existed. PLAN-03 passed, because the search was
already exact. This test file took 112 seconds with the index, mostly to store 20,000 chunks, and takes
4 seconds without it.

| Check | Result |
| :-- | :-- |
| `scoped-retrieval-plan.integration.test.ts` PLAN-01..03 (`C-02`, `NFR-EVAL-04`) | PASS |
| `scoped-context.integration.test.ts` RET-01..05 and the tie-order test, unchanged | PASS |
| `pnpm test:unit` | PASS, 381 tests |
| `pnpm test:integration` | PASS, 1,216 tests, 4 skipped |
| `pnpm eval:deterministic` | PASS, 108 tests |
| `pnpm --filter @everlast-lm/guest-admin test`, `pnpm db:types:check` | PASS |
| `pnpm --filter @everlast-lm/api build`, `pnpm typecheck`, `pnpm lint` | PASS |
| `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts` | PASS, 0 findings |
| `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` | PASS |
| `pnpm infra:fmt:check`, `pnpm infra:validate` (only descriptions and comments changed) | PASS |
| Migration on the deployed `dev` database | UNAVAILABLE, not deployed |

## Boundary review of the final diff (`CC-09`)

- All SQL stays in `packages/db`. The search statement itself is unchanged.
- `explainScopedRetrieval` is exported from `@everlast-lm/db/testing` only. No production code imports it.
- No new package dependency, exception or suppression.
