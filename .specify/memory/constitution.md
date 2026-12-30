# Everlast LM Constitution

## Core Principles

### I. Spec Traceability

- Target behavior is governed by a strict four-tier source-of-truth hierarchy (highest first):
  1. `.specify/memory/constitution.md` (principles, invariants, and process gates)
  2. `spec/System_Requirements_Specification_Gemeni_Notebook.md` (SRS index of all `FR-*`,
     `NFR-*`, `C-01`..`C-03`, release packages, and release gates)
  3. `spec/requirements/v<N>/package_<N>_<M>_*.md` (FR cards; releases `v4.5`, `v4.6` and `v4.7`
     use `spec/requirements/v4.5/package_4_5_<M>_*.md`,
     `spec/requirements/v4.6/package_4_6_<M>_*.md` and
     `spec/requirements/v4.7/package_4_7_<M>_*.md`) together with the binding
     cross-package rules and package prerequisites in `spec/requirements/README.md`
  4. `docs/solution-architecture.md` (binding technical decisions `D1`..`Dn` and risk controls)
- Every feature spec, plan, task, test, and pull request MUST cite at least one SRS ID
  (`FR-*`, `NFR-*`, `C-01`..`C-03`, or a release gate). Behavior that cannot be traced to an
  SRS ID MUST NOT be specified or built.
- One FR package file (`package_<N>_<M>_*.md`) maps to one Spec Kit feature directory
  (`specs/<NNN>-<short-name>/`). `/speckit-specify` MUST transcribe all EARS statements,
  numeric limits, error states, and Gherkin acceptance scenarios from the package's FR cards
  and `spec/requirements/README.md` without inventing unbacked requirements.
- **Flow-back spec rule (bidirectional traceability)**: Traceability operates both top-down and
  bottom-up across the feature lifecycle. Whenever a downstream stage (`/speckit-clarify`,
  `/speckit-plan`, `/speckit-analyze`, `/speckit-implement`, or `/speckit-converge`) resolves
  an open question or ambiguity, refines a contract, limit, or error state, records a technical
  choice, or uncovers a reality gap or edge case, that resolution MUST flow back into the
  feature's `specs/<NNN>-<short-name>/spec.md` (and `plan.md`) AND upstream into the governing
  source-of-truth tier (`spec/requirements/v<N>/package_<N>_<M>_*.md` FR cards,
  `spec/requirements/README.md`, the SRS, `docs/solution-architecture.md` `Dn`, and affected
  GitHub issues) rather than remaining isolated in `specs/<NNN>-<short-name>/` or application
  code.
- Scope changes MUST be recorded before planning starts: scope additions as an SRS amendment,
  and scope removals or deferrals as a recorded architecture decision (`Dn`) in
  `docs/solution-architecture.md`.
- Every deliberate deviation from the reference product MUST be recorded twice before acting on
  it: as a `DEV-xx` entry in SRS §5.5 and as a matching `Dn` decision in
  `docs/solution-architecture.md`. IDs MUST NEVER be renumbered.
- Deferred packages and requirements (such as Package 6.3 / `FR-INT-01` under `D5` and
  `DEV-03`) MUST NOT be specified, planned, or implemented while their deferral remains active.

**Rationale:** Coding agents fill every ambiguity with their own guess; binding them to a
ranked, traceable specification hierarchy—and flowing downstream clarifications and
implementation discoveries back upstream—ensures deterministic, drift-free delivery.

### II. Test-First (NON-NEGOTIABLE)

- For every requirement in scope, `tasks.md` MUST list spec-derived test tasks before the
  implementation tasks they cover. This rule overrides any template or skill text that describes
  tests as optional.
- Spec-derived tests MUST assert the EARS statements, Gherkin acceptance scenarios, error
  handling, and exact numeric limits defined in the FR cards and `spec/requirements/README.md`,
  not internal implementation details. Symbolic fixture IDs in Gherkin (such as `chk_10`) MUST
  map to schema-valid fixture IDs in tests.
