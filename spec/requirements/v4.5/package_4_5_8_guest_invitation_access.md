# Package 4.5.8 — Guest Invitation & Time-Limited Demo Access (Draft)

- **Release:** v4.5 (optional post-cut-over add-on; merges into `main` after v4.5 cut-over, independent of v5.0)
- **Goal:** Enable the owner to grant time-limited, single-use demo access to pre-provisioned guest accounts via invitation links/codes without self-registration, with a mandatory persisted disclaimer gate, cost-guarded on-demand environment wake-up, strict per-guest LLM/resource quotas, a restricted guest account UI, a live expiry countdown, and owner contact notices.
- **FRs:** `FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `FR-GA-04`, `FR-GA-05`, `FR-GA-06` (SRS §3.6)
- **Gate criteria (SRS §5.4):** Not part of Gate v4.5. Every card's measurable criteria plus the existing Gate v1.0–v4.5 local suites must pass before merging into `main`. On `dev`, guest demos operate under the 2026-12-21 `DEV-10`/`D29` amendment (technical content telemetry allowed only after persisted guest disclaimer acknowledgement; `staging`/`prod` remain strictly `redacted`).
- **Out of scope:** Public self-registration or open signup (`D22`/`DEV-06`); self-service guest account/profile management or password recovery; payment/billing or paid quota top-ups; collaborative sharing across users (`FR-WM-05`, v6.0); automatic deletion of expired guest accounts or their created workspace data; automated email delivery of invitations by the application (owner sends generated links/codes out of band).

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules). Builds on `FR-PL-01..03` (separate backend and frontend), `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-OBS-04`, `D4`, `D22`/`DEV-06`, and `D29`/`DEV-10`. Architectural choices (wake-up orchestration, paused-service startup/shutdown mechanism, code validation outside the paused database, token/session model, and `DEV-10` disposition) will be recorded in a dedicated `Dn` decision before `/speckit-plan` completes.

## Binding rules for every card in this package

- **No self-registration (`D22`/`DEV-06`, `NFR-SEC-02`):** Guests can never register, create accounts, or elevate privileges. Every guest invitation binds strictly to one owner-created guest account provisioned in advance.
- **Tenant & notebook isolation (`FR-WM-04`, `C-02`, `NFR-EVAL-04`):** A guest account is isolated like any other Owner account under `v1–v5` owner-only semantics. A guest can access only notebooks owned by their bound guest account and can never view or mutate the owner's or another guest's notebooks, sources, chat history, notes, or artifacts.
- **Server-side enforcement (`NFR-SEC-02`):** Disclaimer acknowledgement, session expiry, account lockout, on-demand wake-up authorization, and LLM/resource quotas are all enforced server-side. Client UI banners and disabled buttons are informational helpers, never security boundaries.
- **Cost protection first (`D4`, `D24`):** Unauthenticated or invalid requests MUST NOT wake paused expensive backend infrastructure, and concurrent requests MUST NOT race past per-guest LLM quotas.
- **Preserved audit trail (`FR-GA-02`, `FR-GA-03`):** Expired or revoked guest accounts and the notebooks/data created during the demo are retained in the database in a permanently locked state rather than deleted; disclaimer acceptance is persisted on the guest account.
- **Content-free telemetry & `DEV-10` disposition (`NFR-SEC-01`, `D29`/`DEV-10`, owner decision 2026-12-21):** On `dev` only, technical content telemetry (`EVERLAST_TELEMETRY_CONTENT=full`) is permitted for demo guest sessions after persisted disclaimer acknowledgement (`FR-GA-03`); `staging` and `prod` remain strictly `redacted`. Credentials, raw invitation codes, and session tokens MUST ALWAYS remain masked/redacted in logs, traces, and metrics, and metric labels MUST stay content-free.

---

### FR-GA-01 — Admin-Provisioned Guest Accounts & One-Time Invitation Redemption

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.8 |
| Priority (within package) | P1 |
| Actors | Owner (as administrator provisioning guest accounts and invitations); Invited Guest (redeeming link/code) |
| Depends on | `FR-WM-04`, `FR-PL-01`, `FR-PL-02`, `NFR-SEC-02`, `D22`/`DEV-06` |
| Evidence status | Not applicable: owner requirement (2026-12-21), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* The system shall allow only the owner/administrator to provision guest user accounts and generate one-time activation codes and corresponding invitation links bound to a single pre-provisioned guest account; no public registration or guest self-signup endpoint shall exist (`D22`/`DEV-06`).
- *Ubiquitous:* Each activation code shall be cryptographically high-entropy (unguessable), stored only as a cryptographic hash (never plaintext) in persistent storage, and linked 1:1 to its pre-provisioned guest user account.
- *Event:* When a guest opens a valid, unused, unexpired invitation link (or submits a valid activation code), the system shall atomically consume the one-time activation code, start the guest session bound to the linked pre-provisioned guest account without prompting for email/password login, and redirect/open the guest flow.
- *State:* While an activated guest session is valid and not expired or revoked, browser reloads and navigation within the same authenticated client session shall remain authenticated without requiring code re-entry.
- *Unwanted:* If an activation code is malformed, unknown, already consumed, expired, revoked, or bound to a locked guest account, then the system shall reject redemption with a clear non-enumerating error screen (including the owner's contact email) and shall create no session.
- *Unwanted:* If two concurrent redemption requests submit the same unused activation code simultaneously, then the system shall allow at most one redemption to succeed and reject the other atomically.

**User story:** As the owner, I want to send a single-use invitation link to an external reviewer so they can immediately enter a pre-provisioned guest account without registering or typing credentials.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Activation code entropy | Opaque URL-safe token | ≥ 128 bits of cryptographic randomness | 256-bit URL-safe token |
| Invitation link expiry (before first use) | Positive duration | Configurable per invitation; unredeemed codes expire after this window | 7 days |
| Redemption rate limit | Requests per IP / window | Bounded brute-force protection on redemption endpoint | Plan decides (e.g., 10 attempts / 15 min) |

**Outputs & state**
- Visible: Automatic transition into startup screen (if backend paused) → Welcome & Disclaimer page (first login) → Workspace; or clear invalid/used/expired invitation notice with owner contact email.
- Persisted: Guest account record (`account_type = guest`, status), invitation record (code hash, bound `guest_user_id`, invitation expiry, consumed timestamp, status), active guest session record.
- States (invitation): `Pending → Redeemed → Invalidated` (or `Pending → Expired | Revoked`).

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Guest redeems a valid one-time invitation link
  Given the owner provisioned guest account G and generated unused invitation code C bound to G
  When the guest opens the invitation link containing C
  Then code C is marked consumed atomically
  And a guest session bound to G is established with no login screen
  And the guest is routed to the Welcome & Disclaimer page

Scenario: Second use of an already redeemed code is rejected
  Given invitation code C was already redeemed by guest browser A
  When another client submits code C
  Then redemption is rejected without creating a session
  And the user sees an invitation-invalid notice with the owner contact email

Scenario: Concurrent redemption allows only one winner
  Given an unused invitation code C
  When two clients submit C concurrently
  Then exactly one succeeds and receives a guest session
  And the other is rejected
```

