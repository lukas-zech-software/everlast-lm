# Historical comparison of the type proofs

**Scope.** The table compares the patch runner at `3eebcaa4` with the [first reviewed compiler implementation](https://github.com/lukas-zech-software/everlast-lm/blob/7df5e617d1c168a67fcffd154968263b659e769e/scripts/type-proofs.mjs) at `7df5e617`. The current gate enforces the [architectural rules](type-proofs.md). The [regression tests](test/type-proofs.test.mjs) now reject the fallback patterns from the right column for P1–P12, as well as a detached query and a mapper that ignores its column. The comparison remains a record of what motivated those changes.

Both suites passed P0–P12 on the same clean sources. P0 uses the same exit-code rule on different snapshots. For each of P1–P12 the two suites disagreed in both directions on type-correct variants. Matching all 14 consumer paths preserves the targets, but changes the evidence for `FR-PL-03`, `FR-032` and `SC-006`.

The [original runner](https://github.com/lukas-zech-software/everlast-lm/blob/3eebcaa410bf0b507a4e2e2b5aaa9273e41e1e5f/scripts/type-proofs.mjs) required each specific patch to apply, a failed forced build and a diagnostic somewhere in **every** expected file. It accepted unrelated diagnostics in those files. The [current runner](type-proofs.mjs) checks the [listed operations](type-proofs.md) against the types and code shapes it sees today.

## Observed counterexamples at `7df5e617`

Each cell describes the change from the clean baseline that produced the verdict **at the top of its column**. “Pass” in the old suite means the intentional mutation was detected. Neither column describes a change shipped in the application.

| Proof | Old pass, new fail | Old fail, new pass |
| --- | --- | --- |
| P1 | Re-declare the input field using `Selectable<Notebooks>["title"]`. The indexed access breaks on rename, but the property has a new symbol. | Supply a fallback `title: string` only if the generated row loses that key. The mapper still compiles after the rename. |
| P2 | Destructure `title` in the card. The rename breaks the binding, but the checker searches for property access. | Read the title only after checking `"title" in notebook` and its string type. The card can now tolerate the rename. |
| P3 | Store `list.notebooks_used` in a local before passing it to `formatCount`. | Return early for a nonnumeric count. Changing the schema to a string no longer breaks the formatter call. |
| P4 | Annotate the prop through a local alias of `SignInMethod`. | Before the switch, return a fallback for any `kind` outside the four known methods. That handles the new passkey. |
| P5 | Pass a local holding `notebook.updated_at` to `formatDateTime`. Both files still catch the change. | Format only string timestamps. The mapper still reports the numeric change, but the card does not. |
| P6 | Re-declare `title` using `Selectable<Sources>["title"]`. The indexed access still depends on the column. | Supply a fallback title if the generated source row loses the key. The legacy row is unchanged. |
| P7 | Annotate the parameter through a local alias of `SourceStatus`. | An allowlist before the switch sends `Archived` to a fallback. |
| P8 | Re-declare `content_md` using `Selectable<Notes>["content_md"]`. | Supply a fallback `content_md` if the generated note row loses the key. |
| P9 | Annotate the parameter through a local alias of `StudioJobStatus`. | An allowlist before the switch sends `Paused` to a fallback. |
| P10 | Filter consumption by `user_id` instead of `ticket_hash`. The insert alone produces a diagnostic in the required file. The direct proof also requires the lookup. | Adapt the database mapping to expose the old column if the table changes to `token_hash`. Both Kysely operations still compile. |
| P11 | Annotate the parameter through a local alias of `MindmapExportFormat`. | An allowlist before the switch sends `pdf` to a fallback. |
| P12 | Pass a shallow copy of the field into the setter. Both files catch the rename, but the setter argument is now an object literal. | Include both `item_states_json` and `item_states` in the API default. The hook still breaks, but the default satisfies the renamed response. |

**P0** passed on both clean checkouts. An uncommitted type error failed the current runner before P1. The original CLI reads a clean worktree of `HEAD`, which excludes that error. With identical compiler results both P0 evaluators reject a nonzero exit. The reverse snapshot difference is possible with a local repair of a broken commit.

## How to reproduce the comparison

The clean runs used base `3eebcaa4` and the compiler implementation at `6dc2cf2d`. Both used the same lockfile, workspace TypeScript 7.1.2 and `pnpm typecheck --force`. Direct inspection uses the repository's `typescript-compiler` alias for TypeScript 6.0.2. The clean timings were 94.5 s and 25.1 s respectively, measured once with concurrent work. These are local observations.

Use an isolated checkout of the base and verify a clean forced build for each group of edits. The left column was tested together. The right column was tested in two groups as described below. Inspect that snapshot with the new checks. For each original proof independently apply its [versioned patch](https://github.com/lukas-zech-software/everlast-lm/tree/3eebcaa410bf0b507a4e2e2b5aaa9273e41e1e5f/scripts/type-proofs), run the forced build, and use the original `parseDiagnosticFiles` and `evaluateProof` on its output. Restore the pre-patch snapshot between runs. Running the old CLI directly on uncommitted edits would discard the comparison inputs. All 28 patch applications succeeded. Each of the 12 original mutations was measured against two variants, with a third variant for the four switch proofs.

For example, the two variant inputs for P1 used these expressions in place of `Selectable<Notebooks>` inside the existing `Pick`.

```ts
type Row = Selectable<Notebooks>;
type Indexed = Omit<Row, "title"> & { title: Row["title"] };
type Compatible<T> = "title" extends keyof T ? T : T & { title: string };
type WithFallback = Compatible<Row>;
```

The same pattern supplied P6 and P8. P10 used `"ticket_hash" extends keyof T ? T : Omit<T, "token_hash"> & { ticket_hash: string }` as the table projection. The right column initially used a conditional fallback inside each default clause. Review of `783112cb` showed that even missing current cases could be hidden there. The revised checks require an immediate `return assertNever(...)` in the default clause and tie reads to the consumer's own input. The [regression fixtures](test/type-proofs.test.mjs) cover these cases.

The separate switch experiment preserved the direct guard and added an early return **before** the switch, as in this P11 example. This produced the right-column verdict at `7df5e617`. The current guard rejects this filter.

```ts
if (format !== "svg" && format !== "png") return "fallback";
```

All three groups were checked again with the revised Compiler API code. It rejected the four in-clause fallbacks and passed all four pre-switch filters. The table uses the pre-switch experiment for the four union rows. The `7df5e617` runner passed P0–P12 on the clean application in 29.2 s.

## Verification of the stronger gate

The current checks rejected all 28 previously compiled variants when replayed in memory. Twelve were the left-column edits, twelve were the fallback edits with conditional defaults, and four were pre-switch filters. All 13 proofs passed on the actual application. These results establish coverage of the specific cases in this comparison. Some rejected cases are valid TypeScript refactors, such as storing a formatter argument in a local variable.

## Interpretation

Choose the direct checks to enforce particular declaration origins, formatters, queries and switch patterns. Their stricter syntax can flag behavior-preserving refactors. Conditional types and runtime guards can also hide the effect of a future change. To establish the exact historical claim about the compiler's diagnostics for a specific edit, the compiler needs to see that altered program. Comparing current symbols alone cannot establish that claim.