- Text and size limits MUST be tested and enforced deterministically:
  - Unless a field explicitly specifies bytes, words, or grapheme clusters, text limits count
    Unicode code points after trimming outer whitespace.
  - Over-limit inputs MUST be rejected rather than silently truncated.
  - `200 MB` means `200,000,000` bytes inclusive; `500,000` extracted words is a separate
    inclusive limit applied to every source type (`FR-WM-07`, `FR-SI-01`).
- Tests MUST fail for the expected requirement-related reason before implementation starts and
  pass after implementation (`Red → Green → Refactor`).
- Disabling, skipping, or weakening a spec-derived test MUST NOT occur without a prior SRS
  amendment.
- When a test runner, lint script, eval harness, or target environment does not exist yet
  (such as during the specs-only phase), agents MUST report the check explicitly as
  `UNAVAILABLE` and MUST NOT claim that it passed.

**Rationale:** Spec-derived failing tests are the only objective proof that an autonomous agent
implemented the specification accurately.

### III. Grounding & Scoping

- All Chat and Studio outputs MUST derive exclusively from the request's active sources
  (`S_aktiv`) and eligible conversation history. The sole exception is an explicit user-triggered
  discovery or research action (`FR-SI-06`, `FR-SI-07`), whose imported or cited outputs MUST be
  explicitly labelled as external.
- Explicit scope (`FR-SI-03`, `C-02`, `NFR-EVAL-04`):
  - Every source-based generation request MUST carry an explicit list of `Ready` source IDs.
  - `"All Ready sources"` is an initial UI selection only and MUST NEVER act as a server-side
    fallback for an omitted or empty source selection.
  - Source selection is local to each user's browser session and notebook. The sole server-side
    scope resolution is for `Viewer Chat-Only` users (from v6.0), whose scope resolves to all
    `Ready` sources authorized for that user.
  - Empty scope MUST disable source-based generation in the UI and MUST be rejected by the API.
- Submission-time snapshots and access re-verification (`C-02`, `C-03`, `FR-SI-05`, `NFR-SEC-02`):
  - Every generation or background job MUST capture the selected `(source_id, revision)` pairs
    at submission time. Subsequent checkbox changes affect only later requests.
  - Workers and gateways MUST re-verify notebook and document authorization before reading
    chunks and again before publishing results.
  - If any captured source revision is deleted, replaced, or becomes unauthorized while a
    generation is in flight, the job MUST fail without publishing stale output and MUST NOT
    silently substitute a newer revision.
  - Cache keys for summaries, overviews, follow-ups, and prompts MUST include `notebook_id`,
    exact `(source_id, revision)` set, effective authorization, output language, and generation
    parameters.
- History, drilldown, and deletion hygiene (`FR-GC-01`, `FR-GC-03`, `FR-GC-06`, `FR-ST-09`,
  `NFR-EVAL-04`):
  - Content from deselected sources MUST NOT appear in retrieval results or prompts
    (`NFR-EVAL-04`: Leakage = 0).
  - If a prior conversation turn cites or depends on any source or revision outside the current
    `S_aktiv`, that turn (both question and answer) MUST be excluded from the context of the
    new turn.
  - Existing chat turns and Studio artifacts remain viewable when a source is merely deselected,
    but interactive actions (mindmap drilldown, Explain, topic chips, follow-ups) MUST use the
    current `S_aktiv` and MUST prompt the user to select missing sources rather than injecting
    out-of-scope text or silently restoring a past selection.
  - When a source is deleted or access is revoked, affected historical generated content,
    cached snippets, exports, and signed media URLs MUST be invalidated or replaced with an
    unavailable placeholder immediately.
- Pre-publication citation validation and labeling (`D13`, `FR-GC-02`, `NFR-EVAL-01..04`):
  - Every source-derived statement, summary, or media transcript claim MUST cite at least one
    chunk ID in `S_aktiv`.
  - Complete factual answers and live voice replies MUST validate all citation IDs against the
    scoped `C-01` chunks before display, publication, or speech synthesis.
  - On citation validation failure, the system MUST immediately return the refusal response (or
    fail the Studio job with a refusal explanation) and MUST NOT publish a stripped-citation
    draft or silently retry.
  - Progress and status events may stream during buffering and validation, but they MUST NOT
    count as answer Time-to-First-Token (`TTFT`); `TTFT` ends at the first validated answer
    token.
  - Code-sandbox outputs MUST be labelled `Computed` and cite their input source data; generated
    audio/video/visual media MUST be labelled `AI-generated`; decorative or structural visuals
    without direct documentary proof MUST be labelled as illustration.
