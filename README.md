<div align="center">

<img src="docs/assets/readme-header.png" width="100%" alt="everlast-lm — Agentic Software Engineering Showcase. Lukas Zech, AI Product Engineer.">

<h3>I didn't write the application code.<br>I decided what to build, how to build it and how to prove that it works.</h3>

<p>Everlast LM is a research notebook inspired by NotebookLM. It answers questions from the sources you select, links every citation to the exact passage and turns the same material into mind maps, quizzes and slide decks. Coding agents wrote the code and the tests.</p>

<br>

<a href="https://lukas-zech-software.github.io/everlast-lm/product/#walkthrough"><img src="docs/assets/readme/button-walkthrough.svg" alt="Watch the walkthrough (1:45)"></a>&nbsp;&nbsp;
<a href="https://lukas-zech-software.github.io/everlast-lm/"><img src="docs/assets/readme/button-portfolio.svg" alt="Explore the portfolio"></a>&nbsp;&nbsp;
<a href="https://lukas-zech-software.github.io/everlast-lm/engineering/"><img src="docs/assets/readme/button-case-studies.svg" alt="Read the case studies"></a>

<br>
<br>

<a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/lukas-zech-software/everlast-lm/ci.yml?branch=main&style=flat-square&label=CI&logo=githubactions&logoColor=white"></a>
<a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/spec-integrity.yml"><img alt="Spec integrity" src="https://img.shields.io/github/actions/workflow/status/lukas-zech-software/everlast-lm/spec-integrity.yml?branch=main&style=flat-square&label=spec%20integrity"></a>
<a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/pages.yml"><img alt="Portfolio Pages" src="https://img.shields.io/github/actions/workflow/status/lukas-zech-software/everlast-lm/pages.yml?branch=main&style=flat-square&label=pages"></a>
<a href="LICENSE"><img alt="License: Apache 2.0" src="https://img.shields.io/badge/license-Apache_2.0-64748B?style=flat-square"></a>
<br>
<a href="apps/web/"><img alt="Next.js 16" src="https://img.shields.io/badge/Next.js_16-111827?style=flat-square&logo=nextdotjs&logoColor=white"></a>
<a href="apps/api/"><img alt="NestJS 12" src="https://img.shields.io/badge/NestJS_12-E0234E?style=flat-square&logo=nestjs&logoColor=white"></a>
<a href="package.json"><img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript_7-3178C6?style=flat-square&logo=typescript&logoColor=white"></a>
<a href="packages/db/"><img alt="PostgreSQL + pgvector" src="https://img.shields.io/badge/PostgreSQL_%2B_pgvector-4169E1?style=flat-square&logo=postgresql&logoColor=white"></a>
<a href="docs/v4.5-platform-rebuild-design.md"><img alt="Google Cloud: Cloud Run and Vertex AI" src="https://img.shields.io/badge/Cloud_Run_%C2%B7_Vertex_AI-4285F4?style=flat-square&logo=googlecloud&logoColor=white"></a>
<a href="infra/README.md"><img alt="OpenTofu" src="https://img.shields.io/badge/OpenTofu-FFDA18?style=flat-square&logo=opentofu&logoColor=black"></a>
<a href="telemetry/registry/everlast.yaml"><img alt="OpenTelemetry" src="https://img.shields.io/badge/OpenTelemetry-7B5CF5?style=flat-square&logo=opentelemetry&logoColor=white"></a>

</div>

<br>

> [!NOTE]
> **The app itself is private.** There is no public demo, because document processing and model calls are billed per use. The walkthrough shows the product in action, from imported documents to a cited answer.

## Why this project exists

The brief was a single sentence: *“Build a NotebookLM clone. Implementation, scope and structure are up to you.”*

I could have built a quick demo. Instead, I treated it as a real product and as an experiment: how far can you steer coding agents, from an empty repository to a multi-service cloud product, without writing the application code yourself?

The result is a working research notebook. This repository holds everything behind it: the requirements, the architecture decisions, the tests and the release evidence.

## Who did what

