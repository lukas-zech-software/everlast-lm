> [!NOTE]
> **From business goal to shipped feature — one owner, zero handoffs.**
>
> Most engineering projects lose momentum in the gap between business goals and technical execution. I bridge that gap with over 16 years of full-stack engineering and agentic AI development — understanding requirements, writing the specs, and shipping production systems and reporting the KPIs in a single holistic development process. That describes the process, not the team: sharing knowledge and working closely with other disciplines are part of it.
>
> [![Explore the Proof-of-Craft Portfolio](https://img.shields.io/badge/Explore_the_Proof--of--Craft_Portfolio-1d4ed8?style=for-the-badge)](https://lukas-zech-software.github.io/everlast-lm/)

<img src="docs/assets/readme-header.png" width="100%" alt="everlast-lm — Agentic Software Engineering Showcase. Lukas Zech, AI Product Engineer.">

**Everlast LM** is a portfolio project inspired by NotebookLM. It answers questions and creates study materials from sources you select.
Starting from requirements drafted with Gemini, I defined the product goals, architecture and acceptance criteria.
I built the application with agentic development: the workflow I engineered runs implementation and testing almost automatically and stops when it needs my decision. I reviewed the changes and verified the results. The app is **private and invitation-only** because document processing and model calls incur costs.
The [public portfolio](https://lukas-zech-software.github.io/everlast-lm/) includes a [product walkthrough](https://lukas-zech-software.github.io/everlast-lm/product/).

## Engineering highlights

- **Spec-driven development with coding agents.** [Feature packages](specs/) trace requirements from acceptance scenarios through implementation plans, tests and verification results.
- **Source isolation.** [Retrieval](packages/db/src/scoped-context.ts) and [chat history](apps/api/test/chat-context-scope.test.ts) exclude deselected sources and stale revisions.
- **Answer evaluation.** The [evaluation suite](packages/evals/) checks whether a citation points to a real passage and whether that passage supports the claim. The [v1 report](docs/gate-v1-live-evaluation.md#summary) also measures refusals.
- **End-to-end type safety.** [Type proofs](scripts/type-proofs.md) use the TypeScript compiler to trace fields from generated database types and shared contracts to their consumers, including React components.
- **Job recovery.** The [worker](apps/worker/src/jobs.ts) can reclaim interrupted jobs. The [Studio runner](packages/studio/src/durable-runner.ts) rechecks source revisions before publishing results.
- **Telemetry validation.** [Weaver tests](specs/021-observability-telemetry/validation.md) check raw OpenTelemetry spans against the [registry](telemetry/registry/everlast.yaml) so privacy filters cannot hide unexpected attributes.

[Repository map](#repository-map) · [Subfolder READMEs](#subfolder-readmes) · [Architecture](#architecture) · [Agent workflow](#agent-workflow) · [Local commands](#local-commands)

## Repository map

This TypeScript monorepo uses [pnpm workspaces](pnpm-workspace.yaml). Read [AGENTS.md](AGENTS.md) before making changes.

| Path | What to look for |
| --- | --- |
| [`spec/`](spec/) | The [system requirements specification (SRS)](spec/System_Requirements_Specification_Gemeni_Notebook.md), release gates and functional requirement (FR) cards. |
| [`specs/`](specs/) | One numbered directory per feature package. Read `spec.md` for behaviour, `plan.md` for design and `tasks.md` for implementation order. |
| [`docs/`](docs/) | [Architecture decisions](docs/solution-architecture.md), [code conventions](docs/code-conventions.md), evaluation reports and operational runbooks. |
| [`apps/`](apps/) | Deployable services and the local guest CLI. See the [application guides](#applications). |
| [`packages/`](packages/) | Libraries shared across services and test harnesses. See the [package guides](#shared-packages). |
| [`.specify/`](.specify/) | Project [constitution](.specify/memory/constitution.md), [template overrides](.specify/templates/overrides/) and [Spec Kit workflows](.specify/workflows/). |
| [`scripts/`](scripts/) · [`.github/workflows/`](.github/workflows/) | Local runners, validation scripts and [release orchestration](scripts/release-orchestrator/). Check [CI](.github/workflows/ci.yml) for job prerequisites and ordering. |
| [`telemetry/`](telemetry/) · [`infra/`](infra/) | Signal definitions and OpenTofu configuration for Google Cloud. See the [telemetry catalogue](docs/TELEMETRY_CATALOG.md) for emitted signals. |
| [`site/`](site/) · [`media/`](media/) | The public Astro site and its capture workspace. See the [Pages guide](docs/portfolio-site.md) for the separate build and verification steps. |

## Subfolder READMEs

### Applications

| Guide | Use it to |
| --- | --- |
| [`apps/web`](apps/web/README.md) | Find the Next.js workspace, source selection, citation viewer and Studio UI. |
| [`apps/api`](apps/api/README.md) | Trace a NestJS request through authentication, notebook permissions, quotas and service orchestration. |
| [`apps/worker`](apps/worker/README.md) | Follow background jobs for ingestion, source sync, notebook cleanup and Studio generation. |
| [`apps/render`](apps/render/README.md) | Inspect isolated Office-to-PDF and audio-to-FLAC conversion. |
| [`apps/guest-admin`](apps/guest-admin/README.md) | Create, inspect or revoke time-limited invitations with the local owner CLI. |

### Shared packages

| Guide | Use it to |
| --- | --- |
| [`packages/contracts`](packages/contracts/README.md) | Find browser-safe Zod schemas, API types and the three core contracts. |
| [`packages/db`](packages/db/README.md) | Locate migrations, Kysely types, transactions, quota reservations, job storage and scoped retrieval. |
| [`packages/cloud`](packages/cloud/README.md) | Trace storage, OCR, embeddings and Gemini calls to their Google Cloud adapters. |
| [`packages/studio`](packages/studio/README.md) | Find the plugin registry, job lifecycle, batching and individual generators. |
| [`packages/notes`](packages/notes/README.md) | Follow a note through Markdown normalization, chunking and conversion into a citable source. |
| [`packages/telemetry`](packages/telemetry/README.md) | Inspect OpenTelemetry startup, generated signal names and export filters. |
| [`packages/evals`](packages/evals/README.md) | Choose between deterministic checks and model-judged release evaluations. |
| [`packages/testkit`](packages/testkit/README.md) | Reuse synthetic document builders, Google service doubles and telemetry capture in tests. |

### Requirements, tooling and operations

| Guide | Use it to |
| --- | --- |
| [Requirements](spec/requirements/README.md) | Check package prerequisites, shared rules and how to write an FR card. |
| [Architecture decision records](docs/adr/README.md) | Find the alternatives behind a decision. The corresponding `Dn` entry in the solution architecture is binding. |
| [Architecture rules](docs/architecture-rules/README.md) | Look up a failing rule by ID and find its checker implementation. |
| [Infrastructure](infra/README.md) | Configure environments, review OpenTofu plans and trace [alert escalation](infra/README.md#8-error-alerting-notification-channels--incident-escalation). |
| [Business intelligence](business-intelligence/README.md) | Inspect BigQuery views for cost, usage and service health or run the offline report with `pnpm bi:report:demo`. |
| [Long-context fixtures](packages/evals/fixtures/v3/README.md) | Recreate the synthetic v3 corpus and identify the evidence needed for a measured run. |
| [Spec Kit Git extension](.specify/extensions/git/README.md) | Inspect branch numbering, validation and commit automation. |
| [Spec Kit GitHub extension](.specify/extensions/github/README.md) | Review how tasks become dependency-ordered GitHub issues. |

### Portfolio and media

| Guide | Use it to |
| --- | --- |
| [`site`](site/README.md) | Preview the Astro portfolio and verify its static output under `/everlast-lm/`. |
| [`media`](media/README.md) | Rebuild the fictional notebook, record the walkthrough and verify the exported assets. |
| [`media/hyperframes`](media/hyperframes/README.md) | Assemble the walkthrough and teaser from approved recordings and stills. |

## Architecture

The [v4.5 platform](docs/v4.5-platform-rebuild-design.md) runs the Next.js frontend, NestJS API and Node.js worker as separate Cloud Run services. The browser resolves the [API address](apps/web/src/lib/config/runtime-config.ts) at runtime.

```mermaid
flowchart LR
    UI["Next.js UI"] -->|HTTP + SSE| API["NestJS API"]
    API -->|Cloud Tasks| Worker["Node.js worker"]
    Worker --> Render["Cloud Run render job"]
    API --> DB[("Cloud SQL · PostgreSQL + pgvector")]
    Worker --> DB
    API --> AI["Gemini on Vertex AI"]
    Worker --> AI
```

The API authorizes requests and records background jobs in PostgreSQL. [Cloud Tasks wakes the worker](apps/api/src/cloud/job-notifier.ts),
which [claims pending jobs](apps/worker/src/jobs.ts) from the database. The isolated [render job](apps/render/src/main.ts)
uses LibreOffice and FFmpeg to convert Office documents and audio files stored in Cloud Storage.

### From source to answer

The API and worker share [TypeScript interfaces and Zod schemas](packages/contracts/src/) for three core contracts.

1. **Ingest.** [Ingestion adapters](apps/worker/src/ingestion/) produce [`C-01` document chunks](packages/contracts/src/document-chunk.ts). Each carries a locator back to its source.
2. **Retrieve.** The [chat service](apps/api/src/chat/chat.service.ts) captures the selected source IDs and revisions for each turn. [`C-02` scoped context](packages/contracts/src/scoped-context.ts) restricts reads to that snapshot. PostgreSQL combines full-text and pgvector rankings using reciprocal rank fusion.
3. **Verify.** The [Google ADK chat agent](apps/api/src/chat/model.ts) drafts an answer. The API streams progress over server-sent events (SSE) and buffers the text while the [verifier](apps/api/src/chat/verifier.ts) checks citations against the retrieved chunks. This delays the first visible text so the API can withhold an invalid draft.

[Studio plugins](packages/studio/src/registry.ts) also read through `C-02`. The [`C-03` plugin contract](packages/contracts/src/studio.ts)
defines the interface and job states shared by reports, quizzes, slides and other generators.

## Agent workflow

1. **Set up the worktree.** Create a dedicated worktree and branch first. See [AGENTS.md](AGENTS.md) for directory exceptions and branch rules. Work on one FR package per feature branch. Pin its `specs/<number>-<name>/` directory in `.specify/feature.json`.
2. **Check the requirements.** Resolve conflicts in descending order of authority — [constitution](.specify/memory/constitution.md), [SRS](spec/System_Requirements_Specification_Gemeni_Notebook.md), [FR cards and shared rules](spec/requirements/README.md), [architecture decisions](docs/solution-architecture.md).
3. **Identify the owning module.** Review the [architecture guardrails](docs/agent-architecture-guardrails.md). Routes handle transport, services coordinate workflows and [`packages/db`](packages/db/) owns production SQL and transactions. Use public package exports and keep deployment apps independent.
4. **Implement and verify.** Follow the [Spec Kit pipeline](.specify/workflows/pipeline/workflow.yml) and [verification overlay](docs/spec-kit-workflow-overlays.md). Carry requirement IDs through plans, tasks and tests. Write a failing test first, update the governing documents when behaviour changes and recheck boundaries on the final diff.

### Trace a change to source selection

After a user deselects a source, earlier replies stay visible. The next prompt must exclude evidence from that source, even if it appeared in a previous reply.
Follow [FR-SI-03](spec/requirements/v1/package_1_2_text_pdf_ingestion_inspector.md#fr-si-03--granular-source-selection--scoping) through
[feature 017](specs/017-core-grounded-workspace/spec.md), the [history filter](apps/api/src/chat/chat.service.ts) and
[Playwright case GC-E07](apps/web/test/e2e/chat.spec.ts). Run the focused unit tests with `pnpm test:unit apps/api/test/chat-context-scope.test.ts`.

## Local commands

Run from the worktree root with Node.js 26 and pnpm 12.31.0. Docker runs PostgreSQL 16 with pgvector.
For offline use, leave `VERTEX_PROJECT`, `GCP_PROJECT_ID` and `GOOGLE_CLOUD_PROJECT` unset.

```sh
pnpm install --frozen-lockfile
pnpm dev -- --offline
```

The [dev runner](scripts/dev.mjs) starts the database, applies migrations and launches the web app at `http://localhost:3000`,
the API on port 8080 and the worker on port 8081. Offline mode uses a test embedder for ingestion and returns no model answers.

### Verification

The [root manifest](package.json) lists all scripts. In a fresh worktree, run `pnpm --filter @everlast-lm/api build`
before application tests, as in [CI](.github/workflows/ci.yml).

| Change | Commands |
| --- | --- |
| Markdown links, anchors and requirement coverage | `pnpm check:specs` |
| Requirements and performance targets | `pnpm check:kpi-sanity` |
| Formatting, ESLint, TypeScript and architecture | `pnpm lint` |
| Boundary rules and feature evidence | `pnpm test:architecture`, `pnpm check:architecture`, `pnpm check:architecture-artifacts` |
| Application logic and UI components (Vitest) | `pnpm test:unit`, `pnpm test:unit-full`, `pnpm test:web` |
| Shared contracts | `pnpm test:contract`, `pnpm typecheck`, `pnpm type-proofs` (checks the current workspace) |
| Database workflows and deterministic evaluations | Run `pnpm db:test:up`, execute the printed `export TEST_DATABASE_URL=…`, then run `pnpm test:integration` and `pnpm eval:deterministic`. |
| Browser journeys | Follow the [CI setup](.github/workflows/ci.yml) for PostgreSQL, Chromium and both app builds, then run `pnpm test:e2e`. |

Before pushing, verify the [secret-scanning hook](docs/secret-scanning.md). Record unavailable checks as `UNAVAILABLE`.

[Roadmap](https://github.com/users/lukas-zech-software/projects/2) · [Lessons learned](LESSONS_LEARNED.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Apache 2.0](LICENSE)