- Eval gating:
  - Deterministic suites (citation-ID validity `NFR-EVAL-02` = 1.0, deselected-source leakage
    `NFR-EVAL-04` = 0) MUST run and pass on every pull request once the test harness exists.
    On the integration branch `release/v4.5` (`D26`, `DEV-08`), a suite whose feature has not been
    rebuilt yet MAY be absent until the package that rebuilds that feature restores it in the same
    pull request; pull requests into `main` MUST keep every suite.
  - LLM-judged suites (hallucination `NFR-EVAL-01` < 10 %, out-of-source rejection
    `NFR-EVAL-03` ≥ 90 %, and semantic citation support) run against a fixed, deterministic
    stratified sample of 50 cases drawn from the versioned golden dataset. Under the project-owner
    hobby-scope calibration (`D24` / `DEV-07`, 2026-11-12), deterministic contract/integration/Playwright
    verification plus local benchmark/eval validation are sufficient to clear release gates (`Gate v1.0`–`Gate v6.0`)
    without requiring paid multi-cohort live cloud benchmark campaigns.

**Rationale:** Strict grounding with verifiable citations, snapshot isolation, and zero leakage
through caches or chat history is the product's core enterprise guarantee.

### IV. Architectural Contracts

- `C-01 UnifiedDocumentChunk`, `C-02 ScopedContextProvider`, and `C-03 StudioGeneratorPlugin`
  MUST each be defined once as shared typed Zod schemas in `packages/contracts` (`D2`) and
  imported by all consumers. Duplicate or ad-hoc contract definitions are forbidden.
- `C-01 UnifiedDocumentChunk` MUST be the sole chunk representation emitted by ingestion and
  consumed by retrieval, citation validation, and Studio generators. Later ingestion adapters
  (such as v3 multimodal/Office import under `D11`) MUST normalize into the existing `C-01`
  locator union without breaking v1 consumers.
- `C-02 ScopedContextProvider` (`getScopedContext(notebook_id, active_source_ids)`) MUST be the
  only path by which any chat agent, Studio worker, Source Guide job, live voice gateway, or
  research synthesis reads source content. Ingestion writes `C-01` chunks; it is never a read
  bypass. Source Inspector reads MUST use an explicitly authorized singleton read scope through
  `C-02` without mutating the user's active chat selection.
- `C-03 StudioGeneratorPlugin` governs every Studio feature:
  - Adding a new Studio plugin MUST NOT modify existing plugins (open-closed principle).
  - Every Studio job MUST use the unified registry and state lifecycle:
    `Queued → Running → Completed | Failed | Cancelled` (rendering phases are substates of
    `Running`).
  - Retrying a job MUST create a new attempt with fresh authorization and explicit scope.
  - Requested item counts or durations are targets constrained by scoped evidence: when active
    sources lack sufficient evidence, generators MUST produce fewer items with an explanation
    or fail with a refusal rather than invent padding. A composite artifact MUST NEVER transition
    to `Completed` if any required block fails.
  - Large-context Studio jobs MUST process all original scoped chunks in bounded batches (`D12`);
    source summaries alone MUST NOT be treated as lossless evidence.
- Agentic vs. deterministic execution boundary:
  - ADK `LlmAgent` loops MUST be used only where the model must dynamically select tools or
    multi-step actions (grounded chat, autonomous discovery/deep research, interactive note
    assistant).
  - Ingestion, Source Guide generation, Studio artifact generators, and media rendering MUST be
    implemented as deterministic pipelines with structured outputs.
- Any breaking change to `C-01`, `C-02`, or `C-03` after its introducing release gate has passed
  MUST be preceded by an SRS amendment, a recorded architecture decision (`Dn`), a migration
  plan, and updated consumer tests in the same pull request.

