<h1 align="center"><a href="https://lukas-zech-software.github.io/everlast-lm/engineering/agentic-development/"><img src="docs/assets/readme-header.png" width="100%" alt="Lukas Zech · AI Engineering — Everlast LM. One engineer. A team of coding agents."></a></h1>

**How far could I take a software project without writing the code by hand?** I’m Lukas Zech. I turned an open brief to build a NotebookLM clone into a multi-release experiment in spec-driven development. I set the goals, designed the architecture, defined acceptance criteria and reviewed the results. Gemini drafted the initial requirements analysis. Coding agents wrote the application code and tests.

**One of my acceptance criteria was a build that had to fail.** When I directed the v4.5 rebuild, I chose to start with one working path from the browser to the database. Before extending that design, I wanted proof that a breaking change in the API would show up in the exact part of the interface that depended on it.

<p align="center">
  <strong><a href="https://lukas-zech-software.github.io/everlast-lm/engineering/agentic-development/">How I directed the coding agents</a></strong> &nbsp; · &nbsp;
  <a href="https://lukas-zech-software.github.io/everlast-lm/">Explore the portfolio</a> &nbsp; · &nbsp;
  <a href="https://lukas-zech-software.github.io/everlast-lm/product/#walkthrough">▶ See the result (1:45)</a>
</p>

<p align="center"><sub>The research notebook is private because processing documents and running models incur cloud costs. The walkthrough is public.</sub></p>

<p align="center">
  <a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/ci.yml/badge.svg"></a>
  <a href="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/spec-integrity.yml"><img alt="Spec and architecture integrity" src="https://github.com/lukas-zech-software/everlast-lm/actions/workflows/spec-integrity.yml/badge.svg"></a>
  <a href="https://github.com/lukas-zech-software/everlast-lm/pull/239"><img alt="Release v4.5" src="https://img.shields.io/badge/release-v4.5-2459a8"></a>
  <a href="LICENSE"><img alt="Apache 2.0 license" src="https://img.shields.io/badge/license-Apache_2.0-344663"></a>
</p>

## What I asked the agents to prove

A notebook has a title. Rename the field from `title` to `name` in the shared API contract and leave the React card untouched. **Would the compiler catch the mismatch before anyone opened the app?**

I chose to carry types from PostgreSQL through the API to React. To check that the pieces stayed connected, the [proof runner](scripts/type-proofs.mjs) applies a [one-line change](scripts/type-proofs/P2-contract-field-rename.patch) to a disposable copy. The original must compile. The changed copy must produce an error in the notebook card. An unrelated build failure doesn’t count.

[Read the rebuild design](docs/v4.5-platform-rebuild-design.md) · [Inspect the requirements](spec/requirements/README.md) · [Read the agent instructions](AGENTS.md)

