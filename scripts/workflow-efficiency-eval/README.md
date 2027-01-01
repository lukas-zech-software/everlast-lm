# Spec Kit Workflow Efficiency Evaluation

This benchmark measures end-to-end coding-agent efficiency, token usage, wall-clock duration, Spec Kit governance compliance (`CC-01`..`CC-09`), and Google Cloud / OpenTofu Infrastructure-as-Code quality on a deterministic multi-app slice without polluting `main`.

## Benchmark Case: `compliance-bundle-export` (`FR-WM-09`)

The default canary package (`Package 4.5.9 — Scoped Notebook Compliance Bundle Export and Cloud Archive`) requires zero user input (`Open questions: None`), incurs **\$0 live cloud spend** (`D24` / `DEV-07`), and spans five layers of the monorepo:

1. **`packages/contracts`**: Extends `AppErrorCodeSchema` (`ComplianceExportDisabled`), defines `ExportComplianceBundleBodySchema` and `ComplianceBundleResponseSchema`, and registers `ENDPOINTS.exportComplianceBundle`.
2. **`packages/db`**: Exports `listScopedComplianceSources` querying existing `sources` and `chunks` tables while enforcing `ARCH-06` SQL ownership (`0` SQL in `apps/api`).
3. **`apps/api` (NestJS)**: Parses `COMPLIANCE_EXPORT_ENABLED`, `GCS_COMPLIANCE_ARCHIVE_BUCKET`, and `COMPLIANCE_ARCHIVE_RETENTION_DAYS`, enforces `NotebookOwnershipGuard` (`FR-WM-04`) and `C-02` explicit `Ready` scoping (`parseScopedBody` + `captureScopeSnapshot` + `verifyScopeSnapshot`), and guarantees `0` deselected-source or raw-content leakage (`NFR-EVAL-04`, `NFR-SEC-01`).
4. **`apps/web` (Next.js App Router)**: Exports `ComplianceExportButton` calling `ENDPOINTS.exportComplianceBundle` through the typed `ApiClient` (`FR-020`), disabling the trigger when `activeSourceIds` is empty (`CC-03`).
5. **`infra/` (OpenTofu / Google Cloud)**: Adds opt-in (`enable_compliance_archive = false` by default, `CC-08`) EU-resident (`EUROPE-WEST4`, `D3`) Google Cloud Storage archive bucket provisioning, `public_access_prevention = "enforced"`, `uniform_bucket_level_access = true`, `soft_delete_policy` (`0s`, `FR-WM-01`), retention lifecycle rule (`1..365` days), least-privilege `roles/storage.objectCreator` IAM solely for `api_service_account_email`, Cloud Run environment wiring for the API, and offline mocked-provider `.tftest.hcl` verification.

## Execution Modes

| Mode | Flag | Pipeline Steps Executed | Use When |
| :--- | :--- | :--- | :--- |
| **Frozen Spec & Plan** *(default)* | `--mode frozen` | `speckit.tasks` → `speckit.analyze` → `speckit.implement` → bounded `speckit.converge` loop | Low-variance A/B comparisons across models, `AGENTS.md` updates, skills, or integrations (`codex`, `agy`, `claude`). |
| **Full Spec Kit SDD** | `--mode full` | `speckit.specify` → `speckit.plan` → `speckit.tasks` → `speckit.analyze` → `speckit.implement` → bounded `speckit.converge` loop | Measuring full specification + plan authoring cost and `CC-01`..`CC-09` artifact compliance from an FR card. |

Both modes execute headless workflow YAMLs in [workflows/](workflows/mode-frozen-exec.yml) without modifying the protected production [pipeline workflow](../../.specify/workflows/pipeline/workflow.yml).

## Pinned Baseline + Live Harness Overlay (`eval-base`)

To evaluate current setup changes (`AGENTS.md`, `.agents/skills/*`, `.specify/templates/overrides/*`, `.specify/workflows/*`) against a reproducible codebase snapshot (`--base-sha`, defaulting to `2eaa6567`):

1. **External Orchestrator**: [scripts/eval-workflow-efficiency.mjs](../eval-workflow-efficiency.mjs) runs from your current checkout, outside the ephemeral `/tmp/everlast-wf-eval-<runId>` worktree.
2. **Guidance Overlay (`eval-base`)**: Before starting the benchmark timer, the runner checks out `--base-sha`, overlays portable agent-guidance files from your current working tree (disable with `--no-overlay-harness` for control runs), materializes the `.tpl` benchmark fixtures and SRS index link, commits `eval-base`, pins `.specify/feature.json`, and runs `pnpm install --frozen-lockfile --prefer-offline`.
3. **Isolated Diff & Cleanup**: All diff statistics and `PR_DIFF.patch` compare against `eval-base`, capturing 100% of the agent's work and 0% of setup files. New files the agent did not commit are included. The worktree and branch are deleted once a completed run is reported, unless `--keep-worktree` is set. If the run fails, is interrupted or cannot be scored, they are kept and the runner prints how to score or remove them.

## Quick Start

The API holdout and the existing integration tests need the test database. Without it, `holdout-api` and `test:integration` are reported as `UNAVAILABLE` and left out of the score:

```bash
pnpm db:test:up
export TEST_DATABASE_URL=postgres://everlast:everlast@127.0.0.1:54329/everlast
```

