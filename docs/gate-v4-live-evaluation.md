# Gate v4.0 Evaluation & Release Clearance (v4.0 — Active Learning Suite & Visuals / Presentations)

**Release Decision: `Gate v4.0 = PASS` (`CLEARED` against Google Cloud `dev` environment on 2026-12-09; `v5.0` implementation is UNBLOCKED).**  
Per project-owner directive (`2026-12-09`), there is no production environment and will never be one; formal Gate v4.0 release acceptance is evaluated directly against the deployed Google Cloud `dev` environment (`everlast-dev-api` / `everlast-dev-worker` / `everlast-dev-pg`, `lukas-gcloud-playground`, `europe-west4`).

## Scope

Release `v4.0` implements **Package 4.1 (`014-studio-active-learning-suite`)** and **Package 4.2 (`015-studio-visuals-presentations`)**:

- **Gate v4.0 #1 (`FR-ST-12`..`FR-ST-15`, `NFR-EVAL-02`, `NFR-EVAL-04`, `NFR-SEC-01`)**: Active Learning quality, semantic short-answer grading equivalence, prompt-injection blocking, server-side Explain `S_aktiv` guard (`409 SupportingSourcesRequired`), `1.000` citation precision, and `0` unselected-source leakage.
- **Gate v4.0 #2 (`FR-ST-13`, `FR-ST-14`, `FR-ST-15`)**: PostgreSQL `learning_progress` persistence (`0013_studio_active_learning.sql`), multi-session mastery retention, `Review missed` filtering, and confirmed reset.
- **Gate v4.0 #3 (`FR-ST-16`, `FR-ST-17`, `D8`/`DEV-02`, `D9`, `NFR-SEC-02`, `NFR-EVAL-02/04`)**:
  - **Slide Decks (`FR-ST-16`)**: 5 layouts (`title`, `two_column`, `key_metric_callout`, `comparison_table`, `diagram_chart`), `5..20` slides (default `10`), `0..2,000` trimmed Unicode code point `focus_prompt` rejection without truncation, `<= 5` bullets per slide x `<= 15` words per bullet with overflow routed into `speaker_notes`, editable OOXML `.pptx` text shapes + linked `notesSlide` speaker notes (macro-free, zero external links), and valid 16:9 multi-page `.pdf` verified with `pdfjs-dist`. Google Slides export remains explicitly deferred (`D8` / `DEV-02`).
  - **Visual Infographics (`FR-ST-17`, `D9`)**: 5 styles (`auto`, `process_flow`, `comparison`, `metrics_summary`, `architecture_diagram`), `0..1,000` trimmed Unicode code point `focus_prompt` rejection without truncation, deterministic crisp vector SVG with dynamic wrapping and height expansion (zero clipping or overlap), `"AI-generated · Illustration"` label, cited source badges, `.svg` and 2x Canvas `.png` export, safe DOM mounting without `innerHTML`, and zero partial exports on `Failed` rows.

## Deterministic & Automated Verification (`pnpm eval:deterministic`, Integration, & Playwright E2E)

| Gate | Suite / Command | Observed Evidence | Status |
| :--- | :--- | :--- | :--- |
| Gate v4.0 #1 | `pnpm eval:deterministic` (`packages/evals/src/studio-active-learning-eval.ts`) + Playwright (`apps/web/test/studio-active-learning.spec.ts`) | Citation precision `1.000`, unselected leakage `0`, semantic equivalence (`"0.2 GB (200 MB)"` == `"200 megabytes"`) `true`, prompt-injection blocked `true`, Explain scope guard `true` | PASS (Local under `D24`/`DEV-07`) |
| Gate v4.0 #2 | PostgreSQL integration (`packages/db/test/studio-active-learning.integration.test.ts`, `apps/api/test/studio-active-learning.test.ts`) + Playwright (`apps/web/test/studio-active-learning.spec.ts`) | Cross-reload `learning_progress` persistence (`3 mastered, 2 needing review`), `Review missed` filter (`Q2`, `Q4`), and confirmed reset verified | PASS (Local under `D24`/`DEV-07`) |
| Gate v4.0 #3 | `pnpm eval:deterministic` (`packages/evals/src/studio-v4-eval.ts`) + Playwright (`apps/web/test/studio-visuals.spec.ts`) + API/Worker/Render tests | 8-slide deck across active sources, `.pptx` ZIP/XML + `notesSlide1..8.xml` (`sanitizeOoxml` clean), 8-page `960x540` 16:9 `.pdf` (`pdfjs-dist`), `process_flow` D9 `.svg` & 2x `.png`, Failed Retry without export, `everlast-render` private `studio` namespace | PASS (Local under `D24`/`DEV-07`) |
| Monorepo Regression | `ARCHITECTURE_BASE_REF=origin/main pnpm lint`, `check-kpi-sanity.mjs --include-specs --strict`, `pnpm test:contract` (`19/19` files, `278` tests), `pnpm test:unit` (`72/72` files, `607` tests), `pnpm test:integration` (`152` passed files, `888` tests), `pnpm test:e2e` (`70/70` Chromium E2E tests) | Zero lint/type/architecture/KPI findings; `88` exact legacy `T035` exceptions preserved | PASS |

