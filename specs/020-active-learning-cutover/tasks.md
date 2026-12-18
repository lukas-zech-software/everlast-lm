# Tasks: Active Learning, Visuals & Cut-over (4.5.5)

**Input**: `specs/020-active-learning-cutover/` (spec, plan, research, data-model, contracts)
**Package Source**: `spec/requirements/v4.5/package_4_5_5_active_learning_cutover.md` + `spec/requirements/README.md`
**SRS IDs in Scope**: `FR-ST-12..17`, `FR-PL-01..03`, `NFR-SEC-01/02`, `NFR-EVAL-01..04`, `C-01..C-03` | **Release Gate**: `Gate v4.5`
**Architecture**: `CC-09` boundaries follow the plan's evidence table (controllers transport only, services own workflows, `@everlast-lm/db` owns SQL, ports wired in composition roots).
**Tests**: mandatory and first (`CC-02`); "port" means copy from `v4.0-legacy` and adapt only paths, fields, status and error codes (`DEV-08`).

## Phase 1: Setup

- [X] T001 Verify the baseline of `release/v4.5` (install, typecheck, build) before changes (`Gate v4.5`) in `package.json`

## Phase 2: Foundational

- [X] T002 Write failing contract tests for the five create variants and six new endpoints (`C-03`, `FR-PL-03`) in `packages/contracts/test/package-v4-5-5.test.ts`
- [X] T003 Extend the create union and endpoint registry (`C-03`, `FR-ST-12..17`) in `packages/contracts/src/studio.ts` and `packages/contracts/src/endpoints.ts`
- [X] T004 Add `LEARNING_STUDIO_MODELS` and `QUIZ_GRADER` ports with Vertex defaults and overrides, pass them to the registry, accept the five kinds (`NFR-SEC-01`, `C-03`) in `apps/api/src/cloud/`, `apps/api/src/studio/studio-runtime.ts`, `studio.service.ts`, `artifact-availability.ts`

## Phase 3: US1 Flashcards with Explain (P1)

- [X] T005 [US1] Port failing API tests for flashcard jobs, scope, limits, cancel, retry and Explain (`FR-ST-13`) in `apps/api/test/studio-active-learning.test.ts`
- [X] T006 [US1] Implement Explain workflow and route through the chat service (`FR-ST-13`, `FR-GC-01`) in `apps/api/src/studio/explain.ts`, `learning.service.ts`, `learning.controller.ts`
- [X] T007 [P] [US1] Port failing viewer tests (`FR-ST-13`) in `apps/web/test/studio-flashcards.test.tsx`
- [X] T008 [US1] Implement tile, setup dialog and flashcard viewer (`FR-ST-13`) in `apps/web/src/features/studio/`

## Phase 4: US2 Quizzes (P1)

- [X] T009 [P] [US2] Port failing grader tests including unit equivalence and injection (`FR-ST-14`) in `apps/api/test/studio-quiz-grader.test.ts`
- [X] T010 [US2] Implement grader and grade route (`FR-ST-14`) in `apps/api/src/studio/quiz-grader.ts`, `learning.service.ts`
- [X] T011 [P] [US2] Port failing viewer tests (`FR-ST-14`) in `apps/web/test/studio-quiz.test.tsx`
- [X] T012 [US2] Implement quiz viewer (`FR-ST-14`) in `apps/web/src/features/studio/quiz-viewer.tsx`

## Phase 5: US3 Progress and review (P1)

- [X] T013 [US3] Port failing progress API tests: persistence, ownership, reset confirmation, foreign item (`FR-ST-15`) in `apps/api/test/studio-active-learning.test.ts`
- [X] T014 [US3] Implement progress read, record and reset routes (`FR-ST-15`) in `apps/api/src/studio/learning.service.ts`
- [X] T015 [US3] Wire "Review missed", "Practice all again" and reset in both viewers (`FR-ST-15`) in `apps/web/src/features/studio/use-learning-progress.ts`

## Phase 6: US4 Slide decks (P1)

- [X] T016 [P] [US4] Port failing job and export tests (`FR-ST-16`) in `apps/api/test/studio-visuals.test.ts`, `studio-slide-export.test.ts`
- [X] T017 [US4] Implement PPTX/PDF export and route (`FR-ST-16`, `D8`) in `apps/api/src/studio/slide-export.ts`, `ooxml-zip.ts`, `visual-export.service.ts`, `visual-export.controller.ts`
- [X] T018 [P] [US4] Port failing viewer tests (`FR-ST-16`) in `apps/web/test/studio-slide-deck.test.tsx`
- [X] T019 [US4] Implement slide deck viewer and downloads (`FR-ST-16`) in `apps/web/src/features/studio/slide-deck-viewer.tsx`

## Phase 7: US5 Infographics (P2)

