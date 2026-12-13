#!/usr/bin/env node
/**
 * Type-chain proofs P0–P12 (FR-PL-03 FR-032, SC-006; specs/016–020 contracts/type-proofs.md). In one throwaway worktree
 * of HEAD with a real `pnpm install --frozen-lockfile --offline` and the real `pnpm typecheck --force` (no overlay
 * tsconfig), P0 must pass unmutated; each committed patch in scripts/type-proofs/ must then make type-checking
 * fail in its expected file(s). Diagnostics in other files are listed but allowed. Total wall clock <= 300 s.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const PATCH_DIR = join(ROOT, "scripts/type-proofs");

export const TIME_BUDGET_SECONDS = 300;

export const PROOFS = [
  { id: "P0", patch: null, expected: [] },
  {
    id: "P1",
    patch: "P1-column-rename.patch",
    expected: ["packages/db/src/workspace/notebook-mappers.ts"],
  },
  {
    id: "P2",
    patch: "P2-contract-field-rename.patch",
    expected: ["apps/web/src/features/home/notebook-card.tsx"],
  },
  {
    id: "P3",
    patch: "P3-scalar-change.patch",
    expected: ["apps/web/src/features/home/notebook-counter.tsx"],
  },
  {
    id: "P4",
    patch: "P4-union-variant.patch",
    expected: ["apps/web/src/features/sign-in/sign-in-screen.tsx"],
  },
  {
    id: "P5",
    patch: "P5-field-type-change.patch",
    expected: [
      "packages/db/src/workspace/notebook-mappers.ts",
      "apps/web/src/features/home/notebook-card.tsx",
    ],
  },
  {
    id: "P6",
    patch: "P6-source-column-rename.patch",
    expected: ["packages/db/src/sources/source-mappers.ts"],
  },
  {
    id: "P7",
    patch: "P7-source-status-variant.patch",
    expected: ["apps/web/src/features/sources/source-status-badge.tsx"],
  },
  {
    id: "P8",
    patch: "P8-note-column-rename.patch",
    expected: ["packages/db/src/notes/note-mappers.ts"],
  },
  {
    id: "P9",
    patch: "P9-studio-status-variant.patch",
    expected: ["apps/web/src/features/studio/artifact-status-badge.tsx"],
  },
  {
    id: "P10",
    patch: "P10-oauth-ticket-column-rename.patch",
    expected: ["packages/db/src/connections/oauth-ticket-repository.ts"],
  },
  {
    id: "P11",
    patch: "P11-mindmap-export-format-variant.patch",
    expected: ["apps/web/src/features/studio/mindmap-viewer.tsx"],
  },
  {
    id: "P12",
    patch: "P12-learning-progress-field-rename.patch",
    expected: [
      "apps/api/src/studio/learning.service.ts",
      "apps/web/src/features/studio/use-learning-progress.ts",
    ],
  },
];

const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");
const DIAGNOSTIC = /^(?<file>\S[^(]*?)(?:\(\d+,\d+\):\s+error|:\d+:\d+\s+-\s+error)\s+TS\d+/;

/** Repository-relative files with at least one `tsc` error, from pretty or plain output. */
export function parseDiagnosticFiles(output, root) {
  const files = new Set();
  for (const line of output.replace(ANSI, "").split(/\r?\n/)) {
    const file = DIAGNOSTIC.exec(line.trim())?.groups?.file;
    if (file === undefined) continue;
    const prefix = `${root.replace(/\/+$/, "")}/`;
    files.add(file.startsWith(prefix) ? file.slice(prefix.length) : file);
  }
  return [...files].sort();
}

