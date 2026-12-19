# Everlast LM

Everlast LM is a research notebook with source-scoped chat, passage-level citations, and Studio tools for mind maps, quizzes, and slide decks.

**Demo access.** The application is private. Document processing and model calls incur usage-based cloud costs.

[Watch the walkthrough](https://lukas-zech-software.github.io/everlast-lm/product/#walkthrough) · [Engineering](https://lukas-zech-software.github.io/everlast-lm/engineering/) · [Journal](https://lukas-zech-software.github.io/everlast-lm/journal/)

[**v4.5 release**](https://github.com/lukas-zech-software/everlast-lm/pull/239) · [Roadmap](https://github.com/users/lukas-zech-software/projects/2) · [Architecture decisions](docs/solution-architecture.md) · [Repository notes](LESSONS_LEARNED.md)

## Product and ownership

Lukas Zech set the product goals, made the architecture decisions, defined acceptance criteria and reviewed the evidence. Gemini drafted the initial requirements analysis. Coding agents wrote the application code and tests from the specifications. See the [functional requirements](spec/requirements/README.md) and [repository instructions](AGENTS.md) for how requirements were turned into reviewable work.

## Architecture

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

What happens when a source is deselected? The previous reply stays visible in the notebook, while the next turn excludes that source from both retrieval and eligible conversation history. The [browser regression](apps/web/test/e2e/chat.spec.ts) checks the selected IDs, the new response and the old reply. The [history tests](apps/api/test/chat-context-scope.test.ts) cover deselected and stale revisions.

1. **Capture the scope.** The API authorizes the notebook and pins the selected source IDs and revisions for the turn. Eligible conversation history is filtered against that scope. [C-02 contract](packages/contracts/src/scoped-context.ts) · [Chat service](apps/api/src/chat/chat.service.ts)
2. **Retrieve evidence.** PostgreSQL combines full-text and pgvector rankings using reciprocal rank fusion. Each normalized chunk retains a locator so the UI can return to the original passage. [Scoped retrieval](packages/db/src/scoped-context.ts) · [C-01 chunk contract](packages/contracts/src/document-chunk.ts)
3. **Verify before publishing.** Progress events stream over SSE. Factual text waits while the verifier checks citations against the retrieved chunks. The verifier withholds an invalid draft and returns a refusal. Buffering adds time before the first answer text. Whether a cited passage supports a claim is evaluated separately. [Draft verifier](apps/api/src/chat/verifier.ts) · [Evaluation harness](packages/evals/)

Studio jobs share the [C-03 plugin contract](packages/contracts/src/studio.ts) for lifecycle and publication. The API and worker export telemetry through OpenTelemetry Collector sidecars. The [Weaver registry](telemetry/registry/everlast.yaml) defines the signal contract, with redacted export by default and a [development-only content mode](docs/solution-architecture.md#d29--development-content-mode-for-telemetry-2026-12-15).

## Engineering evidence

| What was checked | Evidence |
| --- | --- |
| **A breaking API contract reaches the UI.** The v4.5 type proof renames the notebook response field `title` to `name` and expects a compiler diagnostic in the React notebook card. | [Proof mutation](scripts/type-proofs/P2-contract-field-rename.patch) · [Type proof runner](scripts/type-proofs.mjs) |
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