- **I** set the product goals and acceptance criteria, made the [architecture decisions](docs/solution-architecture.md) (30 so far, including the v4.5 platform rebuild), decided which checks a change must pass and where a deliberate break has to fail, and reviewed the diffs, test results and release evidence.
- **Gemini** drafted the first requirements analysis.
- **Coding agents** wrote the application code and its tests, one requirements package at a time.

## How the work was organised

Every feature package went through the same four steps.

1. **Specify.** A [system requirements specification](spec/System_Requirements_Specification_Gemeni_Notebook.md) and [FR cards](spec/requirements/README.md) for each release, written as EARS requirements with Gherkin scenarios.
2. **Decide.** [Architecture decisions](docs/solution-architecture.md) and a [project constitution](.specify/memory/constitution.md) whose nine gates (`CC-01` to `CC-09`) each package has to clear.
3. **Build.** Agents implement one package at a time with [Spec Kit](https://github.com/github/spec-kit) and write failing tests before the code (`CC-02`). There are [21 packages](specs/) so far.
4. **Verify.** Type proofs, architecture checks, evaluations and [CI](.github/workflows/ci.yml) decide when the work is done, not the agent's own summary.

Most of the engineering moves out of typing code and into writing acceptance criteria, reviewing diffs and probing failures.

**[Read how I directed and verified an agent-built product →](https://lukas-zech-software.github.io/everlast-lm/engineering/agentic-development/)**

## Four problems worth a closer look

### A breaking API change must break the UI build

In v4.5 the API and the UI became separate services, and the shared types had to survive the split. A green build alone proves little, so a type proof renames the notebook field `title` to `name` in the shared contract and expects the compiler to fail in the React notebook card. If only a backend test fails, there is still no evidence that the UI would notice.

[The deliberate change](scripts/type-proofs/P2-contract-field-rename.patch) · [Type proof runner](scripts/type-proofs.mjs) · [Why the failure location matters](LESSONS_LEARNED.md#specify-where-a-change-should-break)

### Green builds can hide architectural drift

TypeScript and the behavioural tests kept passing while an architecture audit counted 293 boundary violations. The dependency rules became a CI gate (`CC-09`). By v4.5 the list of approved exceptions was empty, and CI still enforces the boundaries. Who owns authorization, cancellation and transactions still needs a human to read the workflow.

[Original audit](docs/architecture-refactoring-baseline.md) · [Exception inventory](scripts/architecture-policy.json) · [How the loop was closed](LESSONS_LEARNED.md#close-the-loop-on-the-original-audit)

### A valid citation can still miss the claim

The evaluation checks two things separately: whether a citation points to the passage it claims, and whether that passage actually supports the sentence. In the final v1.0 gate run on a fixed sample of 50 synthetic cases, all 20 cited passages supported their sentences. Of 14 answerable questions that combine several documents, only 7 got a complete answer. The other 7 were declined rather than guessed.

[Run results](docs/gate-v1-live-evaluation.md#final-results-run-3) · [What the results do not show](docs/gate-v1-live-evaluation.md#what-the-results-do-not-show)

### A passing check can be blind to the fault

A test added an unknown attribute to a trace span on purpose, and Weaver's live check still passed. A privacy filter had removed the attribute before Weaver could see it. The isolated check now hands Weaver the raw spans, while a filtered copy confirms what normal export keeps.

[Telemetry validation](specs/021-observability-telemetry/validation.md) · [What the filter hid](LESSONS_LEARNED.md#a-privacy-filter-hid-the-signal-that-weaver-needed)

## Go deeper

- **Two minutes:** [watch the walkthrough](https://lukas-zech-software.github.io/everlast-lm/product/#walkthrough), from imported documents to a cited answer and on into Studio.
- **Five minutes:** [read how I directed and verified the agents](https://lukas-zech-software.github.io/everlast-lm/engineering/agentic-development/).
- **Ten minutes or more:** [browse the five engineering case studies](https://lukas-zech-software.github.io/everlast-lm/engineering/) on architecture, grounded AI, evaluation, observability and agentic development, or read the [development journal](https://lukas-zech-software.github.io/everlast-lm/journal/).
- **As long as you like:** follow any claim from its [requirement](spec/requirements/README.md) to the [feature spec](specs/), the [decision](docs/solution-architecture.md), the [tests](apps/api/test/) and the [commits](https://github.com/lukas-zech-software/everlast-lm/commits/main).

## About me

I'm Lukas Zech, an AI product engineer. Everlast LM shows how I work with coding agents: I define the goals, the architecture and the checks, the agents build against them, and I review the result against evidence anyone can reproduce.

**[Portfolio](https://lukas-zech-software.github.io/everlast-lm/)** · **[Journal](https://lukas-zech-software.github.io/everlast-lm/journal/)** · **[GitHub profile](https://github.com/lukas-zech-software)**

<br>

---

## Technical reference

Everything below is for engineers who want to inspect or run the code.

[**v4.5 release**](https://github.com/lukas-zech-software/everlast-lm/pull/239) · [Roadmap](https://github.com/users/lukas-zech-software/projects/2) · [Architecture decisions](docs/solution-architecture.md) · [Project notes](LESSONS_LEARNED.md)

### Architecture

The [Next.js SPA](apps/web/src/features/) and the [NestJS API](apps/api/src/) run as separate Cloud Run services, and the browser looks up the API's address at runtime. NestJS owns notebook authorization and coordinates requests. A [Node.js worker](apps/worker/src/) runs durable jobs, and an [isolated render job](apps/render/src/) handles Office conversion and export. The compute services can scale to zero, which leaves one Cloud SQL PostgreSQL instance as the baseline fixed cost. Details are in the [v4.5 platform design](docs/v4.5-platform-rebuild-design.md).

```mermaid
flowchart LR
    UI["Next.js SPA"] -->|HTTP + SSE| API["NestJS API"]
    API -->|Cloud Tasks| Worker["Node.js worker"]
    Worker --> Render["Cloud Run render job"]
    API --> Scope["Scoped source revisions"]
    Worker --> Scope
    Scope --> DB[("PostgreSQL + pgvector + full-text search")]
    API --> Model["Vertex AI"]
    Worker --> Model
```

All Studio jobs share one [plugin contract (`C-03`)](packages/contracts/src/studio.ts) for their lifecycle and publication. The API and the worker export telemetry through OpenTelemetry Collector sidecars, and the [Weaver registry](telemetry/registry/everlast.yaml) defines which signals exist. Export is redacted by default; full content is only allowed in a [development-only mode](docs/solution-architecture.md#d29--development-content-mode-for-telemetry-2026-12-15).

### Error alerting and incident escalation

Cloud Monitoring error alerting, notification channels, and maintenance snoozes are managed declaratively in OpenTofu ([`infra/modules/observability/`](infra/modules/observability/)).

- **How alerting is organized:** Two EU bucket-scoped log metrics (`everlast_<env>_critical_log_count` and `everlast_<env>_error_log_count` on `everlast-<env>-logs`, extracting only content-free service/job/severity labels) pair with six Cloud Monitoring alert policies covering critical logs (`>= 1` in 5 min, `CRITICAL`), Cloud SQL unavailability (`>= 2` min down, `CRITICAL`, auto-disabled during FinOps pauses), elevated error logs (`>= 5` in 5 min in `dev`/`staging`, `>= 3` in `prod`, `ERROR`), Cloud Run HTTP `5xx` (`>= 5` / `>= 3` in 5 min, `ERROR`), outbound Google Cloud / Vertex AI OTel `spanmetrics` errors (`>= 5` in 5 min, `WARNING`, auto-disabled when OTel is off), and Cloud Tasks / `render` job failures (`>= 3` tasks or `>= 2` render failures in 5 min, `WARNING`).
- **Notification channels:** Channels are split into **Tier 1 (Primary)** — Email, Slack, HTTPS Webhooks, Cloud Pub/Sub, and external pre-verified Console channels (e.g., Google Chat / Cloud Mobile App) — and **Tier 2 (Escalation)** — Escalation Email, PagerDuty, Escalation Webhooks, and Console-verified SMS/Mobile channels. Credentials stay in sensitive variables (`opentofu.auto.tfvars` / `OPENTOFU_TFVARS`).
- **Incident alerting, notification, and escalation:** When a policy breaches its count threshold outside an active `google_monitoring_snooze` maintenance window, Cloud Monitoring opens an incident with an embedded Markdown triage runbook and links to EU Logs Explorer, Cloud Trace, and the observability dashboard. `WARNING` notifies Tier 1 only; `ERROR` notifies Tier 1 in `dev`/`staging` and escalates to Tier 2 in `prod` (`escalate_on_error = true`); `CRITICAL` always notifies Tier 1 and Tier 2 immediately. Open incidents send periodic reminder re-notifications by severity (`30 min` / `1 h` / `4 h`), delegate multi-step human on-call escalation to PagerDuty, webhooks, or Pub/Sub, and auto-close cleanly with a `CLOSED` notification once errors subside (`1 h` scale-to-zero `auto_close` on metric policies).

See [Section 8 of the infrastructure guide](infra/README.md#8-error-alerting-notification-channels--incident-escalation) for the full rule matrix, channel configuration, workflow diagram, and `opentofu.auto.tfvars` reference.

<details>
<summary><strong>Follow one answer: what happens when you deselect a source?</strong></summary>

<br>

The previous reply stays visible, but the next turn leaves that source out of both retrieval and the conversation history it uses. A [browser regression test](apps/web/test/e2e/chat.spec.ts) checks the selected IDs, the new response and the old reply. The [history tests](apps/api/test/chat-context-scope.test.ts) cover deselected and stale revisions.

1. **Pin the scope.** The API authorizes the notebook and pins the selected source IDs and revisions for this turn. The conversation history is filtered against the same scope. [`C-02` contract](packages/contracts/src/scoped-context.ts) · [Chat service](apps/api/src/chat/chat.service.ts)
2. **Retrieve the evidence.** PostgreSQL ranks passages by full-text search and by pgvector similarity, then merges both lists with reciprocal rank fusion. Every chunk keeps a locator, so the UI can jump back to the original passage. [Scoped retrieval](packages/db/src/scoped-context.ts) · [`C-01` chunk contract](packages/contracts/src/document-chunk.ts)
3. **Verify, then publish.** Progress events stream over SSE, but the answer text waits until the verifier has checked its citations against the retrieved chunks. An invalid draft is withheld and replaced by a refusal. This buffering delays the first visible text. Whether a cited passage really supports the claim is measured separately, in the evaluations. [Draft verifier](apps/api/src/chat/verifier.ts) · [Evaluation harness](packages/evals/)

</details>

### Project structure

#### Applications (`apps/`)

| Path | Description |
| :-- | :-- |
| [`apps/web/`](apps/web/README.md) | Next.js (App Router) single-page application deployed as its own Cloud Run service; looks up the API URL at runtime and enforces per-request CSP nonces |
| [`apps/api/`](apps/api/README.md) | NestJS HTTP/SSE backend service owning auth, notebook authorization, grounded chat verification, quotas, Studio orchestration, and guest lifecycle endpoints |
| [`apps/worker/`](apps/worker/README.md) | Internal Node.js background service draining durable PostgreSQL outbox jobs for ingestion, re-sync, cleanup, and Studio generation |
| [`apps/render/`](apps/render/README.md) | Isolated Cloud Run Job performing hardened OOXML-to-PDF conversion (LibreOffice) and audio-to-FLAC preprocessing (`ffmpeg`) |
| [`apps/guest-admin/`](apps/guest-admin/README.md) | Local owner CLI that creates, lists and revokes time-limited guest invitations. It is not deployed. |

#### Shared packages (`packages/`)

| Path | Description |
| :-- | :-- |
| [`packages/contracts/`](packages/contracts/README.md) | Browser-safe Zod schemas and types for API envelopes and canonical contracts `C-01`..`C-03` (depends on `zod` only) |
| [`packages/db/`](packages/db/README.md) | PostgreSQL + `pgvector` persistence layer: SQL migrations, Kysely types, scoped `C-02` retrieval, atomic quotas, outbox jobs, and repositories (`./testing` for isolated test DBs) |
| [`packages/cloud/`](packages/cloud/README.md) | Google Cloud and enterprise Gemini adapters: GCS/local storage, embeddings, OCR, structured generation, Cloud SQL lifecycle, guest-gate metadata, and redacted failure logging |
| [`packages/studio/`](packages/studio/README.md) | Shared deterministic `C-03` Studio engine: plugin registry, lifecycle runner, bounded batching, and plugins for reports, mind maps, tables, flashcards, quizzes, learning overviews, slides, and infographics |
| [`packages/notes/`](packages/notes/README.md) | Domain library for note Markdown normalization, chunking, provenance reuse, and atomic note-to-source ingestion |
| [`packages/telemetry/`](packages/telemetry/README.md) | Vendor-neutral OpenTelemetry API, SDK bootstrap, `--import` preload hook, content-free export filter, structured logger, and Weaver-generated signal names |
| [`packages/evals/`](packages/evals/README.md) | Harness-only evaluation suite and CLI for deterministic PR gates (`NFR-EVAL-02`/`04`) and judged release runs (`NFR-EVAL-01`/`03`); includes the [Package 3.4 synthetic fixture ledger](packages/evals/fixtures/v3/README.md) |
| [`packages/testkit/`](packages/testkit/README.md) | Test-only synthetic PDF/OOXML/multimodal fixture builders, Google HTTP double, dev-environment guards, and OpenTelemetry capture harness |

#### Site, media, infrastructure and documentation

| Path | Description |
| :-- | :-- |
| [`site/`](site/README.md) | Isolated Astro static site for the GitHub Pages portfolio (`Product`, `Engineering`, `Journal`) |
| [`media/`](media/README.md) | Portfolio media production workspace: demo PDF generator, Playwright capture session, and export verification |
| [`media/hyperframes/`](media/hyperframes/README.md) | Standalone HyperFrames HTML-to-video project assembling the 105 s walkthrough and 18 s teaser |
| [`spec/`](spec/) | System requirements specification and [FR cards per release](spec/requirements/README.md) |
| [`specs/`](specs/) | Spec Kit feature packages with spec, plan and tasks |
| [`docs/`](docs/) | Design notes, gate evaluations, runbooks, [Architecture Decision Records](docs/adr/README.md), and the [CC-09 architecture guardrail rules catalog](docs/architecture-rules/README.md) |
| [`infra/`](infra/README.md) · [`telemetry/`](telemetry/) | OpenTofu infrastructure and the Weaver signal registry |
| [`business-intelligence/`](business-intelligence/README.md) | Reporting on cost, AI usage, service health and errors: data contract, BigQuery views and a local HTML report with an offline demo (`pnpm bi:report:demo`) |
| `.specify/extensions/` | Managed Spec Kit extensions for [Git branching workflows](.specify/extensions/git/README.md) and [GitHub issue conversion](.specify/extensions/github/README.md) |

### Run locally

You need Node.js 26, pnpm 12.0.0 and Docker for the PostgreSQL + pgvector test database.

```sh
pnpm install --frozen-lockfile
pnpm db:test:up
pnpm dev -- --offline
```

Then open `http://localhost:3000`. Offline mode uses a test embedder for ingestion and gives no model answers. For cloud-backed development, see the [dev runner](scripts/dev.mjs) and the [infrastructure guide](infra/README.md).

<details>
<summary><strong>Verification commands</strong></summary>

<br>

```sh
pnpm lint
pnpm check:kpi-sanity
pnpm test:unit
pnpm test:contract
pnpm type-proofs
```

With the local test database running, add `pnpm test:integration` and `pnpm eval:deterministic`. The Playwright, telemetry and release-evaluation jobs are in [CI](.github/workflows/ci.yml).

The portfolio preview runs separately: start `pnpm --dir site dev` and open the printed URL under `/everlast-lm/`. See [portfolio build and verification](docs/portfolio-site.md#change-verification-cc-09-d30).

</details>

### License and contributing

[Apache License 2.0](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

<sub>Everlast LM is an independent engineering project inspired by NotebookLM. It is not affiliated with or endorsed by Google.</sub>