**Edge & error cases**
- Code missing or malformed in URL → show invalid-invitation screen with contact email; do not leak whether a code format or account exists.
- Invitation link expired before first click → transition/treat as expired, reject redemption, never authenticate.
- Guest refreshes page after redemption (before or after disclaimer) → existing session stays valid; code is not re-consumed.
- Invitation code passed in URL query/fragment → strip code from browser history/URL immediately upon redemption so it does not linger in browser history or referrers, and never log the raw code.

**Measurable criteria**
- Automated integration tests verify single-use atomic consumption, concurrent redemption race (1 winner / N−1 rejected), unredeemed expiry, unknown-code rejection, and non-logging of raw activation codes.

**Deviations from reference:** Extends `D22`/`DEV-06` (admin-created accounts only) by adding single-use admin-issued invitation links for pre-provisioned guest accounts while preserving the prohibition on public self-registration.

**Out of scope:** Automated email dispatch; multi-use group invite codes; OAuth/social guest sign-in.

**Open questions:** None (covered by package-level open questions).

---

### FR-GA-02 — Time-Limited Demo Session & Permanent Account Lockout

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.8 |
| Priority (within package) | P1 |
| Actors | Invited Guest; Owner (as administrator revoking or auditing expired guest accounts) |
| Depends on | `FR-GA-01`, `FR-WM-04`, `NFR-SEC-02`, `C-02`, `C-03` |
| Evidence status | Not applicable: owner requirement (2026-12-21), no reference-product behaviour |

**Requirement (EARS)**
- *Event:* When a guest invitation is redeemed, the system shall set the guest session expiration timestamp to `activated_at + session_duration` (default `24 hours`, configurable per invitation by the owner).
- *Event:* When the guest session reaches its expiration timestamp (or is manually revoked by the owner), the system shall immediately terminate all active sessions for that guest account, mark the guest account as permanently `locked` in the database, and permanently invalidate its activation code.
- *Ubiquitous:* Locking or expiring a guest account shall NOT delete the guest user record or any notebooks, sources, chat history, notes, or Studio artifacts created during the session; all data shall remain persisted and linked to the locked guest account for owner inspection or manual cleanup.
- *Unwanted:* If a request arrives using a session token or activation code belonging to an expired or locked guest account, then the system shall reject the request server-side (`401`/`403` with a distinct guest-expired error code), prevent any new chat, ingestion, note, or Studio mutation, and block publication of any in-flight background work for that guest (`C-02`/`C-03` access re-check).
- *Unwanted:* Once a guest account transitions to `locked`, the system shall reject any subsequent authentication attempt for that account (no automatic unlock or code reuse).

