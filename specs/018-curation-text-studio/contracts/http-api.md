# HTTP API Contract: Curation & Text Studio (Package 4.5.3)

**SRS IDs**: `FR-PL-01`, `FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-SI-02`, `FR-GC-04`, `FR-GC-05`, `FR-GC-07`, `FR-GC-09`, `FR-NM-01..04`, `FR-ST-10`, `FR-ST-11`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01/02`, `C-02`, `C-03` | **Plan**: [../plan.md](../plan.md)

All schemas live in `packages/contracts` (new domain files `preferences.ts`, `guides.ts`, `chat-control.ts`,
`notes.ts`, `studio.ts`; extended `notebooks.ts`, `workspace.ts`, `chat.ts`, `errors.ts`, `endpoints.ts`). The
legacy `package-v2-*.ts` schemas they replace are removed once no consumer remains; `C-03`
(`StudioGeneratorPlugin`, lifecycle) stays in its existing module, unchanged.

Every `:notebookId` route runs `AuthGuard` then `NotebookOwnershipGuard` before body parsing, validation or any
side effect (`403 Forbidden` foreign, `404 NotebookNotFound` missing/malformed; `FR-PL-01`, `FR-WM-04`). Schema
failures return `422 ValidationFailed` with the single envelope `{ error: { code, message, details? }, request_id }`.
Notes, messages and artifacts of another notebook answer `404` (no existence leak). Logs and error bodies carry
no source text, note content, prompts or model output (`NFR-SEC-01`).

## Error codes (`AppErrorCodeSchema`)

| Code | Status | Trigger | New? |
| :- | :- | :- | :- |
| `InvalidEmoji` | 422 | icon is not exactly one emoji grapheme cluster (`FR-WM-02`) | exists |
| `InvalidPreference` | 422 | unsupported language tag / theme / sort value (`FR-UI-02`) | exists |
| `GuideAdmissionLimited` | 429 | on-demand guide limit reached (`FR-SI-02`) | exists |
| `EmptyScope` | 400 | empty/omitted `active_source_ids` (overview, follow-ups, suggestions, reports, assistant) | exists |
| `InvalidScope` | 403 | source/note/message ID of another notebook in a scoped request | exists |
| `SourceNotReady` | 409 | non-`Ready` source in scope | exists |
| `SourceSnapshotInvalid` | 409 | captured revision changed before publication on a request path (overview, Note Assistant); jobs record `SourceChanged` in `failure_json` | exists |
| `SourceQuotaExceeded` | 409 | note conversion at `N_max` | exists |
| `SourceOversized` / `SourceOversizedWords` | 413 / 422 | combined note content over a per-source limit; no slot consumed | exists |
| `NoteNotFound` | 404 | unknown note in this notebook | **new** |
| `NoteReadOnly` | 409 | edit of a saved-response note | **new** |
| `RevisionConflict` | 409 | auto-save with a stale `revision` | **new** |
| `MessageNotFound` | 404 | save-note/feedback/follow-ups on a message that is not the caller's assistant message here | **new** |
| `ArtifactNotFound` | 404 | unknown Studio artifact | **new** |
| `RetryNotAllowed` | 409 | retry of a non-`Failed` artifact | **new** |
| `EmptyNoteContent` | 422 | conversion of empty/whitespace-only notes | **new** |
| `NotSavedResponse` | 409 | `convert-to-editable` on a note that is not a saved response (implementation decision, T032) | **new** |
| `ArtifactNotCompleted` | 409 | `convert-to-source` of a Studio artifact that is not a `Completed` report (implementation decision, T053) | **new** |
| `RetryableFailure` | 503 | model/embedding outage or unconfigured model (overview, follow-ups, suggestions, assistant) | exists |

Job failure codes (inside `failure_json`, not HTTP) are the existing `StudioFailureCodeSchema` values, unchanged:
`SourceChanged` (captured source deleted/replaced), `Unauthorized` (access revoked), `CitationValidationFailed`
(invalid citation or missing required section), `InsufficientEvidence`, `OutputTooLarge`, `TableBoundsExceeded`,
`GenerationError` (also the `D16` restart sweep), `Cancelled`.

## Endpoints

### Workspace & preferences (`apps/api/src/preferences/`, `apps/api/src/notebooks/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `listNotebooks` (extended) | `GET /api/notebooks` | — | `200 { notebooks: NotebookDto[] }` with `icon_emoji`, `icon_source`, `ready_source_count`, `is_pinned`, `last_opened_at` |
| `getNotebook` (extended) | `GET /api/notebooks/:notebookId` | — | `200` same fields |
| `setNotebookIcon` | `PATCH /api/notebooks/:notebookId/icon` | `{ icon_emoji }` | `200 { notebook }` (`icon_source: custom`, `updated_at` unchanged) |
| `recordNotebookOpened` | `POST /api/notebooks/:notebookId/opened` | — | `204` (sets `last_opened_at`, not `updated_at`) |
| `getNotebookPreferences` | `GET /api/notebooks/:notebookId/preferences` | — | `200 { preferences: { is_pinned, input_language, output_language, effective_output_language } }` |
| `patchNotebookPreferences` | `PATCH /api/notebooks/:notebookId/preferences` | `{ is_pinned?, input_language?, output_language? }` (≥ 1 field) | `200 { preferences }` |
| `getUserPreferences` | `GET /api/preferences` | — | `200 { preferences: { theme, input_language, output_language, supported_output_languages } }` |
| `patchUserPreferences` | `PATCH /api/preferences` | `{ theme?, input_language?, output_language? }` | `200 { preferences }` |

