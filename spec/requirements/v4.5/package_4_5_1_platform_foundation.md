# Package 4.5.1 — Platform Foundation & Walking Skeleton

- **Release:** v4.5
- **Goal:** Stand up the NestJS backend and Next.js single-page frontend as separate services with one end-to-end type chain and its CI gate, and re-deliver Package 1.1 (sign-in, notebooks, base quotas) plus the empty `FR-UI-01` three-pane shell on them.
- **FRs:** `FR-PL-01`, `FR-PL-02`, `FR-PL-03` (new). Re-delivered on the new stack: [`FR-WM-01`](../v1/package_1_1_workspace_foundation.md#fr-wm-01--notebook-crud), [`FR-WM-04`](../v1/package_1_1_workspace_foundation.md#fr-wm-04--isolated-knowledge-context), base quotas of [`FR-WM-07`](../v1/package_1_1_workspace_foundation.md#fr-wm-07--resource-quotas-baseline-v10), [`FR-UI-01`](../v1/package_1_4_ui_skeleton_quality_gates.md#fr-ui-01--adaptive-3-column-workspace-layout) (shell with empty panels only).
- **Gate criteria (SRS §5.4):** The Package 1.1 tests pass on the new stack; the `FR-PL-01..03` checks on the cards below pass. Gate v4.5 items (3) and (4) are prepared here (architecture checks, proof job) but are only passed in package 4.5.5. Statements on these cards about Cloud Run deployment, infrastructure and service-account permissions are verified in package 4.5.5 (Gate v4.5 #3); 4.5.1 checks them locally with separately built container images and separately started processes.
- **Out of scope:** Everything in packages 4.5.2–4.5.6; moving `apps/worker` or `apps/render` to a framework; new user features.

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including [rebuild parity](../README.md#rebuild-parity-v45) and the [integration branch](../README.md#integration-branch-v45).

**Scope clarifications** (owner, 2026-12-10, [`specs/016-platform-foundation`](../../../specs/016-platform-foundation/spec.md#clarifications))
- Base quotas of `FR-WM-07` here: the 100-notebook limit, startup validation of the source limit (50–300) and the server-reported quota (notebooks and sources used/limit, 200,000,000 bytes, 500,000 words). The upload-path parts (slot reservation and release, size and word rejection, Failed-row dismissal, the "n / N_max" counter with "Add source" disabled) come with uploads in [4.5.2](package_4_5_2_core_grounded_workspace.md#rebuild-scope).
- Creating a notebook opens an "Add sources" dialog frame (title, close button, placeholder text) without a working upload; its upload controls come in 4.5.2.
- The `FR-UI-01` shell includes the full layout behaviour (independent collapse to a rail, preference kept in the browser, width-based defaults, transitions `<= 200 ms`); checks that need panel content come in 4.5.2.
- `FR-PL-01` rules for endpoint types that arrive later (upload ordering, media and chart headers, SSE error event) are tested here through test-only routes on the backend's `./testing` entry and again on the real endpoints in 4.5.2 and 4.5.4.
- The chat-based `FR-WM-04` scenarios are verified with chat in 4.5.2; this package covers notebook-level isolation and keeps the existing `C-02` tests passing.

**Plan decisions** (builder, 2026-12-10, [`specs/016-platform-foundation/research.md`](../../../specs/016-platform-foundation/research.md))
- Validation failures answer `422` with code `ValidationFailed` and the field issues in `details`; the error-code enum stays `AppErrorCode` in `@everlast-lm/contracts` (4.5.1 adds `ServiceUnavailable` for readiness).
- URL paths keep the v4.0 names (`/healthz`, `/readyz`, `/auth/config`, `/auth/local/login`, `/api/notebooks…`, `/api/notebook-deletions/{id}`); `GET /auth/config` returns one `SignInMethod` union (`local`, `password`, `oidc`, `saml`).
- Proof carriers: P1 notebook mapper; P2 notebook card title; P3 home notebook counter; P4 sign-in method switch; P5 `updated_at` in mapper and card.

**Implementation notes** (builder, 2026-12-10, [`specs/016-platform-foundation/plan.md`](../../../specs/016-platform-foundation/plan.md#implementation-decisions-2026-12-10-speckit-implement) I1–I8; v4.0 behaviour kept, no new `DEV-xx`)
- `Idempotency-Key` stays a UUID; the local development sign-in token stays in `localStorage` (second tab signed in, `WM-E04`).
- The frontend reads only `API_BASE_URL` and `NODE_ENV`; the CSP `frame-src` is the default auth domain `https://*.firebaseapp.com`.
- The type proofs run `pnpm typecheck --force`; all six take about 90 s locally.
- The root image is worker-only from this package on; the cut-over in [4.5.5](package_4_5_5_active_learning_cutover.md#package-duties) moves the `api` Cloud Run service to the `apps/api` image. CI's judged job returns with the ported live runner there.

**Package duties** (design: [`docs/v4.5-platform-rebuild-design.md`](../../../docs/v4.5-platform-rebuild-design.md) §6, §7.1, §10)
- Run the five feasibility checks of design §10 first and record results and any fallback taken in the feature's `research.md`: decorator metadata under TypeScript 7, NestJS parameter decorators under Vitest, `next build` under TypeScript 7, install scripts blocked by `allowBuilds`, and the legacy-test porting approach.
- Done at the v4.5 kickoff (2026-12-10): the `v4.0-legacy` tag and the integration branch `release/v4.5` exist (see the [integration branch](../README.md#integration-branch-v45) rule); this package's branch starts from `release/v4.5`.
- Port the Package 1.1 behaviour tests from the `v4.0-legacy` tag before writing code (`CC-02`); a ported test may change only in paths, field names, status codes and error codes (`DEV-08`).
- Remove the old `apps/api` and `apps/web`. This retires the nine `D21` cross-app exceptions in `scripts/architecture-policy.json` and closes `specs/004` task `T035` as resolved by `D26`.
- Remove the deterministic evals and Playwright journeys that import the old API; they return with packages 4.5.2–4.5.5 (`DEV-08`).
- Done at the v4.5 kickoff: CI (`ci.yml`, and `opentofu.yml` validation) runs on pull requests into `release/v4.5`. Keep it running when the old apps and their jobs are removed.
- Remove the private `NFR-PERF-01` benchmark tooling retired by `D27` that lives outside the old apps: the `private-benchmark` modules and export of `packages/cloud`, the private measurement schemas in `packages/contracts`, the code-execution collector in `packages/evals`, `scripts/private-benchmark.mjs` with the `benchmark:private` script, and the private-benchmark parts of the v3 eval scripts. Its infrastructure variables are removed in package 4.5.5.

---

### FR-PL-01 — Separate NestJS Backend Service

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.1 |
| Priority (within package) | P1 |
| Actors | Owner |
| Depends on | C-02, D26 |
| Evidence status | Not applicable: owner requirement (`D26`), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* The system shall serve every HTTP API endpoint from one standalone backend service built with NestJS (current major), deployed as its own Cloud Run service and serving no frontend assets.
- *Ubiquitous:* The backend shall organise domain code in NestJS modules and provide services and adapters through NestJS dependency injection, with ports (model, storage, embedder, sandbox, delegation broker and similar) bound to injection tokens so that tests can override them.
- *Ubiquitous:* A global authentication guard shall protect every route except routes explicitly marked public; a notebook-ownership guard shall protect every notebook-scoped route.
- *Ubiquitous:* The backend shall validate request bodies, query strings and route parameters against the shared `@everlast-lm/contracts` schemas through NestJS's Standard Schema support.
- *Ubiquitous:* The backend shall accept cross-origin requests only from the configured frontend origin (strict CORS allowlist).
- *Ubiquitous:* Media and chart endpoints shall be embeddable by the frontend origin: their responses carry `Cache-Control: private, no-store` and a `Cross-Origin-Resource-Policy` that lets the frontend origin load them (not the `same-origin` default), and every request is authorised on its own.
- *Ubiquitous:* One global exception filter shall emit every error in the envelope `{ error: { code, message, details? }, request_id }`.
- *Unwanted:* If a body, query or parameter fails validation, then the backend shall respond with one fixed validation status and code and list the field issues in `details`.
- *Unwanted:* If a protected route is called without a valid ID token, then the backend shall respond `401`.
- *Unwanted:* If the notebook exists but belongs to another user, then the backend shall respond `403`; if it does not exist or its ID is malformed, `404` (the ownership guard runs before validation, so it must not pass a malformed ID to the database).
- *Unwanted:* If an unexpected error occurs, then the backend shall respond `500` and include no model output, chunk text or source content in the response or logs (`NFR-SEC-01`).
- *Ubiquitous:* No other workspace shall import backend production code. Harnesses (evals, the E2E server) may use only the backend's `./testing` entry.

**User story:** As the owner of a portfolio project, I want the API to be a NestJS service of its own, so that the backend shows idiomatic modules, dependency injection, guards and validation and can be deployed and scaled separately from the UI.

**Reference behaviour:** Not applicable. Behaviour of every endpoint follows the v1–v4 FR cards under the [rebuild parity rule](../README.md#rebuild-parity-v45).

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| `Authorization` header | `Bearer <Identity Platform ID token>` | Verified on every non-public route | — |
| Request body, query, params | JSON / strings | Must match the contract schema of the endpoint; size and count limits from the v1–v4 cards | — |
| Local sign-in mode | Environment flag | Allowed in development and tests only; the service refuses to start with it in production | Off |

**Outputs & state**
- Visible: JSON responses and SSE streams typed by `@everlast-lm/contracts`; errors only in the shared envelope.
- Persisted: unchanged from the v1–v4 cards (table layouts may change under `DEV-08`).
- States: start → migrations applied → `D16` restart sweeps done → listening → graceful shutdown.

**Acceptance criteria (Gherkin)**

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

Scenario: Backend image serves no web assets
  Given the built backend container image
  When its file system and routes are inspected
  Then it contains no frontend build output and serves no HTML pages
```

**Edge & error cases**
- Unknown path → `404` in the shared envelope (no stack trace, no framework default page).
- Malformed notebook ID in a notebook-scoped path → `404` in the shared envelope, never `500`.
- Request from an origin other than the frontend origin → no CORS headers granted; media and chart responses without valid authorisation → `401`/`403`, never cached.
- Error raised after an SSE stream has started → the stream ends with the error event defined by the chat card; no JSON envelope mid-stream.
- Domain errors that encode card behaviour (e.g. empty scope, invalid snapshot, revision conflict) keep their own codes from one enum in `@everlast-lm/contracts`.

**Measurable criteria**
- The architecture check reports 0 production imports of `@everlast-lm/api` outside `apps/api`.
- Every backend module has at least one `@nestjs/testing` test; the envelope is asserted for validation, `401`, `403`, `404` and `500`.

**Deviations from reference:** `DEV-08`: no compatibility with v4.0 URL paths, HTTP/SSE shapes or error codes.

**Out of scope:** Moving `apps/worker` or `apps/render` to NestJS; OpenAPI generation (left to the builder).

**Open questions:** None.

---

### FR-PL-02 — Separate Next.js Single-Page Frontend

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.1 |
| Priority (within package) | P1 |
| Actors | Owner |
| Depends on | FR-PL-01, FR-UI-01, D26 |
| Evidence status | Not applicable: owner requirement (`D26`), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* The UI shall be a single-page application built with Next.js (App Router, React), deployed as its own Cloud Run service (`output: "standalone"`, minimum 0 instances) and talking to the backend only over its HTTP API.
- *Event:* When the user moves between the notebook home `/` and a workspace `/notebook/[id]`, the frontend shall navigate on the client without reloading the document.
- *Ubiquitous:* The frontend service shall read the backend URL from its environment at runtime; changing it shall need no rebuild.
- *Ubiquitous:* Only the typed API client in `src/lib/api/` shall call `fetch` for API traffic; it attaches the ID token.
- *Ubiquitous:* The frontend's only workspace production dependency shall be `@everlast-lm/contracts`; the frontend service shall hold no database, storage or model credentials.
- *Ubiquitous:* The frontend server shall set a nonce-based Content-Security-Policy on every page response.
- *Unwanted:* If the backend is unreachable, then the frontend shall show a visible error state with a retry action, never a blank page.
- *Unwanted:* If the ID token has expired and cannot be refreshed, then the frontend shall return the user to sign-in.

**User story:** As the owner of a portfolio project, I want the UI to be a Next.js single-page app of its own, so that frontend and backend are built, deployed and reviewed as separate services.

**Reference behaviour:** Layout and interaction follow [`FR-UI-01`](../v1/package_1_4_ui_skeleton_quality_gates.md#fr-ui-01--adaptive-3-column-workspace-layout) and the v1–v4 cards.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| `API_BASE_URL` | Absolute URL | Read at runtime by the frontend server | — |
| Firebase web configuration | Public client values | No secrets | — |

**Outputs & state**
- Visible: notebook home and the three-pane workspace shell.
- Persisted: nothing on the frontend server; session state in the browser only.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Navigating home → notebook does not reload the document
  Given the signed-in owner on the notebook home
  When they open a notebook
  Then the workspace for that notebook is shown
  And the browser did not load a new document

Scenario: Changing API_BASE_URL needs no rebuild
  Given one built frontend image
  When it is started twice with two different API_BASE_URL values
  Then each instance sends API requests to its own configured backend

# Verified in package 4.5.5 (Gate v4.5 #3), when the web service infrastructure exists.
Scenario: Frontend service account cannot read the database or bucket
  Given the infrastructure definition for the frontend service
  When its service account permissions are inspected
  Then it has log writing only and no database, storage or model access
```

**Edge & error cases**
- Direct load or browser refresh of `/notebook/[id]` → the workspace loads for that notebook.
- Backend returns the shared error envelope → the UI shows its `message`, never raw JSON.

**Measurable criteria**
- The `browser-safe` and contracts-only architecture rules report 0 violations for `apps/web`.
- Playwright journeys run against a separately started frontend and backend.

**Deviations from reference:** None.

**Out of scope:** Installable PWA (`FR-PL-04`, package 4.5.6); server-side rendering of user data.

**Open questions:** None.

---

### FR-PL-03 — End-to-End Type Safety & CI Type-Propagation Gate

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.1 |
| Priority (within package) | P1 |
| Actors | Owner (as developer) |
| Depends on | FR-PL-01, FR-PL-02, C-01, C-02, C-03 |
| Evidence status | Not applicable: owner requirement (`D26`) |

**Requirement (EARS)**
- *Ubiquitous:* Table types shall be generated from the migrated database schema and committed; repositories shall use a query builder checked against them (default: Kysely with `kysely-codegen`).
- *Ubiquitous:* Every repository result that crosses the API boundary shall be mapped by a typed function to its contract type; domain unions and enums shall be imported from `@everlast-lm/contracts`, never redefined.
- *Ubiquitous:* Backend controllers and the frontend API client shall take their request and response types from the same contracts.
- *Ubiquitous:* Views shall display contract fields through typed formatters or typed display components and switch over unions exhaustively with `assertNever`.
- *Event:* When CI migrates a fresh database and the regenerated table types differ from the committed ones, the build shall fail.
- *Event:* When a mutation patch changes a type incompatibly, type-checking shall fail in the expected mapper or view.

**User story:** As the owner, I want a schema or contract change to break the build wherever it is not followed through, so that the API and the UI cannot silently drift apart.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Mutation patches | Git patches in the repository | One per proof P1–P5 below | — |
| Proof job | CI job | Runs in a throwaway Git worktree with the real type-check commands; no separate overlay `tsconfig` | — |

**Outputs & state**
- Visible: CI job result naming each proof and the file where type-checking failed.
- Persisted: committed generated table types.

**Acceptance criteria (Gherkin)**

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

**Edge & error cases**
- P0: the unmutated copy passes type-checking; otherwise the job fails before any mutation runs.
- A mutation that fails in an unexpected file only → the proof fails (the chain is not where the card says).
- Generated types missing or stale in a pull request → the build fails with the diff.

**Measurable criteria**
- Proofs P0–P5 pass, each failing (or, for P0, passing) in the expected files.
- The whole proof job takes `<= 5 min` wall clock in CI.

**Deviations from reference:** None.

**Out of scope:** Runtime validation of responses in production.

**Open questions:** None.
