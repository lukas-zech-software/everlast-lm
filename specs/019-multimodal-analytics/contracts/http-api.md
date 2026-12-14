# HTTP API Contract: Multimodal Ingestion & Analytics (Package 4.5.4)

**SRS IDs**: `FR-PL-01`, `FR-SI-01` (Subset B), `FR-SI-04`, `FR-SI-05`, `FR-GC-08`, `FR-ST-08`, `FR-ST-09`, `FR-ST-18`, `NFR-PERF-01`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01/02`, `C-01`, `C-02`, `C-03` | **Plan**: [../plan.md](../plan.md)

All schemas live in `packages/contracts` (`sources.ts`, `connections.ts`, `studio.ts`, `chat.ts`, `errors.ts`, `endpoints.ts`, plus existing `package-v3-1.ts`, `package-v3-2.ts`, `package-v3-3.ts`, `package-v3-4.ts`). `C-01`, `C-02`, and `C-03` stay frozen.

Every `:notebookId` route runs `AuthGuard` then `NotebookOwnershipGuard` before body parsing, validation, or any side effect (`403 Forbidden` foreign, `404 NotebookNotFound` missing/malformed; `FR-PL-01`, `FR-WM-04`). Schema failures return `422 ValidationFailed` with `{ error: { code, message, details? }, request_id }`. Logs and error envelopes carry zero source text, executed code stdout, custom prompts, or model output (`NFR-SEC-01`).

## Error codes (`AppErrorCodeSchema`)

| Code | Status | Trigger | New? |
| :- | :- | :- | :- |
| `UnsupportedMediaType` | 422 | File upload extension not in Subset A+B (`.pdf`, `.txt`, `.md`, `.docx`, `.pptx`, `.mp3`, `.wav`, `.m4a`) | exists |
| `SyncAlreadyInProgress` | 409 | Overlapping manual or webhook re-sync while an active operation exists (`FR-SI-05`) | exists |
| `DelegatedAccessDenied` | 403 | Revoked or missing Google Drive delegated connection (`FR-SI-01`/`FR-SI-05`, `D11`) | exists |
| `ExecutionInProgress` | 409 | Concurrent code execution in same `(user, notebook)` (`FR-GC-08`) | exists |
| `RequestAlreadyHandled` | 409 | Duplicate terminal code execution `request_id` (`FR-GC-08`) | exists |
| `EmptyScope` | 400 | Empty/omitted `active_source_ids` (Mindmap, Data Table, Drilldown) | exists |
| `SourceSnapshotInvalid` | 409 | Captured revision changed/deleted before drilldown or export | exists |
| `OperationNotFound` | 404 | Unknown source import/sync `operationId` | **new** |
| `ConnectionNotFound` | 404 | Unknown or non-owned Google Drive `connectionId` | **new** |
| `DestinationBlocked` | 422 | SSRF-blocked Web/Video URL destination (`FR-SI-01`) | **new** |
| `InvalidOAuthTicket` | 401 | Missing, expired, or replayed Drive OAuth start ticket or state (`D11`) | **new** |
| `ChartArtifactGone` | 410 | Chart invalidated by source deletion, chat clear, or notebook deletion (`FR-GC-08`) | **new** |
| `ChartArtifactNotFound` | 404 | Unknown chart artifact in notebook/message | **new** |
| `StudioDrilldownUnsupported` | 409 | Mindmap node/parent supporting sources are outside current `S_aktiv` (`FR-ST-09`) | **new** |
| `CancelNotAllowed` | 409 | Cancel of a mindmap/data table that is no longer `Queued` or `Running` (`C-03`) | **new** |

## Manifest Endpoints (`ENDPOINTS` in `packages/contracts/src/endpoints.ts`)

### Sources: Subset B Upload, Import, Rename, Delete & Re-Sync (`apps/api/src/sources/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `initSourceUploads` (extended) | `POST /api/notebooks/:notebookId/sources/uploads` | `{ files }` (now admits `.docx`, `.pptx`, `.mp3`, `.wav`, `.m4a`) | `200 { items }` |
| `importSource` | `POST /api/notebooks/:notebookId/sources/import` | `SourceImportRequestSchema` (`web` \| `video` \| `drive`) | `202 SourceImportAcceptedSchema` |
| `renameSource` | `PATCH /api/notebooks/:notebookId/sources/:sourceId` | `SourceRenameInputSchema` (`1–200` trimmed code points) | `200 SourceResponseSchema` |
| `deleteSource` | `DELETE /api/notebooks/:notebookId/sources/:sourceId` | — | `204` (`0 ms` retrieval staleness + invalidates charts/media) |
| `syncSource` | `POST /api/notebooks/:notebookId/sources/:sourceId/sync` | `SourceSyncRequestSchema` (`{ attempt_id }`) | `202 SourceSyncAcceptedSchema`; `409 SyncAlreadyInProgress` |
| `getSourceOperation` | `GET /api/notebooks/:notebookId/sources/:sourceId/operations/:operationId` | — | `200 { operation: SourceOperationDto }` |
| `getSourceMediaUrl` | `GET /api/notebooks/:notebookId/sources/:sourceId/media` | — | `200 { url }` (a fresh `/media/{capability}` URL for the active revision, as in v3.0; `409 SourceNotReady`) |

