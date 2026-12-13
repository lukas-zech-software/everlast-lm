// FR-PL-03 FR-032 SC-006 (specs/016 T072): the proof evaluator. A proof passes only when type-checking fails and
// every expected file has a diagnostic; P0 must pass first; a patch that does not apply fails; > 300 s fails.
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROOFS,
  TIME_BUDGET_SECONDS,
  evaluateProof,
  formatProofLine,
  parseDiagnosticFiles,
  summarize,
} from "../type-proofs.mjs";

const PRETTY = [
  "\u001b[96mpackages/db/src/workspace/notebook-mappers.ts\u001b[0m:\u001b[93m27\u001b[0m:\u001b[93m5\u001b[0m - \u001b[91merror\u001b[0m\u001b[90m TS2339: \u001b[0mProperty 'title' does not exist.",
  "",
  "apps/web/src/features/home/notebook-card.tsx:60:31 - error TS2339: Property 'title' does not exist.",
  "Found 2 errors in 2 files.",
].join("\n");

const PLAIN = [
  "apps/web/src/features/home/notebook-counter.tsx(17,28): error TS2345: Argument of type 'string' is not assignable.",
  "/abs/repo/apps/web/src/features/home/home-page.tsx(131,9): error TS2365: Operator '>=' cannot be applied.",
].join("\n");

test("parseDiagnosticFiles reads pretty and plain tsc output and strips colours and the root", () => {
  assert.deepEqual(parseDiagnosticFiles(PRETTY, "/abs/repo"), [
    "apps/web/src/features/home/notebook-card.tsx",
    "packages/db/src/workspace/notebook-mappers.ts",
  ]);
  assert.deepEqual(parseDiagnosticFiles(PLAIN, "/abs/repo"), [
    "apps/web/src/features/home/home-page.tsx",
    "apps/web/src/features/home/notebook-counter.tsx",
  ]);
  assert.deepEqual(parseDiagnosticFiles("", "/abs/repo"), []);
});

test("P0 passes only when the unmutated type-check passes", () => {
  const p0 = PROOFS[0];
  assert.equal(p0.id, "P0");
  assert.equal(evaluateProof(p0, { applied: true, exitCode: 0, files: [] }).pass, true);
  assert.equal(evaluateProof(p0, { applied: true, exitCode: 2, files: ["x.ts"] }).pass, false);
});

test("a mutation proof passes only when type-checking fails in every expected file", () => {
  const p5 = PROOFS.find((proof) => proof.id === "P5");
  assert.deepEqual(p5.expected, [
    "packages/db/src/workspace/notebook-mappers.ts",
    "apps/web/src/features/home/notebook-card.tsx",
  ]);
  const both = { applied: true, exitCode: 2, files: [...p5.expected, "apps/web/src/other.tsx"] };
  assert.equal(evaluateProof(p5, both).pass, true, "extra files are listed but allowed");
  const one = { applied: true, exitCode: 2, files: [p5.expected[0]] };
  const result = evaluateProof(p5, one);
  assert.equal(result.pass, false);
  assert.match(result.reason, /notebook-card\.tsx/);
  assert.equal(evaluateProof(p5, { applied: true, exitCode: 0, files: [] }).pass, false);
  const elsewhere = { applied: true, exitCode: 2, files: ["apps/web/src/other.tsx"] };
  assert.equal(
    evaluateProof(p5, elsewhere).pass,
    false,
    "a failure only in unexpected files fails",
  );
});

test("a patch that no longer applies fails its proof", () => {
  const p1 = PROOFS.find((proof) => proof.id === "P1");
  const result = evaluateProof(p1, { applied: false, exitCode: 0, files: [] });
  assert.equal(result.pass, false);
  assert.match(result.reason, /does not apply/);
});

test("the proof table matches contracts/type-proofs.md", () => {
  assert.deepEqual(
    PROOFS.map((proof) => [proof.id, proof.patch]),
    [
      ["P0", null],
      ["P1", "P1-column-rename.patch"],
      ["P2", "P2-contract-field-rename.patch"],
      ["P3", "P3-scalar-change.patch"],
      ["P4", "P4-union-variant.patch"],
      ["P5", "P5-field-type-change.patch"],
      ["P6", "P6-source-column-rename.patch"],
      ["P7", "P7-source-status-variant.patch"],
      ["P8", "P8-note-column-rename.patch"],
      ["P9", "P9-studio-status-variant.patch"],
      ["P10", "P10-oauth-ticket-column-rename.patch"],
      ["P11", "P11-mindmap-export-format-variant.patch"],
      ["P12", "P12-learning-progress-field-rename.patch"],
    ],
  );
});

test("P6 and P7 verify source-schema column rename and exhaustive SourceStatus union check", () => {
  const p6 = PROOFS.find((proof) => proof.id === "P6");
  const p7 = PROOFS.find((proof) => proof.id === "P7");
  assert.deepEqual(p6?.expected, ["packages/db/src/sources/source-mappers.ts"]);
  assert.deepEqual(p7?.expected, ["apps/web/src/features/sources/source-status-badge.tsx"]);
  assert.equal(
    evaluateProof(p7, {
      applied: true,
      exitCode: 2,
      files: ["apps/web/src/features/sources/source-status-badge.tsx"],
    }).pass,
    true,
  );
});

test("[018-curation-text-studio] T086: P8 and P9 verify the note column rename and the exhaustive Studio status check", () => {
  const p8 = PROOFS.find((proof) => proof.id === "P8");
  const p9 = PROOFS.find((proof) => proof.id === "P9");
  assert.deepEqual(p8?.expected, ["packages/db/src/notes/note-mappers.ts"]);
  assert.deepEqual(p9?.expected, ["apps/web/src/features/studio/artifact-status-badge.tsx"]);
  assert.equal(
    evaluateProof(p9, {
      applied: true,
      exitCode: 2,
      files: [
        "apps/web/src/features/studio/artifact-status-badge.tsx",
        "packages/contracts/src/studio.ts",
      ],
    }).pass,
    true,
    "diagnostics in other files are allowed",
  );
});

test("summarize stops after a failing P0, fails any failed proof and enforces the 300 s budget", () => {
  assert.equal(TIME_BUDGET_SECONDS, 300);
  const pass = (id) => ({ id, pass: true, seconds: 10 });
  assert.equal(summarize([pass("P0"), pass("P1")], 20).ok, true);
  const p0Failed = summarize([{ id: "P0", pass: false, seconds: 5 }], 5);
  assert.equal(p0Failed.ok, false);
  assert.match(p0Failed.message, /P0/);
  assert.equal(summarize([pass("P0"), { id: "P1", pass: false, seconds: 3 }], 13).ok, false);
  const slow = summarize([pass("P0")], 301);
  assert.equal(slow.ok, false);
  assert.match(slow.message, /300/);
});

test("formatProofLine prints the proof, verdict, expected and failed files and seconds", () => {
  const line = formatProofLine(
    { id: "P3", expected: ["a.tsx"] },
    { pass: true, seconds: 12.34, failed: ["a.tsx", "b.tsx"] },
  );
  assert.equal(line, "P3 PASS expected=[a.tsx] failed=[a.tsx, b.tsx] 12.3s");
});
