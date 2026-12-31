# Feature Specification: Guest Invitation & Time-Limited Demo Access (Package 4.5.8)

**Feature Branch**: `guest_invitation_system_spec` (Feature Directory: `specs/022-guest-invitation-access`)
**Created**: 2026-12-21
**Status**: Draft
**Package Source**: `spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md`
**SRS IDs in Scope**: `FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `FR-GA-04`, `FR-GA-05`, `FR-GA-06`; cross-cutting `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `FR-GC-01`, `FR-SI-01`, `FR-UI-01`, `FR-PL-01`, `FR-PL-02`, `NFR-SEC-01`, `NFR-SEC-02`, `NFR-PERF-01`, `NFR-OBS-02`, `NFR-OBS-04`, `C-01..C-03` (frozen, unchanged)
**Release & Gate**: `v4.5` (optional post-cut-over add-on; not part of `Gate v4.5`, independent of `v5.0`)
**Input**: User description: "Send invitations with one-time activation links/codes linked to manually pre-provisioned guest user accounts so invited guests are automatically logged in without registration for a limited session (e.g., 24 hours), shown a mandatory persisted welcome & legal/tracking disclaimer on first entry, able to wake paused backend services on demand only with a valid code, strictly bounded by per-guest LLM/resource quotas, with hidden account settings/identity, a remaining-time indicator, a quota-exhausted notice, and an owner contact email."

## Source Traceability & Package Scope *(mandatory)*

