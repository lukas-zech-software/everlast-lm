# Data Model: Platform Foundation & Walking Skeleton (Package 4.5.1)

**SRS IDs**: `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-PL-03` | **Plan**: [plan.md](plan.md)

No migration is added (design §7.5): the tables below already exist in `packages/db/migrations/0001_workspace.sql`.
Their TypeScript shapes come only from the generated file `packages/db/src/generated/db.ts` (`FR-PL-03`); contract
shapes come only from `packages/contracts`. Typed mappers in `packages/db/src/workspace/notebook-mappers.ts` are the
only place where one becomes the other.

## Entities

### User (`users`, `FR-WM-04`, `D22`)

| Column | Generated type | Rule |
| :- | :- | :- |
| `id` | `string` (UUID) | server-generated; never exposed in notebook DTOs |
| `issuer`, `subject` | `string` | identity key `UNIQUE (issuer, subject)` from the verified token |
| `email` | `string \| null` | stored for display/audit only, never used for identity |
| `created_at`, `updated_at` | `Generated<Timestamp>` | — |

`ensureUser(db, { issuer, subject, email })` inserts or updates the email only when it changed, then returns the id.

### Notebook (`notebooks`, `FR-WM-01`)

| Column | Generated type | Contract field (`NotebookDto`) | Rule |
| :- | :- | :- | :- |
| `id` | `string` | `id` | UUID v4, server-generated, immutable |
| `owner_id` | `string` | — (never exposed) | FK `users`, `ON DELETE CASCADE` |
| `title` | `string` | `title` | trimmed, 1–100 code points (contract `NotebookTitleInputSchema` + DB `CHECK`); default `Untitled notebook` |
| `created_at` | `Generated<Timestamp>` | `created_at` (ISO 8601 UTC string) | via `formatTimestamp(Date)` in the mapper |
| `updated_at` | `Generated<Timestamp>` | `updated_at` (ISO 8601 UTC string) | advanced on rename: `greatest(clock_timestamp(), created_at)` |

List order: `created_at DESC, id`.

### Notebook create request (`notebook_create_requests`, `FR-WM-01`)

`(owner_id, idempotency_key) → notebook_id`. A replay with the same key returns the same notebook; a replay after the
notebook was deleted answers `404 NotebookNotFound` and creates nothing.

### Source (`sources`, read-only here, `FR-WM-07`)

Only counted: `status IN ('Uploading', 'Processing', 'Ready')` occupies a slot; `Failed` does not. Upload, slot
reservation and dismissal are 4.5.2.

### Deletion (`cleanup_operations` + `jobs`, `FR-WM-01`)

| Column | Use |
| :- | :- |
| `cleanup_operations.id` | the `deletion_id` returned by `DELETE` |
| `owner_id`, `notebook_id`, `object_prefix` (`notebooks/<id>/`), `quiescent_after` | written in the delete transaction; payload-free |
| `status` | `Pending → Running → Purged` (worker-owned after creation) |
| `jobs` row | `kind = 'cleanup'`, `payload = { deletion_id }`, `status = 'Pending'` |

Deletion DTO: `{ deletion_id, status }` with `status` from the contract enum `DeletionStatusSchema`
(`Pending | Running | Purged`).

### Notebook quota (derived, `FR-WM-07`)

| Field | Source |
| :- | :- |
| `notebooks_used` | `count(notebooks WHERE owner_id = caller)` |
| `notebook_limit` | `100` (`MAX_NOTEBOOKS_PER_USER`) |
| `sources_used` | count of occupying sources in the notebook |
| `source_limit` | `MAX_SOURCES_PER_NOTEBOOK` (default 50, integer 50–300, else startup fails) |
| `max_source_bytes` | `200000000` |
| `max_source_words` | `500000` |

### Sign-in method (configuration, `FR-WM-04`, `D6`)

Not persisted. `SignInMethod` = `{ kind: "local" }` | `{ kind: "password", firebase }` | `{ kind: "oidc", provider_id, firebase }` |
`{ kind: "saml", provider_id, firebase }`, with `firebase = { api_key, auth_domain, tenant_id? }`.

### Workspace layout preference (browser only, `FR-UI-01`)

`localStorage["everlast.layout"] = { left_collapsed: boolean, right_collapsed: boolean }` (JSON, validated on read;
invalid → defaults). Defaults by viewport: `>= 1280 px` both open; `1024–1279 px` Studio collapsed; `< 1024 px` tabs
(Sources / Chat / Studio, Chat selected).

## State transitions

```text
Notebook:   (none) --create--> Active --rename--> Active
            Active --delete--> (row gone; FK cascade) + Deletion(Pending) + cleanup job
Deletion:   Pending --worker claims--> Running --objects purged--> Purged
Backend:    Starting --migrations--> Migrated --D16 sweeps--> Swept --listen--> Ready --SIGTERM--> Draining --> Stopped
```

## Transactions (adapter-owned, `CC-09`)

| Operation | Statements (one transaction) | Isolation guarantee |
| :- | :- | :- |
| create | `SELECT users … FOR UPDATE` → idempotency lookup → `count(notebooks)` → `INSERT notebooks` (+ `INSERT notebook_create_requests` when keyed) | owner row lock serialises a user's creates: never more than 100 (`FR-044`) |
| rename | `UPDATE notebooks SET title, updated_at WHERE id AND owner_id RETURNING *` | single statement |
| delete | owner lock → `SELECT notebooks … FOR UPDATE` → `max(upload_expires_at)` → `INSERT cleanup_operations` → `INSERT jobs` → `DELETE notebooks` | deletion record, job and cascade commit together or not at all |
| quota read | two counts in one read-only statement | — |
