# Package Contract: `@everlast-lm/studio` (Package 4.5.3)

**SRS IDs**: `C-03`, `FR-ST-10`, `FR-ST-11`, `D12`, `D13`, `D16`, `CC-09` | **Plan**: [../plan.md](../plan.md) | **Research**: R1, R2

## Location and boundaries

- Path: `packages/studio` (`@everlast-lm/studio`, private, type-stripped like other packages).
- Production dependencies: `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@google/genai`, `zod`.
- Dev dependencies: `@everlast-lm/testkit`, `vitest`, `typescript`.
- Consumers: `apps/api` (inline runner, report suggestions, Vertex/deterministic report models),
  `apps/worker` (durable outbox runner), harnesses (`packages/evals`, `scripts/serve-api.mjs`).
- Forbidden: any import of `apps/*` (`no-shared-to-app`), deep imports into `src/**` from consumers
  (`public-entrypoint`), wildcard exports (`wildcard-export`), new cycles (`package-cycle`).

## Public exports (explicit)

| Subpath | Exports | Consumers |
| :- | :- | :- |
| `.` | `createStudioPluginRegistry`, `StudioRegistryOptions`, `StudioJobRunner`, `InlineStudioDispatcher`, `createDurableStudioRunner`, `StudioDispatcher` (port), `ReportModelClient`, `ReportSuggestionModel`, `ReportSuggestionService`, `structuredSuggestionModel`, `createVertexReportModelFromEnv`, `VertexReportModel`, model client ports of the v3/v4 plugins (`MindmapModelClient`, `DataTableModelClient`, …) | `apps/api`, `apps/worker` |
| `./testing` | deterministic report model, deterministic suggestion model, fixture helpers | harnesses only (`packages/evals`, `scripts/serve-api.mjs`, package tests) |

The worker keeps `apps/worker/src/studio/handler.ts` (outbox `JobHandler` adapter over `createDurableStudioRunner`)
and drops its `./studio/*` package exports.

## Invariants carried unchanged (`C-03`)

- One registry; adding a plugin never modifies another (open-closed).
- Lifecycle `Queued → Running → Completed | Failed | Cancelled`; render stages are `Running` substates.
- Submission captures `(source_id, revision)`; the runner re-verifies access and the snapshot before reading
  (`C-02`) and before publishing; a changed snapshot fails the attempt (`SourceChanged`; revoked access `Unauthorized`).
- `D12`: all original scoped chunks are read in keyset pages; above model capacity, bounded map-reduce.
- `D13`: citations are validated against the captured scope before `Completed`; failure → `Failed` with a refusal
  explanation and no payload.
- Report attempts: `20 s` per-attempt transport deadline, at most two fast retries dispatched inside the original
  attempt window.
- `D16`: the API restart sweep marks `Queued`/`Running` reports `Failed` (`GenerationError`); placement unchanged
  (reports inline in the API process, durable outbox consumer in the worker).

## Verification

- Moved tests: `packages/studio/test/**` (former `apps/worker/test/studio-*.test.ts`, generator tests,
  `studio-fixtures.ts`) pass unchanged apart from import paths.
- `pnpm check:architecture`: `0` findings, `0` exceptions; `apps/api` and `apps/worker` manifests list
  `@everlast-lm/studio`, and neither lists the other in `dependencies`.