## Live Cloud `dev` Acceptance Verification (2026-12-09)

- **Target Environment**: `https://everlast-dev-api-gcg54kljxa-ez.a.run.app` (`lukas-gcloud-playground`, `europe-west4`)
- **Deployed Commit & Container Image**: `fa58d1c` (`europe-west4-docker.pkg.dev/lukas-gcloud-playground/everlast-dev-containers/everlast:fa58d1c`, Cloud Build `3db7d468-cbe7-418f-b2b8-742a4f78a0e0`)
- **Live Cloud Run Revisions**: `everlast-dev-api-00020-hgz` (`--max-instances=1 --no-cpu-throttling`, `MIGRATE_ON_START=true`, migrations `0001`–`0014` applied on `everlast-dev-pg`) and `everlast-dev-worker-00014-rvv`
- **Window**: `2026-12-09T14:54:27.979Z` → `2026-12-09T14:55:40.932Z` (all 8 stages passed in ~73s with zero retries; ephemeral test notebook & Identity Platform user cleaned up afterward, `everlast-dev-pg` paused back to `NEVER`)
- **Fixes Verified Live**:
  - `@everlast-lm/cloud` runtime `zod` dependency declared in `packages/cloud/package.json` for `--prod` container startup (`a536809`).
  - Studio `gemini-3.8-flash` calls wired with `useJsonSchema: true` (`responseJsonSchema`) and `timeoutMs: 120_000` (`fa58d1c`), eliminating Vertex EU `504 DEADLINE_EXCEEDED` on `responseSchema`.

| Gate / Stage | Live `dev` Verification | Observed Result | Status |
| :--- | :--- | :--- | :--- |
| Boot & Auth | `GET /readyz`, `GET /auth/config`, ephemeral Identity Platform user sign-in (`RS256`) | `/readyz` `200` (`{"status":"ready"}`), `/auth/config` `200`, RS256 ID token verified | **PASS** |
| Worker Ingestion | `POST /sources/text` (`Source A` + `Source B` decoy `ZEBRA_CANARY_94821`) via `everlast-dev-worker` & Cloud Tasks | Both sources reached `Ready` in Cloud SQL + pgvector | **PASS** |
| Gate v4.0 #1 (`FR-ST-12`..`15`) | Live Vertex AI `flashcards`, `quiz` (grading + prompt-injection rejection), `learning_overview`, and `explain` `S_aktiv` guard | Flashcards `3` cards (`precision=1.000`, `leakage=0`, Explain `409 SupportingSourcesRequired` when deselected / `200` when active); Quiz graded (`injectionBlocked=true`, `correctMastered=true`, `precision=1.000`, `leakage=0`); Learning Overview `3` modules (`precision=1.000`, `leakage=0`) | **PASS** |
| Gate v4.0 #2 (`FR-ST-13`..`15`) | Cloud SQL `learning_progress` persistence & confirmed reset | `GET /progress` persisted `2` attempts (`mastered`) across calls; `POST /progress/reset` (`confirm: true`) cleared `item_states_json` | **PASS** |
| Gate v4.0 #3 (`FR-ST-16`, `FR-ST-17`) | Live Vertex AI `slide_deck` + `.pptx`/`.pdf`/`google_slides` exports & `infographic` (`process_flow`, D9 SVG/PNG) | `5`-slide deck (`precision=1.000`, `leakage=0`): valid `.pptx` (`17,913` bytes, `slide1..5.xml` + `notesSlide1..5.xml`), valid `5`-page `960x540` 16:9 `.pdf` (`6,931` bytes via `pdfjs-dist`), `google_slides` rejected `422` (`D8`/`DEV-02`); `process_flow` infographic SVG (`7,019` chars, `"AI-generated"` label) + PNG scene (`scale=2`) | **PASS** |
| Chat Regression | `POST /chat/turns` SSE scoped to `Source A` | HTTP `200` SSE `final` event with `0` decoy leakage | **PASS** |

## Live Cloud & External Runtime Disclosure (Local Offline vs. Live `dev`)

- **Live Vertex LLM Release Sample (`pnpm eval:judged`)**: Remains **UNAVAILABLE** in offline local CI without credentials, whereas live Vertex AI Studio (`gemini-3.8-flash`), Embeddings, Identity Platform, Cloud Storage, Cloud Tasks, and Cloud SQL execution for `v4.0` were verified directly against `dev` above.
- **Headless LibreOffice (`soffice`) Binary Conversion**: `UNAVAILABLE` on the local macOS development host (`/Applications/LibreOffice*` and `soffice` binary not installed). Local & API `.pdf` slide exports use deterministic 16:9 PDF 1.4 generation verified via `pdfjs-dist`, while `apps/render/src/main.ts` enforces private `notebooks/{notebookId}/studio/{artifactId}/...` namespace isolation and macro stripping for Cloud Run `everlast-render` deployments (`NFR-SEC-02`).
- **Google Slides Export**: Intentionally deferred per `D8` / `DEV-02`; requests for `format: "google_slides"` return `422 ValidationError` and no UI button is rendered.