`getSourceContent` (`InspectorContentDto`) continues to return `viewer_kind`, `transcript` (`TranscriptSegmentView[]` with derived `display_time: "mm:ss"`), and `player` (`InspectorPlayerSchema`, pointing to `/media/{capability}`).

### Delegated Google Drive Connections (`apps/api/src/connections/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `listDriveConnections` | `GET /api/connections/google-drive` | — | `200 { connections, picker: { developer_key, app_id, client_id, scope: drive.file } | null }` (public identifiers only; the browser obtains its own token, `D11`) |
| `authorizeGoogleDrive` | `POST /api/connections/google-drive/authorize` | `{ return_to? }` | `201 { start_url, start_ticket, expires_at }` (API origin URL and separate opaque ticket; `D11`). `return_to` is a path on the frontend origin: it starts with a single `/` and contains no backslash, tab, CR, LF or NUL (`NFR-SEC-02`) |
| `revokeGoogleDrive` | `DELETE /api/connections/google-drive/:connectionId` | — | `204` |

### Studio Extensions (`apps/api/src/studio/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `createStudioArtifact` (extended) | `POST /api/notebooks/:notebookId/studio/artifacts` | accepts `plugin_type: "report" \| "mindmap" \| "data_table"` + `active_source_ids` + `params` + `request_id` | `202 { artifact }` |
| `cancelStudioArtifact` | `POST /api/notebooks/:notebookId/studio/artifacts/:artifactId/cancel` | — | `200 { artifact }` (mindmap/data table only, as in v3.0; `404 ArtifactNotFound` for reports) |
| `mindmapDrilldown` | `POST /api/notebooks/:notebookId/studio/artifacts/:artifactId/drilldown` | `MindmapDrilldownRequestSchema` (`{ node_id, active_source_ids, request_id?, output_language? }`) | `200 StudioDrilldownResponseSchema` (grounded chat turn persisted + returned; `409 StudioDrilldownUnsupported` if supporting sources outside `S_aktiv`) |
| `exportMindmap` | `POST /api/notebooks/:notebookId/studio/artifacts/:artifactId/export-mindmap` | `MindmapExportRequestSchema` (`{ format: "svg" \| "png", expanded_node_ids }`) | `200 StudioMindmapExportSceneSchema` (escaped SVG scene + dimensions for `svg` or `2x` Canvas `png`; `Cache-Control: private, no-store`) |

`getStudioArtifact` adds `unavailable: { code: "SourceChanged" | "Unauthorized", message }` and returns a generic title with `payload_json: null` for a mindmap/data table whose captured sources are gone; the list redacts those titles the same way (`FR-WM-04`, `NFR-EVAL-04`).

## Non-Manifest Redirect, Webhook & Binary Media/Export Endpoints (outside `ENDPOINTS`)

| Controller & Route | Auth | Behaviour & Required Headers (`FR-PL-01`) |
| :- | :- | :- |
| `POST /api/connections/google-drive/start` | `@Public()` (configured frontend `Origin` + single-use ticket) | Accepts a URL-encoded form field `ticket`, verifies `Origin` before atomically consuming `oauth_start_tickets`, sets `HttpOnly`, `SameSite=Lax` nonce cookie, writes `oauth_states`, and returns `303` to Google OAuth (`drive.readonly`). |
| `GET /api/connections/google-drive/callback` | `@Public()` (cookie + state) | Validates cookie + `oauth_states`, stores refresh token in Secret Manager, inserts `delegated_connections`, clears nonce cookie, `302` redirects to frontend `return_to`. A validated `access_denied` callback consumes the state and returns to the frontend with `drive=cancelled`. |
| `POST /webhooks/google-drive` | `@Public()` (channel + token hash) | Validates `X-Goog-Channel-ID` + `X-Goog-Channel-Token` against `source_sync_channels`, invokes `requestSourceSync(..., trigger: "webhook")` (`202` / `409 SyncAlreadyInProgress`). |
| `GET /media/:capability` | `@Public()` (signed HMAC capability, `30 min` TTL) | Verifies HMAC signature & expiry, checks notebook ownership + `Ready` + active revision **before and after** storage read, supports `Range` (`206`), sets `Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: cross-origin`, `Vary: Origin`. |
| `GET /api/notebooks/:notebookId/chat/messages/:messageId/charts/:artifactId` | `AuthGuard` + `NotebookOwnershipGuard` | Checks `chart_artifacts.state === 'published'` (`410 ChartArtifactGone` if invalidated) + provenance, reads object bytes, rechecks state, sets `Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: cross-origin`, `Vary: Origin`. |
| `POST /api/notebooks/:notebookId/studio/artifacts/:artifactId/export-table` | `AuthGuard` + `NotebookOwnershipGuard` | Re-checks live notebook/source access, exports `text/csv; charset=utf-8` (with UTF-8 BOM) or `.xlsx` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`) with `Cache-Control: private, no-store` and `Content-Disposition: attachment`. |