Effective output language: `explicit job language > notebook > user default > supported Accept-Language > en-US`.

### Source Guides (`apps/api/src/source-guides/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `getSourceGuide` | `GET /api/notebooks/:notebookId/sources/:sourceId/guide` | query `{ language? }` | `200 { guide: { status: "GuidePending" \| "GuideReady" \| "GuideFailed", language, revision, summary_md?, key_topics?, supporting_chunk_ids?, source_word_count? } }`; `429 GuideAdmissionLimited` for a limited new language variant; `409 SourceNotReady`; `404 SourceNotFound`; `422 RequestValidationError` for an unsupported `language`. A missing guide in the frozen primary language of `(source, revision)` is started without admission and answers `200 GuidePending` (v4.0 answered `202`); a missing variant in another language passes the per-notebook admission first. `GuideFailed` carries no upstream detail (`NFR-SEC-01`). |

The guide is read through a `C-02` singleton scope; it never changes the chat selection.

### Overview, chat configuration, follow-ups, feedback, save-note (`apps/api/src/chat-control/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `getNotebookOverview` | `POST /api/notebooks/:notebookId/overview` | `{ active_source_ids: uuid[≥1] }` | `200 { overview: { overview_md, starter_prompts[3–5, ≤ 120], supporting_chunk_ids, source_revisions, output_language, generated_at } }`; cached per scope key (notebook, sorted revisions, authorization, output language, pipeline parameters — stored as `cache_key`, never returned); invalid or `< 3` prompts → `503 RetryableFailure` (never padded) |
| `getChatConfiguration` | `GET /api/notebooks/:notebookId/chat/configuration` | — | `200 { configuration: { style, custom_instructions, response_length } }` |
| `patchChatConfiguration` | `PATCH /api/notebooks/:notebookId/chat/configuration` | `{ style, custom_instructions?, response_length }` | `200 { configuration }`; `422` keeps the previous row |
| `getMessageFollowUps` | `POST /api/notebooks/:notebookId/chat/messages/:messageId/follow-ups` | `{ active_source_ids }` | `200 { follow_ups: { text, supporting_chunk_ids }[0–3] }`: generated once per message and output language from the message's provenance snapshot, then filtered to chips supported by the current scope; `404 MessageNotFound` for user/unknown messages |
| `rateMessage` | `POST /api/notebooks/:notebookId/chat/messages/:messageId/feedback` | `{ rating: "up" \| "down", category?, comment? }` | `200 { feedback: { message_id, rating, category, comment, updated_at } }` (replaces); category required for `down`, forbidden for `up`; `GET …/chat` assistant messages carry the caller's `feedback: { rating, category } \| null` |
| `clearMessageRating` | `DELETE /api/notebooks/:notebookId/chat/messages/:messageId/feedback` | — | `204` |
| `saveMessageAsNote` | `POST /api/notebooks/:notebookId/chat/messages/:messageId/note` | `{ notebook_id, message_id }` (must equal path IDs) | `201 { note }` first time, `200 { note }` on replay (idempotent per user and message) |

`chat.ts` extends `VisibleChatMessageSchema` with `feedback: { rating, category } | null` for the caller. The chat
turn SSE contract is unchanged; the model applies the stored chat configuration and effective output language
(trusted length routing: enum-selected system guidance; custom instructions stay user-turn data).

