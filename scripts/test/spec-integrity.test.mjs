// CC-01 citation check in scripts/check-spec-integrity.mjs; release v4.5 (D26) adds `Gate v4.5` and FR-PL IDs,
// release v4.6 (D33) adds `Gate v4.6`, release v4.7 (D36) adds `Gate v4.7`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const CHECKER = join(dirname(fileURLToPath(import.meta.url)), "..", "check-spec-integrity.mjs");

function fixture(t, specBody) {
  const root = mkdtempSync(join(tmpdir(), "spec-integrity-fixture-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const put = (p, content) => {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), content);
  };
  spawnSync("git", ["init", "-q"], { cwd: root });
  put(
    "spec/System_Requirements_Specification_Gemeni_Notebook.md",
    "* **FR-XX-01 (Demo):** Demo. → FR-Karte: [FR-XX-01](requirements/v1/demo.md)\n",
  );
  put("spec/requirements/v1/demo.md", "# Demo\n");
  put("specs/999-demo/spec.md", `${specBody}\n`);
  spawnSync("git", ["add", "-A"], { cwd: root });
  const run = spawnSync(process.execPath, [CHECKER], { cwd: root, encoding: "utf8" });
  return { status: run.status, stderr: run.stderr };
}

test("accepts a spec citing only Gate v4.5", (t) => {
  const { status, stderr } = fixture(t, "Covers Gate v4.5 acceptance.");
  assert.equal(status, 0, stderr);
});

test("accepts a spec citing only Gate v4.6", (t) => {
  const { status, stderr } = fixture(t, "Covers Gate v4.6 acceptance.");
  assert.equal(status, 0, stderr);
});

test("accepts a spec citing only Gate v4.7", (t) => {
  const { status, stderr } = fixture(t, "Covers Gate v4.7 acceptance.");
  assert.equal(status, 0, stderr);
});

test("rejects a spec citing an unknown gate", (t) => {
  const { status, stderr } = fixture(t, "Covers Gate v4.8 acceptance.");
  assert.equal(status, 1);
  assert.match(stderr, /missing SRS requirement\/contract citation \(CC-01\)/);
});

test("accepts FR-PL IDs", (t) => {
  const { status, stderr } = fixture(t, "Implements FR-PL-02.");
  assert.equal(status, 0, stderr);
});