**User story:** As the owner, I want every guest session to end automatically after its granted duration (default 24 hours) and permanently lock the guest account while preserving created demo data, so access cannot linger indefinitely and I can review what was created.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Session duration | Positive integer (hours) | 1 to 168 hours (configurable by owner per invitation) | 24 hours |
| Lockout enforcement | Server clock check | Checked on every authenticated request + background sweep | Immediate on request after `expires_at` |

**Outputs & state**
- Visible: Immediate transition in the frontend to a clear "Demo session expired" screen showing the owner's contact email address.
- Persisted: Guest account status `Provisioned → Active → Locked`; session status `Active → Expired | Revoked`; activation code `Invalidated`; notebooks/sources/chat/notes/artifacts preserved intact.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Guest session expires after 24 hours and locks the account
  Given guest account G activated at T0 with a 24-hour session duration and created notebook N
  When server time reaches T0 + 24 hours
  And the guest sends any workspace API request
  Then the request is rejected with a session-expired error
  And guest account G is marked permanently locked in the database
  And the activation code bound to G is invalidated
  And notebook N and its contents remain persisted in the database linked to G

Scenario: Locked guest account can never authenticate again
  Given guest account G is in status Locked
  When any client presents a former session token or activation code for G
  Then authentication is rejected server-side

Scenario: Owner revokes an active guest session early
  Given guest account G has an active session with 12 hours remaining
  When the owner revokes G's access
  Then G's active sessions are immediately invalidated
  And G transitions to Locked and its activation code is invalidated
```

**Edge & error cases**
- Guest has an in-flight Studio job or ingestion job when the 24-hour mark passes → workers re-verify guest account status before reading chunks and before publishing (`C-02`/`C-03`), failing publication cleanly without exposing stale output.
- Guest closes browser and never returns after expiry → next sweep or next incoming request/audit check still reflects `Locked` / expired deterministically; no active session survives past `expires_at`.
- Clock skew on client browser → countdown and expiry enforcement use server-authoritative `expires_at` / remaining seconds returned by the server, never trusting client clock alone.

**Measurable criteria**
- Automated integration tests verify exact expiry at `expires_at`, immediate revocation, persistent `Locked` state, preservation of created notebooks/sources/messages in the DB, and rejection of subsequent API and worker operations.

**Deviations from reference:** None.

**Out of scope:** Extending an expired guest session in-place; deleting expired guest data automatically.

**Open questions:** None.

---

### FR-GA-03 — Mandatory First-Login Welcome & Legal Disclaimer Acknowledgement

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.8 |
| Priority (within package) | P1 |
| Actors | Invited Guest |
| Depends on | `FR-GA-01`, `FR-GA-02`, `FR-GA-06`, `NFR-SEC-01`, `D29`/`DEV-10` |
| Evidence status | Not applicable: owner requirement (2026-12-21), no reference-product behaviour |

**Requirement (EARS)**
- *State:* While a guest account has not acknowledged the welcome disclaimer (`disclaimer_accepted = false`), the frontend shall display only the Welcome & Disclaimer page and shall block access to the workspace dashboard and notebooks.
- *Ubiquitous:* The Welcome & Disclaimer page shall clearly present: (1) a brief explanation of how the demo works, (2) the granted session duration and remaining time plus notice of usage limits, (3) legal disclaimer text stating no liability and no warranty ("as-is" demonstration), (4) a clear notice that all data entered during the demo session will be logged and tracked for technical reasons and instructing the guest NOT to enter personal, confidential, or sensitive data, and (5) the owner's contact email address.
- *Event:* When the guest explicitly confirms acknowledgement (e.g., checks the required confirmation control and submits acceptance), the system shall persist `disclaimer_accepted = true`, `disclaimer_accepted_at` (UTC timestamp), and `disclaimer_version` on the guest account record in the database, and then allow the guest into the application workspace.
- *Unwanted:* If a guest with `disclaimer_accepted = false` calls any application workspace API (notebooks, sources, chat, notes, studio, exports) directly before acknowledging the disclaimer, then the backend shall reject the request (`403` with a distinct `DisclaimerRequired` error code).
- *State:* While `disclaimer_accepted = true` and the guest session remains active, subsequent page reloads or visits during the active session shall enter the workspace directly without re-prompting the disclaimer.

**User story:** As the owner, I want every guest to read and explicitly accept a demo welcome and legal/data-tracking disclaimer on first entry—persisted in the database—so that guests understand the demo's time/usage limits and know not to enter personal data.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Explicit consent checkbox / confirmation | Boolean | Must be explicitly checked by user before submit button enables | Unchecked (`false`) |
| `disclaimer_version` | Non-empty string | Version identifier of the accepted legal notice | `"v1"` |

**Outputs & state**
- Visible: Welcome & Disclaimer page with explicit checkbox + "Start Demo" / "Accept & Continue" action; transitions to workspace upon persisted acceptance.
- Persisted: On the guest user account record: `disclaimer_accepted` (boolean, default `false`), `disclaimer_accepted_at` (nullable UTC timestamp), `disclaimer_version` (nullable string).

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: First-time guest must accept disclaimer before accessing workspace
  Given guest account G has just redeemed an invitation and has disclaimer_accepted = false
  When the guest loads the application
  Then the Welcome & Disclaimer page is displayed with demo overview, session duration, legal no-liability disclaimer, no-personal-data / technical-tracking warning, and owner contact email
  And direct API requests to list or create notebooks are rejected with 403 DisclaimerRequired

Scenario: Accepting the disclaimer persists acknowledgement and unlocks workspace
  Given guest account G is on the Welcome & Disclaimer page
  When the guest checks the acknowledgement box and confirms
  Then the database records disclaimer_accepted = true, a UTC disclaimer_accepted_at timestamp, and disclaimer_version on account G
  And the guest enters the application workspace
  And reloading the page opens the workspace directly without showing the disclaimer again
```

