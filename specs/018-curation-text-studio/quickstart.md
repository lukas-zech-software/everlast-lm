# Quickstart: Validate Package 4.5.3 (Curation & Text Studio)

**SRS IDs**: `Gate v2.0` (local), `FR-PL-01..03`, `NFR-EVAL-02/04` | **Plan**: [plan.md](plan.md)

## Prerequisites

- Worktree `.worktrees/018-curation-text-studio` on branch `018-curation-text-studio`; `pnpm install`.
- Local PostgreSQL with `pgvector`: `pnpm db:test:up` (as for 4.5.2 integration tests).
- No cloud credentials: every model is a deterministic double (`D24`/`DEV-07`; live runs are package 4.5.5).

## Run

| Step | Command | Expected |
| :- | :- | :- |
| Migrate + types | `pnpm db:migrate && pnpm db:types:check` | `0015_v45_curation` applied; committed generated types match the schema |
| Studio package | `pnpm vitest run packages/studio` | moved engine and generator tests pass ([contracts/studio-package.md](contracts/studio-package.md)) |
| API | `pnpm vitest run apps/api` | ported preference, guide, overview, follow-up, feedback, notes, assistant, studio tests pass ([contracts/http-api.md](contracts/http-api.md)) |
| DB integration | `pnpm test:integration` | repositories, idempotency, quota, admission, restart sweeps |
| Web components | `pnpm test:web` | home, preferences, guide card, chat control, notes, studio components ([contracts/web-ui.md](contracts/web-ui.md)) |
| Gate v2.0 evals | `pnpm eval:deterministic` (includes `source-guide-gate`, `notes-roundtrip`, `studio-reports-gate`) | #1 guide triggered and non-blocking; #2 round trip cites the note-source; #3 `4/4` reports valid; `citation_precision = 1.0`, `scoping_leakage_count = 0` |
| E2E | `pnpm test:e2e` | `workspace-comfort`, `source-guide`, `chat-control`, `notes-roundtrip`, `studio-reports` journeys pass on two servers |
| Type proofs | `pnpm type-proofs` | P0–P9 pass in `≤ 5 min` ([contracts/type-proofs.md](contracts/type-proofs.md)) |
| Architecture | `pnpm test:architecture && pnpm check:architecture && pnpm check:architecture-artifacts` | `0` findings, `0` exceptions; no `apps/*` → `apps/*` production edge |
| Spec & scripts | `pnpm check:specs && pnpm check:kpi-sanity && pnpm test:scripts` | pass |

## Manual smoke (optional)

1. `pnpm dev` (API + web with doubles); create a notebook, upload a text source, open the inspector: the Source
   Guide card appears; click a topic chip.
2. Ask a question, `Save to note`, `Clear chat`, convert the note, select only it, ask again: answer cites the note-source.
3. Generate a Briefing Doc; open it; `Convert to source`.
4. Switch theme and output language; reload: both persist; no theme flash.

## Results (2026-12-12, [018-curation-text-studio] T087, local, branch `018-curation-text-studio`)

| Suite | Command | Result |
| :- | :- | :- |
| Type proofs | `pnpm type-proofs` | P0–P9 PASS in `64 s` (`≤ 300 s`); P2 rebased onto `NotebookCoreDtoSchema` |
| Unit | `pnpm test:unit` | 45 files / 225 passed |
| DB integration | `pnpm test:integration` | 120 files / 920 passed, 2 skipped (`TEST_DATABASE_URL` set) |
| Web components | `pnpm test:web` | 28 files / 142 passed |
| Gate v2.0 evals | `pnpm eval:deterministic` | 20 files / 94 passed; `source-guide-gate` (#1), `notes-roundtrip` (#2, leakage 0, precision 1.0), `studio-reports-gate` (#3) green |
| E2E | `pnpm test:e2e` | 41 passed on two servers (incl. `workspace-comfort`, `source-guide`, `chat-control`, `notes-roundtrip`, `studio-reports`) |
| Scripts | `pnpm test:scripts` | 28 passed |
| Architecture | `pnpm test:architecture`, `pnpm check:architecture`, `check:architecture-artifacts --base-ref origin/release/v4.5` | 72 passed; 0 findings, 0 exceptions; 0 findings |
| Spec & KPI | `node scripts/check-spec-integrity.mjs`, `pnpm check:kpi-sanity` | pass; 0 failures, 0 warnings |

Load-sensitive cases seen once during development and green in these full runs: `notes-assistant` "a comparison
source deleted mid-run publishes nothing" and `notes-quota` "two concurrent conversions at 49/50".
