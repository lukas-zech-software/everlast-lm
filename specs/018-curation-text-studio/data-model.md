# Data Model: Knowledge Curation & Text Studio (Package 4.5.3)

**Feature**: [spec.md](spec.md) · **Research**: [research.md](research.md) (R4, R5)

PostgreSQL (`D1`, `D16`). Tables below are either **kept** (already column-typed) or **recreated** by
`packages/db/migrations/0015_v45_curation.sql` with typed columns (R5; destructive, no data kept, `DEV-08`).
Every row crossing the API boundary is mapped by a typed function in `packages/db/src/<feature>/*-mappers.ts`
to its contract DTO (`FR-PL-03`). Text limits count Unicode code points after trimming (Constitution II).
`C-01`, `C-02`, `C-03` are unchanged.

## Workspace & preferences (`FR-WM-02`, `FR-WM-03`, `FR-UI-02`, `FR-GC-07`)

### `notebook_v2_metadata` — kept

| Column | Type | Rule |
| :- | :- | :- |
| `notebook_id` | uuid PK → `notebooks` (cascade) | one row per notebook |
| `icon_emoji` | text | exactly one emoji grapheme cluster; default `📓` |
| `icon_source` | text | `default` → `topic` → `custom`; `custom` is never overwritten by the selector |
| `topic_selection_attempted` | boolean | selector runs at most once per notebook (first `Ready` source) |
| `note_order_counter` | integer | allocates `notes.display_order` |

Derived (not stored): `ready_source_count` (count of `Ready` sources); `notebooks.updated_at` is touched on a
`Ready` source, note or artifact change; never on open.

### `user_preferences` — recreated

| Column | Type | Rule |
| :- | :- | :- |
| `user_id` | uuid PK → `users` | |
| `theme` | text | `light` \| `dark` \| `system` (default `system`) |
| `input_language` | text | `auto` or a supported BCP-47 tag (default `auto`) |
| `output_language` | text null | one of the 40 supported tags; null → browser locale → `en-US` |
| `updated_at` | timestamptz | |

### `notebook_user_preferences` — recreated

| Column | Type | Rule |
| :- | :- | :- |
| `notebook_id`, `user_id` | uuid PK pair | Owner-only in v1–v5 |
| `is_pinned` | boolean default false | pinned notebooks sort first |
| `last_opened_at` | timestamptz null | `recent` sort; falls back to `notebooks.created_at` |
| `input_language` | text null | notebook language (Owner) |
| `output_language` | text null | notebook language (Owner) |
| `updated_at` | timestamptz | |

### `chat_configurations` — recreated

| Column | Type | Rule |
| :- | :- | :- |
| `notebook_id`, `user_id` | uuid PK pair | personal per notebook |
| `style` | text | `default` \| `learning_guide` \| `analyst` \| `custom` |
| `custom_instructions` | text null | `1–5,000` code points; required iff `style = custom` |
| `response_length` | text | `default` \| `longer` \| `shorter` |
| `updated_at` | timestamptz | |

States: `DefaultConfig ↔ CustomConfigured`. A rejected save leaves the row unchanged.

## Context intelligence (`FR-SI-02`, `FR-GC-04`, `FR-GC-05`, `FR-GC-09`)

### `source_guides` — recreated

| Column | Type | Rule |
| :- | :- | :- |
| `notebook_id` | uuid → `notebooks` (cascade) | |
| `source_id`, `revision` | uuid, integer → `source_revisions` (cascade) | PK with `output_language` |
| `output_language` | text | one of the 40 tags |
| `status` | text | `GuidePending` → `GuideReady` \| `GuideFailed` |
| `summary_md` | text null | `≤ 350` words (`DEV-07`); one sentence when the source has `< 50` words |
| `key_topics` | jsonb (string[]) null | `1–10` items (`≤ 3` below 50 words), each `≤ 60` code points |
| `supporting_chunk_ids` | jsonb (uuid[]) null | every ID is a `C-01` chunk of `(source_id, revision)` |
| `source_word_count` | integer | validation metadata only (default `0`) |
| `ready_at`, `generated_at` | timestamptz null | observed `Ready` transition and generation time (latency evidence, `Gate v2.0 #1`) |
| `failure_code` | text null | sanitized; no content |
| `updated_at` | timestamptz | |

