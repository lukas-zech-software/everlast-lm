#!/usr/bin/env node
// FR-PL-03 / FR-032 / SC-006. P0 checks the workspace once. P1–P12 inspect
// the same checkout with the TypeScript Compiler API. See type-proofs.md.
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createConsumerLoader } from "./type-proofs/compiler.mjs";
import { rowColumn, ticketColumns } from "./type-proofs/database.mjs";
import {
  notebookTitle,
  notebookCount,
  notebookDate,
  notebookTimestamp,
  progressResponse,
  progressReads,
} from "./type-proofs/contracts.mjs";
import { exhaustiveUnion } from "./type-proofs/exhaustiveness.mjs";

export const TIME_BUDGET_SECONDS = 300;

const notebookMapper = "packages/db/src/workspace/notebook-mappers.ts";
const notebookCard = "apps/web/src/features/home/notebook-card.tsx";

export const PROOFS = [
  { id: "P0", checks: [] },
  {
    id: "P1",
    checks: [{ file: notebookMapper, verify: rowColumn("toNotebookDto", "Notebooks", "title") }],
  },
  { id: "P2", checks: [{ file: notebookCard, verify: notebookTitle }] },
  {
    id: "P3",
    checks: [{ file: "apps/web/src/features/home/notebook-counter.tsx", verify: notebookCount }],
  },
  {
    id: "P4",
    checks: [
      {
        file: "apps/web/src/features/sign-in/sign-in-screen.tsx",
        verify: exhaustiveUnion("SignInScreen", "auth", "SignInMethod", "kind"),
      },
    ],
  },
  {
    id: "P5",
    checks: [
      { file: notebookMapper, verify: notebookTimestamp },
      { file: notebookCard, verify: notebookDate },
    ],
  },
  {
    id: "P6",
    checks: [
      {
        file: "packages/db/src/sources/source-mappers.ts",
        verify: rowColumn("toSourceDto", "Sources", "title"),
      },
    ],
  },
  {
    id: "P7",
    checks: [
      {
        file: "apps/web/src/features/sources/source-status-badge.tsx",
        verify: exhaustiveUnion("formatSourceStatus", "sources", "SourceStatus"),
      },
    ],
  },
  {
    id: "P8",
    checks: [
      {
        file: "packages/db/src/notes/note-mappers.ts",
        verify: rowColumn("toNoteRecord", "Notes", "content_md"),
      },
    ],
  },
  {
    id: "P9",
    checks: [
      {
        file: "apps/web/src/features/studio/artifact-status-badge.tsx",
        verify: exhaustiveUnion("statusLabel", "studio", "StudioJobStatus"),
      },
    ],
  },
  {
    id: "P10",
    checks: [
      { file: "packages/db/src/connections/oauth-ticket-repository.ts", verify: ticketColumns },
    ],
  },
  {
    id: "P11",
    checks: [
      {
        file: "apps/web/src/features/studio/mindmap-viewer.tsx",
        verify: exhaustiveUnion("exportLabel", "studio-structure", "MindmapExportFormat"),
      },
    ],
  },
  {
    id: "P12",
    checks: [
      { file: "apps/api/src/studio/learning.service.ts", verify: progressResponse },
      { file: "apps/web/src/features/studio/use-learning-progress.ts", verify: progressReads },
    ],
  },
];

function typecheck() {
  const result = spawnSync("pnpm", ["typecheck", "--force"], {
    cwd: resolve(import.meta.dirname, ".."),
    stdio: "inherit",
  });
  if (result.error) {
    console.error(result.error.message);
  }
  return result.status === 0;
}

export function evaluateProof(proof, load) {
  const errors = [];
  for (const { file, verify } of proof.checks) {
    try {
      verify(load(file));
    } catch (error) {
      errors.push({ file, message: error.message });
    }
  }
  return { id: proof.id, pass: errors.length === 0, errors };
}

export function runProofs(baseline = typecheck, load = createConsumerLoader(), report = () => {}) {
  const results = [];
  for (const proof of PROOFS) {
    const start = performance.now();
    const result =
      proof.id === "P0"
        ? { id: proof.id, pass: baseline(), errors: [] }
        : evaluateProof(proof, load);
    results.push(result);
    report(proof, result, (performance.now() - start) / 1000);
    if (proof.id === "P0" && !result.pass) {
      break;
    }
  }
  return results;
}

export function summarize(results, totalSeconds) {
  if (!results.find(({ id }) => id === "P0")?.pass) {
    return {
      ok: false,
      message: "P0 failed: the workspace must type-check before running the proofs",
    };
  }
  const failed = PROOFS.filter(
    ({ id }) => !results.some((result) => result.id === id && result.pass),
  );
  if (failed.length) {
    return { ok: false, message: `failed proofs: ${failed.map(({ id }) => id).join(", ")}` };
  }
  if (totalSeconds > TIME_BUDGET_SECONDS) {
    return {
      ok: false,
      message: `took ${totalSeconds.toFixed(1)}s, over the ${TIME_BUDGET_SECONDS} s budget`,
    };
  }
  return {
    ok: true,
    message: `all ${results.length} proofs passed in ${totalSeconds.toFixed(1)}s`,
  };
}

function reportProof(proof, result, seconds) {
  const expected = proof.checks.map(({ file }) => file).join(", ");
  const failed = result.errors.map(({ file }) => file).join(", ");
  console.log(
    `${proof.id} ${result.pass ? "PASS" : "FAIL"} expected=[${expected}] failed=[${failed}] ${seconds.toFixed(1)}s`,
  );
  for (const { file, message } of result.errors) {
    console.error(`  ${file}: ${message}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const started = performance.now();
  const results = runProofs(typecheck, createConsumerLoader(), reportProof);
  const summary = summarize(results, (performance.now() - started) / 1000);
  console.log(`${summary.ok ? "PASS" : "FAIL"}: ${summary.message}`);
  process.exitCode = summary.ok ? 0 : 1;
}
