/**
 * [021-observability-telemetry] T061 — no hand-typed `everlast.*` / `gen_ai.*` names outside the generated registry
 * constants (FR-027, NFR-OBS-05, US5).
 */
import { strict as assert } from "node:assert";
import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import {
  findTelemetryLiterals,
  formatViolation,
  scanSource,
} from "../check-telemetry-literals.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

async function fixture(files) {
  const root = await mkdtemp(join(tmpdir(), "telemetry-literals-"));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(root, path)), { recursive: true });
    await writeFile(join(root, path), text);
  }
  return root;
}

test("flags names in single, double and template quotes, and ignores comments", () => {
  const source = [
    '// "everlast.in.comment" and `gen_ai.in.comment`',
    "/* 'everlast.block.comment' */",
    "const a = 'everlast.single';",
    'const b = { "gen_ai.double": 1 };',
    "const c = `everlast.template.${kind}`;",
    "const d = `prefix ${x} gen_ai.tail`;",
    'type T = "everlast.type.literal";',
  ].join("\n");
  const hits = scanSource("a.ts", source).map((h) => [h.line, h.text]);
  assert.deepEqual(hits, [
    [3, "everlast.single"],
    [4, "gen_ai.double"],
    [5, "everlast.template."],
    [6, " gen_ai.tail"],
    [7, "everlast.type.literal"],
  ]);
});

test("does not flag package names, hosts, or non-name tokens", () => {
  const source = [
    'import x from "@everlast-lm/telemetry";',
    'const host = "api.everlast.example";',
    'const schema = "everlast.gate-v1-report/1";',
    'const label = "Everlast LM";',
    'const key = "everlast.activeSources.";',
  ].join("\n");
  assert.deepEqual(scanSource("b.ts", source), []);
});

test("scans apps/*/src and packages/*/src outside the generated directory", async () => {
  const root = await fixture({
    "apps/api/src/a.ts": 'span.setAttribute("everlast.feature", "chat");\n',
    "packages/cloud/src/b.ts": "const m = 'gen_ai.client.token.usage';\n",
    "packages/telemetry/src/generated/names.ts": 'export const X = "everlast.feature";\n',
    "apps/api/test/c.ts": 'expect(attrs["everlast.feature"]).toBe("chat");\n',
    "apps/web/src/d.ts": 'localStorage.getItem("everlast.theme");\n',
    "packages/cloud/dist/e.js": 'const y = "everlast.feature";\n',
  });
  const found = await findTelemetryLiterals(root);
  assert.deepEqual(
    found.map((v) => `${v.file}:${v.line}`),
    ["apps/api/src/a.ts:1", "packages/cloud/src/b.ts:1"],
  );
  assert.match(
    formatViolation(found[0]),
    /apps\/api\/src\/a\.ts:1:\d+ .*"everlast\.feature".*FR-027/,
  );
});

test("passes on a clean fixture", async () => {
  const root = await fixture({
    "apps/api/src/a.ts":
      'import { ATTR_EVERLAST_FEATURE } from "@everlast-lm/telemetry";\nspan.setAttribute(ATTR_EVERLAST_FEATURE, "chat");\n',
  });
  assert.deepEqual(await findTelemetryLiterals(root), []);
});

test("the repository has no hand-typed telemetry names (FR-027)", async () => {
  const violations = await findTelemetryLiterals(ROOT);
  assert.deepEqual(violations.map(formatViolation), []);
});
