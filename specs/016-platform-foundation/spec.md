# Feature Specification: Platform Foundation & Walking Skeleton (Package 4.5.1)

**Feature Branch**: `016-platform-foundation`
**Created**: 2026-12-10
**Status**: Implemented locally (2026-12-10); deploy and Gate v4.5 live checks are package 4.5.5
**Package Source**: `spec/requirements/v4.5/package_4_5_1_platform_foundation.md`
**SRS IDs in Scope**: `FR-PL-01`, `FR-PL-02`, `FR-PL-03`; re-delivered: `FR-WM-01`, `FR-WM-04`, `FR-WM-07` (base quotas), `FR-UI-01` (empty shell); cross-cutting: `NFR-SEC-01`, `NFR-SEC-02`, `C-01`, `C-02`, `C-03` (frozen, unchanged), `NFR-PERF-01` (`D27` tooling removal only)
**Release & Gate**: `v4.5` (`Gate v4.5`): package gate = the Package 1.1 tests pass on the new stack and the `FR-PL-01..03` checks pass; prepares `Gate v4.5` #3 (architecture checks) and #4 (type-propagation proof job), which are only passed in package 4.5.5
**Input**: User description: "spec/requirements/v4.5/package_4_5_1_platform_foundation.md — Package 4.5.1 Platform Foundation & Walking Skeleton (FR-PL-01, FR-PL-02, FR-PL-03; rebuild of package 1.1: FR-WM-01, FR-WM-04, base quotas of FR-WM-07; empty FR-UI-01 three-pane shell)."

## Source Traceability & Package Scope *(mandatory)*

