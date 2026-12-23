# Web (`@everlast-lm/web`)

The Next.js (App Router) frontend single-page application for Everlast LM (`FR-PL-02`, `D26`). It renders the notebook workspace, sources panel, grounded chat with inline citation inspection, notes, Studio artifact viewers, preferences, sign-in flow, and guest invitation onboarding.

It builds as a standalone Node.js server (`output: "standalone"`), runs as its own Cloud Run service, and looks up the API URL at runtime (`API_BASE_URL`) so a single container image serves any environment.

## Purpose and responsibilities

- **Workspace UI:** Three-pane notebook workspace (Sources, Chat, Studio & Notes) plus the home notebook list, sorting, quotas and creation dialogs.
- **Scoped interaction and citation UX:** Maintains the user's active source selection locally per session/notebook, displays citation badges that open the exact passage in the Source Inspector, renders code-execution outputs, and highlights deselected-source boundaries on follow-up turns.
- **Studio and Notes views:** Provides editors and viewers for notes, note-to-source conversion, Source Guides, reports, mind maps (layout + export), data tables, flashcards, quizzes, learning overviews, slide decks, and sanitized SVG infographics.
- **Auth and guest onboarding:** Supports Firebase/Identity Platform authentication and local dev sign-in, plus the `/invite/[[...code]]` redemption flow, disclaimer screen, quota banner, countdown badge, and lazy database wake-up screen (`FR-GA-01..06`).
- **Runtime configuration and CSP:** Delivers `API_BASE_URL` at request time (never baked into the client bundle) and attaches a per-request Content Security Policy with a fresh nonce via [`src/proxy.ts`](src/proxy.ts).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | None. `@everlast-lm/web` is a deployment application, not a shared library. |
| Allowed dependencies | Browser-safe `@everlast-lm/contracts`, `next`, `react`, `react-dom`, `firebase`, and self-hosted fonts (`@fontsource-variable/inter`, `@fontsource-variable/space-grotesk`). |
| Forbidden dependencies | Never imports `@everlast-lm/api`, `@everlast-lm/worker`, `@everlast-lm/render`, `@everlast-lm/db`, `@everlast-lm/cloud`, `@everlast-lm/studio`, `@everlast-lm/notes`, `@everlast-lm/telemetry`, `@everlast-lm/evals`, or `@everlast-lm/testkit` in production (`browser-safe` and `no-cross-app` rules). |
| Security boundary | Enforces strict CSP nonces, `frame-ancestors 'none'`, `object-src 'none'`, and explicit origin allowlists for `API_BASE_URL`, Identity Platform and Google Picker hosts. |
| Build isolation | Contains no backend code, credentials or direct database/cloud clients. `next.config.ts` disables `poweredByHeader`, enables `reactStrictMode`, and disables Next.js auto-generated `agentRules`. |

## Architecture

[`next.config.ts`](next.config.ts) builds a standalone server traced from the repository root and transpiles `@everlast-lm/contracts`. Every non-static request passes through [`src/proxy.ts`](src/proxy.ts), which generates a base64 nonce, builds the `Content-Security-Policy` header using the runtime `API_BASE_URL`, and forwards `x-nonce` to the App Router layout.

### Directory layout

| Path | Responsibility |
| :--- | :--- |
| [`src/app/`](src/app/) | App Router routes (`/`, `/notebook/[id]`, `/invite/[[...code]]`, `/healthz`), root layout, providers, runtime-config boundary and global CSS |
| [`src/components/`](src/components/) | Shared UI primitives (`app-gate`, `confirm-dialog`, `error-state`, `toast`) |
| [`src/features/home/`](src/features/home/) | Notebook dashboard, cards, sorting and quota counter |
| [`src/features/workspace/`](src/features/workspace/) | Workspace shell, header, layout state and hooks |
| [`src/features/sources/`](src/features/sources/) | Source upload/add dialog, Drive picker, status badges, Source Guide card and Source Inspector |
| [`src/features/chat/`](src/features/chat/) | Chat panel, citation badges, search, feedback, follow-up chips, overview, config dialog and code-execution UI |
| [`src/features/notes/`](src/features/notes/) | Notes panel, editor, Markdown toolbar, autosave, assistant bar, saved-response notes and note-to-source conversion |
| [`src/features/studio/`](src/features/studio/) | Studio panel, creation modals, artifact list and viewers (reports, mind maps, tables, flashcards, quizzes, learning overviews, slide decks, infographics, safe SVG) |
| [`src/features/preferences/`](src/features/preferences/) | Theme, emoji picker, settings menu and notebook language selector |
| [`src/features/sign-in/`](src/features/sign-in/) & [`src/features/guest/`](src/features/guest/) | Sign-in screen and guest invite/disclaimer/wake/quota/expired screens |
| [`src/lib/`](src/lib/) | Typed API client, auth clients (Firebase/local), runtime config loader, error messages, formatting, navigation and download helpers |
| [`src/proxy.ts`](src/proxy.ts) | Per-request CSP nonce middleware (excludes `/_next/static`, `/_next/image`, `/favicon.ico`, `/healthz`) |

## Build, run and test

From the repository root:

```sh
pnpm --filter @everlast-lm/web dev
pnpm --filter @everlast-lm/web typecheck
pnpm --filter @everlast-lm/web build
```

Production image (built from the repository root, using [`Dockerfile`](Dockerfile)):

```sh
docker build -f apps/web/Dockerfile -t everlast-web .
```

The container serves `node apps/web/server.js` on port `8080` as user `node`. Unit/component tests live under [`test/`](test/) (`pnpm test:web`) and Playwright browser tests live under [`test/e2e/`](test/e2e/) (`pnpm test:e2e`).

## Related documents

- [Platform rebuild design (`D26`)](../../docs/solution-architecture.md#d26--platform-rebuild-on-nestjs-and-nextjs-2026-12-10)
- [Architecture guardrails (`CC-09`)](../../docs/agent-architecture-guardrails.md)
- [API backend](../api/README.md)
- [Shared contracts](../../packages/contracts/README.md)
