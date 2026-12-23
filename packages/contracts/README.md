# Contracts (`@everlast-lm/contracts`)

The canonical, browser-safe Zod schema and type library shared across Everlast LM (`C-01`, `C-02`, `C-03`, `D2`, `CC-05`). Every API envelope, domain invariant, numeric/text limit, error shape, and core architectural contract is defined once here and imported by all producers and consumers.

## Purpose and responsibilities

- **Canonical architectural contracts (`C-01..C-03`):**
  - `C-01` (`UnifiedDocumentChunk`) in [`src/document-chunk.ts`](src/document-chunk.ts) — single chunk and locator schema emitted by ingestion and consumed by retrieval, citation validation, and Studio.
  - `C-02` (`ScopedContextProvider`) in [`src/scoped-context.ts`](src/scoped-context.ts) — explicit `Ready` source scope and submission-time `(source_id, revision)` snapshot contract.
  - `C-03` (`StudioGeneratorPlugin`) in [`src/studio.ts`](src/studio.ts) — unified Studio plugin interface and job lifecycle (`Queued → Running → Completed | Failed | Cancelled`).
- **HTTP and domain schemas:** Typed request/response contracts for auth, notebooks, sources, admission, linked imports, chat, chat control, code execution, Source Guides, notes, preferences, connections, Studio artifacts (structure, learning, visuals), guest invitations/quotas, health, viewport, and errors.
- **Shared limits and helpers:** Deterministic Unicode/byte/word limits (`src/text-limits.ts`), UUIDv7 helper (`src/uuid.ts`), exhaustiveness check (`src/assert-never.ts`), and evaluation metric definitions (`src/eval-metrics.ts`).

## Boundaries

| Aspect | Rule |
| :--- | :--- |
| Public exports | Single entrypoint `.` (`src/index.ts`). |
| Allowed dependencies | `zod` only (`contracts-only` architecture rule). Zero workspace dependencies. |
| Forbidden dependencies | No Node.js built-ins, no database/cloud/model SDKs, no deployment apps, no persistence or workflow logic (`browser-safe` and `contracts-only`). |
| Breaking changes | Changing `C-01`, `C-02`, or `C-03` after a release gate requires an SRS amendment, recorded `Dn` decision, migration plan, and updated consumer tests in the same PR. |
| Proof of coupling | Contract changes must propagate to both backend and frontend builds — enforced by type proofs (for example, [`scripts/type-proofs/P2-contract-field-rename.patch`](../../scripts/type-proofs/P2-contract-field-rename.patch)). |

## Module overview

| Area | Files |
| :--- | :--- |
| Core contracts (`C-01..C-03`) | [`document-chunk.ts`](src/document-chunk.ts), [`scoped-context.ts`](src/scoped-context.ts), [`studio.ts`](src/studio.ts) |
| Workspace and sources | [`auth.ts`](src/auth.ts), [`workspace.ts`](src/workspace.ts), [`notebooks.ts`](src/notebooks.ts), [`sources.ts`](src/sources.ts), [`source-admission.ts`](src/source-admission.ts), [`source-import.ts`](src/source-import.ts), [`connections.ts`](src/connections.ts), [`guides.ts`](src/guides.ts) |
| Chat, notes and preferences | [`chat.ts`](src/chat.ts), [`chat-control.ts`](src/chat-control.ts), [`code-execution.ts`](src/code-execution.ts), [`context-planning.ts`](src/context-planning.ts), [`notes.ts`](src/notes.ts), [`preferences.ts`](src/preferences.ts) |
| Studio extensions | [`studio-structure.ts`](src/studio-structure.ts), [`studio-learning.ts`](src/studio-learning.ts), [`studio-visuals.ts`](src/studio-visuals.ts) |
| Guest, ops and shared utilities | [`guest.ts`](src/guest.ts), [`endpoints.ts`](src/endpoints.ts), [`health.ts`](src/health.ts), [`errors.ts`](src/errors.ts), [`text-limits.ts`](src/text-limits.ts), [`viewport.ts`](src/viewport.ts), [`eval-metrics.ts`](src/eval-metrics.ts), [`uuid.ts`](src/uuid.ts), [`assert-never.ts`](src/assert-never.ts) |

## Test and verify

From the repository root:

```sh
pnpm --filter @everlast-lm/contracts typecheck
pnpm test:contract
pnpm type-proofs
```

## Related documents

- [Constitution IV — Architectural Contracts](../../.specify/memory/constitution.md#iv-architectural-contracts)
- [Architecture guardrail rules](../../docs/architecture-rules/README.md)
- [SQL ownership and domain-named contracts (`D31`)](../../docs/solution-architecture.md#d31--sql-ownership-domain-named-contracts-and-merge-gates-2026-12-22)
