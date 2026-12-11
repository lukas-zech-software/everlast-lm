# Data Model: Core Grounded Workspace (Package 4.5.2)

**SRS IDs**: `FR-SI-01`, `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-WM-07`, `FR-PL-03`, `C-01`, `C-02` | **Plan**: [plan.md](plan.md)

No schema migration is added (design §7.5): all tables below already exist in `packages/db/migrations/0001`–`0014` and stay compatible with `apps/worker`. Table TypeScript shapes come from `packages/db/src/generated/db.ts` (`FR-PL-03`); contract shapes come from `packages/contracts`.

## Entities

### Source (`sources`, `FR-SI-01`, `FR-WM-07`)

| Column | Generated type (`DB['sources']`) | Contract field (`SourceDto`) | Rule |
| :- | :- | :- | :- |
| `id` | `string` | `id` | UUID v4, server-generated |
| `notebook_id` | `string` | `notebook_id` | FK `notebooks`, `ON DELETE CASCADE` |
| `title` | `string` | `title` | 1–100 code points on upload/pasted (`"Pasted text"` default); formatted via typed display |
| `media_type` | `string` | `media_type` | Subset A uploads: `application/pdf`, `text/plain`, `text/markdown`; pasted: `copied_text` (`SourceMediaType`) |
| `status` | `string` | `status` | `SourceStatus`: `Uploading` \| `Processing` \| `Ready` \| `Failed` |
| `declared_bytes` / `actual_bytes` | `Int8` / `Int8 \| null` | `byte_size` | `actual_bytes ?? declared_bytes`, `<= 200,000,000` bytes inclusive |
| `word_count` | `number \| null` | `word_count` | `<= 500,000` extracted words inclusive |
| `active_revision` | `number \| null` | `revision` | positive integer once `Ready` |
| `failure_code` / `failure_message` | `string \| null` | `error` | `{ code, message } \| null` |
| `created_at` / `updated_at` | `Generated<Timestamp>` | `created_at` / `updated_at` | formatted via `formatTimestamp` |

- **Quota occupancy (`FR-WM-07`)**: Only rows with `status IN ('Uploading', 'Processing', 'Ready')` consume a slot, except an abandoned `Uploading` reservation (`upload_expires_at` more than `ABANDONED_UPLOAD_GRACE_SECONDS = 3600` in the past), which neither counts nor blocks admission (PR #230 review). `Failed` releases its slot once; dismissing a `Failed` row (`DELETE .../error`) deletes only `status = 'Failed'` and never alters `sources_used`.

### Source Revisions, Pages & Chunks (`source_revisions`, `source_pages`, `chunks`, `C-01`, `FR-SI-04`)

- `UnifiedDocumentChunk` (`C-01` frozen): `{ chunk_id, source_id, revision, locator, token_count, text }` with `locator.kind = "page_span"` for Subset A (`page_number`, optional `physical_page`, `start_offset`, `end_offset`).
- `source_pages`: canonical extracted page text per `(notebook_id, source_id, revision, page_number)`.
- `chunks`: `C-01` records with pgvector `embedding` and PostgreSQL `tsv` (`GIN`) for `C-02` hybrid RRF retrieval.

### Chat Thread & Messages (`chat_threads`, `chat_messages`, `FR-GC-01`, `FR-GC-02`, `FR-GC-06`)

| Entity | Key columns (`DB`) | Contract / Projection (`VisibleChatMessageDto`) | Rule |
| :- | :- | :- | :- |
| `chat_threads` | `id`, `notebook_id`, `user_id`, `generation_epoch` | — | `UNIQUE (notebook_id, user_id)`; `generation_epoch` increments on `clearThread` |
| `chat_messages` | `id`, `seq`, `turn_id`, `request_id`, `role`, `kind`, `content`, `provenance`, `citations`, `created_at` | `id`, `turn_id`, `role`, `kind`, `content`, `unavailable_reason`, `citations`, `created_at` | Stores `(source_id, revision)` `provenance` and `{ badge_number, source_id, chunk_id, revision }` refs only |

- **Read-time hydration (`NFR-EVAL-04`, `FR-GC-03`)**: `projectVisibleMessages` resolves citations dynamically against `sources` and `chunks`:
  - Current `Ready` matching revision → `status: "available"`, `source_title`, `snippet`, `locator`.
  - Replaced by newer `Ready` revision → `status: "updated"`, `locator: null` (turn excluded from new prompts).
  - Deleted / missing source → `status: "deleted"`, `source_title: null`, `snippet: null`, `locator: null`; assistant `content` becomes `null` with `unavailable_reason: "source_deleted"`, excluded from search results.

## State Transitions

```text
Source:      (none) --reserveSources--> Uploading --acceptReceivedSource--> Processing --publishRevision--> Ready
             Uploading --empty/oversize/error--> Failed (slot released)
             Uploading --capability expired + 1 h grace (lazy: list/reserve)--> Failed UploadExpired (slot released)
             Uploading --copied-text storage/hand-off failure--> Failed StorageUnavailable (slot released)
             Processing --corrupt/encrypted/0-text/>500k words--> Failed (slot released)
             Failed --dismissSourceError--> (deleted; occupancy unchanged)
Chat turn:   Idle --captureScopeSnapshot--> Retrieving --model + D13 verify--> Streaming --publishTurn--> Completed
             (any failure pre-stream -> HTTP error envelope; post-stream -> SSE error event; no corrupted turn persisted)
```

## Transactions (adapter-owned, `CC-09`)

- `reserveSources`: `notebooks FOR UPDATE` → `expireAbandonedUploads` → count `Uploading/Processing/Ready` (excluding abandoned reservations) → idempotent `attempt_id` check → insert `Uploading` rows up to `source_limit`.
- `acceptReceivedSource`: lock notebook `FOR SHARE` + source `FOR UPDATE` → verify `attempt_id` + `Uploading` → reject `0` or `> 200,000,000` bytes to `Failed` → else `Processing` + enqueue `ingest` job.
- `dismissSourceError`: `notebooks FOR UPDATE` → `DELETE FROM sources WHERE id AND status = 'Failed'` (else `404` or `409`).
- `publishTurn`: `verifyScopeSnapshot(..., { lock: "share" })` → `chat_threads FOR SHARE` check `generation_epoch` → idempotent `request_id` check → insert user question + assistant answer together.
- `clearThread`: `chat_threads` increment `generation_epoch` → delete `chat_messages`, `message_feedback`, `message_followups`.