- **Dependency and responsibility boundaries (`CC-09`; `C-01..C-03`, `FR-WM-01..04`,
  `FR-WM-07`)**:
  - Retain feature-oriented modules. Deployment applications MUST NOT serve as shared
    libraries for other applications. Shared workflows MUST live behind explicit public
    interfaces in focused workspace packages; shared packages MUST NOT depend on `apps/*`.
  - Harness code is never loaded by a deployed service: package-level `test/`/`tests/`
    directories, `__tests__/` directories and `*.test.*`/`*.spec.*` files (a `test/` directory
    nested under `src/` is production code), `devDependencies` manifest edges, and declared
    harness packages (`@everlast-lm/evals`). Harness code MAY depend on deployment applications
    only through their declared public exports and remains subject to public-entrypoint,
    deep-import and relative-escape rules. Production code MUST NOT import harness code,
    including within its own package. Declaring another harness package requires a recorded
    `Dn`.
  - Cross-package consumers MUST use explicit public exports. Wildcard exports exposing
    implementation trees, deep imports, relative-path escapes, and type-only imports MUST
    NOT bypass boundaries. New workspace dependency cycles are forbidden.
  - Transport handlers own parsing, protocol/status mapping and serialization. Application
    services own multi-step use cases, authorization coordination, cancellation and job
    coordination. Persistence adapters own SQL and transaction mechanics. Simple CRUD may
    call an authorized repository directly when it coordinates no additional workflow;
    document that rationale rather than creating pass-through layers.
  - Application workflows MUST depend on explicit ports for persistence, model and job
    effects. Composition roots may wire concrete adapters; business workflows MUST NOT
    import transport entry points or construct infrastructure clients.
  - Refactoring MUST preserve canonical contracts, C-02 scope/snapshot checks, authorization,
    atomic quotas/transactions, idempotency, cancellation, durable dispatch/recovery and
    publication fences. Moving code MUST NOT implicitly change execution placement or D16's
    single-API-instance restriction. Deployment changes require a prior `Dn` and evidence.
  - Each plan MUST map touched modules to owners, allowed dependencies, public interfaces,
    composition roots and relevant behavior tests. The operating procedure and evidence
    format are in `docs/agent-architecture-guardrails.md`.
  - Dependency rules MUST ultimately be enforced in lint/CI with positive and negative
    fixtures. Until that checker exists, agents MUST report it `UNAVAILABLE`, perform and
    record the manual CC-09 review, and MUST NOT claim automated enforcement. Manual review
    does not substitute for other required test/eval gates or complete the checker work.
  - Existing violations are migration debt, not precedent. Only unchanged, individually
    recorded violations may receive a scoped exception with an owner, removal task, expiry
    date and prior architecture decision. New or expanded violations MUST block completion.
    Agents MUST NOT create blanket allowlists or approve their own exception by writing a
    Complexity Tracking explanation. Exceptions expire at the stated date or removal task
    completion, whichever occurs first; renewal requires the same decision process.

**Rationale:** Enforced shared contracts and a strict boundary between agentic loops and
deterministic pipelines prevent cross-package regressions, latency spikes, and ungrounded drift.

### V. Release Gates

- Implementation of release `v(k+1)` MUST NOT start until `Gate v(k)` (SRS §5.4) has passed with
  documented evidence. Specification (`/speckit-specify`, `/speckit-clarify`) and planning
  (`/speckit-plan`, `/speckit-tasks`, `/speckit-analyze`) for later releases MAY run ahead.
  Git worktree isolation does not waive release gates. Releases are ordered `v1.0`, `v2.0`,
  `v3.0`, `v4.0`, `v4.5`, `v4.6`, `v4.7`, `v5.0`, `v6.0`. `v4.5` is a platform release (`D26`) and
  `v4.6` is a reporting release (`D33`); neither adds user features. `v4.7` changes how the limits
  for invited guests count (`D36`). `Gate v4.5` gates `v4.6`, `Gate v4.6` gates `v4.7`, and
  `Gate v4.7` gates `v5.0`.