/** P0 passes when type-checking passes; a mutation passes when it fails in every expected file. */
export function evaluateProof(proof, { applied, exitCode, files }) {
  if (!applied)
    return { pass: false, failed: [], reason: "patch does not apply; update it with the chain" };
  if (proof.expected.length === 0) {
    return exitCode === 0
      ? { pass: true, failed: files, reason: "" }
      : { pass: false, failed: files, reason: "type-check fails without any mutation" };
  }
  if (exitCode === 0)
    return { pass: false, failed: files, reason: "type-check passed despite the mutation" };
  const missing = proof.expected.filter((file) => !files.includes(file));
  return missing.length === 0
    ? { pass: true, failed: files, reason: "" }
    : { pass: false, failed: files, reason: `no diagnostic in ${missing.join(", ")}` };
}

export function summarize(results, totalSeconds) {
  if (results[0]?.id === "P0" && !results[0].pass) {
    return {
      ok: false,
      message: "P0 failed: the unmutated type-check must pass before any proof runs",
    };
  }
  const failed = results.filter((result) => !result.pass).map((result) => result.id);
  if (failed.length > 0) return { ok: false, message: `failed proofs: ${failed.join(", ")}` };
  if (totalSeconds > TIME_BUDGET_SECONDS) {
    return {
      ok: false,
      message: `took ${totalSeconds.toFixed(1)}s, over the ${String(TIME_BUDGET_SECONDS)} s budget`,
    };
  }
  return {
    ok: true,
    message: `all ${String(results.length)} proofs passed in ${totalSeconds.toFixed(1)}s`,
  };
}

export function formatProofLine(proof, result) {
  const verdict = result.pass ? "PASS" : "FAIL";
  return `${proof.id} ${verdict} expected=[${proof.expected.join(", ")}] failed=[${result.failed.join(", ")}] ${result.seconds.toFixed(1)}s`;
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { status: result.status ?? 1, output: `${result.stdout ?? ""}${result.stderr ?? ""}` };
}

function must(command, args, cwd) {
  const result = run(command, args, cwd);
  if (result.status !== 0)
    throw new Error(`${command} ${args.join(" ")} failed:\n${result.output}`);
}

function install(dir) {
  const offline = run("pnpm", ["install", "--frozen-lockfile", "--offline"], dir);
  if (offline.status === 0) return;
  console.warn("offline install failed; retrying with --prefer-offline");
  must("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], dir);
}

function runProof(proof, dir) {
  const started = performance.now();
  let applied = true;
  if (proof.patch !== null)
    applied = run("git", ["apply", join(PATCH_DIR, proof.patch)], dir).status === 0;
  // `--force`: build mode's up-to-date check is time-stamp based and does not see edits in other packages' sources.
  const check = applied ? run("pnpm", ["typecheck", "--force"], dir) : { status: 0, output: "" };
  const files = parseDiagnosticFiles(check.output, dir);
  const result = evaluateProof(proof, { applied, exitCode: check.status, files });
  must("git", ["reset", "--hard", "--quiet"], dir);
  must("git", ["clean", "-fd", "--quiet"], dir);
  return {
    id: proof.id,
    ...result,
    seconds: (performance.now() - started) / 1000,
    output: check.output,
  };
}

function main() {
  const started = performance.now();
  const dir = mkdtempSync(join(tmpdir(), "everlast-type-proofs-"));
  const results = [];
  try {
    must("git", ["worktree", "add", "--detach", "--quiet", dir, "HEAD"], ROOT);
    install(dir);
    for (const proof of PROOFS) {
      const result = runProof(proof, dir);
      results.push(result);
      console.log(formatProofLine(proof, result));
      if (!result.pass) {
        console.log(`  ${result.reason}`);
        if (proof.id === "P0") console.log(result.output);
      }
      if (proof.id === "P0" && !result.pass) break;
    }
  } finally {
    run("git", ["worktree", "remove", "--force", dir], ROOT);
    rmSync(dir, { recursive: true, force: true });
  }
  const summary = summarize(results, (performance.now() - started) / 1000);
  console.log(`${summary.ok ? "PASS" : "FAIL"}: ${summary.message}`);
  process.exitCode = summary.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