A `GuideReady` row requires `summary_md` (CHECK). Whether a guide was started on `Ready` or on demand is recorded by
the `guide_admissions` ledger, not by a column here (implementation decision, T014).

`guide_admissions` and `guide_primary_languages` (migration `0012`) are **kept**: per-notebook on-demand ledger
(`2` concurrent, `20` starts per rolling hour, configurable) and the frozen primary language per source/revision.

Writes are fenced (T041): `saveSourceGuide` inserts only while the source is `Ready` at exactly that `revision`
(`INSERT … SELECT … FROM sources`), so a guide of a replaced or deleted revision is never stored. Restart sweeps
(`D16`, before listening): `sweepOrphanedSourceGuides` deletes `GuidePending` rows of a stopped process and
`recoverOnDemandGuides` closes open admissions, keeping `started_at` in the rolling hour. The primary language is
the Owner's background effective language (notebook > user > `en-US`, no browser locale) at the first claim.

### `notebook_overviews` — recreated

| Column | Type | Rule |
| :- | :- | :- |
| `cache_key` | text PK | hash of notebook, sorted `(source_id, revision)` set, authorization key, output language |
| `notebook_id` | uuid → `notebooks` (cascade) | |
| `authorization_key` | text | effective authorization (Owner in v1–v5) |
| `output_language` | text | one of the 40 tags |
| `source_revisions` | jsonb (`{ source_id, revision }[]`) | the cached scope |
| `generation_parameters` | jsonb | model parameters recorded with the cache entry |
| `overview_md` | text | grounded overview |
| `starter_prompts` | jsonb (string[]) | `3–5` items, each `≤ 120` characters |
| `supporting_chunk_ids` | jsonb (uuid[]) | all within the cached scope |
| `generated_at`, `updated_at` | timestamptz | |

States: `NoSourcesEmptyState` → `GeneratingOverview` → `OverviewReady` (client view state; only ready rows are stored).

### `message_followups` — recreated

| Column | Type | Rule |
| :- | :- | :- |
| `notebook_id` | uuid → `notebooks` (cascade) | |
| `user_id` | uuid → `users` (cascade) | |
| `message_id` | uuid (no FK) | latest assistant message; `Clear chat` deletes the thread's rows in the same transaction |
| `output_language` | text | |
| `source_revisions` | jsonb (`{ source_id, revision }[]`) | snapshot of the scope the chips were generated for |
| `followups` | jsonb (`{ text, supporting_chunk_ids[] }[]`) | `0–3`, text `≤ 100` characters |
| `generated_at`, `updated_at` | timestamptz | PK (`notebook_id`, `user_id`, `message_id`, `output_language`) |

Chips whose `supporting_chunk_ids` are outside the current `C-02` scope are dropped before display.

### `message_feedback` — recreated

