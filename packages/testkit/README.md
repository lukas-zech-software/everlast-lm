# Testkit (`@everlast-lm/testkit`)

Test-only fixture builders, HTTP/Google test doubles, and the OpenTelemetry test harness for Everlast LM (`CC-02`, `CC-09`, `D25`). It must never be imported by production code.

## Purpose and responsibilities

- **Synthetic document and media builders:** Deterministically generate valid PDFs (`./pdf-builder`), OOXML `.docx`/`.pptx` archives (`./ooxml-builder`), multimodal fixtures (`./multimodal-fixtures`), Studio structure fixtures (`./studio-structure-fixtures`), and code-execution fixtures (`./code-execution-fixtures`).
- **Live fixture guards (`./live-fixtures`):** Helpers and environment assertions (such as `assertDevOnlyEnvironment`) ensuring live/cloud tests run only against designated development environments.
- **Google HTTP double (`./google-double`):** Local stub/double for Google endpoints used in integration and telemetry tests.
- **Telemetry harness (`./telemetry`):** Captures spans and metrics in memory (including raw vs. filtered copies so privacy filters cannot blind assertions).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | Declared explicitly in `package.json`: `./pdf-builder`, `./ooxml-builder`, `./multimodal-fixtures`, `./studio-structure-fixtures`, `./code-execution-fixtures`, `./live-fixtures`, `./telemetry`, `./google-double`. |
| Production ban | Strictly test/harness only (`no-production-testkit` rule). No production dependency edge or production import from `apps/*` or `packages/*` is allowed. |
| Allowed dependencies | `@everlast-lm/contracts`, `@everlast-lm/telemetry`, OpenTelemetry API/SDK packages, `undici`. |
| Forbidden dependencies | Never imports `apps/*`, `@everlast-lm/db`, `@everlast-lm/cloud`, or model SDKs. |

## Files

| File | Export | Responsibility |
| :--- | :--- | :--- |
| [`src/pdf-builder.ts`](src/pdf-builder.ts) | `./pdf-builder` | Deterministic synthetic PDF generator |
| [`src/ooxml-builder.ts`](src/ooxml-builder.ts) | `./ooxml-builder` | Deterministic synthetic DOCX/PPTX archive builder |
| [`src/multimodal-fixtures.ts`](src/multimodal-fixtures.ts) | `./multimodal-fixtures` | Multimodal ingestion fixtures |
| [`src/studio-structure-fixtures.ts`](src/studio-structure-fixtures.ts) | `./studio-structure-fixtures` | Mind map / data table Studio fixtures |
| [`src/code-execution-fixtures.ts`](src/code-execution-fixtures.ts) | `./code-execution-fixtures` | Code-execution sandbox fixtures |
| [`src/live-fixtures.ts`](src/live-fixtures.ts) | `./live-fixtures` | Dev-only environment guards and live test helpers |
| [`src/telemetry.ts`](src/telemetry.ts) | `./telemetry` | In-memory span/metric capture harness |
| [`src/google-double.ts`](src/google-double.ts) | `./google-double` | Test double for outbound Google requests |

## Verify and test

From the repository root:

```sh
pnpm --filter @everlast-lm/testkit typecheck
pnpm test:unit
```

## Related documents

- [Architecture rule: `no-production-testkit`](../../docs/architecture-rules/no-production-testkit.md)
- [Telemetry package (`@everlast-lm/telemetry`)](../telemetry/README.md)
- [Evaluations harness (`@everlast-lm/evals`)](../evals/README.md)
