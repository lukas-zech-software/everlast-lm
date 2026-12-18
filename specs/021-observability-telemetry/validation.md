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

## Final regression ([021-observability-telemetry] T082, `Gate v4.5` #1, SC-009, `D24`)

- **Date**: 2026-12-15; branch head `21834f6` plus the T080 documentation flow-back (no code change after the run).
- Local PostgreSQL (`pnpm db:test:up`); no Google Cloud access, no paid run.

| Command | Result | Notes |
| :- | :- | :- |
| `pnpm lint` | PASS | includes `check:architecture-artifacts` and Prettier |
| `pnpm typecheck` | PASS | |
| `pnpm --filter @everlast-lm/api build` | PASS | |
| `pnpm test:unit` | PASS | 61 files, 340 tests (baseline 45 files, 228 tests) |
| `pnpm test:web` | PASS | 40 files, 190 tests |
| `pnpm test:scripts` | PASS | 66 tests (baseline 39) |
| `pnpm test:integration` | PASS | 175 files passed, 3 skipped; 1198 tests passed, 4 skipped (the existing environment-gated skips) |
| `pnpm eval:deterministic` | PASS | 23 files, 108 tests; thresholds unchanged |
| `pnpm check:kpi-sanity -- --include-specs` | PASS | 1526 files, 0 failures; 1 pre-existing warning in `specs/018-curation-text-studio/research.md:181`, outside this package |

## Quickstart §1–§3 and spec integrity ([021-observability-telemetry] T083, `Gate v4.5` #5a)