### Notes (`apps/api/src/notes/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `listNotes` | `GET /api/notebooks/:notebookId/notes` | — | `200 { notes: NoteSummaryDto[] }` (by `display_order`) |
| `createNote` | `POST /api/notebooks/:notebookId/notes` | `{ title?, content_md? }` | `201 { note }` (`title` default `New note`) |
| `getNote` | `GET /api/notebooks/:notebookId/notes/:noteId` | — | `200 { note: NoteDto }` |
| `updateNote` | `PATCH /api/notebooks/:notebookId/notes/:noteId` | `{ title?, content_md?, revision }` | `200 { note }`; `409 RevisionConflict`, `409 NoteReadOnly` |
| `deleteNote` | `DELETE /api/notebooks/:notebookId/notes/:noteId` | — | `204` |
| `convertNoteToEditable` | `POST /api/notebooks/:notebookId/notes/:noteId/convert-to-editable` | — | `201 { note }` (manual copy, badges removed) |
| `convertNotesToSource` | `POST /api/notebooks/:notebookId/notes/convert-to-source` | `{ note_ids: uuid[≥1], request_id } \| { all: true, request_id }` (replay of `request_id` returns the same source) | `201 { source: SourceDto }` (`Ready`, `media_type: note_markdown`); `409 SourceQuotaExceeded`, `413/422` limits, `422 EmptyNoteContent` |
| `runNoteAssistant` | `POST /api/notebooks/:notebookId/notes/assistant` (SSE) | `{ note_ids: uuid[1–50], action: summarize \| outline \| related_ideas \| critique, active_source_ids: uuid[], request_id }` | `text/event-stream`: `status` (`converting`, `synthesizing`) → `final { messages, note_source_id }` or `error`. Validation (`422`), unknown notes (`404 NoteNotFound`), foreign scope (`403`) and an empty comparison scope for `related_ideas`/`critique` (`400 EmptyScope`) answer as JSON envelopes before the stream starts; conversion failures (`SourceQuotaExceeded`, `RetryableFailure`) and `SourceSnapshotInvalid` arrive as `error` events with no model call after a failed conversion. A `request_id` replay returns the published turn. |

`NoteDto`: `id`, `notebook_id`, `title`, `content_md`, `origin_type`, `read_only`, `source_message_id`,
`citations` (hydrated like chat citations, deleted sources → `"Source deleted"`), `display_order`, `revision`,
`created_at`, `updated_at`. Bodies are sanitized on save (raw HTML, `javascript:` and other unsafe link targets
removed). `related_ideas`/`critique` with empty `active_source_ids` → `400 EmptyScope` (UI prompts first);
`summarize`/`outline` ignore `active_source_ids`.

### Studio (`apps/api/src/studio/`)

| `ENDPOINTS` key | Method & path | Request | Success |
| :- | :- | :- | :- |
| `listStudioArtifacts` | `GET /api/notebooks/:notebookId/studio/artifacts` | — | `200 { artifacts: StudioArtifactSummaryDto[] }` (status, subtype, title, failure, progress) |
| `createStudioArtifact` | `POST /api/notebooks/:notebookId/studio/artifacts` | `{ plugin_type: "report", subtype, active_source_ids: uuid[≥1], custom_prompt?, request_id }` | `202 { artifact }` (`Queued`); replay of `request_id` returns the same artifact |
| `getStudioArtifact` | `GET /api/notebooks/:notebookId/studio/artifacts/:artifactId` | — | `200 { artifact: StudioArtifactDto }` (payload when `Completed`) |
| `deleteStudioArtifact` | `DELETE /api/notebooks/:notebookId/studio/artifacts/:artifactId` | — | `204` |
| `retryStudioArtifact` | `POST /api/notebooks/:notebookId/studio/artifacts/:artifactId/retry` | `{ active_source_ids, request_id }` | `202 { artifact }` (new attempt); `409 RetryNotAllowed` |
| `convertArtifactToSource` | `POST /api/notebooks/:notebookId/studio/artifacts/:artifactId/convert-to-source` | `{ request_id }` | `201 { note, source }` (save as a read-only `saved_response` note keyed by the artifact ID, then `FR-NM-03`; `request_id` replay returns the same source); `409 ArtifactNotCompleted`, `409 SourceSnapshotInvalid` (a cited source changed), `409 SourceQuotaExceeded` |
| `getReportSuggestions` | `POST /api/notebooks/:notebookId/studio/report-suggestions` | `{ active_source_ids }` | `200 { state: "SuggestionsLoading" }` \| `{ state: "SuggestionsReady", suggestions: { title, description, prompt_template }[3–4] }` \| `{ state: "SuggestionsUnavailable", reason }`; guides of the captured revisions are read in any language (Ready preferred) and no on-demand guide is started (missing/pending → Loading, not cached; failed, invalid output, timeout `3.0 s` or no model → Unavailable); in-process scope-key cache (D16) |

Only `plugin_type: report` is accepted in 4.5.3 (`422` otherwise); other registered plugins get endpoints in
4.5.4/4.5.5. `request_id` replays of submit and retry return the artifact the first request created (unique key
`(owner_id, notebook_id, request_id)`, migration `0016`); retry is allowed only from `Failed`. There is no cancel
route. A missing required section composed by the model is refused as `InsufficientEvidence` (never padded); a
published payload that fails validation is `CitationValidationFailed`. `custom_prompt` is required for `custom`/`dynamic` (`1–5,000` code points) and rejected otherwise.
