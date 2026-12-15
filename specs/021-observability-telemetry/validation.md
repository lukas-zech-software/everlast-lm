# Validation Record: Observability & Telemetry (Package 4.5.7)

**Feature**: `specs/021-observability-telemetry` | **Branch**: `021-observability-telemetry` | **SRS**: `NFR-OBS-01..05`, `NFR-SEC-01` | **Gate**: `Gate v4.5` (#1 regression, #5)

Results use `PASS`, `FAIL`, `UNAVAILABLE` or `N/A` with a reason (`CC-02`, `CC-09`). No automated check touches Google
Cloud or adds a paid run (SC-009, `D24`).

## Baseline ([021-observability-telemetry] T001, `Gate v4.5` #1, SC-009)

- **Date**: 2026-12-14
- **Base**: `release/v4.5` @ `23a0d15` (packages 4.5.1–4.5.5 merged); branch head `31c915c` (planning artefacts only).
- **Feature pin**: `.specify/feature.json` → `specs/021-observability-telemetry`.
- **Runtime**: Node `v26.3.0`, pnpm `12.0.0`.

| Command | Result | Notes |
| :- | :- | :- |
| `pnpm install --frozen-lockfile` | PASS | lockfile up to date |
| `pnpm lint` | PASS | 48 s |
| `pnpm typecheck` | PASS | |
| `pnpm test:unit` | PASS | 45 files, 228 tests |
| `pnpm test:scripts` | PASS | 39 tests: 38 pass, 1 skipped `UNAVAILABLE` (`apps/web/.next/standalone` missing; frontend not built) |

## Governance negative cases ([021-observability-telemetry] T065, SC-007, US5 scenarios 1–3, `Gate v4.5` #5a)

Run on 2026-12-15 on the throw-away branch `tmp/021-t065-negative` (worktree `../021-t065-negative`, based on `2f8f0e1`),
deleted afterwards. Each case fails with a named reason. Local runs use the same digest-pinned images as the CI job
`telemetry`; `TEST_DATABASE_URL` points at `pnpm db:test:up`.

### Case 1 — undeclared attribute (`NFR-OBS-05`, FR-027, FR-028)

Change: `NotebooksService.opened` sets `trace.getActiveSpan()?.setAttribute("everlast.t065_undeclared_probe", "x")`.

```text
$ node scripts/check-telemetry-literals.mjs
apps/api/src/notebooks/notebooks.service.ts:158:41 telemetry name literal "everlast.t065_undeclared_probe"; import the generated constant from @everlast-lm/telemetry instead (FR-027)
Telemetry literals: 1 finding(s).                                          (exit 1)

$ pnpm telemetry:live-check
telemetry live-check: FAIL (1 violation advice(s), 2 finding(s))
  undeclared attribute: everlast.t065_undeclared_probe
  violation missing_attribute: Attribute 'everlast.t065_undeclared_probe' does not exist in the registry. (span POST /api/notebooks/:notebookId/opened)
                                                                           (exit 1)
```

Findings while proving it (fixed in the feature branch, see tasks T063/T065):

- The first live-check run passed although the attribute was set: the testkit started the SDK with `env: {}`, so the
  export allowlist stayed on and Weaver never saw undeclared attributes. Under live-check with
  `TELEMETRY_ATTRIBUTE_FILTER=off`, Weaver now receives the raw spans while the in-memory copy stays filtered.
- The raw spans showed 17 library attributes that the allowlist drops on purpose (`client.address`, `url.full`,
  `db.query.text`, `exception.message`, …). They are declared in `registry.everlast.dropped` (catalog section "Dropped at
  export"), which is not part of the generated allowlist, so they still never leave the process.

### Case 2 — registry edit without regeneration (FR-028)

Change: a new attribute `everlast.t065.probe` in `telemetry/registry/everlast.yaml`, committed without regenerating.
The CI step "Generated names, catalog and dashboards are current":

```text
$ pnpm telemetry:generate
telemetry generate: PASS (packages/telemetry/src/generated, docs/TELEMETRY_CATALOG.md)
::error::Generated telemetry files are stale; run pnpm telemetry:generate and commit:
 M docs/TELEMETRY_CATALOG.md
 M packages/telemetry/src/generated/names.ts
+export const ATTR_EVERLAST_T065_PROBE = "everlast.t065.probe";
                                                                           (exit 1)
```

### Case 3 — metric rename without `deprecated` (FR-029)

Change: `metric_name: everlast.notebook.actions` renamed to `everlast.notebook.action_count`, committed.

```text
$ pnpm telemetry:diff 2f8f0e1
{ … "changes": { "metrics": [
      { "type": "added", "name": "everlast.notebook.action_count" },
      { "type": "removed", "name": "everlast.notebook.actions" } ] … } }
FAIL: metrics: removed everlast.notebook.actions without a deprecation entry (mark it deprecated instead)
FAIL: metric everlast.notebook.actions: missing from head; keep it and mark it deprecated instead of removing or renaming it
                                                                           (exit 1)
```

Finding while proving it (fixed): the first run printed the same report and then `telemetry diff: PASS`, because the
evaluator read `report.registry`, while Weaver v0.29.0 reports under `report.changes`. The evaluator now reads
`changes`, and it also fails on any base metric missing from head, independently of Weaver's report.

Clean tree after the fixes: `telemetry check: PASS`, `telemetry live-check: PASS (15612 sample entities, 0 violations)`,
`Telemetry literals: 0 finding(s)`.

## Release PR #239 checklist draft ([021-observability-telemetry] T078, `Gate v4.5` #5, SC-008)

Draft only. Editing PR #239 is outward-facing: the owner confirms before it is posted.

```markdown
- [ ] Gate v4.5 #5 — Observability & Telemetry (package 4.5.7, `NFR-OBS-01..05`, `D28`)
  - [ ] 5a. CI `telemetry` job green on the merged `release/v4.5` (registry check, generation drift, registry diff,
        live-check, collector validation)
  - [ ] 5b. `dev`: one grounded chat turn shows API → agent → Gemini with code locations; "View logs" shows the
        correlated entries (trace ID: …)
  - [ ] 5c. `dev`: the latency exemplar opens that trace; token, HTTP, Google Cloud service and notebook usage series
        present; `_Trace` and `everlast-dev-logs` in `europe-west4` (links: …)
  - Runbook: `docs/deploy-v4.5-cutover.md` §2a; record in `specs/020-active-learning-cutover/validation.md`.
```

