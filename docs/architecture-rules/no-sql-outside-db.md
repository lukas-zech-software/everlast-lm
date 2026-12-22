# Rule: `no-sql-outside-db`

| Property | Value |
| --- | --- |
| **Rule ID** | `no-sql-outside-db` |
| **Category** | Package role |
| **Authority** | Constitution IV / `CC-09`, [Agent Architecture Guardrails](../agent-architecture-guardrails.md), [`D31`](../solution-architecture.md#d31--sql-ownership-domain-named-contracts-and-merge-gates-2026-12-22) |
| **Inspected Surfaces** | Production TS/JS files outside `@everlast-lm/db`, `@everlast-lm/evals` and `@everlast-lm/testkit` |
| **Implementation** | [`no-sql-outside-db.mjs`](../../scripts/architecture/rules/no-sql-outside-db.mjs) |
| **Index** | [Architecture Rules Index](README.md) |

## Purpose & Rationale

Persistence adapters own SQL and transaction mechanics (Constitution IV). A query written in an application bypasses the
repository's ownership checks, typed mappers and generated table types.

## Detection Logic

Evaluated on the syntax tree of each production source file (`checkSourceFile`). It reports:

- a string or template literal passed to `.query()` that starts with a SQL keyword, in any letter case;
- any other literal shaped like a statement in upper-case SQL, for example a query kept in a constant;
- Kysely statement builders: `selectFrom`, `insertInto`, `updateTable` and `deleteFrom`.

Test files and the harness packages are exempt because they seed and inspect the database directly.

**Limits.** The rule does not follow data flow. It misses lower-case SQL kept in a variable and statements assembled from
fragments. Reviews still check who owns a query.

## Fingerprinting & Exception Semantics

- Fingerprints the source text of the reported call or literal.
- Zero exceptions.

## Examples

**Invalid (`apps/worker/src/job.ts`):**

```ts
await pool.query("SELECT owner_id FROM notebooks WHERE id = $1", [notebookId]);
```

**Valid (`apps/worker/src/job.ts`):**

```ts
import { createDatabase, findNotebookOwner } from "@everlast-lm/db";

await findNotebookOwner(createDatabase(pool), notebookId);
```

## ESLint Feasibility & Existing Plugin Comparison

A local ESLint rule could apply the same syntax checks. The standalone checker already provides the package roles, the
harness exemptions and the required CI check, so the rule lives there.
