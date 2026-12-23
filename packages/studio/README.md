# Studio (`@everlast-lm/studio`)

The shared, deterministic Studio artifact engine implementing contract `C-03` (`FR-ST-08..18`, `D12`). Both [`apps/api`](../../apps/api/README.md) (inline report runs, suggestions) and [`apps/worker`](../../apps/worker/README.md) (durable outbox jobs such as mind maps and data tables) consume this package so lifecycle, scope checks, batching, and validation exist once.

## Purpose and responsibilities

- **Unified plugin registry and runner (`C-03`):** `createStudioPluginRegistry()` and `StudioJobRunner` execute every Studio generator through the single state machine (`Queued → Running → Completed | Failed | Cancelled`), enforcing access re-verification, explicit `(source_id, revision)` scope, and lease-fenced publication.
- **Lossless bounded batching (`D12`):** `processAllOriginalEvidenceBatches()`, `planStudioContext()`, and `context-cache.ts` ensure large-context jobs process all original scoped chunks in bounded batches rather than treating summaries as lossless evidence.
- **Artifact plugins:** Each Studio artifact lives in its own isolated feature directory implementing the `C-03` plugin contract (open-closed principle — adding a plugin does not modify existing plugins):
  - `reports/` — briefing/study/custom reports, templates, batching, suggestions and rendering
  - `mindmaps/` — hierarchical mind map trees and validation
  - `tables/` — structured data tables and validation
  - `flashcards/` — cited flashcard decks
  - `quizzes/` — multiple-choice quizzes with grounded rationales
  - `learning-overview/` — composite learning overview over source evidence
  - `slides/` — slide deck outlines/content (`.pptx`/`.pdf` export lives in `apps/api`)
  - `infographics/` — deterministic SVG infographic specs (`D9`)
- **Dispatch and durable recovery:** `InlineStudioDispatcher` supports inline execution in the API; `createDurableStudioRunner()` runs persisted outbox jobs inside the worker.
- **Deterministic test doubles (`./testing`):** Exports deterministic model clients for every Studio plugin so unit, contract, and eval suites run without live Vertex AI calls.

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | `.` (`src/index.ts`) for production runners, registry, evidence helpers and Vertex model clients; `./testing` (`src/testing.ts`) strictly for tests, evals and dev harnesses (`no-production-harness-import`). |
| Allowed dependencies | `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@everlast-lm/telemetry`, `@google/genai`, `zod`. |
| Forbidden dependencies | Never imports `apps/*` (`no-shared-to-app`) or `@everlast-lm/testkit` in production. No HTTP/transport or Express/NestJS code. |
| Determinism | Studio pipelines are deterministic structured-output workflows (Constitution IV), not open-ended ADK tool loops. |

## Structure

| Path | Responsibility |
| :--- | :--- |
| [`src/index.ts`](src/index.ts) | Public production entrypoint |
| [`src/testing.ts`](src/testing.ts) | Deterministic model doubles for tests/evals (`./testing`) |
| [`src/registry.ts`](src/registry.ts), [`src/runner.ts`](src/runner.ts), [`src/dispatcher.ts`](src/dispatcher.ts), [`src/durable-runner.ts`](src/durable-runner.ts) | Plugin registry, job lifecycle runner, inline dispatcher and durable worker runner |
| [`src/evidence.ts`](src/evidence.ts), [`src/reduce.ts`](src/reduce.ts), [`src/context-plan.ts`](src/context-plan.ts), [`src/context-cache.ts`](src/context-cache.ts) | Bounded batch processing, reduction, coverage checks, context planning and Vertex context caching |
| [`src/reports/`](src/reports/), [`src/mindmaps/`](src/mindmaps/), [`src/tables/`](src/tables/), [`src/flashcards/`](src/flashcards/), [`src/quizzes/`](src/quizzes/), [`src/learning-overview/`](src/learning-overview/), [`src/slides/`](src/slides/), [`src/infographics/`](src/infographics/) | Self-contained `C-03` generator plugins (model, pipeline, plugin, validation) |

## Build and test

From the repository root:

```sh
pnpm --filter @everlast-lm/studio typecheck
pnpm --filter @everlast-lm/studio test
```

## Related documents

- [Constitution IV — `C-03 StudioGeneratorPlugin`](../../.specify/memory/constitution.md#iv-architectural-contracts)
- [Worker service](../../apps/worker/README.md)
- [API service](../../apps/api/README.md)