**Edge & error cases**
- Guest submits acceptance without checking the confirmation box → rejected client-side and server-side; `disclaimer_accepted` remains `false`.
- Guest clicks acceptance twice concurrently → idempotent; preserves the original `disclaimer_accepted_at` timestamp and returns success.
- Session expires while guest is reading the Welcome & Disclaimer page → accepting after `expires_at` is rejected with session-expired error and transitions to the expired screen; `disclaimer_accepted` is not mutated after lock.
- Regular owner account (non-guest) → unaffected; owner does not see the guest disclaimer gate.

**Measurable criteria**
- Integration and browser tests verify that 100 % of workspace API routes return `403 DisclaimerRequired` while `disclaimer_accepted = false`, and succeed immediately once persisted as `true`.

**Deviations from reference:** None.

**Out of scope:** Multi-language legal translation management; downloadable signed PDF receipts.

**Open questions:** None (resolved 2026-12-21: `DEV-10`/`D29` amended so `dev` technical content telemetry is permitted for disclaimer-acknowledged demo guests, with credentials/invite codes/session tokens masked and `staging`/`prod` strictly `redacted`).

---

### FR-GA-04 — On-Demand Environment Wake-Up & Cost-Guarded Startup Gate

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.8 |
| Priority (within package) | P1 |
| Actors | Invited Guest; Owner (as cost-conscious operator) |
| Depends on | `FR-GA-01`, `FR-GA-02`, `FR-PL-01`, `FR-PL-02`, `D4`, `D17`/`DEV-05` |
| Evidence status | Not applicable: owner requirement (2026-12-21), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* While expensive backend infrastructure (specifically the persistent database) is paused to prevent idle cloud costs (`D4`), a lightweight scale-to-zero entry layer shall remain reachable on the application URL to accept incoming guest invitation requests without incurring idle database compute charges.
- *Event:* When an incoming request presents an invitation activation code while the backend/database is paused, the entry layer shall validate the code BEFORE initiating startup of paused backend infrastructure.
- *Unwanted:* If an unauthenticated request or a request with an invalid, malformed, unknown, expired, or already-invalidated activation code arrives while the backend/database is paused, then the entry layer shall reject the request immediately and MUST NOT trigger startup of paused backend services.
- *Event:* When a valid invitation code (or valid active non-expired session) arrives while the backend/database is paused, the entry layer shall trigger on-demand startup of the paused backend services and return a starting/waking status so the frontend displays a clear "Starting demo environment…" progress screen and automatically transitions once the backend is ready. Ready means that the database can be used, not only that the cloud provider reports it as running (corrected 2026-12-30, `T055`).
- *State:* During the startup wait, the frontend shall explain the slow on-demand start/stop limitation of the low-cost Cloud SQL tier and the additional cost of continuous availability below the estimated waiting time.
- *State:* While on-demand startup is already in progress, repeated polls or concurrent valid requests shall join/observe the in-progress startup idempotently without issuing duplicate startup commands.
- *Unwanted:* If on-demand startup fails or exceeds its startup timeout, then the frontend shall display a clear unavailable/retry notice including the owner's contact email address rather than hanging indefinitely.
- *Event:* When the running backend has received zero authenticated requests and has zero in-flight background jobs for the configured idle pause window (default `30 minutes`), the system shall automatically pause the database to eliminate idle compute charges.
- *Event:* When a returning guest with a valid, non-expired session arrives while the database is paused following an idle shutdown, the entry layer shall validate that active session BEFORE triggering on-demand re-wake, show the "Starting demo environment…" screen, and restore the guest directly into their workspace once `Ready` (expired or locked sessions shall NEVER trigger re-wake).
- *Event:* When the owner uses the app with a valid sign-in while the environment is paused, the entry layer shall validate the sign-in, start the environment without a guest, and complete the refused request once `Ready`.

