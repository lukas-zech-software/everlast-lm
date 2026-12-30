# Implementation Plan: Fair Guest Allowance

**Branch**: `027-fair-guest-allowance` | **Date**: 2026-12-30 | **Spec**: [spec.md](spec.md)
**Package Source**: `spec/requirements/v4.7/package_4_7_1_fair_guest_allowance.md`
**SRS IDs in Scope**: `FR-GA-05`, `FR-GA-07`; affected `FR-GA-06`, `FR-GC-01`, `FR-SI-01`, `NFR-SEC-02`, `C-03` | **Release Gate**: `Gate v4.7`
**Input**: Feature specification from `/specs/027-fair-guest-allowance/spec.md`

## Summary

Counting is split into two levels ([research](research.md)). An **attempt** holds one request and counts it only when a result is published (`FR-GA-07`). Every **AI call** reserves its largest possible token use directly before it is sent (`FR-GA-05`). The cloud adapters reserve and count the tokens, so no caller can forget it. Text recognition and transcription are off for guests. The interface shows what is left.

## Technical Context

**Language/Version**: TypeScript, strict, on Node.js 24 (`pnpm` workspaces)
**Primary Dependencies**: Existing only: Zod, NestJS, Next.js, Google ADK, `@google/genai`
**Storage**: PostgreSQL, one additive migration ([data model](data-model.md))
**Authentication & Residency**: Unchanged (`D3`, `D22`, `D23`)
**Testing**: Vitest unit, integration and browser component tests; Playwright for the workspace display
**Execution Model**: Deterministic pipelines and the existing chat agent; no new agent
**Performance Goals**: No new target. Two short database transactions per AI call, small against a model call of over one second (`D24`)
**Constraints**: Limits stay at 30 requests, 200,000 tokens and 2,048 output tokens per call
**Within-Release Prerequisites**: Package 4.5.8, `Gate v4.6`, and `v4.7` in the constitution before implementation

## Constitution Check (`CC-01`..`CC-09`)

| Gate ID | Principle | Pre-Research Status | Post-Design Status | Verification Evidence / Notes |
| :--- | :--- | :--- | :--- | :--- |
| `CC-01` | **I. Traceability** | PASS | PASS | Cards, SRS and `D36` updated with the decisions of 2026-12-30; the design refinements flow back below |
| `CC-02` | **II. Test-First** | PASS | PASS | Tasks start each story with failing tests. The baseline of 13 is recorded by the acceptance test before the change |
| `CC-03` | **III. Scope & Snapshot** | PASS | PASS | `C-02` reads and snapshot checks do not change |
| `CC-04` | **III. Citations & Leakage** | PASS | PASS | Citation checks and publication stay as they are; counting reads only their result |
| `CC-05` | **IV. Contracts & Pipelines** | PASS | PASS | The port and the session fields live in `packages/contracts`; `C-01..C-03` unchanged |
| `CC-06` | **V. Release & Package Order** | PASS for planning | PASS for planning | Implementation waits until the constitution contains `v4.7` |
| `CC-07` | **VI. Security, RBAC & Residency** | PASS | PASS | Limits are enforced on the server in one locked transaction; logs contain numbers and function names only |
| `CC-08` | **Platform & Cost** | PASS | PASS | No new service, dependency or fixed cost; lowers the possible cost per guest |
| `CC-09` | **IV. Architectural Boundaries & Evidence** | PASS | PASS (final diff) | Inventory below; results in [validation.md](validation.md) |

## Architecture Boundary Evidence (mandatory; CC-09)

The project owner owns every row.

