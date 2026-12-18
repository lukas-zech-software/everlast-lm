# HTTP API Contract: Sources & Grounded Chat (Package 4.5.2)

**SRS IDs**: `FR-PL-01`, `FR-SI-01`, `FR-SI-03`, `FR-SI-04`, `FR-GC-01`, `FR-GC-02`, `FR-GC-03`, `FR-GC-06`, `FR-WM-07`, `FR-WM-04`, `NFR-SEC-01`, `C-01`, `C-02` | **Plan**: [../plan.md](../plan.md)

All schemas live in `packages/contracts` (`sources.ts`, `chat.ts`, `errors.ts`, `endpoints.ts`). Every `:notebookId` route runs `AuthGuard` then `NotebookOwnershipGuard` BEFORE schema validation, body parsing, or storage access (`404 NotebookNotFound` on malformed/missing ID; `403 Forbidden` on foreign notebook).

## Error Codes Added to Runtime Surface (all exist in `AppErrorCodeSchema`)

| Code | Status | Trigger |
| :- | :- | :- |
| `SourceNotFound` | 404 | Unknown/malformed `sourceId` |
| `SourceQuotaExceeded` | 409 | Per-item or single-request quota overflow (`sources_used >= source_limit`) |
| `SourceOversized` | 413 | Copied text `> 200,000,000` bytes (or per-item upload rejection) |
| `SourceOversizedWords` | 422 | Copied text `> 500,000` words |
| `UnsupportedMediaType` | 422 / item | Extension not in `.pdf`, `.txt`, `.md` |
| `EmptyScope` | 400 | Empty or omitted `active_source_ids` on `POST .../chat/turns` |
| `InvalidScope` | 403 | Tampered/foreign `active_source_ids` not belonging to owned notebook |
| `SourceNotReady` | 409 | Any source in `active_source_ids` or inspector read is not `Ready` |
| `SourceSnapshotInvalid` | 409 | Captured source/revision deleted, replaced, or stale cursor during execution |
| `GenerationCancelled` | 409 | Client aborted or `generation_epoch` bumped by `Clear chat` |
| `PayloadTooLarge` | 413 | Request body exceeds route limit (100 KB default; 16 MiB for `/sources/text`) |
| `RetryableFailure` | 503 | Model or query-embedding timeout/rate-limit/outage, unconfigured model/storage dependency, or a copied-text storage failure (reserved slot released) |

## Endpoints

### Sources (`apps/api/src/sources/sources.controller.ts`)

| Endpoint (`ENDPOINTS` key) | Method & Path | Request | Success | Errors |
| :- | :- | :- | :- | :- |
| `listSources` | `GET /api/notebooks/:notebookId/sources` | — | `200 { sources: SourceDto[] }` | 401, 403, 404 |
| `getSource` | `GET /api/notebooks/:notebookId/sources/:sourceId` | — | `200 { source: SourceDto }` | 401, 403, 404 |
| `initSourceUploads` | `POST /api/notebooks/:notebookId/sources/uploads` | `{ files: [{ attempt_id, file_name, declared_bytes }] }` (1..300) | `200 { items: [{ attempt_id, admitted, source?, upload?, error? }] }` | 401, 403, 404, 422 |
| `completeSourceUpload` | `POST /api/notebooks/:notebookId/sources/:sourceId/complete` | `{ attempt_id }` | `200 { source: SourceDto }` | 401, 403, 404, 409, 422 |
| `createCopiedTextSource` | `POST /api/notebooks/:notebookId/sources/text` | `{ attempt_id, text }` (up to 16 MiB) | `201 { source: SourceDto }` (an `attempt_id` replay returns its existing source, also when `Failed`) | 401, 403 (`Forbidden`; `InvalidScope` for another notebook's `attempt_id`), 404, 409, 413, 422, 503 |
| `dismissFailedSource` | `DELETE /api/notebooks/:notebookId/sources/:sourceId/error` | — | `204` (empty) | 401, 403, 404, 409 |
| `getSourceContent` | `GET /api/notebooks/:notebookId/sources/:sourceId/content` | query `{ chunk_id?, cursor? }` | `200 InspectorContentDto` | 401, 403, 404, 409 |

- **Local dev/test signed upload target**: `PUT /dev-storage/upload/:token` (`@Public()`, active only when `OBJECT_STORAGE.kind === "local"`, else `404 NotFound`) verifies HMAC token, enforces `Content-Type` (`400`) and `maxBytes` (`413`), writes to `LocalObjectStorage`, and returns `204`.

### Grounded Chat (`apps/api/src/chat/chat.controller.ts`)

| Endpoint (`ENDPOINTS` key) | Method & Path | Request | Success | Errors |
| :- | :- | :- | :- | :- |
| `getChatHistory` | `GET /api/notebooks/:notebookId/chat` | — | `200 { messages: VisibleChatMessageDto[] }` | 401, 403, 404 |
| `clearChatHistory` | `DELETE /api/notebooks/:notebookId/chat` | — | `200 { cleared: true, generation_epoch }` | 401, 403, 404 |
| `searchChatHistory` | `GET /api/notebooks/:notebookId/chat/search` | query `{ q? }` (`<= 1,000` trimmed code points) | `200 { results: ChatSearchResultDto[] }` | 401, 403, 404, 422 |
| `createChatTurn` (SSE stream) | `POST /api/notebooks/:notebookId/chat/turns` | `{ message, active_source_ids, request_id }` | `200 text/event-stream`: `event: status` (`{ phase }`), `event: final` (`{ messages, replayed }`) | Pre-stream: 400 `EmptyScope`, 401, 403 `Forbidden`/`InvalidScope`, 404, 409 `SourceNotReady`/`SourceSnapshotInvalid`, 422; Post-stream: `event: error` (`{ error, request_id }`) |
