# Evaluations (`@everlast-lm/evals`)

The evaluation harness and benchmark suite for Everlast LM (`NFR-EVAL-01..04`, `NFR-PERF-01`, `D24`, `D25`). It measures citation-ID validity, deselected-source leakage, semantic citation support, out-of-source rejection, response length, Studio generation quality, and retrieval/latency behavior against synthetic corpora and versioned golden datasets.

## Purpose and responsibilities

- **Deterministic PR gates (`pnpm eval:deterministic`):** Runs locally without cloud credentials to verify citation-ID validity (`NFR-EVAL-02` = 1.0), zero deselected-source leakage (`NFR-EVAL-04` = 0), dataset integrity, Studio gates, and deterministic fixtures.
- **Judged release evaluation (`pnpm eval:judged`):** Runs [`src/cli.ts`](src/cli.ts) (`cli.ts release`) against the fixed stratified 50-case golden sample using real Vertex AI models, embeddings, and judge over a local PostgreSQL database (`TEST_DATABASE_URL`). Exits `2` (`UNAVAILABLE`) when credentials are absent rather than faking a pass.
- **Domain evaluation modules:** Covers multimodal ingestion, audio transcription benchmarks, code-execution performance, Studio structure/active-learning/v4 evaluations, retrieval calibration, latency accounting, and Markdown gate-report generation.
- **Synthetic fixtures:** Stores versioned fixture recipes and manifests under [`fixtures/`](fixtures/) (including [`fixtures/v3/README.md`](fixtures/v3/README.md)).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Role (`D25` / `CC-09`) | Declared **harness package**. Production code (`apps/*` and non-harness `packages/*`) must **never** import `@everlast-lm/evals` (`no-production-harness-import`). |
| Public exports | `.` (`src/index.ts`). |
| Allowed dependencies | May consume declared public exports of workspace packages (including `@everlast-lm/api/testing`, `@everlast-lm/db/testing`, `@everlast-lm/studio/testing`, `@everlast-lm/worker`, `@everlast-lm/testkit`) for end-to-end evaluation. No deep imports or relative escapes. |
| Proportionality (`D24` / `DEV-07`) | Targets single-developer hobby-tier calibration (`< 10%` hallucination, `>= 90%` rejection on the 50-case sample; no multi-hour paid cloud benchmark campaigns). |

## Structure

| Path | Responsibility |
| :--- | :--- |
| [`src/index.ts`](src/index.ts) | Public barrel exporting corpus, dataset, metrics, judge, runner, report and benchmark modules |
| [`src/cli.ts`](src/cli.ts) | Release evaluation CLI (`pnpm eval:judged`; supports `--out`, `--concurrency`, `--smoke`, `--cases`) |
| [`src/corpus.ts`](src/corpus.ts), [`src/dataset.ts`](src/dataset.ts), [`src/deterministic-models.ts`](src/deterministic-models.ts) | Synthetic corpus, stratified golden dataset builder/hashing and deterministic test doubles |
| [`src/runner.ts`](src/runner.ts), [`src/metrics.ts`](src/metrics.ts), [`src/judge.ts`](src/judge.ts), [`src/report.ts`](src/report.ts) | Evaluation runner, deterministic/judged metric calculators, Vertex AI judge and Markdown report writer |
| [`src/studio-*.ts`](src/) | Studio report, structure, active-learning and v4 eval/gate/benchmark helpers |
| [`src/audio-transcription-benchmark.ts`](src/audio-transcription-benchmark.ts), [`src/code-execution-performance.ts`](src/code-execution-performance.ts), [`src/retrieval-calibration.ts`](src/retrieval-calibration.ts), [`src/latency.ts`](src/latency.ts), [`src/response-length.ts`](src/response-length.ts) | Focused performance and quality evaluators |
| [`src/v3-scale-fixture.ts`](src/v3-scale-fixture.ts), [`src/v3-scale-client.ts`](src/v3-scale-client.ts), [`src/security-preflight.ts`](src/security-preflight.ts) | Scale fixture helpers and security preflight check |
| [`fixtures/`](fixtures/) | Versioned fixture manifests (`workspace-isolation.json`, `v3-multimodal/`, [`v3/README.md`](fixtures/v3/README.md)) |

## Commands

From the repository root:

```sh
pnpm --filter @everlast-lm/evals typecheck
pnpm eval:deterministic
pnpm eval:judged -- --smoke   # requires Vertex AI credentials and TEST_DATABASE_URL
```

## Related documents

- [Package 3.4 synthetic fixture ledger](fixtures/v3/README.md)
- [Gate v1 live evaluation report](../../docs/gate-v1-live-evaluation.md)
- [Gate v4 live evaluation report](../../docs/gate-v4-live-evaluation.md)
- [Hobby-tier KPI calibration (`D24`)](../../docs/solution-architecture.md#d24--single-developer-hobby-project-scope--kpi-calibration-2026-11-12)
- [Harness role decision (`D25`)](../../docs/solution-architecture.md#d25--harness-role-for-architecture-enforcement-2026-11-27)