| SRS / contract | Module path and owner | Responsibility | Public exports / ports | Allowed consumers / dependencies | Composition root | Regression evidence |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `FR-GA-05`, `FR-GA-07` | `packages/contracts/src/{guest,errors,studio}.ts` | Contract: port, session fields, error code | `GuestQuotaGate`, `GuestQuotaSummarySchema` | All packages and apps; depends on `zod` | — | `packages/contracts/test/guest.test.ts` |
| `FR-GA-05`, `FR-GA-07`, `D16` | `packages/db/migrations/0004_fair_guest_allowance.sql`, `packages/db/src/guest/{allowance,quota-gate}.ts`, `packages/db/src/guest/{quota,invitation,session}-repository.ts` | Adapter: all SQL and transactions of the allowance; the one implementation of the port | `createGuestQuotaGate` and functions exported from `@everlast-lm/db` | `apps/{api,worker,guest-admin}` | — | `packages/db/test/guest-allowance.integration.test.ts` |
| `FR-GA-05` | `packages/cloud/src/{ai-usage-context,structured-generation,embeddings,topic-emoji}.ts` | Adapter: reserve and count tokens around each AI call | `openGuestAttempt`, `runUncounted`, `isGuestLimit`, `meterGuestCall` | `apps/{api,worker}`, `packages/{studio,notes}`; depends on the port in contracts | — | `packages/cloud/test/guest-meter.test.ts` |
| `FR-GA-05`, `FR-GA-07`, `C-03` | `packages/studio/src/runner.ts` | Workflow: one attempt per item, counted after publication; no context cache for guests | Existing runner options | `apps/{api,worker}` | `apps/api/src/studio/studio-runtime.ts` | `packages/studio/test/runner-guest-quota.integration.test.ts` |
| `FR-GA-07`, `FR-GC-01` | `apps/api/src/chat/{chat.service,model}.ts`, `apps/api/src/chat/execution/compute-turn.ts`, `apps/api/src/notes/notes-assistant.service.ts`, `apps/api/src/studio/{grounded-turn,studio,learning,report-suggestions}.service.ts` | Workflow: attempt per question or note action; decides whether the result counts | None new | Port from contracts, helper from cloud | Existing Nest modules | `apps/api/test/guest/guest-allowance.integration.test.ts` |
| `FR-GA-07`, `FR-SI-02` | `apps/api/src/{chat-control,source-guides}/*.service.ts`, `apps/api/src/source-guides/guide-generator.ts`, `packages/notes/src/note-sources.ts`; SQL in `packages/db/src/guides/guide-repository.ts` | Workflow: the app's own calls, never counted; a refused guide stores nothing | `deletePendingSourceGuide` (`@everlast-lm/db`) | as above | Existing Nest modules | same test |
| `FR-GA-05` | `apps/api/src/guest/guest-quota.service.ts`, `apps/worker/src/guest-quota.ts` | Create the shared port implementation for each process | `GUEST_QUOTA_GATE` (API) | `@everlast-lm/{contracts,db}` | `apps/api/src/guest/guest.module.ts`, `apps/worker/src/server.ts` | both integration suites |
| `FR-GA-05`, `FR-SI-01` | `apps/worker/src/ingestion/{pipeline,media}.ts` (sync, Drive, Office and web imports pass through `normalizeSource`), `apps/api/src/sources/sources.service.ts` | Workflow: no text recognition or transcription for guests | None new | as today | `apps/worker/src/server.ts` | `apps/worker/test/guest-worker.integration.test.ts` |
| `FR-GA-07`, `FR-GA-06` | `apps/web/src/features/guest/*`, `apps/web/src/lib/auth/session.tsx`, `apps/web/src/features/{workspace,home,chat,studio,sources}/*` | Browser: display, refresh, warning, notice | None | `@everlast-lm/contracts` only | — | `apps/web/test/guest-allowance.test.tsx` |

- **Workflow ownership**: Services decide whether a result counts. `packages/db` owns the transactions. Cancellation, publication fencing and access checks stay where they are. `D16`: the API start ends only API attempts.
- **Simple CRUD rationale**: None.
- **Dependency review**: No new package edges. `packages/cloud` already depends on `packages/contracts`. Checked on the final diff: no `package.json` changed.
- **Legacy exceptions**: None.
- **Check availability**: `pnpm test:architecture`, `pnpm check:architecture` and `pnpm check:architecture-artifacts` are available. They ran on the final diff; results are in [validation.md](validation.md).

## Project Structure

### Documentation (this feature)

```text
specs/027-fair-guest-allowance/
├── spec.md, plan.md, research.md, data-model.md, quickstart.md, tasks.md
├── contracts/guest-allowance.md
└── checklists/requirements.md
```

### Source Code

The table above lists every path. No new workspace package.

**Structure & File Ownership Decision**: One session works on this package, one task after another. The port in `packages/contracts` and the migration come first, because everything else depends on them.

## Flow-Back (`CC-01`)

- `FR-GA-05` card: the threshold at which the token limit counts as reached (research R3).
- `D36`: two levels of counting, byte bound with exact count near the limit, restart rule, no context cache for guests.
- `FR-GA-05` card, SRS and spec: calls without a reported use count their output limit, rejected calls count nothing.

## Complexity Tracking

No violations.
