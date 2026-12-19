import assert from "node:assert/strict";
import { readFile, readdir, realpath } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { parseFragment } from "parse5";
import ts from "typescript";

const site = fileURLToPath(new URL("../", import.meta.url));
const packageJson = JSON.parse(await readFile(join(site, "package.json"), "utf8"));
const packages = new Set(
  Object.keys({ ...packageJson.dependencies, ...packageJson.devDependencies }),
);

function* scripts(node) {
  const children = node.content?.childNodes ?? node.childNodes ?? [];
  if (node.tagName === "script") {
    yield children.map((child) => child.value ?? "").join("");
    return;
  }
  for (const child of children) {
    yield* scripts(child);
  }
}

function sourceBlocks(file, source) {
  if (!file.endsWith(".astro")) {
    return [source];
  }
  const match = /^---\r?\n([\s\S]*?)^---\s*$/m.exec(source);
  const frontmatter = match?.index === 0 ? match : null;
  const markup = source.slice(frontmatter?.[0].length ?? 0);
  return [frontmatter?.[1] ?? "", ...scripts(parseFragment(markup))];
}

function loads(node) {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
    return node.moduleSpecifier ? [node.moduleSpecifier] : [];
  }
  if (ts.isImportTypeNode(node)) {
    assert(ts.isLiteralTypeNode(node.argument), "Expected a literal import type");
    return [node.argument.literal];
  }
  if (ts.isImportEqualsDeclaration(node) && ts.isExternalModuleReference(node.moduleReference)) {
    return [node.moduleReference.expression];
  }
  if (!ts.isCallExpression(node)) {
    return [];
  }
  const callee = node.expression.getText();
  if (["import", "require", "require.resolve", "import.meta.glob"].includes(callee)) {
    assert(node.arguments[0], `Missing ${callee} target`);
    return [node.arguments[0]];
  }
  return [];
}

function collect(node, targets) {
  for (const target of loads(node)) {
    assert(ts.isStringLiteralLike(target), `Expected a static module target: ${target.getText()}`);
    targets.push(target.text);
  }
  ts.forEachChild(node, (child) => collect(child, targets));
}

function checkTarget(file, target) {
  if (target.startsWith(".")) {
    const destination = relative(site, resolve(dirname(file), target));
    assert(!destination.startsWith(".."), `${file}: module leaves site workspace: ${target}`);
    return;
  }
  const packageName = target
    .split("/")
    .slice(0, target.startsWith("@") ? 2 : 1)
    .join("/");
  assert(
    /^(?:node|astro):[\w/]+$/.test(target) || packages.has(packageName),
    `${file}: unexpected external module or alias: ${target}`,
  );
}

test("CC-09/D30: site uses local modules and declared static tooling only", async () => {
  for (const [name, version] of Object.entries({
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
  })) {
    assert(!name.startsWith("@everlast-lm/") && !/^(?:workspace|link|file):/.test(version), name);
  }
  const files = [
    "astro.config.mjs",
    ...(await readdir(join(site, "src"), { recursive: true })).map((name) => `src/${name}`),
  ];
  for (const name of files.filter((entry) => /\.(?:astro|[cm]?[jt]sx?)$/.test(entry))) {
    const file = join(site, name);
    assert.equal(await realpath(file), file);
    const blocks = sourceBlocks(name, await readFile(file, "utf8"));
    for (const block of blocks) {
      const targets = [];
      collect(ts.createSourceFile("module.ts", block, ts.ScriptTarget.Latest, true), targets);
      targets.forEach((target) => checkTarget(file, target));
    }
  }
});

test("CC-09: relative escapes and workspace aliases are rejected", () => {
  const file = join(site, "src/pages/example.astro");
  for (const target of ["../../../apps/api/src/main", "@everlast-lm/contracts", "@/worker"]) {
    assert.throws(() => checkTarget(file, target), /leaves site workspace|unexpected external/);
  }
  const source = ts.createSourceFile(
    "example.ts",
    'export * from "@/worker"; type A = import("@everlast-lm/contracts").Scope; const a = import("../../../apps/api");',
    ts.ScriptTarget.Latest,
    true,
  );
  const targets = [];
  collect(source, targets);
  assert.deepEqual(targets, ["@/worker", "@everlast-lm/contracts", "../../../apps/api"]);
});

test("CC-09: Astro inline scripts use HTML parsing and retain module edges", () => {
  const blocks = sourceBlocks(
    "example.astro",
    '---\nimport local from "./local";\n---\n<main><script type="module">import("@everlast-lm/contracts");</script ></main>',
  );
  const targets = [];
  for (const block of blocks) {
    collect(ts.createSourceFile("example.ts", block, ts.ScriptTarget.Latest, true), targets);
  }
  assert.deepEqual(targets, ["./local", "@everlast-lm/contracts"]);
});
