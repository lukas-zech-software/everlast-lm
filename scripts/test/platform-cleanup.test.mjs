// FR-053, SC-007, SC-008, FR-012, FR-021, D27, DEV-09 (specs/016 T087): the retired private-benchmark tooling is gone
// outside infra/, the backend image ships no frontend output, the backend is not a library and the frontend reads
// only its runtime configuration from the environment.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const ROOT = new URL("../..", import.meta.url).pathname;
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const json = (path) => JSON.parse(read(path));
const tracked = () =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\n")
    .filter((path) => path !== "" && existsSync(join(ROOT, path)));

const RETIRED_NAME = /private[-_ ]?(?:benchmark|measurement|bridge|clock)/i;
const RETIRED_IDENTIFIER =
  /private-benchmark|benchmark:private|Private(?:Measurement|Bridge|Clock|EvidenceFile)|BenchmarkPrivateEvidence/;
const OUTSIDE_SCOPE =
  /^(?:infra|specs|spec|docs)\/|\.md$|^scripts\/test\/platform-cleanup\.test\.mjs$/;
const CODE = /\.(?:ts|tsx|mts|mjs|cjs|js|json|ya?ml)$/;

test("SC-008: no private-benchmark file name remains outside infra/", () => {
  const offenders = tracked().filter(
    (path) => !OUTSIDE_SCOPE.test(path) && RETIRED_NAME.test(path),
  );
  assert.deepEqual(offenders, []);
});

test("SC-008: no code, script, export or contract schema references the retired tooling", () => {
  const offenders = tracked()
    .filter((path) => !OUTSIDE_SCOPE.test(path) && CODE.test(path))
    .filter((path) => RETIRED_IDENTIFIER.test(read(path)));
  assert.deepEqual(offenders, []);
});

test("FR-053: the named retired entry points are gone", () => {
  assert.equal(json("packages/cloud/package.json").exports["./private-benchmark"], undefined);
  assert.equal(json("package.json").scripts["benchmark:private"], undefined);
  assert.equal(existsSync(join(ROOT, "scripts/private-benchmark.mjs")), false);
  assert.equal(existsSync(join(ROOT, "packages/evals/src/code-execution-collector.ts")), false);
});

test("D27: the architecture policy keeps no D21 exception records", () => {
  const records = json("scripts/architecture-policy.json").exceptions;
  assert.equal(records.filter((record) => JSON.stringify(record).includes("D21")).length, 0);
});

test("SC-007: the backend image copies no frontend source or .next output", () => {
  const dockerfile = read("apps/api/Dockerfile");
  const copies = dockerfile.split("\n").filter((line) => /^\s*(?:COPY|ADD)\b/i.test(line));
  assert.ok(copies.length > 0, "apps/api/Dockerfile must copy the backend");
  assert.deepEqual(
    copies.filter((line) => /apps\/web|\.next/.test(line)),
    [],
  );
});

test("FR-012: the backend is not a library; only ./testing is exported and nothing depends on it in production", () => {
  assert.deepEqual(Object.keys(json("apps/api/package.json").exports), ["./testing"]);
  const manifests = tracked().filter(
    (path) => /(?:^|\/)package\.json$/.test(path) && !path.includes("node_modules"),
  );
  const dependents = manifests.filter(
    (path) => json(path).dependencies?.["@everlast-lm/api"] !== undefined,
  );
  assert.deepEqual(dependents, []);
});

test("FR-021: apps/web/src reads only API_BASE_URL and NODE_ENV from the environment", () => {
  const allowed = new Set(["API_BASE_URL", "NODE_ENV"]);
  const offenders = [];
  for (const path of tracked().filter(
    (p) => p.startsWith("apps/web/src/") && /\.(?:ts|tsx)$/.test(p),
  )) {
    const source = read(path);
    for (const match of source.matchAll(/process\.env(?:\.(\w+)|\[["'](\w+)["']\])?/g)) {
      const name = match[1] ?? match[2];
      if (name === undefined || !allowed.has(name)) offenders.push(`${path}: ${match[0]}`);
    }
  }
  assert.deepEqual(offenders, []);
});

test("[020-active-learning-cutover] the frontend image build leaves the web tests out (FR-PL-02)", () => {
  // next build type-checks every file in the context; the specs import packages the image does not copy.
  assert.match(read(".dockerignore"), /^apps\/web\/test\/$/m);
});

test("FR-PL-01, FR-PL-02, FR-SI-01, NFR-OBS-01: runtime Dockerfiles grant non-root read/traverse permissions before USER node", () => {
  const checks = [
    { file: "Dockerfile", pattern: /chmod -R a\+rX \/app\b/ },
    { file: "apps/api/Dockerfile", pattern: /chmod -R a\+rX \/app\b/ },
    {
      file: "apps/web/Dockerfile",
      pattern:
        /chmod -R a\+rX \/app\/apps\/web\/\.next\/standalone \/app\/apps\/web\/\.next\/static\b/,
    },
    { file: "apps/render/Dockerfile", pattern: /chmod -R a\+rX \/app\b/ },
  ];
  for (const { file, pattern } of checks) {
    const content = read(file);
    const chmodIndex = content.search(pattern);
    const userNodeIndex = content.search(/^USER node\b/m);
    assert.ok(
      chmodIndex !== -1,
      `${file} must normalize non-root read/traverse permissions with chmod -R a+rX`,
    );
    assert.ok(userNodeIndex !== -1, `${file} must run as USER node`);
    assert.ok(
      chmodIndex < userNodeIndex,
      `${file} must normalize permissions before switching to USER node`,
    );
  }
});