| SRS ID | Requirement Title | FR Card Anchor | Architecture Decisions / Deviations |
| :--- | :--- | :--- | :--- |
| `FR-GA-01` | Admin-Provisioned Guest Accounts & One-Time Invitation Redemption | [`package_4_5_8_guest_invitation_access.md#fr-ga-01--admin-provisioned-guest-accounts--one-time-invitation-redemption`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-01--admin-provisioned-guest-accounts--one-time-invitation-redemption) | Extends `D22`/`DEV-06` (no public signup); `Dn` pending planning |
| `FR-GA-02` | Time-Limited Demo Session & Permanent Account Lockout | [`package_4_5_8_guest_invitation_access.md#fr-ga-02--time-limited-demo-session--permanent-account-lockout`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-02--time-limited-demo-session--permanent-account-lockout) | `FR-WM-04`, `C-02`, `C-03` access re-check |
| `FR-GA-03` | Mandatory First-Login Welcome & Legal Disclaimer Acknowledgement | [`package_4_5_8_guest_invitation_access.md#fr-ga-03--mandatory-first-login-welcome--legal-disclaimer-acknowledgement`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-03--mandatory-first-login-welcome--legal-disclaimer-acknowledgement) | `NFR-SEC-01`, `D29`/`DEV-10` amended 2026-12-21 for disclaimer-acknowledged `dev` guest demos |
| `FR-GA-04` | On-Demand Environment Wake-Up & Cost-Guarded Startup Gate | [`package_4_5_8_guest_invitation_access.md#fr-ga-04--on-demand-environment-wake-up--cost-guarded-startup-gate`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-04--on-demand-environment-wake-up--cost-guarded-startup-gate) | `D4` (near-zero idle cost + 30-min idle auto-pause & re-wake), `D17`/`DEV-05` (wake-up excluded from warm latency); `Dn` pending planning |
| `FR-GA-05` | Strict Per-Guest LLM & Resource Usage Quotas | [`package_4_5_8_guest_invitation_access.md#fr-ga-05--strict-per-guest-llm--resource-usage-quotas`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-05--strict-per-guest-llm--resource-usage-quotas) | Tightens `FR-WM-07` for guests (full workspace enabled under tight caps); `D24` hobby-tier cost safety |
| `FR-GA-06` | Restricted Guest Account Surface, Countdown Indicator & Contact Notices | [`package_4_5_8_guest_invitation_access.md#fr-ga-06--restricted-guest-account-surface-countdown-indicator--contact-notices`](../../spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md#fr-ga-06--restricted-guest-account-surface-countdown-indicator--contact-notices) | `FR-UI-01`, `FR-WM-04` |

- **Within-Release Prerequisites (`spec/requirements/README.md`)**: Builds on the completed v4.5 platform (`4.5.1`–`4.5.7`) with separated frontend and backend services (`FR-PL-01`, `FR-PL-02`), owner-isolated workspaces (`FR-WM-04`), atomic resource quotas (`FR-WM-07`), and `C-01`..`C-03` contracts. Independent of `4.5.6` (PWA) and `v5.0` (Audio/Video Studio).
- **Role Phasing (`FR-WM-04/05`, `NFR-SEC-02`)**: Owner-only workspace isolation remains active. Each guest account acts as an isolated owner of its own workspace notebooks with strictly bounded guest capabilities, zero cross-user visibility, and no administrative or account-management permissions.
- **Data Residency (`D3`)**: `europe-west4` default for all guest accounts, invitations, disclaimer records, usage ledgers, and guest-created workspace data; EU multi-region `eu` for enterprise model inference per `D23`.
- **Upstream Flow-Back Status (`CC-01`)**: Draft SRS amendment (`FR-GA-01`..`FR-GA-06` and Package 4.5.8) recorded in `spec/System_Requirements_Specification_Gemeni_Notebook.md` and `spec/requirements/v4.5/package_4_5_8_guest_invitation_access.md`; owner clarifications from 2026-12-21 (Q1–Q3) have been flowed back into the FR card, SRS §5.4/§5.5 (`DEV-10`), and `docs/solution-architecture.md` (`D29`). Implementation architecture choices (`Dn`) will be recorded during `/speckit-plan`.

## Clarifications

### Session 2026-12-21 (owner, Q1–Q3)

1. **Default guest quota profile & feature scope (`FR-GA-05`, Q1 → Option A)**: Guests get access to the full deployed workspace (uploads, grounded chat, notes, Studio generators, and Code Sandbox) under strict owner-configurable per-account defaults: **30 AI requests**, **200,000 total tokens** (input + output), **2,048 max output tokens per model call**, **2,000 Unicode code points** max prompt length after outer trim, **3 notebooks**, and **5 sources per notebook** (each ≤ **10,000,000 bytes [10 MB]** and ≤ **50,000 extracted words**).
2. **Telemetry content mode & `DEV-10` disposition (`FR-GA-03`, `NFR-SEC-01`, `DEV-10`/`D29`, Q2 → Option B)**: `DEV-10`/`D29` is formally amended so that on `dev` only, technical content telemetry (`full` mode) is permitted for invited demo guests who have explicitly acknowledged the persisted Welcome & Disclaimer tracking notice (credentials, activation codes, and session tokens stay strictly masked in all modes, and metric labels remain content-free). `staging` and `prod` remain strictly `redacted` and blocked from `full` mode.
3. **Automatic idle shutdown & seamless re-wake (`FR-GA-04`, `D4`, Q3 → Option A)**: After on-demand wake-up, the paused database automatically pauses again after a configurable idle window with zero requests and no in-flight background jobs (default **30 minutes**). If an invited guest with a valid, non-expired session returns later during their 24-hour window after an idle pause, the entry layer automatically wakes the database again via the same startup progress screen without requiring re-authentication or a new code.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - One-Time Invitation Link Auto-Login & Welcome Disclaimer (Priority: P1)

**SRS IDs**: `FR-GA-01`, `FR-GA-03`, `FR-GA-06`, `FR-WM-04`, `NFR-SEC-02`
**Actors**: Owner (provisioning guest accounts and one-time links); Invited Guest

The owner manually sets up a dedicated guest account in advance and generates a single-use invitation link containing an unguessable activation code bound to that guest account. When the invited guest clicks the link, they are authenticated automatically into that pre-provisioned guest account without seeing a login form or creating credentials. On first entry, the guest lands on a mandatory Welcome & Disclaimer page explaining how the demo works, how much session time and usage allowance they have, legal no-liability/no-warranty terms, a notice that all entered data will be logged and tracked for technical reasons (warning them not to enter personal or sensitive data), and the owner's contact email. Once the guest explicitly checks the acknowledgement and continues, the acknowledgement is recorded on the guest account and the guest enters the workspace.

**Why this priority**: This is the core end-to-end onboarding journey—without secure single-use redemption and the legally required persisted disclaimer gate, no guest can safely access the system.

**Independent Test**: Provision a guest account and one-time activation code; redeem the link in an unauthenticated browser; verify automatic guest session creation, mandatory disclaimer display, server-side rejection of workspace actions prior to acceptance, persisted acknowledgement after confirmation, direct workspace entry on page reload, and rejection of any second redemption attempt with the same code.

**Acceptance Scenarios**:

1. **Given** the owner has provisioned guest account G and issued an unused, unexpired activation code C bound to G, **When** the guest opens the invitation link containing C, **Then** code C is consumed atomically, a guest session bound to G is created with no login screen, and the guest is shown the Welcome & Disclaimer page (`FR-GA-01`, `FR-GA-03`).
2. **Given** guest G has an active session with `disclaimer_accepted = false`, **When** a client attempts to access workspace endpoints (notebooks, sources, chat, notes, or Studio) directly before acknowledging the disclaimer, **Then** every workspace request is rejected server-side with a `DisclaimerRequired` error (`FR-GA-03`).
3. **Given** guest G is on the Welcome & Disclaimer page, **When** G checks the explicit acknowledgement box and confirms, **Then** `disclaimer_accepted = true`, a UTC timestamp, and the disclaimer version are persisted on account G in the database, and G enters the application workspace (`FR-GA-03`).
4. **Given** invitation code C has already been redeemed, **When** another browser or user opens the same invitation link, **Then** redemption is rejected without creating a session and displays a clear invalid-invitation message containing the owner's contact email (`FR-GA-01`, `FR-GA-06`).
5. **Given** an unused invitation code C, **When** two clients attempt to redeem C simultaneously, **Then** at most one redemption succeeds and the other is rejected atomically (`FR-GA-01`).

---

### User Story 2 - On-Demand Wake-Up of Paused Backend Only for Valid Invitations (Priority: P1)

**SRS IDs**: `FR-GA-04`, `FR-GA-01`, `FR-GA-06`, `NFR-PERF-01`
**Actors**: Invited Guest; Owner (operating cost-minimized environment)

Because the application normally stays paused when nobody is using it to avoid running cloud costs, the persistent backend services are asleep when an invited guest clicks their invitation link. A lightweight entry layer stays reachable and validates the invitation code before starting any expensive paused service. If a random visitor or someone with an expired, used, or invalid code hits the URL, the request is rejected immediately and nothing is started. If the code is valid, the entry layer initiates on-demand startup of the paused backend, shows the guest a clear "Starting demo environment…" progress screen, and automatically moves them into the Welcome & Disclaimer page as soon as the backend is ready.

**Why this priority**: This directly resolves the owner's primary operational constraint—keeping idle cloud costs near zero without manually starting the system before every guest visit, while preventing unauthenticated traffic from triggering costly database startups.

**Independent Test**: With the backend infrastructure simulated in a `Paused` state, send invalid/unknown/expired invitation links and verify zero startup calls; then open a valid invitation link, verify exactly one idempotent startup trigger, observe the startup progress UI, transition the simulated backend to `Ready`, and verify automatic completion of redemption into the Welcome & Disclaimer page without losing the activation code.

**Acceptance Scenarios**:

1. **Given** the backend database is `Paused`, **When** an unauthenticated visitor or a client with an unknown, malformed, expired, or already-used code accesses the application, **Then** the entry layer rejects the request immediately and triggers zero backend startup operations (`FR-GA-04`).
2. **Given** the backend database is `Paused` and invitation code C is valid and unused, **When** the guest opens the invitation link with C, **Then** the entry layer validates C, triggers on-demand startup once, and displays a "Starting demo environment…" progress screen (`FR-GA-04`).
3. **Given** the guest is viewing the "Starting demo environment…" screen, **When** the backend reaches `Ready`, **Then** the frontend automatically completes invitation redemption and opens the Welcome & Disclaimer page without requiring the guest to re-enter or re-click the link (`FR-GA-04`, `FR-GA-01`).
4. **Given** the backend database was previously woken by guest G and has received zero requests and completed all background jobs for the configured idle window (default 30 minutes), **When** the idle threshold elapses, **Then** the system automatically pauses the database to stop idle compute billing (`FR-GA-04`).
5. **Given** the database was auto-paused for inactivity while guest G still has a valid, non-expired session within their 24-hour window, **When** G returns to the application, **Then** the entry layer validates G's active session, triggers on-demand startup, shows the "Starting demo environment…" screen, and restores G directly into their workspace once `Ready` without requiring a new invitation code (`FR-GA-04`, `FR-GA-01`).
6. **Given** on-demand startup fails or exceeds the startup timeout, **When** readiness checks fail, **Then** the guest sees a clear unavailable screen with a retry option and the owner's contact email (`FR-GA-04`, `FR-GA-06`).

---

### User Story 3 - Strict Per-Guest LLM & Resource Quotas with Clear Exhaustion Handling (Priority: P1)

**SRS IDs**: `FR-GA-05`, `FR-GA-06`, `FR-WM-07`, `FR-GC-01`, `C-02`, `C-03`
**Actors**: Invited Guest; Owner (controlling AI spend)

While exploring the workspace, the guest can ask grounded questions, upload bounded demo material, and try workspace features within strict per-account ceilings. The backend enforces per-request size/output limits so no single prompt can trigger a massive LLM call, and maintains an atomic cumulative usage ledger covering all AI-invoking paths (chat, automatic source guides, notebook overviews, follow-up suggestions, note AI actions, Studio generators, quiz grading, embeddings, and code execution). When the guest hits their granted AI usage limit, the server blocks any further AI calls immediately, while the guest can still read their existing notebooks, chat history, and generated artifacts until the session expires. The frontend displays a clear quota-exhausted notice with the owner's contact email.

**Why this priority**: Unbounded LLM usage by an external guest is the owner's highest financial risk; hard server-side atomic limits are essential before issuing any external invitation.

**Independent Test**: Configure a guest account with small deterministic test quotas (e.g., 2 AI requests and 1,000 total tokens, max prompt 2,000 code points); test over-limit prompt rejection without quota consumption, concurrent requests racing on the last remaining slot, automatic background AI call accounting, blocking of further AI calls with `GuestQuotaExceeded` and zero model invocations, continued read-only access to existing workspace content, and display of the quota-exhausted UI notice with owner contact email.

**Acceptance Scenarios**:

1. **Given** an active guest account G with a per-request prompt length limit, **When** G submits a prompt exceeding that limit, **Then** the server rejects the request before invoking any model and does not increment G's usage counters (`FR-GA-05`).
2. **Given** an active guest account G whose granted LLM request count or total token budget is exhausted, **When** G submits a new chat turn or triggers any AI-powered feature, **Then** the server rejects the request with `GuestQuotaExceeded`, makes zero model calls, and the frontend displays a clear message that granted AI usage is exhausted along with the owner's contact email (`FR-GA-05`, `FR-GA-06`).
3. **Given** guest account G has exhausted their LLM usage quota while their session time has not expired, **When** G opens their existing notebooks, reads prior chat answers, or views already-generated notes/artifacts, **Then** read-only access continues to work normally (`FR-GA-05`).
4. **Given** an active guest account G with 1 remaining AI request in their budget, **When** 3 concurrent AI requests are sent for G, **Then** at most 1 request is admitted to call the model and the others are rejected with `GuestQuotaExceeded` (`FR-GA-05`).

---

### User Story 4 - Time-Limited Session Expiry, Countdown Indicator & Permanent Account Lockout (Priority: P1)

**SRS IDs**: `FR-GA-02`, `FR-GA-06`, `FR-WM-04`, `C-02`, `C-03`
**Actors**: Invited Guest; Owner (auditing or revoking guest sessions)

Throughout their active demo session (default 24 hours from activation), the guest sees a persistent, unobtrusive remaining-time indicator in the workspace chrome synced to the server's authoritative expiration timestamp. As time runs low (under 1 hour remaining), the indicator shifts to a warning state. When the 24-hour window ends—or if the owner revokes the guest early—all active sessions for that guest account are terminated immediately, the activation code is permanently invalidated, and the guest account is marked permanently `locked` in the database while retaining all notebooks and data created during the demo for owner review. The guest is transitioned cleanly to a session-expired notice showing the owner's contact email, and can never log back into that guest account.

**Why this priority**: Time-bounded access with permanent lockout and data preservation ensures guests cannot retain indefinite access while preserving auditability of demo activity.

**Independent Test**: Activate a guest account with a short test duration (or advance server clock past `expires_at`), verify countdown rendering and low-time warning state in the UI, verify immediate rejection of subsequent API calls and blocking of in-flight job publication upon expiry, verify the guest account is marked `locked` and the code is invalidated while created notebooks remain intact in the database, and verify the expired screen displays the owner's contact email.

**Acceptance Scenarios**:

1. **Given** an active guest session with 23 hours 15 minutes remaining, **When** the guest views the workspace, **Then** a persistent countdown indicator shows the remaining time (and shifts to a warning state when under 1 hour remains) (`FR-GA-06`).
2. **Given** guest account G activated at T0 with a 24-hour duration and created notebook N, **When** server time reaches T0 + 24 hours, **Then** all active sessions for G are terminated, G is marked permanently `locked` in the database, the activation code is invalidated, notebook N and its contents remain persisted linked to G, and the UI transitions to the session-expired screen with the owner's contact email (`FR-GA-02`, `FR-GA-06`).
3. **Given** guest account G is `locked`, **When** any client attempts to authenticate with G's former session token or activation code, **Then** authentication is permanently rejected server-side (`FR-GA-02`).
4. **Given** an active guest account G, **When** the owner revokes G's access early, **Then** G's active sessions are immediately invalidated, G becomes `locked`, and the next request from G's browser transitions to the session-expired/revoked screen (`FR-GA-02`).

---

### User Story 5 - Restricted Guest Account Surface & Normal Workspace Persistence (Priority: P2)

**SRS IDs**: `FR-GA-06`, `FR-WM-01`, `FR-WM-04`, `FR-UI-01`
**Actors**: Invited Guest

Apart from using the application workspace itself, the guest has no visibility into or control over the underlying user account. They do not see a username, email address, user ID, account settings page, or sign-in/sign-up links. Notebooks, sources, chat history, notes, and Studio artifacts created during the demo persist normally in the application database linked to that guest account and stay strictly isolated from the owner's and any other guest's workspaces.

**Why this priority**: Keeps the demo experience clean and focused on the product while preventing guests from tampering with account metadata or seeing internal administrative identifiers.

**Independent Test**: Open the workspace as an authenticated guest, inspect rendered UI and session API payloads to confirm zero account identity fields or account settings controls appear, create a notebook and note, reload the page to confirm persistence under the guest account, and verify cross-account isolation against an owner's notebook (`FR-WM-04`).

**Acceptance Scenarios**:

1. **Given** an authenticated guest session with accepted disclaimer, **When** the guest inspects the workspace header, navigation, and session responses, **Then** no username, email address, internal account ID, or account settings controls are exposed (`FR-GA-06`).
2. **Given** an authenticated guest G, **When** G creates a notebook and reloads the browser within their active session, **Then** the notebook persists normally linked to G's account (`FR-GA-06`, `FR-WM-01`).
3. **Given** owner O owns notebook N_owner and guest G has an active session, **When** G requests N_owner by ID, **Then** access is denied server-side (`FR-WM-04`, `NFR-SEC-02`).

---

### Edge Cases *(mandatory)*

- **Browser refresh during active session (`FR-GA-01`, `FR-GA-03`)**: Refreshing before disclaimer acceptance keeps the guest session alive and continues showing the Welcome & Disclaimer page; refreshing after acceptance opens the workspace directly without re-consuming the activation code.
- **Idle auto-pause while background work is in flight (`FR-GA-04`, `C-03`)**: Active HTTP requests and in-flight ingestion/Studio jobs MUST keep the activity watermark fresh so the idle auto-pause controller never pauses the database mid-request or mid-job; if an active guest returns after an idle pause within their 24-hour session, their valid session seamlessly re-wakes the database without re-prompting for a code or disclaimer.
- **Browser refresh during on-demand wake-up (`FR-GA-04`)**: Refreshing while the environment is `Starting` rejoins the in-progress startup cleanly without issuing duplicate start commands and without consuming/invalidating the activation code before the database is reachable to persist redemption.
- **Activation code exposure in URL / logs (`FR-GA-01`, `NFR-SEC-01`)**: Once the browser reads an activation code from the invitation link, it strips the code from the browser address bar/history immediately; raw activation codes and guest session tokens MUST NEVER be written to logs, traces, metrics, or plaintext database columns.
- **Concurrent invitation redemption (`FR-GA-01`)**: Simultaneous redemption requests for the same code are serialized atomically so at most one succeeds.
- **Invitation link unused past its invite expiry (`FR-GA-01`)**: An invitation never redeemed within its validity window (default 7 days) cannot be redeemed and never wakes a paused backend.
- **Session expires while reading the disclaimer (`FR-GA-02`, `FR-GA-03`)**: Submitting disclaimer acceptance after `expires_at` is rejected as expired, transitions the account to `locked`, and does not open the workspace.
- **In-flight background jobs at session expiry (`FR-GA-02`, `C-02`, `C-03`)**: If a Studio or ingestion job is running when the guest session expires or is revoked, workers re-verify guest account status before reading chunks and before publishing, failing publication cleanly without exposing stale output.
- **Automatic background AI calls when guest quota is exhausted (`FR-GA-05`, `FR-SI-02`, `FR-GC-04`, `FR-GC-05`)**: Automatic Source Guides, notebook overviews, starter prompts, and follow-up chips for a guest account MUST obey the guest's quota; when quota is exhausted, they skip/fail gracefully with zero outbound model calls without breaking reading of existing content.
- **Failed upstream model call (`FR-GA-05`)**: If an outbound AI call fails with an upstream service error before producing output, any pre-reserved quota slot is released cleanly so temporary errors do not permanently burn unused guest quota.
- **Prompt length & text limits (`FR-GA-05`, `spec/requirements/README.md`)**: Guest prompt limits count Unicode code points after trimming outer whitespace and reject over-limit inputs rather than silently truncating them.
- **Guest workspace storage / source quotas (`FR-GA-05`, `FR-WM-07`)**: Source slots are reserved atomically; failed uploads release their slot; over-limit uploads are rejected deterministically with clear messages.
- **Explicit scope & grounding invariants (`FR-GC-01`, `C-02`, `NFR-EVAL-02`, `NFR-EVAL-04`)**: Guest chat and Studio actions obey the exact same explicit `Ready` source selection, submission-time `(source_id, revision)` snapshot, pre-publication citation validation (`D13`), and zero-leakage guarantees as owner sessions.
- **Client clock skew (`FR-GA-02`, `FR-GA-06`)**: Countdown display and expiry transitions derive from server-authoritative remaining time / expiration timestamp, never trusting the browser's local clock alone.
- **Owner accounts unaffected (`FR-GA-01..06`, `D22`)**: Existing admin-created owner accounts continue to authenticate and operate with standard owner quotas (`FR-WM-07`), no disclaimer gate, and no guest UI restrictions.
- **Missing contact email configuration (`FR-GA-06`)**: If guest mode is enabled without a valid configured owner contact email, startup configuration fails closed rather than rendering broken contact notices.

## Requirements *(mandatory)*

### Functional Requirements

**Admin Provisioning & Single-Use Invitation Redemption (`FR-GA-01`)**

- **FR-001 (`FR-GA-01`, `D22`/`DEV-06`)**: *(Ubiquitous)* The system MUST restrict guest account creation and invitation generation exclusively to the owner/administrator; no public self-registration, sign-up, or self-service guest onboarding flow may exist.
- **FR-002 (`FR-GA-01`, `NFR-SEC-01`)**: *(Ubiquitous)* Every guest invitation MUST generate a high-entropy, unguessable activation code (≥ 128 bits of cryptographic randomness; default 256-bit URL-safe token), persist only a cryptographic hash of the code, and bind it 1:1 to a single pre-provisioned guest account.
- **FR-003 (`FR-GA-01`)**: *(Event-driven)* When a guest opens a valid, unused, unexpired invitation link (or submits a valid activation code), the system MUST atomically mark the activation code as consumed, establish an authenticated session bound to the linked guest account without prompting for login credentials, and strip the raw activation code from the browser URL.
- **FR-004 (`FR-GA-01`)**: *(State-driven)* While an activated guest session remains valid and unexpired, page reloads and in-app navigation within that browser session MUST remain authenticated without requiring the activation code again.
- **FR-005 (`FR-GA-01`)**: *(Unwanted)* If an activation code is missing, malformed, unknown, already consumed, expired, revoked, or bound to a locked account, then the system MUST reject redemption atomically with a non-enumerating invalid-invitation error (displaying the owner's contact email) and create no session. Concurrent redemptions of the same code MUST admit at most one winner.

**Time-Limited Sessions & Permanent Account Lockout (`FR-GA-02`)**

- **FR-006 (`FR-GA-02`)**: *(Event-driven)* When an invitation is redeemed, the system MUST calculate and persist the guest session's expiration timestamp as `activated_at + session_duration` (configurable per invitation from 1 to 168 hours; default 24 hours).
- **FR-007 (`FR-GA-02`)**: *(Event-driven)* When a guest session reaches its expiration timestamp or is manually revoked by the owner, the system MUST immediately terminate all active sessions for that guest account, transition the guest account to permanently `locked`, and permanently invalidate its activation code.
- **FR-008 (`FR-GA-02`)**: *(Ubiquitous)* Expiring or locking a guest account MUST NOT delete the guest account record or any notebooks, sources, chat messages, notes, or Studio artifacts created by that guest; all workspace data MUST remain persisted and linked to the locked guest account.
- **FR-009 (`FR-GA-02`, `C-02`, `C-03`, `NFR-SEC-02`)**: *(Unwanted)* If any request or background worker check encounters an expired or `locked` guest account, then the system MUST reject the request server-side with a distinct session-expired/locked error, prohibit any re-authentication, and prevent publication of in-flight background work.

**Mandatory First-Login Welcome & Legal Disclaimer (`FR-GA-03`)**

- **FR-010 (`FR-GA-03`)**: *(State-driven)* While a guest account has `disclaimer_accepted = false`, the frontend MUST display only the Welcome & Disclaimer page and block access to the workspace dashboard and notebooks.
- **FR-011 (`FR-GA-03`, `FR-GA-06`)**: *(Ubiquitous)* The Welcome & Disclaimer page MUST clearly present: (1) a brief explanation of how the demo works, (2) the granted session duration, remaining time, and notice of usage limits, (3) legal disclaimer language stating no liability and no warranty ("as-is" demo), (4) a clear notice that all entered data will be logged and tracked for technical reasons and instructing the guest not to enter personal information or upload sensitive data, and (5) the configured owner contact email address.
- **FR-012 (`FR-GA-03`)**: *(Event-driven)* When the guest explicitly checks the confirmation control and submits acceptance, the system MUST persist `disclaimer_accepted = true`, a UTC `disclaimer_accepted_at` timestamp, and `disclaimer_version` on the guest account record in the database, and unlock workspace access.
- **FR-013 (`FR-GA-03`, `NFR-SEC-02`)**: *(Unwanted)* If a guest with `disclaimer_accepted = false` calls any workspace API directly, then the backend MUST reject the request with `DisclaimerRequired`.
- **FR-014 (`FR-GA-03`, `NFR-SEC-01`, `D29`/`DEV-10`)**: *(Optional)* Where technical content telemetry (`full` mode) is enabled on the `dev` demo environment under the amended `DEV-10`/`D29` policy, guest demo sessions MUST be permitted only after persisted disclaimer acknowledgement (`FR-012`), credentials, raw activation codes, and session tokens MUST remain strictly masked in every log, trace, and span, metric labels MUST stay content-free, and non-`dev` environments (`staging`, `prod`) MUST remain strictly `redacted`.

**On-Demand Environment Wake-Up & Cost-Guarded Entry (`FR-GA-04`)**

- **FR-015 (`FR-GA-04`, `D4`)**: *(Ubiquitous)* While expensive backend services (specifically the persistent database) are paused to avoid idle costs, a lightweight scale-to-zero entry layer MUST remain reachable to receive incoming invitation requests.
- **FR-016 (`FR-GA-04`)**: *(Event-driven)* When an incoming request arrives while backend services are paused, the entry layer MUST validate the invitation activation code (or active unexpired session) BEFORE triggering startup of any paused backend service.
- **FR-017 (`FR-GA-04`)**: *(Unwanted)* If an incoming request while paused has no valid activation code or valid active session (including unknown, malformed, expired, revoked, or already-used codes), then the entry layer MUST reject it immediately and MUST trigger zero backend startup operations.
- **FR-018 (`FR-GA-04`, `FR-GA-06`)**: *(Event-driven)* When a valid invitation code arrives while backend services are paused, the entry layer MUST trigger on-demand startup idempotently (at most one active startup command for concurrent requests), return a `Starting` state so the frontend displays a "Starting demo environment…" progress screen, and automatically complete redemption into the Welcome & Disclaimer page once the backend reports `Ready`. `Ready` means that the database can be used: a new connection works and the server has been up for 30 seconds. The running state that Cloud SQL reports is not enough, because on `dev` it came about three minutes too early (measured 2026-12-30). Below the estimated waiting time, the progress screen MUST explain the slow on-demand start/stop limitation of the low-cost Cloud SQL tier and the additional cost of continuous availability for both owners and guests. If startup fails or times out (default 300 s), the frontend MUST show a clear recovery notice with the owner's contact email.
- **FR-019 (`FR-GA-04`, `D4`)**: *(Event-driven)* When the running backend has received zero authenticated requests and has zero in-flight background jobs for the configured idle window (default 30 minutes, configurable), the system MUST automatically pause the database to eliminate idle compute cost. If a returning guest with a valid, non-expired session accesses the app after an idle pause, the entry layer MUST validate that session before triggering on-demand re-wake and transition seamlessly back into the workspace once `Ready` (expired or locked sessions MUST NOT trigger re-wake). The same applies to the owner: a valid owner sign-in MUST start the paused environment without a guest, show the start screen only while the database starts, and complete the refused request once `Ready`.

**Strict Per-Guest LLM & Resource Quotas (`FR-GA-05`)**

> **Changed in release v4.7** ([package 4.7.1](../../spec/requirements/v4.7/package_4_7_1_fair_guest_allowance.md), [spec 027](../027-fair-guest-allowance/spec.md)): In `FR-020` to `FR-023`, only finished results use a request, each AI call reserves its tokens before it starts, and guests get no text recognition or transcription.

- **FR-020 (`FR-GA-05`, `FR-WM-07`, `NFR-OBS-02`)**: *(Ubiquitous)* The system MUST enforce hard, owner-configurable per-guest usage quotas server-side across ALL AI-invoking paths (chat, Source Guide, notebook overview, starter prompts, follow-up chips, note AI actions, Studio generators, quiz grading, embeddings, OCR/ASR, and code execution), bounding both per-request size (max prompt length in trimmed Unicode code points and max output tokens per model call) and cumulative lifetime account totals (total AI request count and total input + output token budget).
- **FR-021 (`FR-GA-05`, `FR-WM-07`)**: *(Ubiquitous)* Guest accounts MUST have access to the full deployed workspace feature set (uploads, grounded chat, notes, Studio generators, and Code Sandbox) governed by owner-configurable per-account defaults that override standard owner limits: **30 AI requests**, **200,000 total tokens** (cumulative input + output), **2,048 max output tokens per model call**, **2,000 Unicode code points** max prompt length after outer whitespace trim, **3 notebooks**, and **5 sources per notebook** (each ≤ **10,000,000 bytes [10 MB]** inclusive and ≤ **50,000 extracted words** inclusive).
- **FR-022 (`FR-GA-05`)**: *(Event-driven)* Before dispatching any AI-invoking request or background AI job for a guest, the system MUST atomically check and reserve capacity in the guest's persistent usage ledger, and reconcile actual reported token usage upon completion.
- **FR-023 (`FR-GA-05`)**: *(Unwanted)* If a guest's prompt exceeds the per-request length limit, then the system MUST reject the request before calling any model without consuming quota. If a guest's cumulative request or token budget is exhausted, then the system MUST reject any new AI-invoking request with `GuestQuotaExceeded`, invoke zero model calls, and preserve read-only access to the guest's existing notebooks, sources, chat history, notes, and already-generated artifacts until session expiry.

**Restricted Guest Account Surface, Countdown & Contact Notices (`FR-GA-06`)**

- **FR-024 (`FR-GA-06`, `FR-WM-04`)**: *(Ubiquitous)* While authenticated as a guest, the frontend MUST hide all account identity details (username, email, internal ID) and all account-management controls (account settings, profile, sign-in/sign-up links, account switcher), and guest session API responses MUST omit internal account identity metadata.
- **FR-025 (`FR-GA-06`, `FR-WM-01`)**: *(Ubiquitous)* Notebooks, sources, chat history, notes, and Studio artifacts created by a guest during their session MUST persist normally in the application database linked to that guest account, subject to `FR-WM-04` isolation and guest resource quotas.
- **FR-026 (`FR-GA-06`)**: *(State-driven)* While a guest session is active in the workspace, the frontend MUST display a persistent remaining-time countdown derived from the server's authoritative expiration timestamp, highlight a low-time warning state below 1 hour remaining, and transition cleanly to the session-expired screen when time reaches zero.
- **FR-027 (`FR-GA-06`, `FR-GA-05`)**: *(State-driven)* When a guest's LLM quota is exhausted (from session status or a `GuestQuotaExceeded` error), the frontend MUST display a clear, persistent quota-exhausted notice explaining that no further AI requests can be sent, guard/disable AI submission controls, and show the configured owner contact email address.
- **FR-028 (`FR-GA-06`)**: *(Ubiquitous)* The owner's contact email address MUST be loaded from runtime configuration (failing closed on startup if guest mode is enabled without a valid email) and displayed on the Welcome & Disclaimer page, quota-exhausted notice, session-expired screen, invalid-invitation screen, and startup-failure screen.

### Key Entities *(include if feature involves data)*

- **Guest Account** (`FR-GA-01`, `FR-GA-02`, `FR-GA-03`, `FR-WM-04`): A pre-provisioned user account marked as a guest (`account_type = guest`) with lifecycle state (`Provisioned → Active → Locked`), session expiration timestamp (`expires_at`), persisted disclaimer acknowledgement (`disclaimer_accepted`, `disclaimer_accepted_at`, `disclaimer_version`), and owner-configured guest quota bounds. Retains all created notebooks/sources/chats/notes/artifacts even after transitioning to `Locked`.
- **Guest Invitation** (`FR-GA-01`, `FR-GA-02`, `FR-GA-04`): A single-use invitation bound 1:1 to a Guest Account, storing a cryptographic hash of the activation code (never plaintext), configured session duration (default 24 hours), pre-redemption invite expiry (default 7 days), consumed timestamp, and lifecycle state (`Pending → Redeemed → Invalidated` or `Pending → Expired | Revoked`).
- **Guest Session** (`FR-GA-01`, `FR-GA-02`): An authenticated session established upon atomic redemption of a Guest Invitation, bound strictly to the linked Guest Account and capped at the account's `expires_at` timestamp; immediately invalidated on expiry or owner revocation.
- **Guest Usage Ledger** (`FR-GA-05`): Per-guest atomic accounting record tracking configured ceilings (request cap, total token budget, per-request bounds, workspace resource caps), consumed AI requests, cumulative input/output tokens, and active in-flight reservations across all AI-invoking paths.
- **Environment Readiness State** (`FR-GA-04`): Observable lifecycle state (`Paused → Starting → Ready`) reported by the cost-guarded entry layer during on-demand wake-up, backed by pre-wake invitation validation metadata so invalid requests never wake paused infrastructure.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001 (`FR-GA-01`, `FR-GA-03`)**: In automated end-to-end verification, an invited guest opens a valid one-time link, enters the workspace with zero manual login steps after accepting the disclaimer, and 100 % of workspace API calls made prior to persisted disclaimer acceptance are rejected server-side.
- **SC-002 (`FR-GA-01`)**: Under concurrent redemption tests of the same unused activation code, exactly 1 redemption succeeds and 100 % of duplicate or post-redemption reuse attempts are rejected with 0 raw activation codes appearing in logs, traces, or metrics.
- **SC-003 (`FR-GA-02`)**: At or after `expires_at` (or immediately upon owner revocation), 100 % of subsequent API requests and in-flight job publications for the guest account are rejected, the account transitions to permanently `Locked`, the activation code is invalidated, and 100 % of notebooks and artifacts created during the session remain intact in storage linked to that account.
- **SC-004 (`FR-GA-04`)**: With backend services simulated as `Paused`, 100 % of invalid, unknown, expired, or unauthenticated requests trigger 0 backend startup operations; concurrent valid requests trigger at most 1 idempotent startup operation and automatically transition into the Welcome & Disclaimer screen once `Ready`; after the configured idle window (default 30 minutes) with zero requests and zero active jobs, automatic pause triggers cleanly, and a returning valid non-expired guest session seamlessly triggers re-wake into the workspace.
- **SC-005 (`FR-GA-05`)**: Across all AI-invoking paths (chat, Source Guide, overview, follow-ups, note AI, Studio generators, embeddings, and code execution), 100 % of over-length prompts (> 2,000 trimmed code points), over-limit guest workspace uploads (> 3 notebooks, > 5 sources/notebook, > 10,000,000 bytes, or > 50,000 words), and post-exhaustion requests (> 30 AI requests or ≥ 200,000 cumulative tokens) are rejected server-side with 0 outbound model calls, every guest model call enforces the 2,048 max output token ceiling, concurrent requests near the budget limit never exceed the configured request cap, and read-only access to existing guest notebooks remains 100 % functional after exhaustion.
- **SC-006 (`FR-GA-06`)**: In browser verification across desktop and mobile viewports, guest sessions render 0 account identity fields or account-settings controls, continuously display remaining time with a warning state below 1 hour and clean expiry transition at zero, show the quota-exhausted notice upon limit exhaustion, and display the configured owner contact email on all 5 guest lifecycle screens (Welcome & Disclaimer, Quota Exhausted, Session Expired, Invalid Invitation, and Startup Failure).
- **SC-007 (`FR-WM-04`, `NFR-EVAL-02`, `NFR-EVAL-04`)**: All existing Gate v1.0–v4.5 local deterministic, contract, integration, and browser suites continue to pass with unchanged thresholds (`NFR-EVAL-02 = 1.0`, `NFR-EVAL-04 = 0`), and all tests for this package run locally at `$0` cloud cost.

## Assumptions & Out of Scope

- **In-Scope Release Constraints**:
  - Guest accounts and invitations are provisioned out-of-band by the owner (via an owner-only administrative CLI/script or owner-only admin operation decided in `/speckit-plan`); the owner distributes invitation links manually via email/chat.
  - Because `FR-WM-04` is owner-only until v6.0, each guest account owns its own isolated workspace (optionally pre-seeded by the owner with sample notebooks/sources before sending the link).
  - Wake-up latency from a `Paused` environment is explicitly excluded from warm `NFR-PERF-01` latency gates under `D17`/`DEV-05`; typical database cold-start durations (1–3 minutes) are expected and handled gracefully by the startup progress UI.
  - Regular owner accounts remain completely unaffected by guest disclaimer gates, guest quota caps, and guest UI restrictions.
  - All automated verification runs locally against deterministic doubles and a local database (`D24`/`DEV-07`, `$0` local gate cost).
- **Out of Scope / Deferred**:
  - Public self-registration or open client signup (`D22`/`DEV-06`).
  - Self-service guest account/profile management, password setup, or account conversion to a permanent user.
  - Automated outbound email sending for invitations or notifications.
  - Paid plans, billing, or self-service quota top-ups.
  - Multi-user notebook sharing (`FR-WM-05`, v6.0) or guest-to-guest collaboration.
  - Automatic deletion/purging of expired guest accounts or their created workspace data.
  - Deferred items under `D5`/`DEV-03`, `D8`/`DEV-02`, and `D10` remain unchanged.

## Architecture Impact (mandatory; CC-09)

- **Affected invariants / SRS IDs**:
  - `C-01`, `C-02`, and `C-03` contracts remain frozen and unchanged.
  - `FR-WM-04` and `NFR-SEC-02`: Authentication and request guards must support verified guest sessions alongside existing owner identity tokens without weakening server-side notebook ownership checks, and must enforce `Locked` lockout and `DisclaimerRequired` before any workspace controller/service executes. Workers (`C-02`/`C-03`) must re-verify guest account lock status before reading chunks and before publishing results.
  - `FR-WM-07`: Guest quota reservation and token accounting must be atomic and cover every AI-calling path in both interactive request handling and background workers without introducing fixed-idle-cost datastores (`D4`, `CC-08`).
  - `NFR-SEC-01` & `D29`/`DEV-10`: Raw activation codes and guest session tokens must be masked in all logs/traces/metrics; `DEV-10`/`D29` is amended for disclaimer-acknowledged `dev` demo guests while keeping `staging`/`prod` strictly `redacted`.
  - `D16`: Single-API-instance and restart-sweep invariants remain preserved; wake-up gating must not violate single-instance or scale-to-zero rules.
- **Review relevance**:
  - **R1 (shared workflows)**: Guest quota enforcement and lock/expiry checks are needed by both interactive request handlers and background workers; shared guest quota/access domain logic must live behind explicit public exports in a shared workspace package rather than cross-app imports.
  - **R2 (workflow ownership)**: Invitation redemption, disclaimer persistence, wake-up orchestration, and atomic quota reservation/reconciliation are multi-step workflows that belong in application services behind explicit ports (for persistence, infrastructure wake-up control, and AI usage accounting), never directly inside HTTP transport controllers or frontend routes.
  - **R3 (boundaries)**: Browser code may consume only browser-safe contracts and guest session/status endpoints (never raw code hashes, internal admin credentials, or infrastructure control credentials); the entry/wake-up gate must sit behind an explicit infrastructure port so local tests run cleanly without cloud access.
- **Unresolved ownership questions** *(to be resolved in `/speckit-plan` and recorded in `Dn`)*:
  1. Which component owns pre-wake activation code validation and infrastructure startup/pause orchestration while the database is paused (e.g., frontend server / lightweight API mode / dedicated wake-up adapter behind a port, and where pre-wake code validation metadata is stored with `$0` idle cost under `D4`/`CC-08`)?
  2. How guest sessions are represented and verified alongside existing Identity Platform owner tokens in the global auth guard without coupling guest auth to external IdP self-signup (`D22`).
  3. Which shared workspace package owns the atomic guest quota port/ledger so every AI caller (`chat`, `source-guides`, `notes`, `studio`, `worker`) enforces one central gate without bypassing or double-counting (`NFR-OBS-02`/`04`).
  4. How the owner provisions guest accounts, creates/revokes invitations, and (optionally) pre-seeds demo notebooks (CLI script vs. owner-only admin endpoints).
