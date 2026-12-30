# HTTP API & Error Contracts: Guest Invitation & Demo Access (Package 4.5.8)

**Traceability**: `FR-GA-01..06`, `FR-PL-01`, `FR-PL-03`, `NFR-SEC-01`, `NFR-SEC-02`, `D26`, `D32`.

All schemas live once in `packages/contracts/src/guest.ts` (exported from `@everlast-lm/contracts`) and are registered in `packages/contracts/src/endpoints.ts` so backend controllers and the Next.js API client stay type-locked (`FR-PL-03`).

---

## 1. Error Codes Added to `AppErrorCodeSchema` (`packages/contracts/src/errors.ts`)

| Code | HTTP Status | When Returned | Envelope `details` (optional, content-free) |
| :--- | :--- | :--- | :--- |
| `GuestInvitationInvalid` | `403` | Activation code missing, malformed, unknown, expired, revoked, already redeemed, or bound to a locked guest account (non-enumerating) | `{ contact_email }` |
| `GuestSessionExpired` | `401` | Guest session reached `expires_at`, account is `locked`, or session was revoked by owner | `{ contact_email }` |
| `DisclaimerRequired` | `403` | Guest with `disclaimer_accepted = false` calls any workspace API | `{}` |
| `GuestQuotaExceeded` | `429` | Guest reached lifetime AI request cap or cumulative token budget | `{ requests_used, max_requests, tokens_used, max_tokens, contact_email }` |
| `GuestPromptTooLong` | `422` | Guest chat/AI prompt exceeds `max_prompt_chars` (default 2,000 trimmed Unicode code points) | `{ max_prompt_chars }` |
| `GuestAccountRestricted` | `403` | Guest calls an owner-only account management endpoint (e.g., `GET/PATCH /api/preferences`) | `{}` |
| `GuestRateLimited` | `429` | Public `/guest/wake` or `/guest/redeem` rate limit exceeded for caller IP | `{ retry_after_seconds }` |

Existing `ServiceUnavailable` (`503`) is returned on standard workspace routes while `DatabaseLifecycle` is `paused` or `starting`, with `details: { environment_state: "paused" | "starting" }`.

---

## 2. Public & Guest Endpoints (`apps/api/src/guest/guest.controller.ts`)

### `GET /guest/config` (`@Public()`, works while DB paused)
- **Purpose**: Allows `apps/web` to discover whether guest access is enabled and obtain the configured owner contact email even while Cloud SQL is paused (`FR-GA-06`).
- **Response (`200`)**:
  ```json
  {
    "enabled": true,
    "contact_email": "owner@example.com"
  }
  ```

### `POST /guest/wake` (`@Public()`, rate-limited, works while DB paused)
- **Purpose**: Pre-wake authorization gate and idempotent Cloud SQL wake trigger (`FR-GA-04`, `D32`). Never opens a DB connection before validating the caller.
- **Request**:
  - Either body `{ "code": "<activation_code>" }` (validates `SHA-256(code)` against `guest-gate/invitations/<hash>.json`),
  - OR `Authorization: Bearer <everlast_gst_v1.*>` (validates HMAC + `exp` + absence of `guest-gate/revoked/<uid>.json`),
  - OR `Authorization: Bearer <owner_id_token>` (verifies Identity Platform RS256 token via Google public certs).
- **Responses**:
  - `200 OK`: `{ "state": "ready" }` — DB is already awake, migrated, and swept.
  - `202 Accepted`: `{ "state": "starting", "poll_after_seconds": 4 }` — startup triggered (or joined existing in-flight startup), or Cloud SQL already reports a running instance but the database cannot be used yet (`T055`). A start took 3 to 4 minutes on `dev`.
  - `401 GuestSessionExpired`: invalid/expired/revoked guest token (0 Cloud SQL calls).
  - `403 GuestInvitationInvalid`: unknown/expired/used/malformed code (0 Cloud SQL calls).
  - `429 GuestRateLimited`: IP rate limit exceeded (0 Cloud SQL calls).
  - `503 ServiceUnavailable`: Cloud SQL Admin API reported startup failure; includes `contact_email`.

### `POST /guest/redeem` (`@Public()`, rate-limited, requires DB `ready`)
- **Purpose**: Atomically consumes a one-time invitation code, activates the pre-provisioned guest account (`provisioned → active`), sets `guest_expires_at = activated_at + session_duration_hours`, creates a `guest_sessions` row, invalidates the GCS pre-wake manifest, and returns a signed `everlast_gst_v1.*` token (`FR-GA-01`, `FR-GA-02`).
- **Request Body**: `{ "code": "<activation_code>" }`
- **Response (`200 OK`)**:
  ```json
  {
    "session_token": "everlast_gst_v1.<payload>.<sig>",
    "server_now": "2026-12-21T18:50:00.000Z",
    "expires_at": "2026-12-22T18:50:00.000Z",
    "session_duration_hours": 24,
    "disclaimer_accepted": false,
    "disclaimer_version": "v1",
    "contact_email": "owner@example.com",
    "quota": {
      "requests_used": 0,
      "max_requests": 30,
      "tokens_used": 0,
      "max_tokens": 200000,
      "max_output_tokens_per_call": 2048,
      "max_prompt_chars": 2000,
      "max_notebooks": 3,
      "max_sources_per_notebook": 5,
      "max_source_bytes": 10000000,
      "max_source_words": 50000,
      "exhausted": false
    }
  }
  ```
