# Validation (4.5.5)

Traceability: `Gate v4.0`, `Gate v4.5`, `FR-PL-01`, `FR-PL-02`, `FR-PL-03`, `NFR-PERF-01`, `NFR-EVAL-01/03`, `D24`, `D27`.

Local run on 2026-12-13 (macOS, Node 26.15.0, PostgreSQL + pgvector in Docker). No cloud resource was called or changed.

## Local results

| Check | Result |
| :- | :- |
| `pnpm typecheck`, `pnpm build` | pass |
| `pnpm test` (unit, web, integration, deterministic evals) | 248 files passed, 3 skipped; 1565 tests passed, 4 skipped |
| `pnpm test:e2e` | 70 passed |
| `pnpm test:scripts` | 39 passed |
| `pnpm type-proofs` | 13/13 passed |
| `pnpm lint` (base `origin/release/v4.5`), `pnpm test:architecture` | pass; 72 architecture tests |
| `check-spec-integrity.mjs`, `check:kpi-sanity`, `db:types:check` | pass; 0 KPI failures |
| `infra:fmt:check`, `infra:init:local`, `infra:validate` (dev, staging, prod) | pass |
| `tofu test` (compute, iam_identity, storage_secrets, code_execution, dev) | 41 passed (before package 4.5.7) |
| `api`, `web` and `worker` images build; `api` and `web` start with infrastructure-like settings | pass |

Under heavy local load, a single API integration test occasionally failed (a different one each time) and passed on rerun.

## Live runner rehearsal

`scripts/test-cloud-dev.mjs --only gate,latency` against the local test backend (deterministic model doubles): all five
Gate v4.0 stages and all seven latency checks passed, the ASR upload path with a generated one-second file. This checks
the request and response shapes only, not model quality or latency.

## Not run (owner-run, see `docs/deploy-v4.5-cutover.md`)

| Gate v4.5 item | State |
| :- | :- |
| 1. Local suites of Gates v1.0 to v4.0 on the new stack | pass (above) |
| 2a. Judged evals (`NFR-EVAL-01` < 10 %, `NFR-EVAL-03` >= 90 %) | `UNAVAILABLE` |
| 2. Gate v4.0 live stages and latency spot checks on `dev` | `UNAVAILABLE` |
| 2c. Browser smoke test on the deployed web origin | `UNAVAILABLE` |
| 3. Architecture checks pass; `dev` runs backend and frontend as separate services | checks pass; deployment not run |
| 4. Type-propagation proofs pass in CI | pass locally; CI runs on the pull request |
| 5a. Telemetry governance (`NFR-OBS-05`): registry check, regeneration drift, registry diff and live-check pass in CI; the three negative cases fail by name ([specs/021 validation](../021-observability-telemetry/validation.md)) | pending: package 4.5.7 PR CI |
| 5b. `dev` trace for one grounded chat turn: API → agent → Gemini waterfall with code locations, and correlated logs with severity and source location (`NFR-OBS-01..03`, SC-008) | `UNAVAILABLE` (owner-run: `docs/deploy-v4.5-cutover.md` §2a, specs/021 quickstart §4) |
| 5c. `dev` metrics for that turn: latency exemplar opens the trace; token, HTTP, Google Cloud service and notebook usage series present; traces and app logs stored in `europe-west4` (`NFR-OBS-02..04`, `FR-035`, SC-008) | `UNAVAILABLE` (owner-run, as 5b) |

The runbook step that grants the API's database user access to the worker's tables is **unverified**: it has not been
run against Cloud SQL.

**Gate v4.5 is open.**
