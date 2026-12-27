# Cloud (`@everlast-lm/cloud`)

Shared Google Cloud and enterprise Gemini adapters for Everlast LM (`NFR-SEC-01`, `D3`, `D23`). It wraps object storage (GCS and local filesystem), Vertex AI / Gemini configuration, embeddings, OCR, structured JSON generation, Cloud SQL lifecycle control, guest-gate metadata storage, topic-emoji selection, and redacted failure logging.

## Purpose and responsibilities

- **Object storage abstraction:** Defines `ObjectStorage` (`src/storage.ts`), implements Google Cloud Storage (`src/gcs.ts`), and selects GCS or local filesystem storage from environment configuration (`src/factory.ts`).
- **Enterprise Gemini and Vertex AI:** Resolves approved enterprise model tiers and EU/approved regional endpoints (`src/gemini-config.ts`), provides `VertexEmbedder` and offline `HashingTestEmbedder` (`src/embeddings.ts`), OCR engine (`src/ocr.ts`), and schema-validated structured generation (`src/structured-generation.ts`).
- **AI usage attribution:** Carries per-request/guest AI usage context across asynchronous model calls (`src/ai-usage-context.ts`).
- **Guest gate and Cloud SQL lifecycle:** Manages GCS-backed guest invitation manifests, revocation markers and idle activity watermarks (`src/guest-gate-storage.ts`), plus Cloud SQL Admin API start/stop control (`src/sql-lifecycle.ts`) for idle auto-pause and lazy wake-up (`D32`).
- **Safe failure logging:** Exports `logFailure` (`./log`) to record structured operational errors without leaking credentials or document content in standard mode (respecting `D29` development content mode).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | Declared explicitly in `package.json`: `.`, `./index`, `./storage`, `./gcs`, `./factory`, `./embeddings`, `./ocr`, `./log`, `./topic-emoji`. |
| Allowed dependencies | `@everlast-lm/contracts`, `@everlast-lm/telemetry`, `@google-cloud/storage`, `@google/genai`, `google-auth-library`, `zod`. |
| Forbidden dependencies | Must never import `apps/*`, `@everlast-lm/db`, or browser UI code. No consumer/developer API keys for company data (`NFR-SEC-01`). |
| Residency and endpoints | Defaults to enterprise Google Cloud / Vertex AI endpoints with contractual no-training guarantees (`NFR-SEC-01`, `D23`). |

## Structure

| File | Responsibility |
| :--- | :--- |
| [`src/index.ts`](src/index.ts) | Root export barrel for storage, embeddings, OCR, Gemini config, structured generation, AI usage, SQL lifecycle and guest-gate storage |
| [`src/storage.ts`](src/storage.ts), [`src/gcs.ts`](src/gcs.ts), [`src/factory.ts`](src/factory.ts) | `ObjectStorage` port, GCS adapter and environment-driven local/GCS factory |
| [`src/gemini-config.ts`](src/gemini-config.ts) | Enterprise Gemini/Vertex AI endpoint and model-role configuration |
| [`src/embeddings.ts`](src/embeddings.ts) | `VertexEmbedder` and offline `HashingTestEmbedder` |
| [`src/ocr.ts`](src/ocr.ts) | OCR engine abstraction and provider factory |
| [`src/structured-generation.ts`](src/structured-generation.ts) | Enterprise structured JSON output generator with timeouts and schema support |
| [`src/ai-usage-context.ts`](src/ai-usage-context.ts) | AsyncLocalStorage context propagating guest AI quota/usage metadata |
| [`src/sql-lifecycle.ts`](src/sql-lifecycle.ts) | Cloud SQL instance start/stop controller for lazy wake-up and idle auto-pause |
| [`src/guest-gate-storage.ts`](src/guest-gate-storage.ts) | GCS-backed manifest, revocation markers and activity watermark (`D32`) |
| [`src/topic-emoji.ts`](src/topic-emoji.ts) | Topic emoji helper/selector |
| [`src/log.ts`](src/log.ts) | Structured, content-safe failure logger (`./log`) |

## Build and test

From the repository root:

```sh
pnpm --filter @everlast-lm/cloud typecheck
pnpm --filter @everlast-lm/cloud test
```

## Related documents

- [Guest invitation, lazy wake-up and auto-pause (`D32`)](../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)
- [Owner-approved Gemini EU processing exception (`D23`)](../../docs/solution-architecture.md#d23--owner-approved-gemini-eu-processing-exception-2026-11-11)
- [Telemetry package (`@everlast-lm/telemetry`)](../telemetry/README.md)
