#!/usr/bin/env node
/**
 * Workspace typecheck wrapper (FR-PL-03): emits `@everlast-lm/api/testing` declarations first so
 * `packages/evals` can resolve `./dist/testing/index.d.ts` even in a fresh worktree (`scripts/type-proofs.mjs`),
 * then runs `tsc -b --pretty` across all workspaces without short-circuiting on backend errors.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const pkgJsonPath = require.resolve("typescript/package.json");
const pkg = JSON.parse(readFileSync(pkgJsonPath, "utf8"));
const tscBin = join(dirname(pkgJsonPath), typeof pkg.bin === "string" ? pkg.bin : pkg.bin.tsc);

const emit = spawnSync(process.execPath, [tscBin, "-p", "apps/api/tsconfig.build.json"], {
  stdio: "inherit",
});
if (emit.status !== 0) {
  console.error(
    "apps/api declaration emit failed; packages/evals cannot resolve @everlast-lm/api/testing.",
  );
}
const res = spawnSync(process.execPath, [tscBin, "-b", "--pretty", ...process.argv.slice(2)], {
  stdio: "inherit",
});
process.exit(res.status ?? 1);
