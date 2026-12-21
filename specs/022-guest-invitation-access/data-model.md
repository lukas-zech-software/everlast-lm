# Data Model: Guest Invitation & Time-Limited Demo Access (Package 4.5.8)

**Traceability**: `FR-GA-01..06`, `FR-WM-04`, `FR-WM-07`, `FR-PL-03`, `NFR-SEC-01`, `NFR-SEC-02`, `C-02`, `C-03`, `D1`, `D3`, `D4`, `D31`.

All relational entities live in the single `europe-west4` Cloud SQL PostgreSQL database via additive migration **`packages/db/migrations/0002_guest_access.sql`** (preserving the v4.5 baseline `0001_baseline.sql` and Kysely type generation under `FR-PL-03`). Pre-wake metadata lives in the existing `europe-west4` GCS workspace bucket under the private `guest-gate/` prefix.

---

## 1. PostgreSQL Schema Extensions (`0002_guest_access.sql`)

### 1.1 Extended `users` Table (`FR-GA-01`, `FR-GA-02`, `FR-GA-03`)

Existing columns (`id`, `issuer`, `subject`, `email`, `created_at`, `updated_at`) remain unchanged. Additive columns with safe defaults keep all existing owner rows unaffected:

| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `account_type` | `text` | `NOT NULL DEFAULT 'owner' CHECK (account_type IN ('owner', 'guest'))` | Distinguishes standard admin-created owners from time-limited guest accounts |
| `guest_status` | `text` | `NULL CHECK (guest_status IS NULL OR guest_status IN ('provisioned', 'active', 'locked'))` | Guest lifecycle state (`NULL` iff `account_type = 'owner'`) |
| `guest_label` | `text` | `NULL CHECK (guest_label IS NULL OR char_length(guest_label) BETWEEN 1 AND 120)` | Owner-only internal label (e.g. `"demo-acme"`); **never** returned to guest clients (`FR-GA-06`) |
| `guest_activated_at` | `timestamptz` | `NULL` | UTC timestamp when invitation was atomically redeemed |
| `guest_expires_at` | `timestamptz` | `NULL` | Authoritative session expiry (`guest_activated_at + session_duration`) |
| `guest_locked_at` | `timestamptz` | `NULL` | UTC timestamp when guest transitioned permanently to `locked` |
| `disclaimer_accepted` | `boolean` | `NOT NULL DEFAULT false` | Persisted legal/tracking disclaimer flag (`FR-GA-03`) |
| `disclaimer_accepted_at` | `timestamptz` | `NULL` | UTC timestamp of explicit acknowledgement |
| `disclaimer_version` | `text` | `NULL CHECK (disclaimer_version IS NULL OR char_length(disclaimer_version) BETWEEN 1 AND 32)` | Version string of the acknowledged disclaimer (e.g. `"v1"`) |

**Table Check Invariants**:
- `(account_type = 'owner') = (guest_status IS NULL)`
- `disclaimer_accepted = false OR (disclaimer_accepted_at IS NOT NULL AND disclaimer_version IS NOT NULL)`
- `guest_status <> 'active' OR (guest_activated_at IS NOT NULL AND guest_expires_at IS NOT NULL)`
- `guest_status <> 'locked' OR guest_locked_at IS NOT NULL`

**State Machine (`guest_status`)**:
```text
provisioned ──(atomic redemption: FR-GA-01)──► active ──(expires_at reached OR owner revoke: FR-GA-02)──► locked (terminal)
provisioned ──(owner revoke before use)─────────────────────────────────────────────────────────────────► locked (terminal)
```
No transition out of `locked` is permitted. Deleting a locked guest account is out of scope; all guest notebooks, sources, chats, notes, and Studio artifacts remain persisted with `owner_id = users.id`.

---

### 1.2 New `guest_invitations` Table (`FR-GA-01`, `FR-GA-02`)

| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY` | Stable invitation identifier |
| `guest_user_id` | `uuid` | `NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT` | Strict 1:1 binding to one pre-provisioned guest account |
| `code_hash` | `text` | `NOT NULL UNIQUE CHECK (code_hash ~ '^[0-9a-f]{64}$')` | Lowercase hex SHA-256 digest of the raw activation code (plaintext never stored) |
| `session_duration_hours` | `integer` | `NOT NULL DEFAULT 24 CHECK (session_duration_hours BETWEEN 1 AND 168)` | Session lifetime starting at redemption (`FR-GA-02`) |
| `invite_expires_at` | `timestamptz` | `NOT NULL` | Deadline before first use (default `now() + 7 days`, `FR-GA-01`) |
| `status` | `text` | `NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'redeemed', 'expired', 'revoked', 'invalidated'))` | Invitation lifecycle |
| `redeemed_at` | `timestamptz` | `NULL` | Set atomically on single-use redemption |
| `invalidated_at` | `timestamptz` | `NULL` | Set on expiry, lockout, or owner revocation |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Creation timestamp |

**State Machine (`guest_invitations.status`)**:
```text
pending ──(redeem before invite_expires_at)──► redeemed ──(session expiry / revoke)──► invalidated (terminal)
pending ──(now >= invite_expires_at)─────────► expired (terminal)
pending ──(owner revoke)─────────────────────► revoked (terminal)
```

---

### 1.3 New `guest_sessions` Table (`FR-GA-01`, `FR-GA-02`)

| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY` | Session ID embedded as `sid` in the signed `everlast_gst_v1.*` bearer token |
| `guest_user_id` | `uuid` | `NOT NULL REFERENCES users(id) ON DELETE RESTRICT` | Linked guest account |
| `invitation_id` | `uuid` | `NOT NULL REFERENCES guest_invitations(id) ON DELETE RESTRICT` | Originating invitation |
| `issued_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Token issuance time |
| `expires_at` | `timestamptz` | `NOT NULL` | Equal to `users.guest_expires_at` |
| `revoked_at` | `timestamptz` | `NULL` | Set immediately on expiry lockout or owner revocation |
| `last_seen_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Updated (throttled) for audit visibility |

Index: `CREATE INDEX guest_sessions_active_idx ON guest_sessions (guest_user_id) WHERE revoked_at IS NULL;`

---

### 1.4 New `guest_quota_ledgers` Table (`FR-GA-05`, Q1 → A)

One row per guest account, created atomically alongside the guest user by `scripts/guest-admin.mjs`. Locked via `SELECT ... FOR UPDATE` on every quota check/reservation/settlement.

| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `guest_user_id` | `uuid` | `PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT` | 1:1 with guest account |
| `max_ai_requests` | `integer` | `NOT NULL DEFAULT 30 CHECK (max_ai_requests > 0)` | Lifetime AI request cap |
| `max_total_tokens` | `integer` | `NOT NULL DEFAULT 200000 CHECK (max_total_tokens > 0)` | Lifetime cumulative input + output token cap |
| `max_output_tokens_per_call` | `integer` | `NOT NULL DEFAULT 2048 CHECK (max_output_tokens_per_call BETWEEN 64 AND 8192)` | Hard per-call model output ceiling |
| `max_prompt_chars` | `integer` | `NOT NULL DEFAULT 2000 CHECK (max_prompt_chars BETWEEN 100 AND 20000)` | Per-request prompt limit (trimmed Unicode code points) |
| `max_notebooks` | `integer` | `NOT NULL DEFAULT 3 CHECK (max_notebooks BETWEEN 1 AND 100)` | Tighter `FR-WM-07` override |
| `max_sources_per_notebook` | `integer` | `NOT NULL DEFAULT 5 CHECK (max_sources_per_notebook BETWEEN 1 AND 50)` | Tighter `FR-WM-07` override |
| `max_source_bytes` | `bigint` | `NOT NULL DEFAULT 10000000 CHECK (max_source_bytes BETWEEN 1024 AND 200000000)` | 10 MB inclusive per source |
| `max_source_words` | `integer` | `NOT NULL DEFAULT 50000 CHECK (max_source_words BETWEEN 100 AND 500000)` | 50,000 extracted words inclusive per source |
| `requests_used` | `integer` | `NOT NULL DEFAULT 0 CHECK (requests_used >= 0)` | Settled AI requests consumed |
| `tokens_used` | `bigint` | `NOT NULL DEFAULT 0 CHECK (tokens_used >= 0)` | Settled cumulative input + output tokens |
| `active_reservations` | `integer` | `NOT NULL DEFAULT 0 CHECK (active_reservations >= 0)` | Currently in-flight reserved AI slots |
| `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Last ledger update |

---

### 1.5 New `guest_quota_reservations` Table (`FR-GA-05`, `D16`)

Tracks individual in-flight AI reservations so concurrent calls serialize cleanly, upstream failures release unused slots, and `D16` startup sweeps recover orphaned reservations after a process crash.

| Column | Type | Constraints / Default | Purpose |
| :--- | :--- | :--- | :--- |
| `id` | `uuid` | `PRIMARY KEY` | Reservation ID returned to the caller |
| `guest_user_id` | `uuid` | `NOT NULL REFERENCES guest_quota_ledgers(guest_user_id) ON DELETE RESTRICT` | Owning guest ledger |
| `feature` | `text` | `NOT NULL` | Bounded feature enum (`chat`, `source_guide`, `overview`, `follow_ups`, `report_suggestions`, `notes_assistant`, `topic_emoji`, `ingestion`, `code_execution`, Studio types) |
| `status` | `text` | `NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'released'))` | Reservation lifecycle |
| `input_tokens` | `integer` | `NOT NULL DEFAULT 0 CHECK (input_tokens >= 0)` | Reconciled input tokens on settlement |
| `output_tokens` | `integer` | `NOT NULL DEFAULT 0 CHECK (output_tokens >= 0)` | Reconciled output tokens on settlement |
| `created_at` | `timestamptz` | `NOT NULL DEFAULT now()` | Reservation start |
| `settled_at` | `timestamptz` | `NULL` | Settlement or release timestamp |

Index: `CREATE INDEX guest_quota_reservations_open_idx ON guest_quota_reservations (guest_user_id, created_at) WHERE status = 'reserved';`

---

## 2. GCS Pre-Wake Metadata Objects (`europe-west4`, `FR-GA-04`, `D3`, `D31`)

Stored in the existing `GCS_WORKSPACE_BUCKET` under the private `guest-gate/` prefix (never exposed via signed URLs; accessed exclusively by `everlast-api-sa` and owner CLI `scripts/guest-admin.mjs`).

### 2.1 Pre-Wake Invitation Manifest
- **Path**: `guest-gate/invitations/<sha256(code)>.json`
- **Schema**:
  ```json
  {
    "schema_version": 1,
    "invitation_id": "<uuid>",
    "guest_user_id": "<uuid>",
    "status": "pending",
    "invite_expires_at": "2026-12-28T18:00:00.000Z"
  }
  ```
- **Lifecycle**: Created by `scripts/guest-admin.mjs create`; overwritten with `status: "redeemed"` (or deleted) immediately after DB redemption commits in `POST /guest/redeem`; deleted/marked `revoked` on `scripts/guest-admin.mjs revoke`.

### 2.2 Guest Revocation Tombstone
- **Path**: `guest-gate/revoked/<guest_user_id>.json`
- **Schema**:
  ```json
  {
    "schema_version": 1,
    "guest_user_id": "<uuid>",
    "revoked_at": "2026-12-22T12:00:00.000Z",
    "reason": "expired"
  }
  ```
- **Lifecycle**: Written immediately on owner revocation (`scripts/guest-admin.mjs revoke`) and on automated expiry lockout so a revoked/locked guest token can never wake a paused Cloud SQL instance.

### 2.3 Activity Watermark
- **Path**: `guest-gate/activity/last-active.json`
- **Schema**:
  ```json
  {
    "schema_version": 1,
    "last_activity_at": "2026-12-21T18:45:00.000Z"
  }
  ```
- **Lifecycle**: Updated (throttled to ≤ 1 write per 60 seconds) by `everlast-api` on authenticated traffic and by `apps/worker` when completing jobs; read by `POST /internal/idle-check` to decide whether the 30-minute idle threshold has elapsed.

---

## 3. Signed Guest Session Token Format (`FR-GA-01`, `FR-GA-02`, `NFR-SEC-01`)

- **Wire format**: `everlast_gst_v1.<base64url(JSON payload)>.<base64url(HMAC-SHA256(key, "everlast_gst_v1." + payload))>`
- **Payload**:
  ```json
  {
    "v": 1,
    "sid": "<guest_sessions.id uuid>",
    "uid": "<users.id uuid>",
    "iat": 1797875100,
    "exp": 1797961500
  }
  ```
- **Security properties**:
  - Constant-time HMAC verification (`crypto.timingSafeEqual`).
  - Prefix `everlast_gst_v1.` cleanly distinguishes guest session tokens from RS256 Identity Platform JWTs and enables deterministic telemetry masking (`packages/telemetry/src/content-mode.ts`).
  - Contains zero PII (only opaque internal UUIDs and epoch seconds).