Authority, highest first: [constitution](../../.specify/memory/constitution.md) (3.0.0), [SRS](../../spec/System_Requirements_Specification_Gemeni_Notebook.md) (§3.6 `FR-PL-*`, §5.3 Version 4.5, §5.4 `Gate v4.5`, §5.5 `DEV-06`, `DEV-08`, `DEV-09`), the [package 4.5.1 card](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md) with the [binding cross-package rules](../../spec/requirements/README.md#binding-cross-package-rules), [rebuild parity](../../spec/requirements/README.md#rebuild-parity-v45) and the [integration branch](../../spec/requirements/README.md#integration-branch-v45) rule, then [architecture decisions](../../docs/solution-architecture.md#decisions) (`D26`, `D27`). Design background: [v4.5 platform rebuild design](../../docs/v4.5-platform-rebuild-design.md) §6, §7.1–§7.8, §10.

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `FR-PL-01` | Separate NestJS Backend Service | [`package_4_5_1_platform_foundation.md#fr-pl-01--separate-nestjs-backend-service`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md#fr-pl-01--separate-nestjs-backend-service) | `D26`, `DEV-08`, `D16`, `D21`/`D25` (architecture checks), `NFR-SEC-01` |
| `FR-PL-02` | Separate Next.js Single-Page Frontend | [`package_4_5_1_platform_foundation.md#fr-pl-02--separate-nextjs-single-page-frontend`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md#fr-pl-02--separate-nextjs-single-page-frontend) | `D26`, `D6`, `D22`/`DEV-06` |
| `FR-PL-03` | End-to-End Type Safety & CI Type-Propagation Gate | [`package_4_5_1_platform_foundation.md#fr-pl-03--end-to-end-type-safety--ci-type-propagation-gate`](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md#fr-pl-03--end-to-end-type-safety--ci-type-propagation-gate) | `D26`, `D24`/`DEV-07` (`<= 5 min` proof job) |
| `FR-WM-01` | Notebook CRUD (rebuild) | [`package_1_1_workspace_foundation.md#fr-wm-01--notebook-crud`](../../spec/requirements/v1/package_1_1_workspace_foundation.md#fr-wm-01--notebook-crud) | `D26`, `DEV-08` (paths, status codes, error codes may change) |
| `FR-WM-04` | Isolated Knowledge Context (rebuild) | [`package_1_1_workspace_foundation.md#fr-wm-04--isolated-knowledge-context`](../../spec/requirements/v1/package_1_1_workspace_foundation.md#fr-wm-04--isolated-knowledge-context) | `D22`/`DEV-06`, `C-02` frozen |
| `FR-WM-07` | Resource Quotas, base quotas (rebuild) | [`package_1_1_workspace_foundation.md#fr-wm-07--resource-quotas-baseline-v10`](../../spec/requirements/v1/package_1_1_workspace_foundation.md#fr-wm-07--resource-quotas-baseline-v10) | `DEV-08` |
| `FR-UI-01` | Adaptive 3-Column Workspace Layout (empty shell only) | [`package_1_4_ui_skeleton_quality_gates.md#fr-ui-01--adaptive-3-column-workspace-layout`](../../spec/requirements/v1/package_1_4_ui_skeleton_quality_gates.md#fr-ui-01--adaptive-3-column-workspace-layout) | `D26`; panels are filled in 4.5.2 |
| `NFR-PERF-01` | Retire private benchmark tooling (code only) | [`D27`](../../docs/solution-architecture.md#d27--retire-private-nfr-perf-01-benchmark-tooling-2026-12-10) | `D27`, `DEV-09` |
| `Gate v4.5` | #3 architecture checks and #4 proof job prepared, not passed | [`D26`](../../docs/solution-architecture.md#d26--platform-rebuild-on-nestjs-and-nextjs-2026-12-10) | `D26`, `DEV-08` |

- **Within-Release Prerequisites (`spec/requirements/README.md`, [package prerequisites](../../spec/requirements/README.md#package-prerequisites))**: First package of the strictly sequential v4.5 chain `4.5.1 → 4.5.2 → 4.5.3 → 4.5.4 → 4.5.5`. `Gate v4.0` passed on 2026-12-09 (`docs/gate-v4-live-evaluation.md`), so v4.5 implementation may start (`CC-06`). The `v4.0-legacy` tag and `release/v4.5` exist (kickoff 2026-12-10); this branch starts from `release/v4.5` and merges back into it. `C-01`, `C-02` and `C-03` already exist in `packages/contracts` and stay frozen (field names, locator union, interfaces, meaning).
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Owner-only. Accounts are admin-created (`D22`/`DEV-06`). No Editor or Viewer behaviour is specified.
- **Data Residency (`D3`)**: `europe-west4` default. No new cloud resource, API or region exception; nothing is deployed in this package (deployment of the split services is package 4.5.5, `dev` only).
- **Upstream Flow-Back Status (`CC-01`)**: Session 2026-12-10 answers flowed back to the [4.5.1 card](../../spec/requirements/v4.5/package_4_5_1_platform_foundation.md) (clarification note), the [4.5.2 card](../../spec/requirements/v4.5/package_4_5_2_core_grounded_workspace.md) (`FR-WM-07` upload-path quotas, `FR-PL-01` endpoint re-verification, `FR-WM-04` chat scenarios) and the [4.5.4 card](../../spec/requirements/v4.5/package_4_5_4_multimodal_analytics.md) (`FR-PL-01` chart and multimodal media re-verification). No SRS change: the release scope of v4.5 is unchanged. Implementation discoveries (below, [plan](plan.md#implementation-decisions-2026-12-10-speckit-implement) I1–I8) flowed back to the 4.5.1 card (implementation note) and the [4.5.5 card](../../spec/requirements/v4.5/package_4_5_5_active_learning_cutover.md) (API image switch, judged CI job); none needs a new `DEV-xx` or `Dn`.

## Clarifications

### Session 2026-12-10

- Q: Which source-quota behaviours does 4.5.1 deliver, given that uploads are rebuilt only in 4.5.2? (FR-046) → A: The 100-notebook limit, startup validation of the source limit (50–300), and the server-reported quota read (notebooks used/limit, sources used/limit counting Uploading/Processing/Ready, 200,000,000 bytes, 500,000 words). Moved to 4.5.2: atomic slot reservation and release, the 200 MB / 500,000-word rejection, Failed-row dismissal (`API-14`), and the UI "n / N_max" counter with "Add source" disabled at the limit (`WM-E05`).
- Q: When a notebook is created in 4.5.1, should the "Add sources" dialog open even though adding sources only works from 4.5.2? (FR-033) → A: Yes. On create, a dialog frame opens (title "Add sources", close button, placeholder text, no working upload); upload controls come in 4.5.2.
- Q: How much of the workspace layout behaviour belongs in the 4.5.1 empty shell? (FR-048) → A: The full layout behaviour: independent collapse of each side panel to a rail, the choice remembered in the browser, width-based defaults (>= 1280 px both open, 1024–1279 px Studio collapsed, < 1024 px tabs), transitions <= 200 ms. Content checks (source counter, chat draft, citations) stay in 4.5.2.
- Q: How should 4.5.1 verify the backend rules for endpoint types it does not have yet? (FR-006, FR-010, FR-015) → A: Test the generic guards and filters now through routes that exist only in the test setup (registered through the backend's `./testing` entry, never shipped), and test again on the real endpoints in 4.5.2 (uploads, media, chat streams) and 4.5.4 (charts, multimodal media).
- Q: Where are the two chat-based isolation scenarios of FR-WM-04 verified? (FR-042) → A: With chat in 4.5.2. 4.5.1 covers notebook-level isolation (ownership checks, per-owner lists, 403/404) and keeps the existing `C-02` tests and the workspace-isolation eval passing.

### Implementation Flow-Back (2026-12-10)

Discoveries during `/speckit-implement`, decided with the recommended option under the owner's authorisation; each keeps
v4.0 behaviour or touches tooling only, so no `DEV-xx`/`Dn` is needed (details in [plan.md](plan.md) I1–I8):

- `FR-038`: the `Idempotency-Key` header is a UUID, as in v4.0 and the existing `UUID` column; a malformed key is `422 ValidationFailed` (I1).
- `FR-013`, `FR-039`: the local development sign-in keeps its token in `localStorage`, as in v4.0, so a second tab of the same browser is signed in (ported `WM-E04`) (I2).
- `FR-021`, `FR-022`: the frontend reads only `API_BASE_URL` and `NODE_ENV`; the CSP `frame-src` is `'self' https://*.firebaseapp.com`, the default auth domain (I3).
- `FR-032`: the proof job runs `pnpm typecheck --force`, because `tsc -b` time stamps hid edits in other projects (I4).
- `FR-052`, `FR-053`: CI's judged job returns with the ported live runner in 4.5.5; `CE-PERF-12..14` and the v3 scale capture tests went with the tooling they drove (I6, I7).
- `FR-001`, `FR-017`: the root image is worker-only; the `dev` stack still starts the API from it, so the 4.5.5 cut-over switches the `api` service to the `apps/api/Dockerfile` image (I7).

## User Scenarios & Testing *(mandatory)*

Package 1.1 behaviour is normative from the v1 card under the rebuild parity rule. Each story lists the legacy tests from `v4.0-legacy` that it ports before any code is written (`CC-02`). A ported test may change only in paths, field names, status codes and error codes (`DEV-08`). Symbolic IDs in Gherkin stand for schema-valid fixture IDs.

### User Story 1 - Sign in and see only my notebooks (Priority: P1)

**SRS IDs**: `FR-WM-04`, `FR-PL-01`, `FR-PL-02`, `NFR-SEC-02`
**Actors**: Owner (admin-created account)

The owner opens the frontend, signs in with an existing account through the configured sign-in method and lands on the notebook home, which lists only the notebooks they own. A user without an account is told to contact the administrator; there is no sign-up. When the session can no longer be refreshed, the owner is returned to sign-in.

**Why this priority**: Every other story needs an authenticated owner, and every backend route depends on the authentication guard.

**Independent Test**: Start the backend and the frontend as two separate processes against a test database, sign in through local sign-in, and exercise the API with missing, forged and valid tokens.

**Ported legacy tests**: `apps/api/test/identity.test.ts` (`AUTH-01`..`AUTH-14`), `apps/api/test/workspace.test.ts` `API-01`, `API-02`, `API-17`, `apps/web/test/password-signin.test.ts`; `apps/api/test/identity.integration.test.ts` stays an opt-in live suite (reported `UNAVAILABLE` without approved disposable fixtures).

**Acceptance Scenarios**:

1. **Given** no Authorization header, **When** the client lists notebooks, **Then** the response is `401` in the shared error envelope. (`FR-PL-01`)
2. **Given** a token that is malformed, forged, unsigned (`alg=none`), symmetrically signed, signed with an unknown key, expired, revoked, issued in the future, missing `exp`/`iat`, or issued for another project or issuer, **When** any protected route is called, **Then** the response is `401`. (`FR-PL-01`, `FR-WM-04`)
3. **Given** two owners A and B with one notebook each, **When** A lists notebooks, **Then** only A's notebook is returned and no owner identifier is exposed. (`FR-WM-04`)
4. **Given** the identity provider's signing keys, **When** a token carries an unknown key ID, **Then** at most one shared key refresh happens per refresh interval. (`FR-PL-01`)
5. **Given** two tokens with the same verified subject but different email addresses, **When** they are used, **Then** both resolve to the same owner; identity comes only from the verified subject. (`FR-WM-04`)
6. **Given** the sign-in screen, **When** it renders, **Then** it offers sign-in for existing accounts only, shows no sign-up control and tells users without an account to contact their administrator. (`FR-WM-04`, `NFR-SEC-02`, `D22`)
7. **Given** the identity provider rejects a signed-in owner's session as expired, disabled or revoked, **When** the frontend attempts to refresh the ID token, **Then** the owner is returned to sign-in. A transient refresh error fails the request and preserves the browser session. (`FR-PL-02`)
8. **Given** local sign-in mode, **When** the backend starts in production configuration, **Then** it refuses to start; in development and tests local sign-in issues tokens that verify through the same signature path and honour revocation. (`FR-PL-01`)
9. **Given** no token, **When** the health, readiness or sign-in configuration endpoints are called, **Then** they answer (they are explicitly public). (`FR-PL-01`)

---

### User Story 2 - Create, open, rename and delete notebooks (Priority: P1)

**SRS IDs**: `FR-WM-01`, `FR-WM-07`, `FR-PL-02`
**Actors**: Owner

The owner creates a notebook from the home screen, lands in its workspace, renames it from the workspace header or the card menu, reopens it from its card or by direct link, and deletes it after confirming.

**Why this priority**: Notebook CRUD is the core of package 1.1 and the first end-to-end slice through both new services.

**Independent Test**: Run the ported API contract tests against the backend with a real PostgreSQL database and the ported browser journeys against separately started frontend and backend.

**Ported legacy tests**: `apps/api/test/workspace.test.ts` `API-03`..`API-09`, `API-16`; `apps/web/test/workspace.spec.ts` `WM-E01`..`WM-E04`, `WM-E06` (with the "Add sources" dialog frame per FR-033; the assertion on the upload text "Upload files: PDF, .txt, Markdown" ports with 4.5.2).

**Acceptance Scenarios**:

```gherkin
Scenario: Create new notebook opens upload modal
  Given an authenticated user on the home overview
  When the user clicks "+ New notebook"
  Then a new notebook with title "Untitled notebook" is persisted
  And the browser navigates to the workspace view for that notebook
  And the "Add sources" modal is open
  # In 4.5.1 the modal is the dialog frame of FR-033; its upload controls come in 4.5.2

Scenario: Rename notebook persists valid title and rejects whitespace
  Given an existing notebook titled "Q3 Audit"
  When the owner edits the title to "   " and blurs the input
  Then the title remains "Q3 Audit"
  When the owner edits the title to "Q4 Financial Audit" and presses Enter
  Then the persisted title is "Q4 Financial Audit"

Scenario: Delete notebook cascades to all child entities
  Given a notebook containing 2 sources, 15 document chunks, and 1 chat thread
  When the owner selects "Delete" on the notebook and confirms
  Then the notebook no longer appears in the overview list
  And querying its sources, chunks, or chat threads via API returns 404 Not Found
```

*Note*: This package has no source, chunk or chat API yet; the cascade is asserted at the database level here (legacy `CASCADE-02`) and through the API once 4.5.2 rebuilds those endpoints.

1. **Given** an existing owned notebook, **When** the owner opens its card, a direct link or refreshes `/notebook/<id>`, **Then** the same notebook opens with its saved title and no duplicate is created. (`FR-WM-01`, `FR-PL-02`)
2. **Given** a saved title, **When** the owner submits `"  Renamed 🔬 "`, **Then** the trimmed title is saved and `updated_at` advances; titles of exactly 1 and 100 code points (including non-ASCII and emoji, a surrogate pair counting as one) are accepted; 0 and 101 code points and unknown fields are rejected without truncation and the saved title remains. Renaming from the card menu behaves the same. (`FR-WM-01`)
3. **Given** a rename request that fails on the network, **When** the owner submits it, **Then** the title input reverts to the last persisted value and an error toast says the previous title was restored. (`FR-WM-01`)
4. **Given** the delete confirmation dialog, **When** the owner cancels, **Then** no request is sent and nothing changes. (`FR-WM-01`)
5. **Given** a delete that was accepted, **When** the owner reads the notebook, reads its quota or deletes it again, **Then** each answer is `404` immediately; the deletion's progress is visible to the original owner only, as a status without any notebook content. (`FR-WM-01`, `FR-WM-04`)
6. **Given** a notebook open in two tabs, **When** it is deleted in the first tab and an action is attempted in the second, **Then** the second tab shows "Notebook no longer exists" and returns to the home overview without exposing cached content. (`FR-WM-01`)
7. **Given** a create request repeated with the same idempotency key, **When** both are processed, **Then** the same notebook is returned and exactly one exists; a replay after deletion never recreates it. (`FR-WM-01`)
8. **Given** an owner with 100 notebooks, **When** they create another, **Then** creation is rejected with a notebook-quota error; with 99 notebooks and two concurrent creates, exactly one succeeds. (`FR-WM-07`)
9. **Given** identical content in notebooks A and B, **When** A is deleted, **Then** B and its content remain unchanged. (`FR-WM-01`, `FR-WM-04`)

---

### User Story 3 - A uniformly guarded, isolated backend API (Priority: P1)

**SRS IDs**: `FR-PL-01`, `FR-WM-04`, `NFR-SEC-01`, `NFR-SEC-02`
**Actors**: Owner; any other authenticated user as an attacker

Every API answer follows one contract: authenticated by default, notebook-scoped routes checked for ownership before anything else, request input validated against the shared contracts, and every error returned in one envelope without leaking content.

**Why this priority**: These guards are the server-side isolation that `FR-WM-04` and every later package rely on.

**Independent Test**: Module tests with provider overrides plus HTTP tests against the running backend; no frontend needed.

**Ported legacy tests**: `apps/api/test/workspace.test.ts` `API-06`, `API-07`; `apps/api/test/http-send-error.test.ts` (`HTTP-LOG-01/02`).

**Acceptance Scenarios**:

```gherkin
Scenario: Validation failure uses the shared envelope
  Given a signed-in owner
  When they create a notebook with a title of 101 characters
  Then the response has the fixed validation status
  And the body is { error: { code, message, details }, request_id } with an issue for "title"

Scenario: Protected route without a token is 401
  Given no Authorization header
  When the client lists notebooks
  Then the response is 401 in the shared envelope

Scenario: Foreign notebook is 403 before validation or upload
  Given notebook N owned by user A
  When user B sends an invalid body to a route of N, or starts an upload to N
  Then the response is 403
  And the body is not validated and no upload bytes are stored
```

Card scenarios (`FR-WM-04`), transcribed verbatim. They need chat and are verified with chat in 4.5.2 (clarified 2026-12-10); this package covers notebook-level isolation (FR-041, FR-042):

```gherkin
Scenario: Cross-notebook query isolation
  Given Notebook A contains a source with the secret code "OMEGA-991"
  And Notebook B contains a source about general company holidays
  When the user asks "What is the secret code OMEGA?" in Notebook B
  Then the system retrieves 0 chunks from Notebook A
  And the response states that the provided sources do not contain information about "OMEGA"

Scenario: Tampered source ID from another notebook is rejected
  Given Source S1 belongs to Notebook A and the user is querying Notebook B
  When a client sends a chat request for Notebook B with active_source_ids including S1
  Then the system rejects the request with HTTP 403 / InvalidScopeError
```

1. **Given** a notebook owned by another user, **When** B reads, renames, deletes or reads the quota of it, **Then** each response is `403`; **Given** an unknown or malformed notebook ID, **Then** the response is `404` in the shared envelope, never `500`, and the malformed ID never reaches the database. (`FR-PL-01`, `FR-WM-04`)
2. **Given** an unknown path, **When** it is requested, **Then** the response is `404` in the shared envelope with no stack trace and no framework default page. (`FR-PL-01`)
3. **Given** an unexpected failure inside a request, **When** it surfaces, **Then** the response is `500` in the shared envelope, the log entry carries the request ID and a sanitized cause, and neither contains model output, chunk text or source content; ordinary `4xx` outcomes are not logged as errors. (`FR-PL-01`, `NFR-SEC-01`)
4. **Given** a request from an origin other than the configured frontend origin, **When** it reaches the backend, **Then** no CORS permission is granted. (`FR-PL-01`)

---

### User Story 4 - Empty three-pane workspace shell (Priority: P2)

**SRS IDs**: `FR-UI-01`, `FR-PL-02`
**Actors**: Owner

Opening a notebook shows the workspace frame that later packages fill: a top header with the home link, the editable notebook title and the user profile area, and three panels (Sources, Chat, Studio) with empty-state placeholders.

**Why this priority**: The shell is where 4.5.2 mounts sources and chat; it carries no data of its own.

**Independent Test**: Browser journeys against separately started frontend and backend at the `FR-UI-01` viewport widths, plus component tests in a simulated browser.

**Ported legacy tests**: the shell parts of `apps/web/test/layout.spec.ts` `UI-E01`..`UI-E03` (panels visible, collapse, persistence, the four breakpoint widths); assertions on "n sources", the chat draft, the source list and citations (`UI-E04`, `UI-E05`) port with 4.5.2.

**Acceptance Scenarios**:

Card scenarios (`FR-UI-01`), transcribed verbatim. The panel visibility and collapse parts are verified here (FR-048); the "3 sources" counter and the chat draft need 4.5.2 content and are verified there:

```gherkin
Scenario: Workspace renders all three panels and active source counter
  Given a notebook with 3 Ready sources all selected
  When the user opens the notebook on a 1440x900 desktop viewport
  Then the Left Panel ("Sources"), Center Panel ("Chat"), and Right Panel ("Studio") are visible simultaneously
  And the Chat input bar displays "3 sources"

Scenario: Collapsing side panels preserves chat draft and scroll position
  Given the user has typed "Summarize section 2" into the chat input without sending
  When the user collapses the Left Panel and the Right Panel
  Then the Center Chat Panel expands to fill the available horizontal width
  And the chat input still contains "Summarize section 2"
```

1. **Given** an owned notebook on a 1440×900 viewport, **When** it opens, **Then** the header (home link, editable title, user profile) and the Sources, Chat and Studio panels are visible together, and the Studio panel shows the empty state "Notes and Studio tools will appear here". (`FR-UI-01`)
2. **Given** the backend is unreachable, **When** the home or workspace loads, **Then** a visible error state with a retry action is shown, never a blank page. (`FR-PL-02`)
3. **Given** the backend returns an error in the shared envelope, **When** the UI reports it, **Then** it shows the envelope's `message`, never raw JSON. (`FR-PL-02`)
4. **Given** a 1440×900 viewport, **When** the owner collapses the Sources and the Studio panel, **Then** each collapses to a rail independently, the Chat panel widens, and after a reload both stay collapsed; expanding restores them. (`FR-UI-01`)
5. **Given** a viewport of 1023, 1024, 1279 or 1280 px, **When** a notebook opens with no stored preference, **Then** the default layout is tabbed (Sources | Chat | Studio) below 1024 px, three columns with Studio collapsed at 1024–1279 px, and three columns with both side panels open at 1280 px and above. (`FR-UI-01`)

---

### User Story 5 - Base quotas (Priority: P2)

**SRS IDs**: `FR-WM-07`
**Actors**: Owner

The owner can rely on configured hard limits: at most 100 notebooks per user, a per-notebook source limit (default 50, configurable 50–300), 200,000,000 bytes and 500,000 words per source, reported by the server as the authoritative values.

**Why this priority**: The notebook limit is part of create; the source limits are reported now and enforced on upload once uploads exist.

**Independent Test**: API tests with a configured backend and seeded rows; startup tests for invalid configuration.

**Ported legacy tests**: `apps/api/test/workspace.test.ts` `API-05`, `API-10`, `API-13`, `API-16`. `API-14` and `apps/web/test/workspace.spec.ts` `WM-E05` port with 4.5.2.

**Acceptance Scenarios**:

Card scenarios (`FR-WM-07`), transcribed verbatim. All four need the upload path and are verified with uploads in 4.5.2 (clarified 2026-12-10); this package delivers the limits they rely on (FR-043..FR-046):

```gherkin
Scenario: Reject file exceeding 200 MB pre-upload
  Given a notebook with 5 sources
  When the user selects a 215 MB PDF file for upload
  Then the client/server rejects the upload immediately
  And displays an error message stating the 200 MB file size limit was exceeded

Scenario: Reject document exceeding 500,000 words during parsing
  Given a 40 MB TXT file containing 520,000 words
  When the user uploads the file
  Then the ingestion parser aborts after word-count validation
  And marks the source status as Failed with reason "Exceeds 500,000 words limit"

Scenario: Block adding 51st source when quota is 50
  Given a notebook configured with N_max = 50 that currently has 50 sources
  When the user opens the "Add sources" modal
  Then the file upload button is disabled
  And the quota bar displays "50 / 50"

Scenario: Concurrent uploads reserve the final slot atomically
  Given the notebook has 49 occupied or reserved slots with N_max = 50
  When two uploads request the final slot concurrently
  Then exactly one is admitted and the other receives a quota error
  When the admitted upload fails validation
  Then its slot is released even while its error row remains visible
```

1. **Given** a new notebook with default configuration, **When** the owner reads it, **Then** the server reports notebooks used/limit (`1 / 100`), sources used/limit (`0 / 50`), `200,000,000` bytes and `500,000` words as the per-source maxima. (`FR-WM-07`)
2. **Given** a backend configured for 300 sources per notebook, **When** a notebook's quota is read, **Then** the source limit is 300; a configured value outside 50–300 or not an integer stops the backend at startup. (`FR-WM-07`)
3. **Given** source records in the states Uploading, Processing and Failed, **When** the quota is read, **Then** sources used counts Uploading, Processing and Ready but not Failed. (`FR-WM-07`)

---

### User Story 6 - Types break the build when not followed through (Priority: P1)

**SRS IDs**: `FR-PL-03`, `Gate v4.5` #4 (prepared)
**Actors**: Owner (as developer)

A change to the database schema or to a shared contract fails type-checking in exactly the mapper or view that does not follow it, so the API and the UI cannot drift apart silently. CI proves this with mutation patches on a throwaway copy of the repository.

**Why this priority**: `FR-PL-03` is the owner's core brief for v4.5, and every later package extends its proof set.

**Independent Test**: Run the proof job locally and in CI; regenerate table types from a freshly migrated database and compare them with the committed ones.

**Acceptance Scenarios**:

```gherkin
Scenario: P1 column rename fails in a repository mapper
  Given a mutation that renames a notebook table column in the generated types
  When the proof job type-checks the mutated copy
  Then type-checking fails in the notebook repository mapper

Scenario: P2 contract field rename fails in a React view
  Given a mutation that renames a notebook contract field
  When the proof job type-checks the mutated copy
  Then type-checking fails in the view that displays that field

Scenario: P3 contract scalar change fails in a view
  Given a mutation that changes a displayed contract field from number to string
  When the proof job type-checks the mutated copy
  Then type-checking fails in the view through its typed formatter

Scenario: P4 new union variant fails at assertNever
  Given a mutation that adds a variant to a contract union
  When the proof job type-checks the mutated copy
  Then type-checking fails at the assertNever branch of the view that switches over it

Scenario: P5 contract field type change fails in mapper and view
  Given a mutation that changes the type of a contract field filled by a mapper and shown in a view
  When the proof job type-checks the mutated copy
  Then type-checking fails in both the mapper and the view
```

1. **Given** the unmutated copy (P0), **When** the proof job starts, **Then** type-checking passes; otherwise the job fails before any mutation runs. (`FR-PL-03`)
2. **Given** a mutation that fails only in an unexpected file, **When** the proof job evaluates it, **Then** that proof fails. (`FR-PL-03`)
3. **Given** a pull request whose committed table types are missing or differ from the types regenerated from a freshly migrated database, **When** CI runs, **Then** the build fails and shows the difference. (`FR-PL-03`)

---

### User Story 7 - Two separate services and a clean break from the legacy apps (Priority: P2)

**SRS IDs**: `FR-PL-01`, `FR-PL-02`, `NFR-PERF-01` (`D27`), `Gate v4.5` #3 (prepared)
**Actors**: Owner (as developer)

The backend and the frontend are built as two separate images and started as two separate processes. The legacy `apps/api` and `apps/web`, their suites and the retired private-benchmark tooling are gone, and CI on `release/v4.5` keeps running.

**Why this priority**: The split is what `FR-PL-01`/`FR-PL-02` require; cleanup keeps the architecture checks meaningful.

**Independent Test**: Build both images locally, inspect them, start the frontend image twice with different backend URLs; run the architecture checks and CI.

**Acceptance Scenarios**:

```gherkin
Scenario: Backend image serves no web assets
  Given the built backend container image
  When its file system and routes are inspected
  Then it contains no frontend build output and serves no HTML pages

Scenario: Navigating home → notebook does not reload the document
  Given the signed-in owner on the notebook home
  When they open a notebook
  Then the workspace for that notebook is shown
  And the browser did not load a new document

Scenario: Changing API_BASE_URL needs no rebuild
  Given one built frontend image
  When it is started twice with two different API_BASE_URL values
  Then each instance sends API requests to its own configured backend
```

1. **Given** the workspace graph, **When** the architecture checks run, **Then** no workspace other than the backend imports backend production code, harnesses use only the backend's `./testing` entry, the frontend's only workspace production dependency is `@everlast-lm/contracts`, and the browser-safe rule reports 0 violations for the frontend. (`FR-PL-01`, `FR-PL-02`)
2. **Given** the old applications are removed, **When** the architecture policy is checked, **Then** the nine `D21` cross-app records are gone and no record was added or widened. (`FR-PL-01`, `D26`)
3. **Given** a frontend page response, **When** its headers are inspected, **Then** it carries a nonce-based Content-Security-Policy. (`FR-PL-02`)

4. *Verified in package 4.5.5 (`Gate v4.5` #3), when the web service infrastructure exists*: the frontend service account has log writing only and no database, storage or model access. (`FR-PL-02`)

---

### Edge Cases *(mandatory)*

- **Title boundaries (`FR-WM-01`)**: Count Unicode code points after trimming outer whitespace (surrogate pair = 1). 0 and 101 rejected, 1 and 100 accepted, including non-ASCII; never truncate.
- **Unknown fields (`FR-WM-01`, `FR-PL-01`)**: Request schemas are strict; unknown fields (for example `owner_id` on create) fail validation with the fixed validation status.
- **Malformed notebook ID (`FR-PL-01`)**: `404` in the shared envelope, never `500`; the ownership guard does not pass it to the database.
- **Foreign notebook (`FR-WM-04`, `FR-PL-01`, `NFR-SEC-02`)**: `403` before body validation and before any upload bytes are stored; a valid login never substitutes for ownership.
- **Unknown path (`FR-PL-01`)**: `404` in the shared envelope. The legacy test `API-01` expected `401` for an unauthenticated unknown path; the ported test takes the card's `404` (a status-code change allowed by `DEV-08`).
- **Deleted in another tab (`FR-WM-01`)**: The next action answers `404`, shows "Notebook no longer exists" and returns home.
- **Rename network failure (`FR-WM-01`)**: Revert to the last persisted title and show an error toast.
- **Concurrent create at 99 notebooks (`FR-WM-07`)**: Exactly one of two concurrent creates succeeds.
- **Idempotent create after delete (`FR-WM-01`)**: Replaying the create key after deletion never recreates the notebook.
- **Deletion while work is pending (`FR-WM-01`)**: Pending jobs for the notebook are cancelled and late writes cannot recreate deleted data (existing publication fence; no new job type in this package).
- **Invalid quota configuration (`FR-WM-07`)**: A source limit outside 50–300 or not an integer stops the backend at startup.
- **Expired session (`FR-PL-02`)**: A permanently invalid session returns the owner to sign-in. A temporary token refresh failure preserves the session.
- **Backend unreachable (`FR-PL-02`)**: Visible error state with retry, never a blank page.
- **Cross-origin caller (`FR-PL-01`)**: No CORS permission for origins other than the configured frontend origin. Media and chart responses without valid authorisation are `401`/`403` and never cached.
- **Error after an SSE stream has started (`FR-PL-01`)**: The stream ends with the chat card's error event; no JSON envelope mid-stream. This package has no SSE endpoint (first one in 4.5.2).
- **Production start with local sign-in (`FR-PL-01`)**: The backend refuses to start.
- **Stale generated types (`FR-PL-03`)**: The build fails with the diff.

## Requirements *(mandatory)*

### Functional Requirements

**Backend service (`FR-PL-01`)**

- **FR-001 (`FR-PL-01`)**: *(Ubiquitous)* The system MUST serve every HTTP API endpoint from one standalone backend service built with NestJS (current major), deployable as its own Cloud Run service and serving no frontend assets. In this package it is verified as a separately built image and a separately started process; Cloud Run deployment is verified in 4.5.5.
- **FR-002 (`FR-PL-01`)**: *(Ubiquitous)* The backend MUST organise domain code in NestJS modules and provide services and adapters through dependency injection, with ports (model, storage, embedder, sandbox, delegation broker and similar) bound to injection tokens so tests can override them.
- **FR-003 (`FR-PL-01`, `NFR-SEC-02`)**: *(Ubiquitous)* A global authentication guard MUST protect every route except routes explicitly marked public (in this package: health, readiness, sign-in configuration, and local sign-in in development and tests); a notebook-ownership guard MUST protect every notebook-scoped route.
- **FR-004 (`FR-PL-01`)**: *(Ubiquitous)* The backend MUST validate request bodies, query strings and route parameters against the shared `@everlast-lm/contracts` schemas through the framework's Standard Schema support; request schemas are strict (unknown fields fail).
- **FR-005 (`FR-PL-01`)**: *(Ubiquitous)* The backend MUST accept cross-origin requests only from the configured frontend origin.
- **FR-006 (`FR-PL-01`)**: *(Ubiquitous)* Media and chart endpoints MUST be embeddable by the frontend origin: `Cache-Control: private, no-store`, a `Cross-Origin-Resource-Policy` that lets the frontend origin load them, and authorisation on every request. This package adds no media or chart endpoint. This rule and the upload and SSE statements of FR-010 and FR-015 are verified here through test-only routes registered via the backend's `./testing` entry (never shipped), and again on the real endpoints in 4.5.2 (uploads, media, chat streams) and 4.5.4 (charts, multimodal media).
- **FR-007 (`FR-PL-01`)**: *(Ubiquitous)* One global exception filter MUST emit every error in the envelope `{ error: { code, message, details? }, request_id }`.
- **FR-008 (`FR-PL-01`)**: *(Unwanted)* If a body, query or parameter fails validation, then the backend MUST respond with one fixed validation status and code and list the field issues in `details`. *(Plan decision, [research R3](research.md#r3-validation-status-and-the-451-error-code-list-spec-fr-008-fr-016-design-9): `422` with code `ValidationFailed`, `details.issues = [{ path, message }]`; malformed JSON and the title rules of `FR-WM-01` included.)*
- **FR-009 (`FR-PL-01`, `FR-WM-04`)**: *(Unwanted)* If a protected route is called without a valid ID token, then the backend MUST respond `401`. A valid token is a verified Identity Platform ID token (or, in development and tests only, a local-issuer token verified through the same signature path); identity derives only from the verified subject, never the email; unknown key IDs cannot force more than one shared key refresh per interval.
- **FR-010 (`FR-PL-01`, `FR-WM-04`)**: *(Unwanted)* If the notebook exists but belongs to another user, then the backend MUST respond `403`; if it does not exist or its ID is malformed, `404`. The ownership guard runs before validation and before any upload bytes are stored, and never passes a malformed ID to the database.
- **FR-011 (`FR-PL-01`, `NFR-SEC-01`)**: *(Unwanted)* If an unexpected error occurs, then the backend MUST respond `500` and include no model output, chunk text or source content in the response or logs. `5xx` errors are logged with the request ID and a sanitized cause; `4xx` outcomes are not logged as errors.
- **FR-012 (`FR-PL-01`)**: *(Ubiquitous)* No other workspace MAY import backend production code; harnesses (evals, the E2E server) MAY use only the backend's `./testing` entry.
- **FR-013 (`FR-PL-01`)**: *(Ubiquitous)* Local sign-in mode MUST be allowed in development and tests only; the backend MUST refuse to start with it in production configuration.
- **FR-014 (`FR-PL-01`, `D16`)**: *(Ubiquitous)* The backend lifecycle MUST be: start → migrations applied → `D16` restart sweeps done → listening → graceful shutdown; readiness reports ready only once listening. One API instance remains the deployment rule (`D16`).
- **FR-015 (`FR-PL-01`)**: *(Unwanted)* If an error is raised after an SSE stream has started, then the stream MUST end with the error event defined by the chat card and no JSON envelope mid-stream (applies from the first SSE endpoint).
- **FR-016 (`FR-PL-01`)**: *(Ubiquitous)* Domain errors that encode card behaviour MUST keep their own codes from one error-code enum in `@everlast-lm/contracts`; this package defines the enum with the codes it needs (at least unauthenticated, forbidden, not found, notebook not found, validation failed, notebook quota exceeded, internal), and later packages extend it. *(Plan decision, [research R3](research.md#r3-validation-status-and-the-451-error-code-list-spec-fr-008-fr-016-design-9): the single enum stays `AppErrorCode` in `packages/contracts/src/errors.ts`, published as `AppErrorCodeSchema`; 4.5.1 emits `Unauthenticated` 401, `Forbidden` 403, `NotFound` 404, `NotebookNotFound` 404, `DeletionNotFound` 404, `ValidationFailed` 422, `NotebookQuotaExceeded` 409, `PayloadTooLarge` 413, `ServiceUnavailable` 503 (new) and `InternalError` 500.)*

**Frontend service (`FR-PL-02`)**

- **FR-017 (`FR-PL-02`)**: *(Ubiquitous)* The UI MUST be a single-page application built with Next.js (App Router, React), deployable as its own Cloud Run service (`output: "standalone"`, minimum 0 instances) and talking to the backend only over its HTTP API. Cloud Run deployment and the service account check are verified in 4.5.5.
- **FR-018 (`FR-PL-02`)**: *(Event)* When the user moves between the notebook home `/` and a workspace `/notebook/[id]`, the frontend MUST navigate on the client without reloading the document; a direct load or refresh of `/notebook/[id]` MUST load that notebook's workspace.
- **FR-019 (`FR-PL-02`)**: *(Ubiquitous)* The frontend service MUST read the backend URL (`API_BASE_URL`, absolute URL) from its environment at runtime; changing it MUST need no rebuild.
- **FR-020 (`FR-PL-02`)**: *(Ubiquitous)* Only the typed API client in `src/lib/api/` MAY call `fetch` for API traffic; it attaches the ID token.
- **FR-021 (`FR-PL-02`)**: *(Ubiquitous)* The frontend's only workspace production dependency MUST be `@everlast-lm/contracts`; the frontend service holds no database, storage or model credentials, and its identity-provider web configuration contains public client values only.
- **FR-022 (`FR-PL-02`)**: *(Ubiquitous)* The frontend server MUST set a nonce-based Content-Security-Policy on every page response.
- **FR-023 (`FR-PL-02`)**: *(Unwanted)* If the backend is unreachable, then the frontend MUST show a visible error state with a retry action, never a blank page.
- **FR-024 (`FR-PL-02`)**: *(Unwanted)* If the identity provider rejects the session as expired, disabled or revoked, the frontend MUST return the user to sign-in. A transient token refresh failure MUST fail the request while preserving the session.
- **FR-025 (`FR-PL-02`)**: *(Unwanted)* If the backend returns the shared error envelope, then the UI MUST show its `message`, never raw JSON.
- **FR-026 (`FR-WM-04`, `NFR-SEC-02`, `D22`)**: *(Ubiquitous)* The sign-in screen MUST offer sign-in for existing accounts only through the sign-in method configured on the backend (email/password, or an OIDC/SAML provider by redirect, `D6`; local sign-in in development and tests), show no sign-up control, and direct users without an account to their administrator.

**End-to-end types (`FR-PL-03`)**

- **FR-027 (`FR-PL-03`)**: *(Ubiquitous)* Table types MUST be generated from the migrated database schema and committed; every repository this package writes or rewrites MUST use a query builder checked against them (default: Kysely with `kysely-codegen`).
- **FR-028 (`FR-PL-03`)**: *(Ubiquitous)* Every repository result that crosses the API boundary MUST be mapped by a typed function to its contract type; domain unions and enums are imported from `@everlast-lm/contracts`, never redefined.
- **FR-029 (`FR-PL-03`)**: *(Ubiquitous)* Backend controllers and the frontend API client MUST take their request and response types from the same contracts.
- **FR-030 (`FR-PL-03`)**: *(Ubiquitous)* Views MUST display contract fields through typed formatters or typed display components and switch over unions exhaustively with `assertNever`.
- **FR-031 (`FR-PL-03`)**: *(Event)* When CI migrates a fresh database and the regenerated table types differ from the committed ones (or are missing), the build MUST fail and show the difference.
- **FR-032 (`FR-PL-03`)**: *(Event)* When a mutation patch changes a type incompatibly, type-checking MUST fail in the expected mapper or view. The proof job applies one committed patch per proof P1–P5 in a throwaway Git worktree with the real type-check commands (no overlay `tsconfig`), requires P0 (unmutated) to pass before any mutation runs, fails a proof whose failure appears only in an unexpected file, reports each proof with the file where type-checking failed, and takes `<= 5 min` wall clock in CI.

**Notebook CRUD (`FR-WM-01`)**

- **FR-033 (`FR-WM-01`)**: *(Event)* When an authenticated owner clicks "+ New notebook" on the home overview, the system MUST create an empty notebook owned by that user with a system-generated, immutable UUID v4 ID and the default title "Untitled notebook", navigate to `/notebook/<notebook_id>` and open the "Add sources" dialog immediately. In this package the dialog is a frame with the title "Add sources", a close button and placeholder text, without a working upload; its upload controls come in 4.5.2. Opening a notebook from its card or a link does not open the dialog.
- **FR-034 (`FR-WM-01`)**: *(Event)* When the owner submits a valid title from the workspace header (Enter or blur) or from "Rename" in a notebook card's menu, the system MUST persist the trimmed title and advance `updated_at`.
- **FR-035 (`FR-WM-01`)**: *(Unwanted)* If a submitted title is empty or whitespace-only after trimming, or longer than 100 Unicode code points after trimming, then the system MUST reject it without truncation and keep the previous title.
- **FR-036 (`FR-WM-01`)**: *(Event)* When the owner selects "Delete" and confirms, the system MUST permanently delete the notebook and cascade-delete all associated sources, chunks, chat histories, notes and Studio artifacts, including stored raw files and generated media, cancel pending jobs and prevent late writes from recreating deleted data. From acceptance on, reads, quota reads and repeated deletes answer `404`; the deletion's progress is readable by the original owner only and contains no notebook content. Cancelling the dialog sends no request.
- **FR-037 (`FR-WM-01`)**: *(Event)* When the owner opens a notebook card, the system MUST open that same notebook with its saved title without creating a duplicate.
- **FR-038 (`FR-WM-01`)**: *(Event)* When a create request is repeated with the same idempotency key, the system MUST return the same notebook and create it exactly once; a replay after deletion MUST NOT recreate it.
- **FR-039 (`FR-WM-01`)**: *(Unwanted)* If a notebook was deleted in another tab, then the next action on it MUST answer `404`, show "Notebook no longer exists" and return to the home overview without exposing cached content.
- **FR-040 (`FR-WM-01`)**: *(Unwanted)* If renaming fails on the network, then the UI MUST revert the title to the last persisted value and show an error toast.

**Isolation (`FR-WM-04`)**

- **FR-041 (`FR-WM-04`)**: *(Ubiquitous)* The system MUST isolate all notebook-owned data by `notebook_id`, list only the caller's notebooks without exposing owner identifiers, and enforce ownership server-side on every notebook-scoped endpoint.
- **FR-042 (`FR-WM-04`, `C-02`)**: *(Ubiquitous)* The `C-02` `ScopedContextProvider` behaviour MUST stay unchanged: queries filter by `notebook_id` and `source_id IN active_source_ids`; a source ID from another notebook is rejected with `403` / `InvalidScopeError` and zero chunks. This package does not change `C-02`; its existing contract and integration tests keep passing.

**Base quotas (`FR-WM-07`)**

- **FR-043 (`FR-WM-07`)**: *(Ubiquitous)* The system MUST enforce configurable limits from environment configuration: notebooks per user `100`; sources per notebook default `50`, configurable `50`–`300` (any other or non-integer value stops startup); `200,000,000` bytes per source; `500,000` extracted words per source.
- **FR-044 (`FR-WM-07`)**: *(Unwanted)* If an owner with 100 notebooks requests another, then creation MUST be rejected with a notebook-quota error; concurrent creates MUST NOT exceed the limit.
- **FR-045 (`FR-WM-07`)**: *(Ubiquitous)* The server MUST report the authoritative quota for a notebook: notebooks used/limit, sources used/limit (Uploading, Processing and Ready occupy a slot; Failed does not), and the per-source byte and word maxima.
- **FR-046 (`FR-WM-07`)**: *(Scope)* The upload-path quota behaviours of `FR-WM-07` are delivered with uploads in 4.5.2, not here: atomic slot reservation and release, the 200 MB / 500,000-word rejection, dismissing a Failed row without changing occupancy (`API-14`), and the UI counter "n / N_max" with "Add source" disabled at the limit (`WM-E05`).

**Workspace shell (`FR-UI-01`)**

- **FR-047 (`FR-UI-01`)**: *(Ubiquitous)* The workspace MUST render a top header (home link, editable notebook title, user profile area) and three panels: Sources (left), Chat (center), Studio (right), each with an empty-state placeholder; the Studio panel shows "Notes and Studio tools will appear here".
- **FR-048 (`FR-UI-01`)**: *(Event/State)* When the user clicks the collapse/expand toggle in the Sources or Studio panel header, the workspace MUST collapse that panel to a narrow rail (or expand it) independently of the other and widen the Chat panel, with the transition complete in `<= 200 ms`; the collapsed/expanded preference MUST persist in browser storage. With no stored preference, the default layout MUST be: >= 1280 px three columns with both side panels open; 1024–1279 px three columns with Studio collapsed; < 1024 px tabbed navigation Sources | Chat | Studio.

**Package duties (`FR-PL-01..03`, `D26`, `D27`, `DEV-08`, `DEV-09`)**

- **FR-049 (`FR-PL-01`, `FR-PL-02`, `FR-PL-03`)**: Before building on them, the package MUST run the five feasibility checks of design §10 (decorator metadata under TypeScript 7, NestJS parameter decorators under Vitest, `next build` under TypeScript 7, install scripts blocked by `allowBuilds`, the legacy-test porting approach) and record the results and any fallback taken in `research.md`.
- **FR-050 (`FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `DEV-08`)**: The package MUST port the matching Package 1.1 behaviour tests from `v4.0-legacy` before writing the code they cover (`CC-02`); a ported test may change only in paths, field names, status codes and error codes.
- **FR-051 (`FR-PL-01`, `FR-PL-02`, `D26`)**: The package MUST remove the old `apps/api` and `apps/web`, retire the nine `D21` cross-app records in `scripts/architecture-policy.json` without adding or widening any record, and close `specs/004-ui-skeleton-quality-gates` `T035` as resolved by `D26`.
- **FR-052 (`DEV-08`, `D26`)**: The package MUST remove the deterministic evals and Playwright journeys that import the old API (they return with 4.5.2–4.5.5) and keep CI (`ci.yml`, `opentofu.yml` validation) running on pull requests into `release/v4.5`.
- **FR-053 (`NFR-PERF-01`, `D27`, `DEV-09`)**: The package MUST remove the retired private-benchmark tooling outside the old apps: the `private-benchmark` modules and export of `packages/cloud`, the private measurement schemas in `packages/contracts`, the code-execution collector in `packages/evals`, `scripts/private-benchmark.mjs` with the `benchmark:private` script, and the private-benchmark parts of the v3 eval scripts. Its infrastructure variables stay until 4.5.5.

### Key Entities *(include if feature involves data)*

- **Owner account** (`FR-WM-04`, `NFR-SEC-02`, `D22`): A user known by the verified (issuer, subject) pair of an admin-created identity; the email is not the ownership key.
- **Notebook** (`FR-WM-01`, `FR-WM-04`): `id` (UUID v4, immutable), owner, `title` (1–100 code points after trim, default "Untitled notebook"), `created_at`, `updated_at`. States: Created (empty) → Active → Deleted (purged). Every notebook-owned record is scoped by `notebook_id`.
- **Notebook deletion** (`FR-WM-01`): The accepted deletion of one notebook, with an ID and a status readable by the original owner only; it carries no notebook title or content.
- **Quota snapshot** (`FR-WM-07`): Server-authoritative notebooks used/limit, sources used/limit and per-source byte and word maxima.
- **Error envelope** (`FR-PL-01`): `{ error: { code, message, details? }, request_id }`, with `code` from the one error-code enum in the shared contracts.
- **Generated table types and mutation proofs** (`FR-PL-03`): The committed types generated from the migrated schema, and the committed patches P1–P5 with their expected failing files.
- **Workspace layout preference** (`FR-UI-01`): Per-browser collapsed/expanded state of each side panel (FR-048); nothing is stored on the frontend server.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `Gate v4.5`)**: Every Package 1.1 behaviour test in this package's scope is ported from `v4.0-legacy` and passes on the new stack, each changed only in paths, field names, status codes or error codes.
- **SC-002 (`FR-WM-01`)**: Creating a notebook and seeing its workspace completes in `<= 1.0 s` P95 over 10 warm local samples; deleting a notebook removes all its relational and chunk records in `<= 2.0 s` locally.
- **SC-003 (`FR-WM-04`)**: 0 notebook records or notebook content returned to a non-owner across the API suite; 0 foreign-notebook requests reach validation or storage.
- **SC-004 (`FR-PL-01`)**: The architecture check reports 0 production imports of `@everlast-lm/api` outside `apps/api`; every backend module has at least one `@nestjs/testing` test; the envelope is asserted for validation, `401`, `403`, `404` and `500`.
- **SC-005 (`FR-PL-02`)**: The browser-safe and contracts-only architecture rules report 0 violations for `apps/web`; browser journeys run against a separately started frontend and backend; opening a notebook from home loads 0 new documents; one frontend image started with two backend URLs reaches the two backends.
- **SC-006 (`FR-PL-03`, `Gate v4.5` #4 prepared)**: Proofs P0–P5 pass, each failing (P0: passing) in the expected files; the proof job takes `<= 5 min` wall clock in CI; stale or missing generated types fail the build.
- **SC-007 (`FR-PL-01`, `Gate v4.5` #3 prepared)**: The built backend image contains no frontend build output and answers no HTML page; the nine `D21` cross-app records are gone and the architecture checks pass with no added or widened record.
- **SC-008 (`NFR-PERF-01`, `D27`)**: No private-benchmark code, script, contract schema or package export remains outside `infra/`.
- **SC-009 (`CC-02`, `D26`)**: On `release/v4.5`, lint, type-check, unit, integration, browser-journey, spec-integrity and architecture checks run in CI and pass; checks without a runner yet are reported `UNAVAILABLE`, never as passed.

## Assumptions & Out of Scope

- **In-Scope Release Constraints**:
  - The rebuild parity rule governs: the v1 cards stay normative for behaviour; URL paths, HTTP status choices, field names, error codes and table layouts may change consistently (`DEV-08`). The fixed validation status/code and the final error-code list are chosen in `/speckit-plan` (design §9). No intentional behaviour change is planned; any that appears needs its own `DEV-xx` and `Dn` before implementation.
  - During 4.5.1–4.5.4 the existing migration chain stays so `apps/worker` keeps working; this package may rewrite only the tables it owns with new migrations (design §7.5). Child tables of a notebook (sources, chunks, chat, notes, Studio artifacts) keep their existing cascade; storage purge of raw files and generated media stays with the existing cleanup path in `apps/worker`.
  - The legacy deletion status resource is kept because its test (`API-09`) is ported; only its path and status codes may change.
  - `apps/worker` and `apps/render` stay plain Node services and change only where this package's schema or contracts require it.
  - Package 1.1 tests that live outside the removed apps (`packages/contracts`, `packages/db`, `packages/evals/test/workspace-isolation.test.ts`, `apps/worker` cleanup tests) keep passing, adapted only where this package moves a contract or table.
  - `FR-PL-01` statements whose subject first appears in a later package (upload ordering in FR-010, media/chart headers in FR-006, SSE error termination in FR-015) are verified here through test-only routes and again on the real endpoints in 4.5.2 and 4.5.4 (clarified 2026-12-10).
  - `FR-WM-04` chat-level scenarios (the "OMEGA-991" question and the tampered source ID in a chat request) are verified with chat in 4.5.2; this package verifies notebook-level isolation and keeps the unchanged `C-02` tests and the workspace-isolation eval green (clarified 2026-12-10).
  - Hobby tier (`D24`/`DEV-07`): all checks run locally and free; the timing criteria are local warm-state measurements; no new KPI is introduced.
- **Out of Scope / Deferred**:
  - Everything in packages 4.5.2–4.5.6: ingestion and uploads, source selection and inspector, chat and citations, filled panels, notes, Studio, multimodal, Drive OAuth start-ticket redirect (`D11`), installable PWA (`FR-PL-04`).
  - `FR-UI-01` behaviour tied to panel content (the "n sources" counter, chat draft and scroll retention, Source Inspector widening, citation click un-collapsing the Sources panel): 4.5.2.
  - Upload-path quota enforcement (FR-046) and its `<= 200 ms` declared-size rejection (`FR-WM-07` measurable criterion): 4.5.2.
  - Moving `apps/worker` or `apps/render` to a framework; OpenAPI generation (left to the builder).
  - Cloud Run deployment, web service infrastructure, service-account permissions, Identity Platform authorised domains, migration squash and the `dev` database reset (all 4.5.5).
  - Server-side rendering of user data; runtime validation of responses in production.
  - Notebook trash/soft-delete and cloning (`FR-WM-01`); custom emojis and sorting (`FR-WM-02/03`, 4.5.3); sharing and RBAC (`FR-WM-05`, v6); deferred items `D5`/`DEV-03`, `D8`/`DEV-02`, `D10`.

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**: `C-01`, `C-02`, `C-03` frozen and unchanged; `C-02` stays the only source-read path. Preserved business invariants: server-side ownership authorization on every notebook-scoped route (`FR-WM-04`, `NFR-SEC-02`); atomic notebook-limit enforcement under concurrency (`FR-WM-07`); notebook deletion atomically cascades relational rows and records a payload-free cleanup operation, with the existing publication fence against late writes (`FR-WM-01`); idempotent create; no content in logs or error responses (`NFR-SEC-01`); `D16` single API instance and restart sweeps before listening.
- **Review relevance**: **R1** applies: removing the old `apps/api` removes the `apps/api` → `apps/worker` edge and its nine records; the new backend must not import `apps/worker` (the Studio engine moves to `packages/studio` in 4.5.3). **R2** applies: in the new backend, controllers own transport, services own multi-step use cases (create with quota and idempotency, delete with cascade and cleanup record), repositories own SQL and transactions; simple reads may use an authorized repository directly with a stated rationale. **R3** applies: new rules for `@everlast-lm/api` (no production importers; harnesses only via `./testing`), `apps/web` (contracts-only, browser-safe, `fetch` only in the API client), and the type chain (generated types, mappers, `assertNever`).
- **Unresolved ownership questions**: Where the notebook create/delete transactions and the notebook-limit check live after the rewrite (backend service plus a `packages/db` repository with explicit transaction parameters is the design default, §7.1); how `apps/worker` consumers of rewritten notebook/user repository functions adapt; which contract union and numeric field carry proofs P3/P4. These are plan decisions and must be recorded in the plan's boundary inventory.
