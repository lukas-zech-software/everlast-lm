# Tasks: Fair Guest Allowance

**Input**: Design documents from `/specs/027-fair-guest-allowance/`
**Package Source**: `spec/requirements/v4.7/package_4_7_1_fair_guest_allowance.md` + `spec/requirements/README.md`
**SRS IDs in Scope**: `FR-GA-05`, `FR-GA-07`; affected `FR-GA-06`, `FR-GC-01`, `FR-SI-01`, `NFR-SEC-02`, `C-03`, `D16` | **Release Gate**: `Gate v4.7`

**Prerequisites**: All design documents, and `v4.7` in the constitution on `main` (T001).

**Tests**: Mandatory and first (`CC-02`). Each test must fail for the expected reason before the implementation starts.

## Phase 1: Setup

- [X] T001 Confirm that constitution 3.2.0 is on `main`, merge `main` into the branch, and check that `Gate v4.6` has recorded evidence (`Gate v4.7`, `CC-06`) in `.specify/memory/constitution.md`
- [X] T002 Write the acceptance test for one real upload with default limits, 3,900 and 1,300 tokens per answer, and record the baseline on the unchanged code (expected: 13 answers) (`FR-GA-07`, `Gate v4.7` #1) in `apps/api/test/guest/guest-allowance.acceptance.integration.test.ts` and `specs/027-fair-guest-allowance/validation.md`

---

## Phase 2: Foundation (blocks all stories)

- [X] T003 Write failing contract tests for the new session fields and the error code (`FR-GA-07`, `FR-GA-05`) in `packages/contracts/test/guest.test.ts`
- [X] T004 Write failing database tests: start, reserve, finish and end; the threshold of four times the output limit; the invariant with 20 simultaneous callers on two pools; a second end; API start next to a running worker attempt; owner accounts (`FR-GA-05`, `FR-GA-07`, `D16`, `Gate v4.7` #2) in `packages/db/test/guest-allowance.integration.test.ts`
- [X] T005 Write failing adapter tests: every text, structured, emoji and embedding call reserves before it is sent, including each retry; byte bound, exact count near the limit, failed count; missing usage; rejection survives a library error; nothing happens outside an attempt (`FR-GA-05`) in `packages/cloud/test/guest-meter.test.ts`
- [X] T006 Replace the port methods and extend the session schema and error codes (`FR-GA-05`, `FR-GA-07`) in `packages/contracts/src/guest.ts`, `packages/contracts/src/errors.ts` and `packages/contracts/src/studio.ts`
- [X] T007 Add the migration and regenerate the types (`FR-GA-05`, `FR-GA-07`) in `packages/db/migrations/0004_fair_guest_allowance.sql` and `packages/db/src/generated/db.ts`
- [X] T008 Implement the transactions of the data model (`FR-GA-05`, `FR-GA-07`, `D16`) in `packages/db/src/guest/quota-repository.ts`, `invitation-repository.ts` and `session-repository.ts`
- [X] T009 Implement `openGuestAttempt` and `meterGuestCall` and use them in the adapters (`FR-GA-05`) in `packages/cloud/src/ai-usage-context.ts`, `structured-generation.ts`, `embeddings.ts` and `topic-emoji.ts`
- [X] T010 Implement the port for both processes (`FR-GA-05`) in `apps/api/src/guest/guest-quota.service.ts` and `apps/worker/src/guest-quota.ts`

**Checkpoint**: T003 to T005 pass.

---

## Phase 3: User Story 1 - Requests are spent on results the guest asked for (Priority: P1)

**Goal**: Only published results use a request (`FR-GA-07`).

**Independent Test**: T002 gives 30 answers.

### Tests for User Story 1 (mandatory, first)

- [X] T011 [US1] Write failing API tests: answer counts one; refusal, error, cancellation and replay count none; a closed connection after publication counts one; guide, emoji, overview, report suggestions, follow-ups and quiz grading count none; tokens of all of them are counted, including the search embeddings of note actions and Studio questions (`FR-GA-07`, `FR-GA-05`, `FR-GC-01`) in `apps/api/test/guest/guest-allowance.integration.test.ts`
- [X] T012 [P] [US1] Write failing Studio tests: several calls count one; refused, failed citation check, cancelled and unpublished items count none (`FR-GA-07`, `C-03`) in `packages/studio/test/runner-guest-quota.integration.test.ts`
- [X] T013 [P] [US1] Write failing worker test: an import counts tokens and no request (`FR-GA-07`, `FR-SI-01`) in `apps/worker/test/guest-worker.integration.test.ts`

### Implementation for User Story 1

- [X] T014 [US1] Use one attempt per question and note action, load the search results inside it, and end it in `finally` (`FR-GA-07`, `FR-GC-01`) in `apps/api/src/chat/chat.service.ts`, `chat/model.ts`, `chat/execution/compute-turn.ts`, `notes/notes-assistant.service.ts` and `studio/grounded-turn.service.ts`
- [X] T015 [US1] Make the app's own calls uncounted attempts (`FR-GA-07`) in `apps/api/src/chat-control/{overview,follow-ups}.service.ts`, `apps/api/src/source-guides/{source-guides,topic-icon}.service.ts` and `apps/api/src/studio/{report-suggestions,learning}.service.ts`
- [X] T016 [US1] Count a Studio item after publication, and use no context cache for guests (research R8) (`FR-GA-07`, `C-03`) in `packages/studio/src/runner.ts` and `apps/api/src/studio/studio.service.ts`
- [X] T017 [US1] Make imports and note conversion uncounted attempts (`FR-GA-07`, `FR-SI-01`) in `apps/worker/src/ingestion/pipeline.ts` and `packages/notes/src/note-sources.ts`

**Checkpoint**: T002 gives 30 answers; T011 to T013 pass.

---

## Phase 4: User Story 2 - The cost limit always holds (Priority: P1)

**Goal**: No guest passes a limit, and no paid recognition starts (`FR-GA-05`).

**Independent Test**: Simultaneous questions, Studio items and imports of one guest stay within both limits.

### Tests for User Story 2 (mandatory, first)

- [X] T018 [US2] Write failing tests across API and worker: simultaneous attempts near both limits; a report with parallel calls; an allowance that runs out during an attempt; 0 calls and readable content when it is used up; unchanged owner accounts (`FR-GA-05`, `NFR-SEC-02`, `Gate v4.7` #2, #3) in `apps/api/test/guest/guest-allowance.integration.test.ts`
- [X] T019 [P] [US2] Write failing tests: a guest's scanned, mixed and text PDF, also inside Drive, Office and web imports; audio file; video with and without captions; sync; the same files for an owner (`FR-GA-05`, `FR-SI-01`, `Gate v4.7` #3) in `apps/worker/test/guest-worker.integration.test.ts`
- [X] T020 [US2] Write failing test: a recording is rejected before a source slot is reserved (`FR-GA-05`, `FR-SI-01`) in `apps/api/test/guest/guest-allowance.integration.test.ts`

### Implementation for User Story 2

- [X] T021 [US2] Turn text recognition and transcription off for guests on every import path, including sync (`FR-GA-05`) in `apps/worker/src/ingestion/{pipeline,media}.ts`
- [X] T022 [US2] Reject recordings for guests (`FR-GA-05`, `FR-SI-01`) in `apps/api/src/sources/sources.service.ts`
- [X] T023 [US2] Return which limit was reached and close the cases that T018 finds (`FR-GA-05`) in `apps/api/src/guest/guest-quota.service.ts`

**Checkpoint**: T018 to T020 pass.

---

## Phase 5: User Story 3 - The guest sees what is left (Priority: P2)

**Goal**: The number left is visible and current (`FR-GA-07`, `FR-GA-06`).

**Independent Test**: The number shown equals the server's number after each attempt.

### Tests for User Story 3 (mandatory, first)

- [X] T024 [P] [US3] Write failing component tests: welcome text, number, refresh after answer, note action, Studio item and rejection, warning below 20%, notice per limit, upload hint, nothing for owners (`FR-GA-07`, `FR-GA-06`) in `apps/web/test/guest-allowance.test.tsx`
- [X] T025 [P] [US3] Extend the browser test from the welcome screen to "29 of 30 requests left" (`FR-GA-07`) in `apps/web/test/e2e/guest-invitation.spec.ts`

### Implementation for User Story 3

- [X] T026 [US3] Refresh the allowance after each attempt without losing newer state (`FR-GA-07`) in `apps/web/src/lib/auth/session.tsx`, `apps/web/src/lib/api/client.ts` and the chat, notes and Studio hooks
- [X] T027 [US3] Show number, warning and notice (`FR-GA-07`, `FR-GA-06`) in `apps/web/src/features/guest/`, `workspace/workspace-header.tsx`, `home/home-page.tsx`, `chat/chat-panel.tsx`, `studio/studio-panel.tsx` and `sources/add-sources-dialog.tsx`

**Checkpoint**: T024 and T025 pass.

---

## Phase 6: Evidence and completion

- [X] T028 Run all checks of `quickstart.md` and record commands, numbers and missing checks (`Gate v4.7` #1 to #4) in `specs/027-fair-guest-allowance/validation.md`
- [X] T029 [P] Run the deterministic citation and leakage suites, because chat orchestration changed (`NFR-EVAL-02`, `NFR-EVAL-04`) in `packages/evals/`
- [X] T030 Check the boundary table against the final diff with `pnpm test:architecture`, `pnpm check:architecture` and `pnpm check:architecture-artifacts` (`C-03`, `FR-GA-05`, `CC-09`) in `specs/027-fair-guest-allowance/plan.md`
- [X] T031 Flow implementation findings back to the cards, the SRS and `D36`, and update the superseded text of `FR-020` to `FR-023` (`FR-GA-05`, `FR-GA-07`, `CC-01`) in `specs/022-guest-invitation-access/spec.md` and the listed documents
- [X] T032 Add the measured change and the closed gaps, and leave "Results with guests" empty (`FR-GA-07`) in `specs/022-guest-invitation-access/story/16-report.md` and `build.md`
- [X] T033 Ask the owner how the pull request is reviewed, then open it with the evidence (`Gate v4.7`) in `specs/027-fair-guest-allowance/validation.md`

## Dependencies & Execution Order

- T001 blocks everything. T002 runs before any change to the application, because it records the baseline.
- Phase 2 blocks the stories. Story 2 builds on story 1. Story 3 needs only the session fields from phase 2.
- Tasks marked `[P]` use different files. T011, T018 and T020 share one file and run one after another.

## Requirement coverage

| Requirement | Tests | Implementation |
| :--- | :--- | :--- |
| FR-001, FR-002, FR-003, FR-004 | T002, T011, T012, T013 | T014 to T017 |
| FR-005, FR-006, FR-007, FR-008, FR-009 | T004, T005, T011, T012, T018, T037 to T039 | T007 to T010, T014 to T017, T037 to T039 |
| FR-010 | T004, T018 | T008 |
| FR-011 | T018 | T008, T010, T023 |
| FR-012 | T019, T020 | T021, T022 |
| FR-013, FR-014 | T003, T024, T025 | T006, T026, T027 |
| FR-015, FR-016 | T002, T004, T018, T024 | T008, T010 |

## Architecture Task Coverage (mandatory; CC-09)

- T002, T004, T011 and T012 record today's behaviour or its replacement before callers change (`FR-GA-05`, `C-03`).
- T006 is the only change of a public port. All its consumers change in T009, T010 and T014 to T017.
- T030 checks dependency directions, exports and workflow ownership on the final diff. A missing check is reported as `UNAVAILABLE`.

## Phase 7: Convergence

- [X] T034 Load the allowance again after every call that uses it, also quiz explanations, mind map questions, overview, follow-ups and grading, in `apps/web/src/lib/auth/session.tsx` per `FR-GA-07`, FR-013, SC-005 (partial)
- [X] T035 Name the reached limit when the overview cannot be created in `apps/api/src/chat-control/overview.service.ts` per `FR-GA-07`, FR-014 (partial)
- [X] T036 Test a guest's Drive import and repeated import without text recognition in `apps/worker/test/guest-worker.integration.test.ts` per `FR-GA-05`, FR-012, T019 (partial)

## Phase 8: Review findings

An AI agent reviewed the pull request (owner's decision, T033). Tests come first (`CC-02`).

- [X] T037 Pass a refused call on unchanged instead of treating it as a rate limit of Google (`FR-GA-05`, FR-008) in `packages/cloud/src/structured-generation.ts`, test in `packages/cloud/test/guest-meter.test.ts`
- [X] T038 Store no failure for a Source Guide that did not fit, so that it can be created later (`FR-GA-05`, `FR-SI-02`, FR-008) in `apps/api/src/source-guides/{guide-generator,source-guides.service}.ts` and `packages/db/src/guides/guide-repository.ts`, tests in `apps/api/test/source-guides/guide-generator.test.ts`, `apps/api/test/guest/guest-allowance.integration.test.ts` and `packages/db/test/guide-repository.integration.test.ts`
- [X] T039 Report a call that is too large as such, and not as a reached limit (`FR-GA-07`, FR-008, FR-014) in `packages/cloud/src/ai-usage-context.ts`, `packages/contracts/src/guest.ts` and `apps/web/src/lib/auth/session.tsx`, tests in `packages/cloud/test/guest-meter.test.ts`, `packages/studio/test/runner-guest-quota.integration.test.ts` and `apps/web/test/guest-allowance.test.tsx`
