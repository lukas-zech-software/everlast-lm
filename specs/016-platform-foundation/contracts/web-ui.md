# Web UI Contract: Frontend Service (Package 4.5.1)

**SRS IDs**: `FR-PL-02`, `FR-WM-01`, `FR-WM-04`, `FR-UI-01`, `NFR-SEC-02` | **Plan**: [../plan.md](../plan.md)

## Service

- Next.js App Router, `output: "standalone"`; started as `node apps/web/server.js` inside the standalone tree.
- Environment: `API_BASE_URL` (absolute backend URL, read per request, no rebuild), `PORT`, `HOSTNAME`.
- `GET /healthz` → `200 { "status": "ok" }` (route handler, no API call).
- Every page response: `Content-Security-Policy` with a fresh per-request nonce:
  `default-src 'self'; script-src 'self' 'nonce-<n>' 'strict-dynamic'; style-src 'self' 'nonce-<n>';
  img-src 'self' blob: data:; font-src 'self'; connect-src 'self' <API_BASE_URL origin> <Identity Platform hosts>;
  frame-src 'self' https://*.firebaseapp.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'`.
  No inline `style` attributes are rendered, so no `'unsafe-inline'`.
  `frame-src` covers the default auth domain `<project>.firebaseapp.com` (plan I3); a custom
  `IDENTITY_PLATFORM_AUTH_DOMAIN` needs the list extended.

## Routes

| Route | Content |
| :- | :- |
| `/` | signed out: sign-in screen; signed in: notebook home |
| `/notebook/[id]` | signed out: sign-in screen; signed in: workspace shell; direct load and refresh work |

Moving between `/` and `/notebook/[id]` is client-side navigation (no document reload).

## Sign-in screen (`FR-WM-04`, `D22`)

Rendered from `GET /auth/config` → switch over `method.kind` with `assertNever`:

| `kind` | UI |
| :- | :- |
| `local` | email field (`signin-email`) + submit (`signin-submit`); `POST /auth/local/login` |
| `password` | email (`signin-email`), password (`signin-password`), submit; Firebase `signInWithEmailAndPassword` with the trimmed email |
| `oidc` / `saml` | one button (`signin-provider`) → Firebase `signInWithRedirect` |

Always: no sign-up control (no `signup` test ID), `signin-message` says accounts are created by an administrator; failed
sign-in shows "Sign-in failed. Check email and password, or contact your administrator."; `createUser` is never called.
Expired tokens that cannot be refreshed sign the user out to this screen (`FR-024`).

## Notebook home (`FR-WM-01`, `FR-WM-07`)

| Test ID | Behaviour |
| :- | :- |
| `notebook-grid` | cards ordered as returned (`created_at DESC`) |
| `notebook-card` / `card-title` | opens `/notebook/<id>`; title via typed display |
| `card-updated` | `updated_at` via `formatDateTime(iso: string)` |
| `notebook-counter` | `"<used> / <limit> notebooks"` via `formatCount(n: number)` |
| `create-notebook` | "+ New notebook"; disabled at the limit; on success navigates to `/notebook/<id>` and opens Add sources |
| `card-menu` → `card-rename` / `card-delete` | inline rename (`card-title-input`, Enter/blur saves) / delete with `confirm-dialog` (Cancel sends no request) |
| `toast` | error and info messages; envelope `message` shown, never raw JSON |

## Workspace shell (`FR-UI-01`, `FR-WM-01`)

| Test ID | Behaviour |
| :- | :- |
| `home-link` | client navigation to `/` |
| `notebook-title` | editable input; Enter or blur saves; empty/whitespace → toast "Title cannot be empty" and value restored; >100 code points → rejected without truncation; network error → toast containing "previous title was restored" |
| `delete-notebook` | header delete with `confirm-dialog`; success → home |
| `user-profile` | signed-in email/name and sign-out |
| `workspace` | attributes `data-left-collapsed` / `data-right-collapsed` present when collapsed; `data-layout="columns"\|"tabs"` |
| `panel-sources`, `panel-chat`, `panel-studio` | empty-state placeholders |
| `collapse-left` / `expand-left`, `collapse-right` / `expand-right` | independent collapse to a rail, transition `<= 200 ms`, preference persisted in `localStorage` |
| `workspace-tabs`, `tab-sources`, `tab-chat`, `tab-studio` | below 1024 px only |
| `add-sources-modal`, `close-add-sources` | dialog frame (title, close, placeholder; no upload) opened only right after creation |
| `notebook-missing` | "Notebook no longer exists" on a `404`, then automatic return to home |
| `error-state`, `error-retry` | backend unreachable → visible error with retry, never a blank page |

Layout defaults: `>= 1280 px` both side panels open; `1024–1279 px` Studio collapsed; `< 1024 px` tabs. A stored
preference overrides the column defaults.

## API client (`FR-PL-02`, `FR-PL-03`)

`src/lib/api/client.ts` is the only module calling `fetch` (ESLint `no-restricted-globals` elsewhere in
`apps/web/src`). It is parameterised by the contracts' `ENDPOINTS` manifest: `api.call(name, { params, body, headers })`
returns the endpoint's response type and throws `ApiError { status, code, message, requestId }` parsed from the
envelope (`ErrorEnvelopeSchema`), or `ApiUnavailableError` on network failure. It attaches
`Authorization: Bearer <token>` from the `AuthClient` port.