[Engineering case studies](https://lukas-zech-software.github.io/everlast-lm/engineering/) · [Project journal](https://lukas-zech-software.github.io/everlast-lm/journal/) · [Roadmap](https://github.com/users/lukas-zech-software/projects/2)

## Architecture

**Next.js** · **NestJS** · **PostgreSQL + pgvector** · **Vertex AI** · **OpenTelemetry Weaver**

[Follow one answer](#follow-one-answer) · [Engineering evidence](#engineering-evidence) · [Run locally](#run-locally) · [Verify](#verify) · [Architecture decisions](docs/solution-architecture.md) · [Repository notes](LESSONS_LEARNED.md)

The [Next.js SPA](apps/web/src/features/) and [NestJS API](apps/api/src/) run as separate Cloud Run services. The browser resolves the API origin at runtime. NestJS owns notebook authorization and request coordination. A [Node.js worker](apps/worker/src/) handles durable jobs, and an [isolated render job](apps/render/src/) handles Office conversion and export. The compute services can scale to zero, with one Cloud SQL PostgreSQL instance as the baseline fixed cost. [v4.5 platform design](docs/v4.5-platform-rebuild-design.md)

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

### Follow one answer

**Can a source still influence an answer after you deselect it?** I wanted earlier replies to stay visible while keeping the deselected document out of the next answer. That requires filtering both the search results and the conversation history. The [browser regression](apps/web/test/e2e/chat.spec.ts) checks the selected IDs, the new response and the old reply. The [history tests](apps/api/test/chat-context-scope.test.ts) cover deselected and stale revisions.

1. **Capture the scope.** The API authorizes the notebook and pins the selected source IDs and revisions for the turn. Eligible conversation history is filtered against that scope. [C-02 contract](packages/contracts/src/scoped-context.ts) · [Chat service](apps/api/src/chat/chat.service.ts)
2. **Retrieve evidence.** PostgreSQL combines full-text and pgvector rankings using reciprocal rank fusion. Each normalized chunk retains a locator so the UI can return to the original passage. [Scoped retrieval](packages/db/src/scoped-context.ts) · [C-01 chunk contract](packages/contracts/src/document-chunk.ts)
3. **Verify before publishing.** Progress events stream over SSE. Factual text waits while the verifier checks citations against the retrieved chunks. The verifier withholds an invalid draft and returns a refusal. Buffering adds time before the first answer text. Whether a cited passage supports a claim is evaluated separately. [Draft verifier](apps/api/src/chat/verifier.ts) · [Evaluation harness](packages/evals/)

Studio jobs share the [C-03 plugin contract](packages/contracts/src/studio.ts) for lifecycle and publication. The API and worker export telemetry through OpenTelemetry Collector sidecars. The [Weaver registry](telemetry/registry/everlast.yaml) defines the signal contract, with redacted export by default and a [development-only content mode](docs/solution-architecture.md#d29--development-content-mode-for-telemetry-2026-12-15).

## Engineering evidence

| What was checked | Evidence |
| --- | --- |
| **Architecture rules catch violations that functional tests miss.** The original audit found 293 boundary violations. In v4.5, the migration exception inventory was empty and CI still enforced dependency boundaries. Workflow ownership also receives manual review. | [Audit](docs/architecture-refactoring-baseline.md) · [Exception inventory](scripts/architecture-policy.json) · [Checks and review procedure](docs/agent-architecture-guardrails.md) |
| **A valid citation can still fail to support a claim.** In the final v1.0 Vertex AI gate run on a fixed 50-case synthetic sample, the model judge found support for 20 of 20 cited passages. The same run answered 7 of 14 answerable synthesis questions completely. | [Run results](docs/gate-v1-live-evaluation.md#final-results-run-3) · [Limitations](docs/gate-v1-live-evaluation.md#what-the-results-do-not-show) |
| **A telemetry test can pass because a filter hides the fault.** Weaver now sees raw spans in the isolated negative check. A separate filtered copy lets the harness check what normal export would retain. | [Telemetry validation](specs/021-observability-telemetry/validation.md) · [Project notes](LESSONS_LEARNED.md#a-privacy-filter-hid-the-signal-that-weaver-needed) |

## Run locally

Use Node.js 26, pnpm 12.0.0 and Docker for the PostgreSQL + pgvector test database.

```sh
pnpm install --frozen-lockfile
pnpm db:test:up
pnpm dev -- --offline
```

Open `http://localhost:3000`. Offline mode uses a test embedder for ingestion and has no model answers. See the [dev runner](scripts/dev.mjs) and [infrastructure guide](infra/README.md) for cloud-backed development.

## Verify

```sh
pnpm lint
pnpm check:kpi-sanity
pnpm test:unit
pnpm test:contract
pnpm type-proofs
```

With the local test database running, use `pnpm test:integration` and `pnpm eval:deterministic`. See [CI](.github/workflows/ci.yml) for the Playwright, telemetry and release-evaluation jobs.

The local portfolio preview runs separately. Use `pnpm --dir site dev` and open the printed URL under `/everlast-lm/`. [Portfolio build and verification](docs/portfolio-site.md#change-verification-cc-09-d30)

## License and contributing

[Apache License 2.0](LICENSE) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Code of Conduct](CODE_OF_CONDUCT.md)

Everlast LM is an independent engineering project inspired by NotebookLM.