**User story:** As the owner keeping cloud costs near zero when nobody is using the app, I want paused backend services to wake up automatically only when a guest clicks a valid invitation link—while showing a clean startup screen—so I never pay for idle uptime and random scanners cannot wake my database.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Readiness polling interval | Seconds | Frontend status polling during wake-up | 3–5 seconds |
| Wake-up timeout | Seconds | Bounded UI wait before showing retry + contact email (real DB cold start is typically 60–180 s; excluded from warm `NFR-PERF-01` latency per `D17`/`DEV-05`) | 300 seconds (5 min) |
| Idle auto-pause window | Minutes | Automatic DB pause after zero requests and zero active background jobs; configurable | 30 minutes |

**Outputs & state**
- Visible: "Starting demo environment…" progress screen with elapsed/status feedback; automatic redirect into Disclaimer/Workspace when ready; clear failure/timeout screen with retry button and owner contact email if startup fails.
- Persisted: Wake-up trigger/audit state; pre-wake code validation metadata (synchronized at invitation creation/revocation so validation succeeds while database is paused).
- States (environment): `Paused → Starting → Ready` (and `Ready → Paused` per shutdown policy).

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Invalid code never wakes a paused backend
  Given the backend database is in state Paused
  When a client visits the invitation link with an unknown or expired code
  Then the entry gate rejects the request immediately
  And zero backend/database start operations are triggered

Scenario: Valid invitation link wakes paused backend and transitions seamlessly
  Given the backend database is in state Paused
  And invitation code C is valid and unused
  When the guest opens the invitation link with C
  Then the entry gate validates C and triggers on-demand backend startup
  And the frontend displays a "Starting demo environment…" progress screen
  And once the backend reports Ready, redemption completes and the Welcome & Disclaimer page opens automatically

Scenario: Idle backend auto-pauses and seamlessly re-wakes for an active returning guest
  Given the backend database is Ready and has had zero requests and zero active jobs for 30 minutes
  When the idle check runs
  Then the database is automatically paused
  And when guest G with a valid non-expired session returns later within their 24-hour window
  Then the entry gate validates G's session, triggers on-demand re-wake, shows "Starting demo environment…", and opens G's workspace once Ready

Scenario: Startup failure shows clear recovery and contact email
  Given the backend database fails to start within the wake-up timeout
  When the frontend polls startup status
  Then the guest sees an unavailable notice with a retry option and the owner's contact email
