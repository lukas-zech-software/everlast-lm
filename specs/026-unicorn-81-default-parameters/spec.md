# Feature Specification: eslint-plugin-unicorn 81.0.2 default-parameter conformance

**Feature Branch**: `dependabot/npm_and_yarn/eslint-plugin-unicorn-81.0.2` | **Created**: 2026-12-30 | **Status**: Implemented
**Package Source**: none. Maintenance update for Dependabot PR #289 (`eslint-plugin-unicorn` `80.0.0` -> `81.0.2`).
**Gates**: `CC-01`..`CC-09`, see [plan.md](plan.md#constitution-check-cc-01cc-09).

## Problem

Upgrading `eslint-plugin-unicorn` from `80.0.0` to `81.0.2` enables stricter detection in the existing `unicorn/prefer-default-parameters` rule. Six existing functions and helpers fell back via `??` instead of default parameter values, causing `eslint .` to fail.

## User Scenarios & Testing

### User Story 1 - Preserve runtime behavior while satisfying unicorn 81.0.2 (Priority: P1)

```gherkin
Scenario: Existing callers pass omitted or undefined optional inputs (C-01, C-02, C-03)
  Given an omitted or undefined optional parameter/property in the six updated helpers
  When the helper executes
  Then it uses the same fallback value as before
  And pnpm lint passes with eslint-plugin-unicorn 81.0.2
```

## Requirements

- **FR-001** (`CC-01`, `CC-09`): Replace the six `??` fallbacks flagged by `unicorn/prefer-default-parameters` in `eslint-plugin-unicorn@81.0.2` with equivalent default parameter values without altering module boundaries or public exports.
- **FR-002** (`C-01`, `C-02`, `C-03`): Preserve existing behavior for guest session expiration, worker test harness ingestion, OCR layout flattening, telemetry event filtering, Gemini usage extraction, and BI daily traffic aggregation.

## Edge Cases

- **Null vs. undefined**: Default parameter values apply to `undefined` (matching the TypeScript optional types and API shapes of the updated functions).

## Success Criteria

- **SC-001**: `eslint .` exits 0 with `eslint-plugin-unicorn` `81.0.2` and zero warnings.
- **SC-002**: Existing unit/script tests for `packages/cloud`, `packages/telemetry`, and `business-intelligence/scripts/bi-report.mjs` pass unchanged, plus CI checks pass on PR #289.