- **Errors**: `403 GuestInvitationInvalid` (concurrent loser, reused, expired, unknown, locked), `429 GuestRateLimited`, `503 ServiceUnavailable` (`environment_state: "paused" | "starting"`).
- **Security**: Raw `code` is never logged (`packages/telemetry/src/content-mode.ts` masks it); response never returns guest email, username, `guest_label`, or internal `subject` (`FR-GA-06`).

### `GET /guest/session` (`AuthGuard` + `@AllowBeforeDisclaimer()`)
- **Purpose**: Restores active guest session status, server-authoritative clock (`server_now`, `expires_at`), disclaimer status, and live quota usage (`FR-GA-02`, `FR-GA-03`, `FR-GA-06`).
- **Response (`200 OK`)**: Same shape as `POST /guest/redeem` **without** `session_token` (plus `disclaimer_accepted_at: string | null`).
- **Errors**: `401 GuestSessionExpired` (locks expired guest account and invalidates invitation/sessions atomically).

### `POST /guest/disclaimer/accept` (`AuthGuard` + `@AllowBeforeDisclaimer()`)
- **Purpose**: Persists explicit guest acknowledgement of the Welcome & Legal/Tracking Disclaimer (`FR-GA-03`).
- **Request Body**:
  ```json
  {
    "acknowledged": true,
    "disclaimer_version": "v1"
  }
  ```
  Validation: `acknowledged` MUST be literal `true`; `disclaimer_version` MUST match the active disclaimer version (`"v1"`).
- **Response (`200 OK`)**:
  ```json
  {
    "disclaimer_accepted": true,
    "disclaimer_accepted_at": "2026-12-21T18:51:12.000Z",
    "disclaimer_version": "v1"
  }
  ```
- **Idempotency**: Calling again when already accepted preserves the original `disclaimer_accepted_at` and returns `200 OK`.
- **Errors**: `422 ValidationFailed` (`acknowledged !== true` or version mismatch), `401 GuestSessionExpired` (if expired while reading disclaimer).

---

## 3. Internal Idle Auto-Pause Endpoint (`apps/api/src/guest/idle-controller.controller.ts`)

### `POST /internal/idle-check` (`@Public()`, guarded by `InternalTasksOidcGuard`, works while DB paused)
- **Purpose**: Cloud Tasks delayed self-check for automatic 30-minute Cloud SQL idle pause (`FR-GA-04`, Q3 → A, `D32`).
- **Authentication**:
  - Production/Cloud Run: Verifies Google OIDC JWT in `Authorization: Bearer <jwt>` (`iss = https://accounts.google.com`, `aud = ${PUBLIC_BASE_URL}/internal/idle-check`, `email === CLOUD_TASKS_INVOKER_SA_EMAIL`, `email_verified === true`). Unauthenticated or wrong-identity requests receive `403 Forbidden`.
  - Local dev/test: Explicit `x-everlast-dev-idle-check: 1` header when `!K_SERVICE && NODE_ENV !== "production"` (same pattern as `apps/worker/src/server.ts`).
- **Response (`200 OK`)**:
  ```json
  {
    "action": "already_paused" | "rescheduled" | "paused",
    "next_check_at": "2026-12-21T19:21:00.000Z"
  }
  ```

---

## 4. Shared TypeScript Port Contract (`packages/contracts/src/guest.ts`)

```ts
export interface GuestWorkspaceLimits {
  readonly maxNotebooks: number;
  readonly maxSourcesPerNotebook: number;
  readonly maxSourceBytes: number;
  readonly maxSourceWords: number;
  readonly maxPromptChars: number;
  readonly maxOutputTokensPerCall: number;
}

export interface GuestAiReservation {
  readonly reservationId: string;
  readonly maxOutputTokens: number;
}

export interface GuestQuotaGate {
  /** Returns null for owner accounts; returns GuestWorkspaceLimits for guest accounts. */
  getLimitsForUser(userId: string): Promise<GuestWorkspaceLimits | null>;
  /**
   * For owner accounts: returns null (no guest cap).
   * For guest accounts: atomically reserves 1 AI slot or throws GuestQuotaExceeded (interactive)
   * or returns "exhausted" (background).
   */
  reserveAiCall(input: {
    userId: string;
    feature: string;
    mode: "interactive" | "background";
  }): Promise<GuestAiReservation | "exhausted" | null>;
  settleAiCall(input: {
    reservationId: string;
    inputTokens: number;
    outputTokens: number;
  }): Promise<void>;
  releaseAiCall(reservationId: string): Promise<void>;
}
```

Every AI caller in `apps/api`, `apps/worker`, and `packages/studio` accepts an optional `GuestQuotaGate` port (bound in the composition roots `apps/api/src/guest/guest.module.ts` and `apps/worker/src/server.ts`) so business workflows never import SQL directly (`CC-09`).