```

**Edge & error cases**
- Guest clicks invitation link when backend is ALREADY `Ready` → skips the wake-up waiting screen and proceeds directly to redemption and Welcome & Disclaimer.
- Guest refreshes the browser while environment is `Starting` → rejoins the same `Starting` state without triggering duplicate start commands and without losing/burning their activation code prematurely before the database is ready to persist redemption.
- Bot/scanner hits `/` or `/invite/random` continuously while paused → rejected at the entry layer with zero database start calls and bounded rate limiting.

**Measurable criteria**
- Automated contract/integration tests with an infrastructure controller double prove: 0 start invocations on invalid/expired/missing codes, exactly 1 idempotent start invocation on concurrent valid requests, code preservation across wake-up until DB redemption completes, and clean UI transition from `Starting` to `Ready` or `Failed`.

**Deviations from reference:** Wake-up delays are explicitly excluded from warm `NFR-PERF-01` latency gates under `D17`/`DEV-05`.

**Out of scope:** Multi-region failover or high-availability warm standby (`D4` scale-to-zero single-region hobby tier).

**Open questions:** None (resolved 2026-12-21: automatic idle pause after 30 min default with seamless re-wake for valid non-expired guest sessions).

---

### FR-GA-05 — Strict Per-Guest LLM & Resource Usage Quotas

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.8 |
| Priority (within package) | P1 |
| Actors | Invited Guest; Owner (as cost-capped operator) |
| Depends on | `FR-GA-01`, `FR-GA-02`, `FR-WM-07`, `FR-GC-01`, `FR-SI-01`, `C-02`, `C-03`, `NFR-OBS-02`, `NFR-OBS-04` |
| Evidence status | Not applicable: owner requirement (2026-12-21), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* The system shall enforce strict, owner-configurable per-guest usage quotas server-side across ALL AI/LLM-invoking operations for a guest account (including grounded chat, Source Guide, notebook overview, starter prompts, follow-up chips, note AI actions, Studio generators, quiz semantic grading, embeddings, OCR/ASR, and code execution sandbox runs).
- *Ubiquitous:* Per-guest LLM quotas shall bound BOTH: (1) per-request size (maximum input/prompt length and maximum output token ceiling so a single query cannot trigger a huge prompt or huge LLM response), AND (2) cumulative lifetime session budgets per guest account (total LLM request count AND total token budget across input + output tokens).
- *Ubiquitous:* Guest accounts shall retain access to the full deployed workspace feature set (uploads, grounded chat, notes, Studio generators, and Code Sandbox) while enforcing strictly tighter per-guest workspace storage/capacity limits than standard owner quotas (`FR-WM-07`): default 3 notebooks, 5 sources per notebook, and ≤ 10,000,000 bytes (10 MB) and ≤ 50,000 extracted words inclusive per source (all owner-configurable per invitation).
- *Event:* Before dispatching any LLM-invoking request or background AI job for a guest account, the system shall atomically verify and reserve/account quota capacity; after completion, actual reported token usage shall be reconciled against the guest's cumulative ledger.
- *Unwanted:* If a guest's single request exceeds per-request input/token bounds, then the system shall reject the request before calling any model (`400`/`422`) without consuming quota.
- *Unwanted:* If a guest has reached or exceeded their granted LLM request or token budget, then the system shall reject any new LLM-invoking request server-side (`429` with a distinct `GuestQuotaExceeded` error code), trigger zero outbound model calls, and preserve read-only access to the guest's existing notebooks, sources, chat history, notes, and already-generated artifacts until session expiry.
- *Unwanted:* If concurrent AI requests arrive from the same guest account near the remaining budget, then atomic server-side reservation/accounting shall prevent concurrent requests from bypassing the quota ceiling.

**Amendment of 2026-12-30 (release v4.7, package [4.7.1](../v4.7/package_4_7_1_fair_guest_allowance.md)).** A check found that simultaneous calls could pass the token budget, and that text recognition ran before the quota check. [`FR-GA-07`](../v4.7/package_4_7_1_fair_guest_allowance.md#fr-ga-07--fair-guest-allowance) now defines what counts as a request. It replaces the rule below that background calls use up requests. They still use tokens.
- *Event:* Before an AI call starts for a guest, the system shall reserve the largest number of tokens this call can use, and shall replace it with the reported number afterwards.
- *Ubiquitous:* The tokens used plus the tokens reserved shall never exceed a guest's token budget, also with simultaneous calls from the API and the worker.
- *Unwanted:* If the largest possible use of a call does not fit into the tokens left, then the system shall not start the call.
- *Unwanted:* If fewer tokens are left than four times the output limit per call (8,192 with the defaults), but at most 5% of the token budget, then the token budget shall count as used up.
- *Unwanted:* If a call was sent and the provider reports no usage, then the system shall count its input and its whole output limit. If the provider rejected the call with an error status, the system shall count nothing.
- *Ubiquitous:* The system shall start neither text recognition nor transcription for a guest. They are billed by page and by minute, so the token budget does not cover them. This limits the full feature set granted on 2026-12-21.
- *Unwanted:* If a guest adds a recording, a PDF without text or a video without captions, then the system shall reject it and say that demo accounts need documents with text.

**User story:** As the owner paying for Vertex AI / Gemini usage, I want strict per-guest request and token caps enforced atomically on the server so no single guest can trigger runaway prompts, oversized responses, or excessive API costs.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Guest lifetime LLM request cap | Positive integer | Configurable per guest invitation | 30 AI requests |
| Guest lifetime total token budget | Positive integer (tokens) | Cumulative input + output tokens across all guest model calls; configurable per invitation | 200,000 tokens |
| Per-request max output tokens | Positive integer (tokens) | Hard model output cap on guest LLM calls | 2,048 tokens |
| Per-request max user prompt length | Unicode code points (after trim) | Reject over-limit prompts before calling model (`spec/requirements/README.md` text limit rule) | 2,000 code points |
| Guest workspace resource caps | Notebooks / sources / source size | Tighter overrides of `FR-WM-07` for guest accounts; full workspace features (including Studio & Code Sandbox) enabled | 3 notebooks, 5 sources/notebook, ≤ 10,000,000 bytes (10 MB) / ≤ 50,000 words per source |

**Outputs & state**
- Visible: Quota status returned with guest session state; clear quota-exhausted banner and disabled AI actions with owner contact email once reached.
- Persisted: Per-guest quota configuration and atomic cumulative usage ledger (`requests_used`, `tokens_used`, active in-flight reservations) persisted in the database linked to the guest account.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Oversized prompt is rejected before calling any model
  Given an active guest account G with a per-request prompt limit of 2,000 code points
  When G submits a chat message of 2,001 code points
  Then the request is rejected before any model call is invoked
  And G's consumed request and token counters do not increase

Scenario: Reaching guest LLM quota blocks further AI requests while preserving read access
  Given an active guest account G whose remaining LLM request or token budget is exhausted
  When G submits a new chat turn or triggers a Studio generation
  Then the API rejects the request with 429 GuestQuotaExceeded and makes zero model calls
  And G can still open their existing notebooks, read chat history, and view existing artifacts

Scenario: Concurrent requests cannot race past guest quota
  Given an active guest account G with 1 remaining AI request in their budget
  When G sends 3 concurrent chat requests
  Then at most 1 request is admitted to call the model
  And the remaining 2 are rejected with 429 GuestQuotaExceeded
```

