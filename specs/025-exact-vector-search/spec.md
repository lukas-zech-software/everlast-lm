# Feature Specification: Exact vector search

**Feature Branch**: `fix/exact-vector-search` | **Created**: 2026-12-30 | **Status**: Implemented
**Package Source**: none. Correction of a wrong claim about released behaviour (`FR-GC-01`, `NFR-EVAL-04`), found in the technical due diligence of 2026-12-29 (F6).
**Gates**: `CC-01`..`CC-09`, see [plan.md](plan.md#constitution-check-cc-01cc-09).

## Problem

The architecture document described vector search with an HNSW index. The shipped query never used that index. It compared the question with every chunk in the
selected sources. The results were right, but the document was wrong, the index cost memory and import time, and no test looked at the real query.

## User Scenarios & Testing

### User Story 1 - Search finds the nearest passages in the selected sources (Priority: P1)

```gherkin
Scenario: Every chunk in scope is compared (C-02, NFR-EVAL-04)
  Given a notebook with 15,000 chunks beside another notebook with 5,000
  When the application searches the whole notebook
  Then the plan of its own query ranks exactly 15,000 chunks

Scenario: A small selection stays cheap (C-02)
  Given the same notebook with one of its 30 sources selected
  When the application searches
  Then the plan ranks exactly the 500 chunks of that source and finds them by index

Scenario: Nothing suggests an approximate search (D1, D35)
  Given a migrated database
  Then the chunks table has no approximate vector index
  And the search changes no setting of one
```

## Requirements

- **FR-001** (`C-02`, `NFR-EVAL-04`): Vector search ranks every chunk of the captured scope, and no other chunk.
- **FR-002** (`D1`, `D35`): The database has no approximate vector index, and the query sets no option of one.
- **FR-003** (`NFR-EVAL-04`): The plan is checked on the statement the application sends, not on a copy of it.
- **FR-004** (`NFR-PERF-01`): Code, architecture document and landing page describe the same behaviour, with the measured time and the size at which to look again.

## Edge Cases

- **Existing databases**: the migration removes the index at the next start of the API. Chunks and embeddings stay unchanged.
- **Ties**: chunks at the same distance keep their stable order by chunk ID.

## Success Criteria

- **SC-001**: `packages/db/test/scoped-retrieval-plan.integration.test.ts` passes on 20,000 chunks.
- **SC-002**: The isolation tests `RET-01`..`RET-05` and the tie-order test pass unchanged.