- Every release `v1.0` through `v6.0`, including `v4.5`, `v4.6` and `v4.7`, MUST produce a runnable
  application. Passing a single package's unit or integration tests does not satisfy the
  release gate.
- Within each release, planning and task generation MUST honor the package prerequisites in
  `spec/requirements/README.md`:
  - `v1`: Shared `C-01`/`C-02` contracts first; `1.1` (identity, notebooks, quotas) → `1.2`
    (ingestion, inspector) → `1.3` (chat, citations) → `1.4` (UI shell, eval gates).
  - `v2`: `2.1` language preferences precede language-sensitive generators; `2.2` and `2.3`
    share one save-note contract; `2.4` defines `C-03`.
  - `v3`: `3.1` extends `C-01` adapters; `3.2` and `3.3` consume existing contracts; `3.4`
    benchmarks the integrated `v3` system (`≥ 100,000` active tokens excluding decoys per `D24`/`DEV-07`).
  - `v4`: `4.1` flashcards/quizzes and `4.2` infographics (`D9` deterministic SVG, `D8`
    `.pptx`/`.pdf` only) precede the composite `FR-ST-12` Learning Overview.
  - `v4.5`: strictly sequential `4.5.1` → `4.5.2` → `4.5.3` → `4.5.4` → `4.5.5` on the
    integration branch `release/v4.5`; `4.5.6` (optional PWA, `FR-PL-04`) any time after `4.5.2`.
    `main` stays on `v4.0` until `4.5.5` passes `Gate v4.5` and merges; `Gate v4.5` MUST pass
    before any `v4.6` or `v5` implementation. Suites on `release/v4.5` follow the scoped
    exception in Principle III (Eval gating).
  - `v4.6`: `4.6.1` (owner-run pricing report, `FR-BI-01..03`) consumes the usage and token signals
    of `4.5.7` (`NFR-OBS-02`, `NFR-OBS-04`) and is built on a feature branch from `main`.
    `Gate v4.6` MUST pass before any `v4.7` or `v5` implementation.
  - `v4.7`: `4.7.1` (fair guest allowance, `FR-GA-07` and the amended `FR-GA-05`) builds on `4.5.8`
    and is built on a feature branch from `main`. `Gate v4.7` MUST pass before any `v5`
    implementation.
  - `v5`: `5.1` TTS and player (`FR-ST-04`, single-host Join-In per `D7`/`DEV-01`) plus `v4`
    slide rendering precede `5.2` narrated video (both renditions validated; no silent fallback
    from failed Cinematic jobs to slideshows).
  - `v6`: `6.1` RBAC, enterprise quotas, and `D10` audio share-link delivery precede `6.2`
    research agents; `6.3` (`FR-INT-01`) and `Gate v6.0 #3` remain inactive under `D5`/`DEV-03`.
- Each feature MUST ship in its assigned release package unless a recorded architecture decision
  (`Dn`) and SRS amendment move or defer it.

**Rationale:** Sequential release gates and explicit within-release dependency ordering allow
parallel agent execution without building on unverified foundations.

### VI. Security & Data

- Enterprise model endpoints (`NFR-SEC-01`):
  - Company data, prompts, chunks, and generated artifacts MUST be sent only to enterprise
    Google Cloud / Gemini endpoints that contractually guarantee no training on customer data.
  - Consumer or developer API keys MUST NEVER be used with company data.
  - Specifications and documentation MUST distinguish the contractual no-training guarantee from
    zero-data-retention claims unless a specific endpoint configuration is verified to provide
    zero retention.