**Edge & error cases**
- Background automatic AI calls (such as automatic Source Guide generation, notebook overview, starter prompts, follow-up chips) for a guest → MUST also check and deduct from the guest's quota (or skip gracefully with zero model call when exhausted, without breaking source reading or chat history viewing).
- Model call fails with an upstream provider error (e.g., 5xx / timeout) before producing output → in-flight reservation is released cleanly without falsely locking out unused budget (or only actual tokens reported by provider are debited).
- Single final request slightly overshoots exact token estimate on output → output is bounded by the per-request max output token cap, reconciled to the ledger, and any subsequent request is immediately blocked (`used >= limit`).
- Regular owner account (non-guest) → retains existing owner quotas (`FR-WM-07`) unaffected by guest caps.

**Measurable criteria**
- Automated integration tests cover: prompt-length rejection, per-request max-output-token forwarding to model adapter, lifetime request cap, lifetime token budget cap, concurrent race prevention, background AI call accounting (Source Guide / overview / follow-ups / Studio), and read-only access after exhaustion.

**Deviations from reference:** Tightens `FR-WM-07` specifically for guest accounts to protect a hobby-tier owner budget (`D24`).

**Out of scope:** Billing, Stripe/payment upgrades, self-service quota increases, or per-minute commercial SLA tiers.

**Open questions:** None (resolved 2026-12-21: full workspace features enabled under tight default caps of 30 AI requests, 200,000 total tokens, 2,048 max output tokens/call, 2,000-code-point prompts, 3 notebooks, 5 sources/notebook ≤ 10 MB / 50,000 words).

---

### FR-GA-06 — Restricted Guest Account Surface, Countdown Indicator & Contact Notices