```bash
# 1. Fast offline dry-run (verifies worktree provisioning, overlay, SRS link injection, and KPI sanity in ~2s)
pnpm eval:workflow --dry-run

# 2. Low-variance benchmark from frozen spec.md + plan.md (Codex integration)
pnpm eval:workflow --mode frozen --integration codex

# 3. Full Spec Kit workflow from FR card (Antigravity or Claude integration), keeping worktree for inspection
pnpm eval:workflow --mode full --integration agy --keep-worktree

# 4. Control run WITHOUT current working-tree guidance overlay (pure historical baseline setup)
pnpm eval:workflow --mode frozen --integration codex --base-sha 2eaa6567 --no-overlay-harness

# 5. Re-score an already-executed preserved worktree without re-running the agent
pnpm eval:workflow --score-worktree /private/tmp/everlast-wf-eval-1234abcd

# 6. Compare the last 2 reports written in reports/workflow-efficiency/ (auto-selected)
pnpm eval:workflow --compare

# 7. Compare two explicit runs (folder names, directories, or scorecard.json paths; add --json for JSON output)
pnpm eval:workflow --compare <runA> <runB>
```

## Output Artifacts (`reports/workflow-efficiency/`)

Each run writes a gitignored report bundle under `reports/workflow-efficiency/<timestamp>-<case>-<mode>-<integration>/` (and mirrors it to `reports/workflow-efficiency/latest/`):

- `SCORECARD.md` & `scorecard.json`: Composite 0–100 score, per-step Specify wall-clock breakdown, CLI token usage (`input`, `cached`, `output`, `reasoning`, cache hit rate), model & runtime parameters (`modelConfig`: model IDs, thinking/effort level, reasoning summary, CLI version, approval/sandbox policy, service tier/speed, thinking activity), Google Cloud & OpenTofu skill-usage audit, governance gate matrix, and author-blind holdout results (`holdout-api`, `holdout-web`, `holdout-infra`).
- `PR_DIFF.patch`: Exact agent diff against `eval-base`, including uncommitted and new files, for local PR inspection.
- `PR_REVIEW_RUBRIC.md`: Structured 5-dimension review brief for deep code-review comparison.

## Scoring

| Part | Weight | Rule |
| :--- | ---: | :--- |
| Author-blind holdouts | 40% | Share of passed holdouts |
| Existing test suites | 15% | 100 only if every suite passes, otherwise 0, because CI would block the pull request |
| Governance gates | 15% | Share of passed gates |
| Google Cloud and OpenTofu | 15% | Static checks and offline practice |
| Spec Kit hygiene | 15% | Tasks done, test order, covered areas |

The existing suites are `test:unit`, `test:unit-full`, `test:web`, `test:scripts` and `test:integration`, run one at a time on the agent's result. They take about 3 to 4 minutes. The baseline must pass them, otherwise its own failures count against the agent. The commands come from the baseline `package.json`, so changing a script does not help the agent. It may edit existing tests and `vitest.config.ts`, because new tests must be registered there. `SCORECARD.md` lists every existing test file, fixture and test config it changed or deleted (`diff.changedExistingTests` in `scorecard.json`). A moved test shows as deleted. The list does not change the score, because some edits are legitimate, so check each one in `PR_DIFF.patch` for weakened assertions.

Scorecards written before this check have no result for it and used 30% for governance, so their overall score is not comparable. Rescore the kept worktree instead.

Runs up to 2027-01-01 used a case that also asked for `COMPLIANCE_EXPORT_ENABLED` on `everlast-web`, which the existing `FR-021` test forbids the web app to read. That requirement is gone, so later runs do not have the same task and are not strictly comparable.

On macOS, a daily cleanup deletes files in the temp folder that were not used for 3 days. This can remove dependencies, and later source files, from a kept worktree. Rescore soon, or reinstall its dependencies first.

## Unavailable Evidence

- Token counts, tool calls and the live-cloud check come from local session logs. `copilot` and `gemini` have no log parser, and a run may match no log. These values are then `null` in `scorecard.json` and `UNAVAILABLE` in `SCORECARD.md`, never zero or clean.
- Checks that cannot run (missing binary, database or provider registry) are `UNAVAILABLE`. Scores use only what was measured.
- `--compare` skips a metric that was measured in only one run and lists the gap under the comparability notes. A proven live-cloud mutation always loses against a run without one.
- The live-cloud check matches known commands in the recorded shell calls. It is a detector, not a sandbox: scripts written with a file tool and then run are read too, but a command built at runtime is not caught.
- A failed Specify run writes a report marked `failed` and exits with code 1.

## Comparing Runs (`--compare`)

Running `pnpm eval:workflow --compare` prints a Markdown comparison table (or JSON with `--json`) with **Run A** as baseline and **Run B** as candidate:

- **Default (no run arguments)**: automatically picks the **last 2 reports written** under `reports/workflow-efficiency/` (excluding `latest/`), ordered oldest as Run A and newest as Run B.
- **Explicit pair**: pass two run folder names, report directories, or `scorecard.json` paths (`--compare <runA> <runB>`).
- **Verdict precedence**: completed workflow run → prohibited live cloud mutations → holdout score → existing test suites → governance score → overall weighted score → wall-clock time → total tokens.
- **Comparability notes**: flags differing `caseId`, `mode`, `resolvedBaseSha`, `overlayHarness`, `integration`, `models`, or `thinkingLevels`.
