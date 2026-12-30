# Tasks: eslint-plugin-unicorn 81.0.2 default-parameter conformance

**Input**: [spec.md](spec.md), [plan.md](plan.md) (`CC-01`..`CC-09`)
**SRS IDs in Scope**: `C-01`, `C-02`, `C-03`

## Phase 1: User Story 1 - Preserve runtime behavior while satisfying unicorn 81.0.2 (Priority: P1)

### Tests for User Story 1

- [x] T001 [US1] Verify existing regression suites cover the six touched helpers (`C-01`, `C-02`, `C-03`): `scripts/test/bi-report.test.mjs`, `packages/cloud/test/ocr.test.ts`, `packages/telemetry/test/filter.test.ts`, `packages/telemetry/test/usage.test.ts`

### Implementation for User Story 1

- [x] T002 [US1] Bump `eslint-plugin-unicorn` to `^81.0.2` and refresh `pnpm-lock.yaml` merged cleanly with `origin/main` (`CC-09`)
- [x] T003 [US1] Update six `??` fallbacks to default parameters to satisfy `unicorn/prefer-default-parameters` (`C-01`, `C-02`, `C-03`) in commit `a705ace2`

## Phase 2: Checks

- [x] T004 Record CC-09 boundary evidence and run `pnpm lint` with `ARCHITECTURE_BASE_REF=origin/main` (`CC-09`)