| Field | Value |
| :- | :- |
| Release / Package | v4.5 / 4.5.8 |
| Priority (within package) | P1 |
| Actors | Invited Guest |
| Depends on | `FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `FR-GA-05`, `FR-UI-01`, `FR-PL-02` |
| Evidence status | Not applicable: owner requirement (2026-12-21), no reference-product behaviour |

**Requirement (EARS)**
- *Ubiquitous:* While authenticated as a guest, the frontend shall hide all account identity details (username, email address, user ID) and shall hide or disable all account-level management controls (account settings, profile, sign-in/sign-up links, account switching); guest API responses shall omit internal guest email/subject metadata.
- *Ubiquitous:* While authenticated as a guest, the guest shall be able to use the deployed notebook workspace normally (creating notebooks, working within their granted feature/quota bounds), with created workspace data persisted normally in the database linked to the guest account (`FR-WM-04` isolation).
- *State:* While a guest session is active in the workspace, the frontend shall display a persistent, unobtrusive remaining-time indicator showing the time left until the guest account expires (derived from server-authoritative expiry time), transitioning to a prominent low-time warning state when remaining time falls below 1 hour, and automatically transitioning to the session-expired screen when remaining time reaches zero.
- *State:* When the guest's granted LLM usage quota is exhausted (either detected from session state or returned via `429 GuestQuotaExceeded` on any AI action), the frontend shall display a clear, non-dismissible quota-exhausted notice explaining that the granted demo AI usage has been reached and no new AI requests can be sent, disable or clearly guard new AI submission triggers, and display the owner's contact email address.
- *Ubiquitous:* The system shall read the owner's contact email address from deployment/runtime configuration (never hardcoded as a repository secret) and display it consistently on the Welcome & Disclaimer page, the quota-exhausted notice, the session-expired screen, the invalid-invitation screen, and the startup-failure screen.

**User story:** As an invited guest, I want to see how much demo time I have left and receive a clear explanation with a contact email if my demo usage limit or time runs out, without being confused by account settings I cannot use.

**Reference behaviour:** Not applicable.

**Inputs & limits** *(Hobby-Tier Sanity Check per `D24`/`DEV-07`: verify every numeric limit against `60 Hz` VSync `>= 16.7 ms`, buffered LLM latency `>= 5 s`, wall-clock test runtime `<= 2 min`, and `$0` local gate feasibility)*

| Input | Format | Constraint | Default |
| :- | :- | :- | :- |
| Owner contact email | Runtime config string (valid email) | Non-empty configured value surfaced as `mailto:` link in guest UI | Required when guest mode enabled |
| Countdown update cadence | Seconds | Client tick synced against server-provided `expires_at` (no high-frequency polling) | 1 minute (switches to 1 second in final 5 minutes) |
| Low-time warning threshold | Minutes | Visual warning style on countdown badge | 60 minutes remaining |

**Outputs & state**
- Visible: Persistent countdown indicator in workspace chrome; low-time warning state; quota-exhausted banner & error handler; hidden account/profile UI; owner `mailto:` contact link on all guest lifecycle surfaces.
- Persisted: None beyond normal notebook/workspace entities owned by the guest account.

**Acceptance criteria (Gherkin)**

```gherkin
Scenario: Guest workspace hides account identity and settings while displaying countdown
  Given an active guest session with 23 hours 15 minutes remaining and disclaimer accepted
  When the guest opens the workspace
  Then no username, email address, or account settings controls are rendered
  And a remaining-time indicator displays approximately "23h 15m" remaining
  And notebooks created by the guest persist normally across page reloads

Scenario: Quota exhaustion shows clear notice and owner contact email
  Given an active guest session whose LLM usage quota has just been reached
  When the guest attempts to send a chat message (or reloads the workspace)
  Then the UI displays a clear message stating that granted demo AI usage is exhausted and no new AI requests can be sent
  And the message includes the configured owner contact email address

Scenario: Countdown reaching zero transitions to session-expired view
  Given an active guest session whose server expiration time is reached
  When the timer reaches zero or the next API call returns session-expired
  Then the workspace transitions cleanly to the session-expired screen displaying the owner contact email
```

**Edge & error cases**
- Guest tries to navigate directly to an account or standard login route while in a guest session → redirected to workspace (or expired screen if expired); never exposes owner sign-in or self-registration.
- Guest account has zero personal settings persisted (e.g. account-level preference endpoints return guest-restricted or stay session-local only) → workspace remains usable without errors.
- Configured contact email is missing when guest mode is enabled → startup configuration validation fails closed so guest screens never render broken/blank contact links.

**Measurable criteria**
- Playwright browser tests verify: hidden identity/account controls, live countdown rendering and low-time warning state, clean transition at expiry, quota-exhausted banner + error handler on `429 GuestQuotaExceeded`, and visible `mailto:` owner contact email across all 5 guest lifecycle states.

**Deviations from reference:** None.

**Out of scope:** Showing token-by-token billing currency figures to guests; guest feedback survey forms.

**Open questions:** None.

---

## Resolved Package Clarifications (Owner, 2026-12-21)

1. **Q1 (`FR-GA-05`, Scope & Quotas):** Resolved → Full workspace features (uploads, grounded chat, notes, Studio generators, and Code Sandbox) enabled under tight owner-configurable per-account defaults: 30 AI requests, 200,000 total tokens (input + output), 2,048 max output tokens/call, 2,000 trimmed Unicode code points/prompt, 3 notebooks, 5 sources/notebook (≤ 10,000,000 bytes / ≤ 50,000 words each).
2. **Q2 (`FR-GA-03`, `NFR-SEC-01`, `DEV-10`/`D29`, Security & Telemetry):** Resolved → `DEV-10`/`D29` amended to permit `EVERLAST_TELEMETRY_CONTENT=full` on `dev` specifically for invited demo guests who have explicitly acknowledged the persisted Welcome & Disclaimer tracking notice (credentials, activation codes, and session tokens stay masked; metric labels stay content-free; `staging`/`prod` stay strictly `redacted`).
3. **Q3 (`FR-GA-04`, `D4`, Cost & Lifecycle):** Resolved → Automatic idle pause after 30 minutes (configurable) with zero authenticated requests and zero in-flight jobs, plus seamless on-demand re-wake when an active, non-expired guest returns within their 24-hour session window.
