# HTTP API Contract: Backend Service (Package 4.5.1)

**SRS IDs**: `FR-PL-01`, `FR-WM-01`, `FR-WM-04`, `FR-WM-07`, `NFR-SEC-01`, `NFR-SEC-02` | **Plan**: [../plan.md](../plan.md)

All schemas live in `packages/contracts` (`auth.ts`, `notebooks.ts`, `health.ts`, `errors.ts`) and are listed in the
`ENDPOINTS` manifest (`endpoints.ts`) that types both the NestJS controllers and the frontend API client. Request
schemas are strict: unknown fields fail validation.

## Common rules

- **Auth**: `Authorization: Bearer <Identity Platform ID token>` on every route not marked public. Missing, malformed,
  forged, expired, revoked or foreign-issuer tokens → `401 Unauthenticated`.
- **Ownership**: on routes with `{notebookId}` the ownership guard runs after authentication and before validation,
  body handling and storage: malformed or unknown ID → `404 NotebookNotFound`; another user's notebook →
  `403 Forbidden`.
- **Envelope**: every error is `{ "error": { "code": AppErrorCode, "message": string, "details"?: object }, "request_id": string }`.
  Responses carry `X-Request-Id`. Messages and details never contain source content, model output or stack traces.
- **Validation**: any schema failure, malformed JSON or title-rule failure → `422 ValidationFailed`,
  `details.issues = [{ "path": (string|number)[], "message": string }]`.
- **Body limit**: JSON bodies above 100 KB → `413 PayloadTooLarge`.
- **Unknown route** (any method, authenticated or not) → `404 NotFound`.
- **CORS**: only the configured frontend origin (`CORS_ORIGIN`) receives `Access-Control-Allow-Origin`; allowed
  request headers `Authorization`, `Content-Type`, `Idempotency-Key`; exposed `X-Request-Id`.
- **Logging**: `5xx` logged once as JSON with `request_id`, method, route and a sanitized cause (error class + code);
  `4xx` never logged at error level.

## Error codes emitted in 4.5.1

| Code | Status | Trigger |
| :- | :- | :- |
| `Unauthenticated` | 401 | auth guard |
| `Forbidden` | 403 | foreign notebook or deletion |
| `NotFound` | 404 | unknown route |
| `NotebookNotFound` | 404 | malformed/unknown/deleted notebook; idempotent replay after deletion |
| `DeletionNotFound` | 404 | malformed/unknown deletion ID |
| `ValidationFailed` | 422 | schema, JSON, title rules, `Idempotency-Key` format |
| `NotebookQuotaExceeded` | 409 | 101st notebook |
| `PayloadTooLarge` | 413 | JSON body > 100 KB |
| `ServiceUnavailable` | 503 | `/readyz` before ready or while draining |
| `InternalError` | 500 | unexpected error (message: `Internal server error`) |

## Public endpoints

| Method & path | Response | Notes |
| :- | :- | :- |
| `GET /healthz` | `200 { "status": "ok" }` | liveness, always |
| `GET /readyz` | `200 { "status": "ready" }` / `503 ServiceUnavailable` | ready only after migrations, `D16` sweeps and `listen` |
| `GET /auth/config` | `200 { "method": SignInMethod }` | see [data-model.md](../data-model.md#sign-in-method-configuration-fr-wm-04-d6) |
| `POST /auth/local/login` | body `{ "email": string }` (trimmed, 3–320 chars, contains `@`) → `200 { "id_token": string }` | registered only when `AUTH_MODE=local`; otherwise `404 NotFound` |

## Notebook endpoints (protected)

| Method & path | Request | Success | Errors |
| :- | :- | :- | :- |
| `GET /api/notebooks` | — | `200 { notebooks: NotebookDto[], notebooks_used, notebook_limit }` (caller's only, `created_at DESC`) | 401 |
| `POST /api/notebooks` | body `{ title?: string }`; header `Idempotency-Key?` (a UUID, as in v4.0; the key column is `UUID` and no migration is added — implementation decision I1) | `201 { notebook: NotebookDto }`; same key → same notebook, `201` | 401, 409 `NotebookQuotaExceeded`, 404 `NotebookNotFound` (replay after delete), 422 |
| `GET /api/notebooks/{notebookId}` | — | `200 { notebook: NotebookDto, quota: NotebookQuota }` | 401, 403, 404 |
| `PATCH /api/notebooks/{notebookId}` | body `{ title: string }` (trimmed, 1–100 code points) | `200 { notebook: NotebookDto }` | 401, 403, 404, 422 |
| `DELETE /api/notebooks/{notebookId}` | — | `202 { deletion_id, status: "Pending" }` | 401, 403, 404 |
| `GET /api/notebooks/{notebookId}/quota` | — | `200 NotebookQuota` | 401, 403, 404 |
| `GET /api/notebook-deletions/{deletionId}` | — | `200 { deletion_id, status }` | 401, 403 (other owner), 404 `DeletionNotFound` |

`NotebookDto = { id, title, created_at, updated_at }` (no `owner_id`).
`NotebookQuota = { notebooks_used, notebook_limit, sources_used, source_limit, max_source_bytes, max_source_words }`.

## Test-only routes (`./testing` entry, never in the production module)

Registered by `createTestApp({ testRoutes: true })` to verify `FR-PL-01` rules that need endpoints from later
packages; re-tested on real endpoints in 4.5.2/4.5.4.

| Route | Verifies |
| :- | :- |
| `GET /api/notebooks/{notebookId}/__test/media` | `Cache-Control: private, no-store`, `Cross-Origin-Resource-Policy: cross-origin`, `Vary: Origin`, per-request auth and ownership (via `applyEmbeddableMediaHeaders`) |
| `POST /api/notebooks/{notebookId}/__test/upload` (raw `application/octet-stream`) | ownership `403` happens before validation and before any body byte is read |
| `GET /api/notebooks/{notebookId}/__test/stream` | an error after the first SSE event ends the stream with `event: error` + `data: { error, request_id }`, no JSON envelope mid-stream |

## Configuration (environment)

| Variable | Rule |
| :- | :- |
| `PORT` | default `8080` |
| `DATABASE_URL` / `PG*` | required |
| `CORS_ORIGIN` | absolute `http(s)` origin; required when `NODE_ENV=production` |
| `AUTH_MODE` | `identity-platform` (default) or `local`; `local` with `NODE_ENV=production` or `K_SERVICE` set → startup fails |
| `IDENTITY_PLATFORM_PROJECT_ID` / `GOOGLE_CLOUD_PROJECT` / `GCP_PROJECT_ID` | required in `identity-platform` mode |
| `IDENTITY_PLATFORM_API_KEY` (required in `identity-platform` mode), `IDENTITY_PLATFORM_AUTH_DOMAIN` (default `<project>.firebaseapp.com`), `IDENTITY_PLATFORM_PROVIDER_ID` (default `oidc.corporate`), `IDENTITY_PLATFORM_TENANT_ID` | public sign-in configuration returned by `GET /auth/config` |
| `IDENTITY_CHECK_REVOCATION` | revocation check on unless `false` (v4.0 default) |
| `MAX_SOURCES_PER_NOTEBOOK` (alias `QUOTA_MAX_SOURCES_PER_NOTEBOOK`) | integer 50–300, default 50; anything else stops startup |