- [X] T020 [P] [US5] Port failing export tests (`FR-ST-17`) in `apps/api/test/studio-infographic-export.test.ts`
- [X] T021 [US5] Implement export scene and route (`FR-ST-17`) in `apps/api/src/studio/infographic-export.ts`, `visual-export.service.ts`
- [X] T022 [P] [US5] Port failing viewer tests (`FR-ST-17`) in `apps/web/test/studio-infographic.test.tsx`
- [X] T023 [US5] Implement infographic viewer with zoom, SVG and 2x PNG download (`FR-ST-17`, `D9`) in `apps/web/src/features/studio/infographic-viewer.tsx`

## Phase 8: US6 Learning overview (P2)

- [X] T024 [P] [US6] Port failing viewer tests (`FR-ST-12`) in `apps/web/test/studio-learning-overview.test.tsx`
- [X] T025 [US6] Implement overview viewer reusing card and quiz items (`FR-ST-12`, `FR-ST-15`) in `apps/web/src/features/studio/learning-overview-viewer.tsx`
- [X] T026 [US6] Port the browser journeys for all five kinds (`Gate v4.0` #1-#3) in `apps/web/test/e2e/studio-active-learning.spec.ts`, `studio-visuals.spec.ts`
- [X] T027 [US6] Keep the deterministic evals green on the new stack (`NFR-EVAL-02/04`) in `packages/evals/test/studio-active-learning.eval.test.ts`, `studio-v4.eval.test.ts`
- [X] T028 [US6] Extend the type-propagation proofs with one type of this slice (`FR-PL-03`) in `scripts/type-proofs/`

## Phase 9: US7 Baseline migration (P1)

- [X] T029 [US7] Write failing baseline tests and re-point file-order assertions (`DEV-08`, research R8) in `packages/db/test/`
- [X] T030 [US7] Replace the 17 migrations by `0001_baseline.sql` and verify schema equivalence (`DEV-08`, `FR-PL-03`) in `packages/db/migrations/`

## Phase 10: US8 Split `dev` deployment (P1)

- [X] T031a [US8] Port the v4.0 worker wake-up with failing tests first (`FR-020`, `FR-SI-01`, `DEV-08`) in `apps/api/src/cloud/job-notifier.ts`, `apps/api/test/job-notifier.test.ts`
- [X] T031 [US8] Write failing infrastructure tests: api image, web service, Drive secret and IAM, no benchmark variables (`FR-PL-01/02`, `D27`) in `infra/modules/*/tests/`
- [X] T032 [US8] Implement the api image and web service with deterministic URLs, CORS and authorised domains, and check both images build and start locally (`FR-PL-01/02`) in `infra/modules/compute/`, `infra/stacks/v1_foundation/`, `infra/environments/*/`
- [X] T033 [US8] Implement delegated Drive secret, environment and IAM (`FR-SI-01`, `NFR-SEC-01`) in `infra/modules/storage_secrets/`, `iam_identity/`
- [X] T034 [US8] Remove the private-benchmark variables (`D27`) from `infra/`
- [X] T035 [US8] Write the deploy runbook with order, manual steps and rollback (`Gate v4.5`) in `docs/deploy-v4.5-cutover.md`

## Phase 11: US9 Judged evals and live runner (P2)

- [X] T036 [US9] Write failing tests for the runner stages and the CI job (`Gate v4.5`, `NFR-EVAL-01/03`) in `scripts/test/cloud-dev.test.mjs`
- [X] T037 [US9] Port the live evaluation runner with judged, latency and smoke checks (`NFR-PERF-01`, `D24`, `D27`) in `scripts/test-cloud-dev.mjs`
- [X] T038 [US9] Restore the judged eval job (`NFR-EVAL-01/03`) in `.github/workflows/ci.yml`

## Phase 12: Polish

- [X] T039 Update README, architecture notes and the package card with what shipped (`CC-01`) in `README.md`, `spec/requirements/v4.5/`
- [X] T040 Run the full quickstart and record results (`Gate v4.5`) in `specs/020-active-learning-cutover/validation.md`

## Dependencies & Parallelism

- T002-T004 block US1-US6. US3 needs US1/US2 routes; US6 needs US1-US3 and US5. US7, US8, US9 are independent of US1-US6.
- Parallel: tasks marked [P] (tests in different files); phases 9, 10 and 11 among each other.
- MVP: Phases 2-3 (flashcards with Explain).

## Phase 13: Convergence

- [X] T041 Report `UNAVAILABLE`, never `FAIL`, when the runner lacks `GATE_PASSWORD` or the deployment needs a browser sign-in (failing test first) in `scripts/test-cloud-dev.mjs`, `scripts/cloud-dev/api.mjs` per US9/AC3, FR-018 (partial)
- [X] T042 Test that grading, explaining and recording progress are refused after a captured source is deleted (`NFR-SEC-02`, `CC-02`) in `apps/api/test/studio-active-learning.test.ts` per Edge Cases "Source deleted" and FR-011 (partial)
- [X] T043 Correct the "Source deleted" edge case: reading and resetting a user's own item states stays allowed, as in v4.0 (`DEV-08`), in `specs/020-active-learning-cutover/spec.md` per Edge Cases (contradicts)
