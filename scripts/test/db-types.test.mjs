// FR-PL-03 FR-031 (specs/016 T020): the committed generated table types must equal a fresh generation;
// a missing or different file fails with a unified diff.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { checkCommitted, normalizeGenerated, unifiedDiff } from "../db-types.mjs";

test("normalizeGenerated unifies line endings and the trailing newline", () => {
  assert.equal(normalizeGenerated("a\r\nb  \n\n\n"), "a\nb\n");
});

test("unifiedDiff marks removed and added lines with context", () => {
  const diff = unifiedDiff("a\nb\nc\n", "a\nB\nc\n", "committed", "generated");
  assert.match(diff, /^--- committed\n\+\+\+ generated\n/);
  assert.match(diff, /^-b$/m);
  assert.match(diff, /^\+B$/m);
  assert.match(diff, /^ a$/m);
});

test("checkCommitted passes for an identical file", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "db-types-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "db.ts");
  writeFileSync(file, "export interface DB {}\n");
  assert.deepEqual(checkCommitted(file, "export interface DB {}\n"), { ok: true, message: "" });
});

test("checkCommitted fails with the diff when the committed file is stale", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "db-types-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "db.ts");
  writeFileSync(file, "export interface Notebooks {\n  title: string;\n}\n");
  const result = checkCommitted(file, "export interface Notebooks {\n  name: string;\n}\n");
  assert.equal(result.ok, false);
  assert.match(result.message, /^- {2}title: string;$/m);
  assert.match(result.message, /^\+ {2}name: string;$/m);
});

test("checkCommitted fails when the committed file is missing", () => {
  const result = checkCommitted("/nonexistent/generated/db.ts", "export interface DB {}\n");
  assert.equal(result.ok, false);
  assert.match(result.message, /missing/);
});
