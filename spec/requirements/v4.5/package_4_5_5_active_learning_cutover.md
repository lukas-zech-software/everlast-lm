# Package 4.5.5 — Active Learning, Visuals & Cut-over

- **Release:** v4.5
- **Goal:** Re-deliver packages 4.1–4.2 (active learning, slide decks and infographics), squash the migrations, deploy the split services to `dev`, pass Gate v4.5 and merge `release/v4.5` into `main`.
- **FRs:** No new FRs; applies `FR-PL-01..03`. Re-delivered: `FR-ST-12`, `FR-ST-13`, `FR-ST-14`, `FR-ST-15`, `FR-ST-16`, `FR-ST-17`.
- **Gate criteria (SRS §5.4):** Gate v4.0 on the local suites, then Gate v4.5 (local and live). See [Gate](#gate).
- **Out of scope:** See [Out of scope](#out-of-scope).

**Cross-package rules:** [Binding scope, roles, lifecycle, quotas and validation](../README.md#binding-cross-package-rules), including [rebuild parity](../README.md#rebuild-parity-v45) and the [integration branch](../README.md#integration-branch-v45).

## Rebuild scope

Behaviour, numeric limits, error cases and gate checks come from the source cards, as recalibrated by SRS §5.4/§5.5 (`DEV-05`, `DEV-07`, `DEV-09`); they are not repeated here.

| FR | Source card (normative behaviour) | Notes |
| :- | :- | :- |
| `FR-ST-12` | [Package 4.1 — `FR-ST-12`](../v4/package_4_1_studio_active_learning_suite.md#fr-st-12--interactive-learning-overviews) |  |
| `FR-ST-13` | [Package 4.1 — `FR-ST-13`](../v4/package_4_1_studio_active_learning_suite.md#fr-st-13--interactive-flashcards-with-chat-explain-trigger) | Gate v4.0 #1 |
| `FR-ST-14` | [Package 4.1 — `FR-ST-14`](../v4/package_4_1_studio_active_learning_suite.md#fr-st-14--interactive-quizzes-with-semantic-grading) | Gate v4.0 #1 |
| `FR-ST-15` | [Package 4.1 — `FR-ST-15`](../v4/package_4_1_studio_active_learning_suite.md#fr-st-15--per-user-learning-progress-tracking--targeted-review) | Gate v4.0 #2 |
| `FR-ST-16` | [Package 4.2 — `FR-ST-16`](../v4/package_4_2_studio_visuals_presentations.md#fr-st-16--studio-slide-decks-with-pptx--pdf-export) | Gate v4.0 #3 |
| `FR-ST-17` | [Package 4.2 — `FR-ST-17`](../v4/package_4_2_studio_visuals_presentations.md#fr-st-17--studio-visual-infographics) |  |

## Package duties

- Apply [`FR-PL-01`](package_4_5_1_platform_foundation.md#fr-pl-01--separate-nestjs-backend-service), [`FR-PL-02`](package_4_5_1_platform_foundation.md#fr-pl-02--separate-nextjs-single-page-frontend) and [`FR-PL-03`](package_4_5_1_platform_foundation.md#fr-pl-03--end-to-end-type-safety--ci-type-propagation-gate) to every endpoint, view, table and contract of this slice, and extend the `FR-PL-03` proof set to at least one type of this slice.
- Port the matching behaviour tests from the `v4.0-legacy` tag before writing code (`CC-02`); a ported test may change only in paths, field names, status codes and error codes (`DEV-08`).
- Follow the [rebuild parity rule](../README.md#rebuild-parity-v45): every intentional behaviour change needs its own `DEV-xx` entry first.
- Squash all migrations into one baseline; from then on migrations append to it.
- Since `D28` (2026-12-14), the deployment, the Gate v4.5 live evaluation and the merge into `main` below run after [package 4.5.7](package_4_5_7_observability_telemetry.md) has merged into `release/v4.5`; the deployment then includes its collector sidecars and the Gate v4.5 #5 checks.
- Deploy in this order: build and push images → drop and recreate the `dev` database from the baseline → apply the `dev` stack → Gate v4.5 live evaluation → merge `release/v4.5` into `main`. Keep the v4.0 image tags for rollback; rolling back also means recreating the `dev` database from the v4.0 migration chain at `v4.0-legacy`, because the v4.5 baseline schema is not v4.0-compatible.
- Infrastructure (design §7.7): new Cloud Run service `everlast-<env>-web` (minimum 0 instances) with a service account that may only write logs; deterministic service URLs; the web origin added to CORS (API and upload bucket) and to Identity Platform authorised domains; `web_image` added to the `dev` variables file kept outside the repository, which every `dev` plan uses.
- Manual step outside IaC, recorded in the deploy notes: add the web origin to the Google OAuth client's authorised JavaScript origins and to any Picker API-key referrer restriction.
- Delegated Drive configuration (found in 4.5.4). `api` and `worker` both need `DELEGATED_OAUTH_CLIENT_SECRET` from a Secret Manager secret that `infra/modules/storage_secrets` does not define yet; without it the worker registers no Drive adapter. `api` also needs `PUBLIC_BASE_URL` (the API origin; redirect URI `<origin>/api/connections/google-drive/callback`, to register on the OAuth client). Service-account rights on `delegated-google-*` secrets: create and read for `api`, read for `worker`. Add the `drive.file` scope on the consent screen (requested by the browser Picker).
- Remove the retired private-benchmark infrastructure variables (`private_benchmark_bridge_enabled`, `private_benchmark_env_vars`) from the modules, stacks and environment files and from the `dev` variables file kept outside the repository (`D27`).
- Since 4.5.1 the root `Dockerfile` builds the worker only and `scripts/start.mjs` refuses `SERVICE_ROLE=api` (exit `64`): switch the `api` Cloud Run service in `infra/modules/compute` to the image built from `apps/api/Dockerfile` (no `SERVICE_ROLE`) and the new `web` service to `apps/web/Dockerfile` ([4.5.1 implementation notes](package_4_5_1_platform_foundation.md)).
- Restore CI's judged eval job, removed in 4.5.1 with the old judged CLI, on the ported runner; until then `scripts/test-cloud-dev.mjs` reports its judged, scale and code-execution steps as `UNAVAILABLE`.
- Port the live-evaluation runner (`scripts/test-cloud-dev.mjs`) to the new API. Implement the Gate v4.5 latency spot checks as plain client-side timing through the public API (`N >= 5`, P95 per `D24`), with no private evidence, signed authorisation, clock calibration or benchmark window (`D27`).

## Gate

Gate v4.0 items 1–3 on the local suites, then **Gate v4.5**:

1. The local automated suites of Gates v1.0–v4.0 pass on the new stack with unchanged thresholds.
2. One live `dev` evaluation runs the stages of the Gate v4.0 live evaluation ([`docs/gate-v4-live-evaluation.md`](../../../docs/gate-v4-live-evaluation.md)) and adds three checks: (a) the judged evals with `NFR-EVAL-01` < 10 % and `NFR-EVAL-03` >= 90 %; (b) latency spot checks with `N >= 5` per item against the `DEV-07` limits (P95, warm state per `DEV-05`, timed on the client through the public API, `D24`/`D27`): chat TTFT <= 10.0 s, Source Guide <= 30.0 s, reports <= 60.0 s, ASR <= 120 s on the 5-minute reference file, sandbox status <= 10.0 s and boot plus execution <= 15.0 s, Mindmap generation <= 60.0 s; (c) a browser smoke test on the deployed web origin: sign in, open a notebook, one grounded chat turn with a citation, open the Google Drive picker.
3. The `FR-PL-01`/`FR-PL-02` architecture checks pass and `dev` runs backend and frontend as separate Cloud Run services.
4. The `FR-PL-03` type-propagation proofs pass in CI.
5. Observability (`NFR-OBS-01..05`, `D28`), delivered by [package 4.5.7](package_4_5_7_observability_telemetry.md#gate): Weaver checks in CI; on `dev`, a trace waterfall with `code.*` attributes and correlated logs for one grounded chat turn, and Cloud Monitoring latency (with exemplar link), token, HTTP, Google Cloud service and notebook usage metrics; checked once by hand and recorded (`D24`).

`FR-PL-04` is not part of Gate v4.5.

## Implementation notes (2026-12-13)

- **Worker wake-up (found here).** The 4.5.1 rebuild lost the Cloud Tasks wake-up: the deployed API would have queued jobs that nothing drained. The API enqueues a drain task again (`FR-SI-01`, `FR-PL-01`).
- **Deployment fixes.** The web image build excludes the Playwright specs; the role pattern of `infra/sql/001_v1_extensions.sql` matched no service account and is corrected.
- **Live runner.** `pnpm test:cloud:dev` runs the Gate v4.0 live stages through the public API, then the judged evals and latency spot checks. Source Guide latency is one of those spot checks. The live `FR-GC-07` response-length measurement has had no runner since the rebuild; the judged report records it as `UNAVAILABLE`. It is not a Gate v4.5 criterion.
- **Owner-run.** Deployment, the live Gate v4.5 evaluation and the merge into `main` follow [`docs/deploy-v4.5-cutover.md`](../../../docs/deploy-v4.5-cutover.md). Gate v4.5 is open until then.

## Out of scope

- Staging and production deployments (`dev` only; staging and production variable files stay valid but are not applied).
- Installable PWA (`FR-PL-04`, package 4.5.6).
- Any v5 feature.
