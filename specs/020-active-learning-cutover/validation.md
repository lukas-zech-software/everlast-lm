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

## Live cut-over & Gate v4.5 results (2026-12-18, `dev`)

Deployed to GCP project `lukas-gcloud-playground` (`europe-west4`, Cloud Tasks queues in `europe-west1`; `staging` and `prod` remain blocked by `DEV-10`, `telemetry_content_mode = "full"`). Candidate runtime code commit: `ae7fc870a86d45af54be660e50dc1f24de2c4d07`.

- **Cloud Run revisions & Artifact Registry images (`linux/amd64`):**
  - `api` (`everlast-dev-api-00026-7s2`): `europe-west4-docker.pkg.dev/lukas-gcloud-playground/everlast-dev-containers/api:ae7fc87@sha256:1261585389c2c247baf76941c52d2f79166b7da8d1b544e7efa13610e734a60b` (`Ready: True`, `/readyz` `HTTP 200`, `DELEGATED_OAUTH_CLIENT_SECRET` mounted, public `GOOGLE_OAUTH_CLIENT_ID`, `GOOGLE_PICKER_APP_ID`, and `GOOGLE_PICKER_API_KEY` configured)
  - `web` (`everlast-dev-web-00001-wws`): `europe-west4-docker.pkg.dev/lukas-gcloud-playground/everlast-dev-containers/web:6f4c73a@sha256:b37dcf1b86a143de7642fe44d19632860887d20a2430925f2a0dc56850d5deba`
  - `worker` (`everlast-dev-worker-00017-s2b`): `europe-west4-docker.pkg.dev/lukas-gcloud-playground/everlast-dev-containers/worker:6f4c73a@sha256:edf81675678aabad35739f52938441858bebec8f2876317516c3111099265919`
  - `render` (`everlast-dev-render`): `europe-west4-docker.pkg.dev/lukas-gcloud-playground/everlast-dev-containers/render:6f4c73a@sha256:b019bbf2a38ca0ca9607cf110f10d206bc866bc7818d9096925c145f11ebe580`
- **Live suite (`pnpm test:cloud:dev --only gate,latency,judged`, `reports/gate-v4.5-live.json` on `ae7fc870a86d45af54be660e50dc1f24de2c4d07`, `N = 5`):**
  - Boot & sign-in (`/readyz`, `/auth/config`), worker ingestion (2 sources `Ready`), Gate v4.0 #1 active learning (`FR-ST-12..15`), Gate v4.0 #2 learning progress (`FR-ST-15`), Gate v4.0 #3 slide deck and infographic (`FR-ST-16/17`), chat regression, and Gate v1.0 UI (`gate-v1.spec.ts`: `GATE-1` `2137 ms`, `GATE-3` `20/20`, `p95_ms` `266 ms`): all `PASS`.
  - Warm P95 latencies (`N = 5`, `DEV-07` bounds): `chat_ttft` `5221 ms` (`<= 10 s`), `source_guide` `1368 ms` (`<= 30 s`), `report` `13141 ms` (`<= 60 s`), `mindmap` `7611 ms` (`<= 60 s`), `sandbox_status` `4985 ms` (`<= 10 s`), `sandbox_execution` `641 ms` (`<= 15 s`): all `PASS`. `asr <= 120 s`: `UNAVAILABLE` (`AUDIO_SMOKE_FIXTURE` omitted; runner exit code `2` solely due to explicit owner-approved skip).
  - Judged evals (`NFR-EVAL-01 < 10 %`, `NFR-EVAL-03 >= 90 %`): `citation_precision` `1.0` (`22/22`), `scoping_leakage_count` `0`, `hallucination_rate` `0.0` (`0/22`), `semantic_support_rate` `1.0` (`22/22`), `negative_rejection_rate` `1.0` (`25/25`), Gate v2.0 #3 Studio reports `PASS` (`4/4`, support `1.000`, leakage `0`, `P95` `17727.6 ms <= 60000 ms`).