- Authorization and role phasing (`FR-WM-04`, `FR-WM-05`, `NFR-SEC-02`):
  - Every API endpoint and background worker MUST enforce notebook and document authorization
    server-side. A valid authentication token never substitutes for resource authorization.
  - Notebooks MUST remain strictly isolated from one another (`FR-WM-04`).
  - Releases `v1.0` through `v5.0` are strictly **Owner-only**. Role references (`Editor`,
    `Viewer Full`, `Viewer Chat-Only`) in earlier FR cards take effect only in `v6.0`.
  - From `v6.0`: only `Owner` manages shares or deletes a notebook; `Owner` and `Editor` mutate
    sources, notes, and Studio artifacts; `Viewer Full` reads/exports artifacts and manages
    personal chat, learning progress, and preferences; `Viewer Chat-Only` has access only to
    personal chat and answer-bound citation hover snippets, and MUST receive `403` on raw
    source, `/chunks`, Notes, or Studio APIs.
  - Imported or derived content MUST preserve upstream document ACLs; the least restrictive
    explicit notebook grant applies without overriding upstream source restrictions.
- Quotas and atomic slot reservation (`FR-WM-07`, `FR-SI-01`, `FR-NM-03`, `FR-SI-06`, `FR-SI-07`):
  - Source slots MUST be reserved atomically before ingestion across single upload, batch
    upload, note-to-source conversion, research import, and re-sync paths.
  - `Uploading`, `Processing`, and `Ready` sources consume a slot; `Failed` uploads MUST release
    their slot and leave only a dismissible error record. A failed re-sync MUST preserve the
    prior `Ready` revision and its slot intact.
- Untrusted content and sandbox isolation (`FR-SI-05`, `FR-GC-08`, `FR-SI-06`, `FR-SI-07`):
  - From `v3.0`, web, synced, and discovered content MUST be screened for prompt injection
    before indexing into `C-01` and MUST enforce SSRF protections against private, loopback,
    and metadata destinations.
  - Code execution (`FR-GC-08`) MUST run in an isolated managed sandbox with strict resource
    and network controls.
- Secrets and data residency (`D3`):
  - Secrets MUST NOT be committed to the repository or passed in plain environment files;
    cloud services authenticate via keyless service accounts / Workload Identity Federation and
    Secret Manager.
  - Data storage and model processing MUST default to EU regions (`europe-west4`). Every
    exception MUST be documented in a per-feature region map and approved via a recorded
    decision.

**Rationale:** The platform processes confidential enterprise documents; tenant isolation,
server-side RBAC, atomic quotas, and EU residency cannot be retrofitted later.

## Platform Constraints

- **Fixed stack (`D1`–`D4`, `D6`, `D14`, `D26`)**: pnpm TypeScript monorepo end-to-end (user code
  inside the `FR-GC-08` execution sandbox is exempt); from release `v4.5`, the API service
  `apps/api` built with NestJS (current major) and the frontend `apps/web` built as a Next.js
  (App Router) single-page application deployed as its own Cloud Run service
  (`FR-PL-01`/`FR-PL-02`), while `apps/worker` and `apps/render` stay plain Node services; Zod
  schemas in `packages/contracts`, Google ADK for TypeScript + `@google/genai`, Cloud Run
  services/jobs in `europe-west4` scaling to zero, one
  Cloud SQL for PostgreSQL instance (`relational` + `pgvector` + PostgreSQL FTS with Reciprocal
  Rank Fusion), Identity Platform (generic OIDC/SAML), Vitest + Playwright test/eval suites, and
  OpenTofu in `infra/`.
- **Architecture authority**: All technical choices in `docs/solution-architecture.md` (`D1`..`Dn`)
  are binding. Deviating from `docs/solution-architecture.md`, or introducing any new framework,
  datastore, programming language, or component with fixed idle cost, MUST be preceded by a
  recorded `Dn` decision evaluating alternatives.
- **Infrastructure & APIs**: All Google Cloud resources MUST be provisioned as OpenTofu IaC in
  `infra/`. Enabling any new Google Cloud API or billable service requires project-owner
  approval.
- **Model efficiency**: Every model call MUST select the smallest approved Gemini model tier
  that satisfies the package's quality and latency targets.