| Column | Type | Rule |
| :- | :- | :- |
| `notebook_id`, `user_id`, `message_id` | uuid PK triple | one record per user and message; `message_id` has no FK (checked against the caller's visible chat; `Clear chat` deletes) |
| `rating` | text | `up` \| `down` |
| `category` | text null | `hallucination` \| `wrong_citation` \| `incomplete` \| `other`; present iff `rating = down` (CHECK) |
| `comment` | text null | `0–1,000` code points |
| `created_at`, `updated_at` | timestamptz | re-rating replaces; clicking the active thumb deletes |

States: `Unrated ↔ RatedUp ↔ RatedDown`.

## Notes (`FR-NM-01..04`)

### `notes` — kept

| Column | Type | Rule |
| :- | :- | :- |
| `id` | uuid PK | |
| `notebook_id`, `owner_id` | uuid | Owner-only in v1–v5 |
| `title` | text | `1–200` code points; default `New note` |
| `content_md` | text | `0–100,000` words; raw HTML and unsafe link targets removed on save |
| `origin_type` | text | `manual` \| `saved_response` |
| `source_message_id` | uuid null | saved responses: unique per `(owner_id, source_message_id)` (idempotency) |
| `origin_note_id` | uuid null | editable copy of a saved response |
| `citations_json` | jsonb (`Citation[]`) | copied at save; independent of chat deletion |
| `display_order` | integer | ascending order for conversion and list |
| `revision` | integer | optimistic concurrency for auto-save (`RevisionConflict`) |
| `created_at`, `updated_at` | timestamptz | |

`read_only` is derived: `origin_type = saved_response`. States: `Drafting → Saved → Deleted`; saved responses
are `SavedReadOnly`; `Convert to editable` creates a `manual` copy without verified badges.

### `note_source_provenance` — kept

| Column | Type | Rule |
| :- | :- | :- |
| `source_id` | uuid PK → `sources` (cascade) | `media_type: note_markdown` source |
| `notebook_id` | uuid | |
| `origin_key` | text | hash of sorted `(note_id, revision)`; reuse key for `FR-NM-04` |
| `origin_notes` | jsonb (`{ note_id, revision, title }[]`) | in `display_order` |
| `origin_citations` | jsonb (`Citation[]`) | provenance only; not cited by new answers |
| `created_at` | timestamptz | |

States: `Note → IngestingAsSource → SourceReady` (the source follows the v1 lifecycle; slot reserved atomically).

## Studio (`FR-ST-10`, `FR-ST-11`, `C-03`)

### `studio_artifacts` — kept (one additive column)

| Column | Type | Rule |
| :- | :- | :- |
| `id` | uuid PK | |
| `notebook_id`, `owner_id` | uuid | |
| `plugin_type` | text | `report` in this package (others registered, API in 4.5.4/4.5.5) |
| `subtype` | text | `briefing_doc` \| `study_guide` \| `faq` \| `timeline` \| `dynamic` \| `custom` |
| `status` | text | `Queued → Running → Completed \| Failed \| Cancelled` (`C-03`) |
| `title` | text | |
| `params_json` | jsonb | `{ custom_prompt? }` (`1–5,000` code points) |
| `payload_json` | jsonb null | `{ content_md, citations, sections }` when `Completed` |
| `source_revisions_snapshot` | jsonb | sorted `(source_id, revision)` captured at submission |
| `output_language` | text null | effective language at submission |
| `failure_json` | jsonb null | `{ code, message }` with `code` from the existing `StudioFailureCodeSchema` (e.g. `SourceChanged`, `CitationValidationFailed`, `InsufficientEvidence`, `GenerationError`) |
| `progress_json` | jsonb null | Running substate |
| `attempt`, `retry_of` | integer, uuid null | Retry creates a new attempt with fresh authorization and scope |
| `lease_token`, `lease_expires_at`, `version`, `seq` | | runner fencing (unchanged) |
| `request_id` | uuid null | **added by `0016_studio_request_id.sql`** (T052): client replay key of submit/retry, unique per `(owner_id, notebook_id, request_id)` when set |
| `created_at`, `updated_at` | timestamptz | |

Required report sections (by `subtype`): `briefing_doc` → `executive_summary`, `core_themes`, `key_takeaways`,
`quotes`; `study_guide` → `topic_review`, `short_answer_questions`, `answer_key`, `essay_questions`, `glossary`;
`faq` → ≥ 1 question/answer; `timeline` → `events`, `cast_of_characters` (`events` may state "no dated events").

### Report suggestions — cache, no table

Suggestions (`3–4` × `{ title, description, prompt_template }`) are cached in the API process per scope key
(notebook, source revisions, authorization, output language), as in v4.0. Losing them on restart only costs a
regeneration (`D16`).

## Relationships

- `notebooks` 1—1 `notebook_v2_metadata`; 1—n `notes`, `studio_artifacts`, `source_guides`, `notebook_overviews`.
- `users` 1—1 `user_preferences`; `(notebook, user)` 1—1 `notebook_user_preferences`, `chat_configurations`.
- `chat_messages` 1—n `message_feedback` (per user), `message_followups`.
- `notes` n—m `sources` via `note_source_provenance.origin_notes` (provenance only; later note edits do not alter the source).
- Deleting a notebook cascades to every table above (existing cleanup, `FR-WM-01`).