| Gate v4.5 item | State |
| :- | :- |
| 1. Local suites of Gates v1.0 to v4.0 on the new stack | `PASS` (local suites on `6f4c73a` + `45/45` code-execution tests, build, typecheck, `ARCHITECTURE_BASE_REF=origin/main` lint, `check:kpi-sanity`, `check-spec-integrity` on `ae7fc87`; PR CI verified on final commit) |
| 2a. Judged evals (`NFR-EVAL-01` < 10 %, `NFR-EVAL-03` >= 90 %) | `PASS` (`0/22` hallucination, `25/25` negative rejection, `22/22` citation precision, `4/4` Studio reports) |
| 2. Gate v4.0 live stages and latency spot checks on `dev` | `PASS` (except owner-approved skip of `asr` / `AUDIO_SMOKE_FIXTURE` — runner exit `2` ASR-only; all 6 remaining warm P95 checks `PASS`) |
| 2c. Browser smoke test on the deployed web origin | `PASS` (Headless Chromium on separate `web_origin` / `api_origin`: sign-in, notebook creation + source ingestion, grounded chat `200` + `source-inspector` `.chunk-highlight`, non-null Drive picker config + `POST /api/connections/google-drive/authorize` `201` redirecting to `accounts.google.com`, clean notebook deletion, `0` console/page errors) |
| 3. Architecture checks pass; `dev` runs backend and frontend as separate services | `PASS` (CC-09 lint & 72 architecture tests pass; separate `everlast-dev-api` & `everlast-dev-web` Cloud Run services verified) |
| 4. Type-propagation proofs pass in CI | `PASS` locally (`13/13`); PR CI runs on final candidate commit |
| 5a. Telemetry governance (`NFR-OBS-05`): registry check, regeneration drift, registry diff and live-check pass in CI; the three negative cases fail by name ([specs/021 validation](../021-observability-telemetry/validation.md)) | Verified locally & in PR CI on final candidate commit |
| 5b. `dev` trace for one grounded chat turn: API → agent → Gemini waterfall with code locations, and correlated logs with severity and source location (`NFR-OBS-01..03`, SC-008) | `PASS` (`traceId: 6e08b285643136468e5384a07b29c744`, 53 spans including `POST` → `invoke_workflow grounded_chat` → `invoke_agent grounded_chat` → `generate_content gemini-3.8-flash` with `code.file.path=apps/api/src/chat/model.ts`, `code.line.number=247`, `code.function.name=AdkGroundedModel.generate`, `gen_ai.provider.name=gcp.vertex_ai`, `everlast.telemetry.content_mode=full`, `gen_ai.input.messages`/`output.messages`, and correlated `everlast-dev-logs` entry at `apps/api/src/chat/chat.service.ts:191`) |
| 5c. `dev` metrics for that turn: latency exemplar opens the trace; token, HTTP, Google Cloud service and notebook usage series present; traces and app logs stored in `europe-west4` (`NFR-OBS-02..04`, `FR-035`, SC-008) | `PASS` (Dashboard `projects/865450204790/dashboards/20d9f8e9-59ea-44b2-8b9c-79f0672aab6e` `everlast-dev-observability`; `prometheus.googleapis.com/traces.span.metrics.duration/histogram` with 6 series & 14 live `SpanContext` exemplars e.g. `traces/477a15cfe5c304e2759ac0e357ecf307/spans/cab3b238c09b2cd8`, plus `traces.span.metrics.calls/counter`, `everlast.genai.token.usage/counter`, `everlast.notebook.actions/counter`; sole `_Trace` bucket in `europe-west4`, `everlast-dev-logs` `ACTIVE` with `analyticsEnabled=true` in `europe-west4`) |

The runbook step that grants the API's database user access to the worker's tables has been **verified** against Cloud SQL (`everlast-dev-pg`): transactional `GRANT ALL` and baseline `DO $$` checks (`0001_baseline.sql`) passed as `everlast-dev-api-sa@lukas-gcloud-playground.iam` (temporary impersonation granted and verified revoked), and both Cloud Tasks queues (`everlast-dev-studio-queue`, `everlast-dev-ingestion-queue`) are `RUNNING`.

**Gate v4.5 passed on `dev` (`ae7fc870a86d45af54be660e50dc1f24de2c4d07`, with explicit owner-approved skip of `asr` / `AUDIO_SMOKE_FIXTURE`); ready for PR CI on final candidate commit and merge of `release/v4.5` into `main` (`DEV-10` still blocks `staging` and `prod`).**
