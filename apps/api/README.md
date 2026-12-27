# API (`@everlast-lm/api`)

The NestJS backend service for Everlast LM (`FR-PL-01`, `D26`). It is the single HTTP/SSE API that authenticates callers, enforces notebook authorization and quotas, coordinates grounded chat, manages sources, notes, preferences and Studio requests, and dispatches durable background work to the worker.

It runs as its own Cloud Run service in `europe-west4`, scales to zero, and contains no frontend code or build output.

## Purpose and responsibilities

- **Transport and security boundary:** Parses and validates HTTP requests (`StandardSchemaValidationPipe`), maps errors through a single `ErrorEnvelopeFilter`, assigns request IDs, enforces strict CORS allowlisting and 100 KB JSON body limits, and attaches security headers (`Cache-Control: no-store`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer`).
- **Authentication and authorization:** Supports Identity Platform (OIDC/SAML) tokens in cloud environments and a local issuer in `AUTH_MODE=local`. Enforces owner-only notebook isolation (`v1–v5`) and server-side guest session/quota checks (`FR-GA-01..06`, `D32`).
- **Grounded chat and verification:** Pins the caller's explicit `(source_id, revision)` scope (`C-02`), retrieves passages via PostgreSQL full-text search and `pgvector`, runs the ADK-backed chat model, buffers and verifies citation IDs before publishing the answer text (`D13`), and streams progress events over SSE.
- **Notebook and source workflows:** Manages notebooks, deletions, atomic source slot reservation, capability-URL media streaming, Drive OAuth/webhook connections, Source Guides, user/notebook preferences, notes (including note-to-source conversion), and code-execution chat turns.
- **Studio orchestration:** Handles Studio artifact creation, listing, drilldowns, explain actions, quiz grading, report suggestions, visual/data exports (`.pptx`, `.pdf`, SVG, spreadsheets), and outbox dispatch for durable worker jobs (`C-03`).
- **Guest access lifecycle:** Hosts guest invitation redemption, disclaimer acceptance, lazy Cloud SQL wake-up checks, and OIDC-protected idle-check endpoints for auto-pausing an idle database.
- **Telemetry and readiness:** Preloads [`@everlast-lm/telemetry`](../../packages/telemetry/README.md) before application startup so HTTP, Express and PostgreSQL calls are instrumented; exposes `/healthz` and `/readyz` (never 200 before the server listens and startup sweeps finish).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | Only `./testing` (`src/testing/index.ts`) is exported, strictly for test and evaluation harnesses (`D25`). Production packages and other apps must not import `@everlast-lm/api`. |
| Allowed dependencies | `@everlast-lm/contracts`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@everlast-lm/notes`, `@everlast-lm/studio`, `@everlast-lm/telemetry`, plus NestJS, ADK, `@google/genai`, `exceljs`, `google-auth-library`, `zod`. |
| Forbidden dependencies | Never imports `@everlast-lm/web`, `@everlast-lm/render`, `@everlast-lm/evals`, or `@everlast-lm/testkit` in production. `@everlast-lm/worker` is listed only under `devDependencies` for tests. |
| SQL and persistence | Controllers own HTTP concerns; services own multi-step use cases, authorization, cancellation and job coordination; SQL and transaction mechanics live in [`@everlast-lm/db`](../../packages/db/README.md) (`D31`). |
| Execution placement | Keeps frontend serving out of the API (`apps/web` is a separate Cloud Run service) and keeps heavy document/audio conversion out of the API (`apps/worker` and `apps/render` handle it). |

## Architecture

[`src/main.ts`](src/main.ts) loads and validates environment configuration via [`src/config/api-config.ts`](src/config/api-config.ts), calls `createApp()` in [`src/bootstrap.ts`](src/bootstrap.ts), and calls `startListening()` so `/readyz` flips only after migrations, restart sweeps and socket binding complete.

[`src/app.module.ts`](src/app.module.ts) is the composition root. It wires configuration, telemetry, database lifecycle (including optional lazy database mode when guest access and Cloud SQL lifecycle control are active), cloud adapters, guest services, lifecycle restart sweeps, and feature modules. Tests and harnesses replace ports solely through `AppOverrides` via `@everlast-lm/api/testing`.

### Feature modules

| Module / directory | Responsibility |
| :--- | :--- |
| [`src/auth/`](src/auth/) | Token verification (`identity-platform` or `local`), `AuthGuard`, and identity helpers |
| [`src/config/`](src/config/) | Environment parsing and validation (`ApiConfig`, fail-fast startup) |
| [`src/database/`](src/database/) | Database pool/Kysely lifecycle and lazy wake-up integration |
| [`src/cloud/`](src/cloud/) | DI wiring for storage, Vertex AI, Drive OAuth and job notification ports |
| [`src/common/`](src/common/) | Request ID middleware, error envelope filter, JSON body limits, SSE helpers, decorators |
| [`src/health/`](src/health/) & [`src/lifecycle/`](src/lifecycle/) | Liveness/readiness probes and startup restart sweeps |
| [`src/telemetry/`](src/telemetry/) | Cloud Logging JSON `NestLogger` adapter and telemetry wiring |
| [`src/notebooks/`](src/notebooks/) | Notebook CRUD, ownership guard, quota summary, and deletion endpoints |
| [`src/sources/`](src/sources/) & [`src/source-guides/`](src/source-guides/) | Source admission/management, Source Guide generation, topic icons and sweeps |
| [`src/media/`](src/media/) & [`src/connections/`](src/connections/) | Signed revision-bound media streaming, Drive OAuth state and webhooks |
| [`src/chat/`](src/chat/) & [`src/chat-control/`](src/chat-control/) | Scoped grounded chat, draft citation verifier, code-execution turns, charts, feedback, overviews, follow-ups |
| [`src/notes/`](src/notes/) | Note CRUD, note assistant, and note-to-source conversion |
| [`src/preferences/`](src/preferences/) | User and notebook preferences plus effective output language resolution |
| [`src/studio/`](src/studio/) | Studio artifact endpoints, drilldowns, explain, quiz grader, report suggestions, and exports |
| [`src/guest/`](src/guest/) | Guest invitations, disclaimer, quota reservation/settlement, database wake-up and idle-check endpoints |
| [`src/testing/`](src/testing/) | Harness-only `createTestApp()`, deterministic models and `TestOnlyModule` (never passed in production) |

## Configuration highlights

Configuration is validated at startup by `loadApiConfig()` in [`src/config/api-config.ts`](src/config/api-config.ts). Notable variables include `PORT` (default `8080`), `AUTH_MODE` (`identity-platform` or `local`), `CORS_ORIGIN` (required in production), `MAX_SOURCES_PER_NOTEBOOK`, `DATABASE_URL` / `PG*`, `GUEST_ACCESS_ENABLED`, `CLOUD_SQL_INSTANCE_NAME`, and `OTEL_EXPORTER_OTLP_ENDPOINT`.

## Build, run and test

From the repository root:

```sh
pnpm --filter @everlast-lm/api typecheck
pnpm --filter @everlast-lm/api build
pnpm --filter @everlast-lm/api start
```

Production image (built from the repository root, using [`Dockerfile`](Dockerfile)):

```sh
docker build -f apps/api/Dockerfile -t everlast-api .
```

The container runs `node --enable-source-maps --import ./packages/telemetry/src/register.ts apps/api/dist/main.js` as the unprivileged `node` user. Tests live under [`test/`](test/) and are run via root Vitest projects (`pnpm test:unit`, `pnpm test:integration`).

## Related documents

- [Platform rebuild design (`D26`)](../../docs/solution-architecture.md#d26--platform-rebuild-on-nestjs-and-nextjs-2026-12-10)
- [Observability architecture (`D28`)](../../docs/solution-architecture.md#d28--observability-architecture-opentelemetry-sidecar-2026-12-14)
- [SQL ownership and domain-named contracts (`D31`)](../../docs/solution-architecture.md#d31--sql-ownership-domain-named-contracts-and-merge-gates-2026-12-22)
- [Guest invitation and lazy wake-up (`D32`)](../../docs/solution-architecture.md#d32--guest-invitation-lazy-wake-up-idle-auto-pause--atomic-quota-architecture-2026-12-21)
- [Architecture guardrails (`CC-09`)](../../docs/agent-architecture-guardrails.md)