- **Project tier & proportionality (`D24` / `DEV-07`)**: Everlast LM is a **single-developer
  private hobby experiment project** with no commercial SLA. Specifications, plans, and
  benchmarks MUST NOT introduce enterprise-SLA latency/scale targets, hardware-impossible
  frame budgets (`rAF` intervals `< 16.7 ms` on `60 Hz` displays), probabilistic LLM-judge
  bars stricter than `< 10%` hallucination / `>= 90%` rejection, live multi-hour paid cloud
  benchmark campaigns, or custom cryptographic measurement bridges. When an architectural
  decision changes an interface from streaming to full-response buffering (`D13`), any
  affected latency target (`TTFT`) MUST be recalibrated in the same change. If measuring an
  NFR would require custom cloud-bridge ceremony or paid multi-hour runs, agents MUST stop and
  propose a `DEV-xx`/`Dn` recalibration rather than building measurement infrastructure around
  an unrealistic target.

## Workflow & Gates

- **Mandatory Spec Kit sequence**: All feature work MUST follow the repository's six-stage
  Spec Kit workflow in order:
  `/speckit-specify` → `/speckit-clarify` (mandatory whenever open clarification markers or
  high-impact ambiguities exist) → `/speckit-plan` → `/speckit-tasks` → `/speckit-analyze` →
  `/speckit-implement` (followed by `/speckit-converge` if post-implementation gaps remain).
  The bundled 4-step `.specify/workflows/speckit/workflow.yml` alone is insufficient, and
  creating artifacts under `docs/superpowers/` is forbidden.
- **Flow-back spec workflow**: Upstream specifications (`spec/requirements/` FR cards,
  `spec/System_Requirements_Specification_Gemeni_Notebook.md`, `docs/solution-architecture.md`,
  and GitHub issues) and feature specifications (`specs/<NNN>-<package>/spec.md`) MUST stay
  synchronized across every stage:
  - **Clarify flow-back (`/speckit-clarify`)**: When open questions or ambiguities are resolved,
    the resolution MUST be written into `specs/<NNN>-<package>/spec.md` AND flowed back into the
    package's FR card (`spec/requirements/v<N>/package_<N>_<M>_*.md`, removing the open question)
    and the SRS / GitHub issue if scope- or index-level.
  - **Plan & Analyze flow-back (`/speckit-plan`, `/speckit-analyze`)**: When planning or
    consistency analysis refines contracts (`C-01..C-03`), numeric/text limits, error states, or
    technical choices, those refinements MUST flow back into `spec.md`, the package's FR cards /
    `spec/requirements/README.md`, or `docs/solution-architecture.md` (`Dn`) before
    `/speckit-implement` starts.
  - **Implement & Converge flow-back (`/speckit-implement`, `/speckit-converge`)**: When
    implementation or post-implementation convergence reveals reality gaps, unstated edge cases,
    or feasibility constraints, the resolution MUST flow back to `spec.md` AND upstream to the
    FR card / SRS / `docs/solution-architecture.md` (`Dn`) (and affected GitHub issues), followed
    by re-running `/speckit-analyze`, rather than only patching code or appending unbacked tasks.
- **Constitution Check Gate Table (`CC-01`..`CC-09`)**: Every `plan.md` (before Phase 0 research
  and again after Phase 1 design) and every `/speckit-analyze` run MUST evaluate these nine
  gates explicitly. Any justified exception MUST be recorded in the plan's Complexity Tracking
  table or as a prior `Dn` / SRS amendment. CC-09 exceptions additionally MUST
  satisfy Principle IV; a table entry alone is insufficient:

| Gate ID | Principle | Required Verification in `plan.md` and `/speckit-analyze` |
| :--- | :--- | :--- |
| `CC-01` | I. Traceability | Every requirement, design element, and task cites its SRS ID (`FR-*`, `NFR-*`, `C-01..03`), matches its FR card and `spec/requirements/README.md`, and flows all downstream clarifications, contract/limit refinements, and implementation discoveries back into `spec.md` and the upstream source-of-truth tier. |
| `CC-02` | II. Test-First | Spec-derived failing test tasks precede implementation tasks for every requirement, Gherkin scenario, and numeric/text limit. |
| `CC-03` | III. Scope & Snapshot | All source reads go exclusively through `C-02` with explicit `Ready` source IDs, submission-time `(source_id, revision)` snapshots, and access re-checks. |
| `CC-04` | III. Citations & Leakage | Pre-publication citation ID validation (`D13`, `NFR-EVAL-02/03`), immediate refusal on failure, and zero deselected/revoked source leakage (`NFR-EVAL-04`) across history, caches, and drilldowns. |
| `CC-05` | IV. Contracts & Pipelines | Uses shared `C-01..C-03` schemas in `packages/contracts`; uses deterministic pipelines unless dynamic tool selection requires ADK `LlmAgent`. |
| `CC-06` | V. Release & Package Order | Honors `Gate v(k)` in release order (`v4.0` → `Gate v4.5` → `Gate v4.6` → `Gate v4.7` → `v5.0`) and within-release package prerequisites; excludes deferred items (`D5`/`DEV-03`, `D8`/`DEV-02`, `D10` before `v6.0`). |
| `CC-07` | VI. Security, RBAC & Residency | Enforces server-side auth (`Owner`-only in `v1–v5`, RBAC in `v6`), atomic quota slot reservation, enterprise no-training endpoints (`NFR-SEC-01`), and `europe-west4` residency. |
| `CC-08` | Platform & Cost | Fits the pnpm TypeScript / Cloud Run / single Cloud SQL Postgres stack without unrecorded frameworks, datastores, or fixed-idle-cost resources, and satisfies single-developer hobby-tier proportionality (`D24` / `DEV-07`: realistic latencies, `rAF >= 16.7 ms`, `N <= 10` cohorts, no paid multi-hour cloud gate ceremony). |
| `CC-09` | IV. Architectural Boundaries & Evidence | Records module ownership, public exports, dependency directions and workflow/transaction ownership; forbids new boundary violations; links regression and boundary-check evidence plus individually scoped legacy exceptions. Separates manual review from automated-check availability. |

- **Multi-session isolation & feature pinning**:
  - Every repository task MUST begin in a newly created dedicated Git worktree and branch.
    Feature work MUST pin its active directory in `.specify/feature.json` as defined in
    `AGENTS.md`. A supplied `SPECIFY_FEATURE_DIRECTORY` MUST be copied into that file and
    unset, never retained as persistent configuration. Governance-only work MUST NOT repoint
    an unrelated feature or create a placeholder feature directory.
  - Feature directory numbers (`specs/NNN-<package>`) MUST be allocated centrally before
    running `/speckit-specify` to prevent sequential numbering collisions across worktrees.
  - Task references in commits, issues, and handoffs MUST be qualified by spec path (for example,
    `specs/001-workspace-foundation T001`).
  - Edits to shared files (SRS, FR cards, constitution, `docs/solution-architecture.md`,
    `AGENTS.md`, `packages/contracts`, root manifests, CI, and `infra/`)—including upstream
    spec flow-back updates—MUST be serialized under a single assigned owner and merged before
    dependent package work.
- **Sandbox & PR gates**:
  - Agents running with relaxed permissions MUST execute inside an isolated sandbox without
    production credentials.
  - All changes MUST merge via pull request and pass `node scripts/check-spec-integrity.mjs` plus
    the lint, type-check, unit, contract, and eval suites required by Principle III.

## Governance

- This constitution is the supreme governing document of the repository and supersedes all
  conflicting templates, agent skills, or local conventions. Runtime coordination and multi-agent
  procedures in `AGENTS.md` implement and must remain aligned with this constitution.
- Amendments MUST be authored via `/speckit-constitution` in a dedicated pull request, verified
  against `node scripts/check-spec-integrity.mjs`, and approved by the project owner
  (`@lukas-zech-software`).
- Versioning follows Semantic Versioning (`MAJOR.MINOR.PATCH`):
  - `MAJOR`: Removing or weakening a core principle or mandatory gate.
  - `MINOR`: Adding a principle, gate, or materially expanded architectural/operational rules.
  - `PATCH`: Wording clarifications, cross-reference updates, or non-semantic refinements.
- Compliance MUST be verified at every `/speckit-plan` Constitution Check (`CC-01`..`CC-09`),
  during `/speckit-analyze`, and in pull request review.

**Version**: 3.2.0 | **Ratified**: 2026-10-15 | **Last Amended**: 2026-12-30
