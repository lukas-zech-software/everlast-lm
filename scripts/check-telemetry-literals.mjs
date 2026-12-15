#!/usr/bin/env node
/**
 * Telemetry literal check ([021-observability-telemetry] T061; FR-027, NFR-OBS-05). Every `everlast.*` and `gen_ai.*`
 * name used in application and package source comes from the generated registry constants
 * (`packages/telemetry/src/generated/`), so a signal cannot drift from the registry by a hand-typed string. This
 * check fails on any such name in a string or template literal under `apps/<app>/src` or `packages/<package>/src`,
 * outside the generated directory. Comments are ignored.
 *
 * A name is a lowercase, dot-separated snake_case token (`everlast.token.kind`, `gen_ai.usage.`). Tokens with other
 * characters are not registry names (eval report schema IDs such as `everlast.gate-v1-report/1`). `apps/web` is not
 * scanned: browser telemetry is out of scope (spec "Out of Scope"), and its `everlast.*` storage keys are not signals.
 *
 *   node scripts/check-telemetry-literals.mjs
 */
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-compiler";

/** A token that could be a name: a maximal run of name, path and kebab characters. */
const TOKEN = /[\w.@/:-]+/g;
/** A registry-shaped name in the `everlast` or `gen_ai` namespace (a template part may end on the dot). */
const NAME = /^(?:everlast|gen_ai)(?:\.[a-z0-9_]+)*\.?$/;
const NOT_SCANNED = new Set([join("apps", "web")]);

const containsName = (text) =>
  (text.match(TOKEN) ?? []).some((token) => token.includes(".") && NAME.test(token));
const SOURCE_FILE = /\.(?:[cm]?ts|tsx|[cm]?js|jsx)$/;
const GENERATED = ["packages", "telemetry", "src", "generated"].join(sep);
const SKIP_DIRS = new Set(["node_modules", "dist", "build", ".turbo", "coverage"]);

const LITERAL_KINDS = new Set([
  ts.SyntaxKind.StringLiteral,
  ts.SyntaxKind.NoSubstitutionTemplateLiteral,
  ts.SyntaxKind.TemplateHead,
  ts.SyntaxKind.TemplateMiddle,
  ts.SyntaxKind.TemplateTail,
]);

/** Returns `{ line, column, text }` for every literal in `source` that contains a registry name. */
export function scanSource(path, source) {
  const kind = path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, kind);
  const found = [];
  const visit = (node) => {
    if (LITERAL_KINDS.has(node.kind) && containsName(node.text)) {
      const { line, character } = file.getLineAndCharacterOfPosition(node.getStart(file));
      found.push({ line: line + 1, column: character + 1, text: node.text });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return found;
}

async function* sourceFiles(dir) {
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) yield* sourceFiles(path);
    } else if (SOURCE_FILE.test(entry.name) && !entry.name.endsWith(".d.ts")) {
      yield path;
    }
  }
}

async function listDirectories(dir) {
  try {
    return (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.isDirectory());
  } catch {
    return [];
  }
}

async function scanTree(root, srcDir, violations) {
  for await (const path of sourceFiles(srcDir)) {
    const rel = relative(root, path);
    if (rel.startsWith(GENERATED + sep)) continue;
    for (const hit of scanSource(path, await readFile(path, "utf8"))) {
      violations.push({ file: rel.split(sep).join("/"), ...hit });
    }
  }
}

/** Scans `apps/<app>/src` and `packages/<package>/src` under `root`; returns every violation, repo-relative. */
export async function findTelemetryLiterals(root) {
  const violations = [];
  for (const group of ["apps", "packages"]) {
    for (const member of await listDirectories(join(root, group))) {
      if (NOT_SCANNED.has(join(group, member.name))) continue;
      await scanTree(root, join(root, group, member.name, "src"), violations);
    }
  }
  return violations;
}

export function formatViolation(v) {
  return `${v.file}:${v.line}:${v.column} telemetry name literal ${JSON.stringify(v.text)}; import the generated constant from @everlast-lm/telemetry instead (FR-027)`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const violations = await findTelemetryLiterals(root);
  for (const v of violations) console.error(formatViolation(v));
  console.log(`Telemetry literals: ${violations.length} finding(s).`);
  process.exit(violations.length === 0 ? 0 : 1);
}