| Step | Result | Notes |
| :- | :- | :- |
| §1 unit, integration, scripts | PASS | as in T082 |
| §2 `pnpm telemetry:check` | PASS | Weaver v0.29.0 registry check |
| §2 `pnpm telemetry:generate` + drift check | PASS | `git status --porcelain` on generated code, catalog and dashboards is empty |
| §2 `pnpm telemetry:diff origin/release/v4.5` | N/A | the base has no registry yet (first introduction); the rename and removal rules are proven by T065 case 3 |
| §2 `pnpm telemetry:live-check` | PASS | 14,239 sample entities, 0 violations |
| §2 hand-typed names (`scripts/check-telemetry-literals.mjs`) | PASS | 0 findings |
| §3 `pnpm telemetry:collector-validate` | PASS | 4 variants (batching × metrics backend) valid in `otelcol-google:0.166.0` |
| §3 `tofu test` (mocked providers) | PASS | compute 13, storage_secrets 5, iam_identity 7, code_execution 4, project_services 2, observability 4, `environments/dev` 24 |
| §3 `tofu fmt -check -recursive`; `tofu validate` dev, staging, prod | PASS | |
| `node scripts/check-spec-integrity.mjs` | PASS | recorded below at commit time |
| §4 live check on `dev` | `UNAVAILABLE` | owner-run during the cut-over (T079, Gate v4.5 #5b/#5c) |

## Architecture boundary recheck ([021-observability-telemetry] T081, `CC-09`)

Automated (final tree):

| Check | Result |
| :- | :- |
| `pnpm test:architecture` | PASS (72 tests) |
| `pnpm check:architecture` | PASS (0 findings, 0 legacy exceptions) |
| `pnpm check:architecture-artifacts` | PASS (0 findings) |

Manual (by hand, on the diff against `origin/release/v4.5`):

| Rule | Result | Evidence |
| :- | :- | :- |
| No shared → app edge | PASS | the only `packages/* → apps/*` imports are the pre-existing `packages/evals` harness (`D25` HARNESS-04); none added |
| `@everlast-lm/testkit` imported from tests only | PASS | new production files import none; `packages/evals` (harness) is pre-existing; `packages/testkit/src/telemetry.ts` imports `@everlast-lm/telemetry/sdk` through its explicit export |
| `packages/telemetry` imports no workspace package | PASS | 0 `@everlast-lm/*` imports in `packages/telemetry/src`; no workspace dependency in its manifest |
| Usage emitted only by owning services and the Studio runner | PASS | `recordUsage` callers: `apps/api/src/{chat,notebooks,sources,studio}/*.service.ts`, `notes/note-source.service.ts`, `notes/note-usage.ts` (used by the notes and studio services), `packages/studio/src/runner.ts` |
| Token recording has one owner | PASS | the four token instruments are created only in `packages/telemetry/src/genai.ts` (`GenAiTokenSpanProcessor`) |
| Infrastructure | PASS | US6 changes only `infra/`, root tooling and docs; applications read only the standard `OTEL_*` environment |


## Amendment regression — development content mode ([021-observability-telemetry] T100, `DEV-10`, `D29`, SC-010)

- **Date**: 2026-12-15; branch head `f9eeed4` plus the uncommitted amendment (T084–T099), committed after this run.
- Local PostgreSQL (`pnpm db:test:up`); no Google Cloud access, no paid run.

| Command | Result | Notes |
| :- | :- | :- |
| `pnpm lint` | PASS | after Prettier and ESLint fixes; includes spec integrity and the architecture checks |
| `pnpm typecheck` | PASS | |
| `pnpm --filter @everlast-lm/api build` | PASS | |
| `pnpm test:unit` (mode `redacted`) | PASS | 62 files, 359 tests; FR-030 behaviour unchanged |
| `pnpm test:unit-full` (mode `full`) | PASS | 5 files, 18 tests (FR-036–FR-040, R1–R17) |
| `pnpm test:web` | PASS | 40 files, 190 tests |
| `pnpm test:scripts` | PASS | 67 tests, 66 pass, 0 fail (1 environment-gated skip) |
| `pnpm test:integration` (mode `redacted`) | PASS | 175 files passed, 3 skipped; 1198 tests passed, 4 skipped. A rerun after the lint fixes hit two timing assertions under host load average 31–37 (`sources.test.ts` SRC-04 200 ms bound, `studio-scale-api` 120 s timeout); both files pass in isolation (18/18) |
| `pnpm eval:deterministic` | PASS | 23 files, 108 tests; thresholds unchanged |
| `pnpm check:kpi-sanity -- --include-specs` | PASS | 1535 files, 0 failures; the 1 pre-existing warning in `specs/018-curation-text-studio/research.md:181` |
| `pnpm test:architecture` / `check:architecture` / `check:architecture-artifacts` | PASS | 72 tests; 0 findings; 0 findings |
| `pnpm telemetry:check` / `telemetry:generate` (no drift) / `telemetry:live-check` | PASS | live-check 14587 sample entities, 0 violations; `telemetry:diff origin/release/v4.5`: N/A (no registry on the base) |
| `tofu fmt -check -recursive`; `tofu validate` dev, staging, prod | PASS | |
| `tofu test` (all suites of `opentofu.yml`) | PASS | compute 18 (incl. `telemetry_content` 5), storage_secrets 5, iam_identity 7, code_execution 4, project_services 2, observability 4, environments/dev 24 |
| `node scripts/check-spec-integrity.mjs` | PASS | DEV-10 and D29 anchors resolve |

`CC-09` recheck on the amendment diff:

| Rule | Result | Evidence |
| :- | :- | :- |
| No new package edges | PASS | no manifest dependency added; `apps/api`, `apps/worker`, `apps/render`, `packages/cloud` and `packages/studio` already depended on `@everlast-lm/telemetry` |
| `packages/telemetry` imports no workspace package | PASS | `content-mode.ts` imports only `@opentelemetry/api` and its own generated enums |
| Public entry points | PASS | new names exported explicitly from `packages/telemetry/src/index.ts`; no wildcard export |
| Mode is static | PASS | `TELEMETRY_CONTENT_MODE` is read once at module load; no setter, no runtime toggle; OpenTofu sets `EVERLAST_TELEMETRY_CONTENT` per revision |
| `full` is dev-only | PASS | `lifecycle.precondition` on the `api` service rejects `full` outside `dev` (`staging_rejects_full_content`, `prod_rejects_full_content`) |
| Release blocker traceable | PASS | every mode-dependent path carries a `DEV-10` marker (56 in `apps/`, `packages/` sources); T101 stays open |

### Security-review follow-up ([021-observability-telemetry] T100a, FR-038)

An automated review of `565651a` found the text masker narrower than the key masker. The new tests failed first
(`content-mode.test.ts`: `cookie-json` unmasked; `content-full.full.test.ts`: `nest-cookie` unmasked), then passed after the
fix. Rerun after the fix: `pnpm lint` PASS, `pnpm typecheck` PASS, `pnpm test:unit` 62 files / 360 tests PASS,
`pnpm test:unit-full` 5 files / 19 tests PASS.

Second review of `db10a9a`: a non-Bearer `Authorization` scheme kept everything after its first word, and custom
credential headers (`X-Auth-Token`) stayed unmasked. The new test failed first (`digest-secret` unmasked) and passes
after the fix: `pnpm test:unit` telemetry package 11 files / 114 tests, `pnpm test:unit-full` 5 files / 19 tests.

Third review of `4c816c2` (ReDoS, resource bound placement): masking ran over the whole input before the 16 KiB cap,
and the header-line rule crossed lines. The new test failed first: 200,000 blank lines plus 1 MB took 64.8 s. It now
takes 1 ms. After the fix: telemetry package 11 files / 115 tests, `pnpm test:unit-full` 5 files / 19 tests.

Fourth review of `76ca4bb`: an unterminated credential value that straddles the cut, a value containing the other
quote type, and a value indented on the next line all stayed unmasked. The new test failed first (`it's-a-secret`, then
`pppppppppp` unmasked). It passes with the named-value scanner, and the bounded-work test stays at milliseconds.
After the fix: telemetry package 11 files / 116 tests.

Fifth review of `e15d16e`: in an unquoted named value with an auth scheme (`x-auth-token: Bearer X` mid-line,
`Authorization=Bearer X`), only the scheme word was masked. The new test failed first (`mid-line-bearer` unmasked)
and passes after the fix: telemetry package 11 files / 117 tests.

Sixth review of `d107be0` (a regression from that commit): a named value whose first token the token rules had already
masked was skipped, so the rest of the value stayed (`X-Auth-Token: ya29.… extra`). The new test failed first
(`extra-secret-part` unmasked) and passes after the fix: telemetry package 11 files / 118 tests.

### Telemetry parsing ([021-observability-telemetry] T110–T111, NFR-OBS-01/02, NFR-SEC-01)

2026-12-15, Codex against `31adece`. Three red cases exposed lost source paths, an exception on an invalid file
URL and an unrelated host counted as a Google client. The loopback collector test characterizes both OTLP paths.
After the changes all 166 tests in `packages/telemetry/test` and `apps/api/test/telemetry` passed, including
source maps, the local PostgreSQL integration and client spans. Workspace typecheck and focused ESLint passed.
CodeQL requires a fresh CI scan.

CC-09 manual review PASS. The frame parser and endpoint normalizer stay inside the telemetry adapter.
The hostname check belongs to the API integration harness. Existing exports, imports, wiring, authorization,
transactions, dispatch and publication ownership are unchanged. No migration exceptions. Automated checks
cover the 72 architecture fixtures, import graph and feature evidence.

### CI startup fix ([021-observability-telemetry] T064, `Gate v4.5` #5a)

Every CI run on this branch ended in `startup_failure` because the `telemetry` job used `opentofu/setup-opentofu`.
The repository's Actions policy admits only GitHub-owned, verified and own actions (SHA pinning required), so
GitHub rejected the whole workflow before any job started. The job now installs the official OpenTofu 1.10.0
release binary, pinned by version and its SHA-256 from `tofu_1.10.0_SHA256SUMS`; the policy is unchanged.

### Release branch subprocess regression (NFR-OBS-05, FR-029, CC-09)

- [021-observability-telemetry] T112. The first push check on `459b550` crashed at `child.stdin.end` during the registry diff. A fast child reproduced the unhandled `EPIPE` locally. The interrupted-input regression failed before the fix. The hosted retry passed on the unchanged commit.
- [021-observability-telemetry] T113. The runner now ignores stdin for commands without input, preserves child failures and fails the gate on interrupted required input. Verified 200 fast exits, 70 script tests including 26 telemetry tests, a real Weaver diff against `origin/release/v4.5` and all four collector configurations. No live model or cloud workloads ran.
- Manual CC-09 review covers the root CLI and its tests only. No package boundary, public export, application workflow, transaction, C-02 scope, D16 constraint or exception changes. The plan maps the existing runner to its tests. The 72 architecture fixtures passed and both architecture checks reported zero findings.
