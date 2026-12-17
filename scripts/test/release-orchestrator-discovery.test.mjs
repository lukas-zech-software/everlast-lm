import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { discoverReleaseScope } from "../release-orchestrator/discovery.mjs";

function git(root, ...args) {
  return execFileSync("git", ["-c", "tag.gpgSign=false", ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function write(root, path, value) {
  const full = join(root, path);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, value);
}

function commit(root, message) {
  git(root, "add", "-A");
  git(root, "commit", "-m", message);
  return git(root, "rev-parse", "HEAD");
}

function repository(t) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "everlast-release-history-")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  git(temp, "init", "-b", "main");
  git(temp, "config", "user.name", "Everlast fixture");
  git(temp, "config", "user.email", "fixture@example.invalid");
  git(temp, "config", "core.hooksPath", "/dev/null");
  git(temp, "remote", "add", "origin", "https://example.invalid/simulation");
  write(
    temp,
    "package.json",
    '{"name":"everlast-lm","private":true,"version":"0.0.0","packageManager":"pnpm@12.0.0"}',
  );
  const first = commit(temp, "Fixture start");
  git(temp, "branch", "release-fixture");
  return { root: temp, first };
}

function discover(root, options = {}) {
  return discoverReleaseScope(root, {
    targetRef: "refs/heads/release-fixture",
    simulation: true,
    ...options,
  });
}

test("Phase 0 selects stable and prerelease baselines independently using pinned local tag commits", (t) => {
  const { root, first } = repository(t);
  git(root, "tag", "-a", "v1.0.0", "-m", "stable fixture");
  write(root, "feature.md", "Release candidate");
  const prerelease = commit(root, "Candidate");
  git(root, "tag", "v1.1.0-rc.2+fixture");
  write(root, "feature.md", "Later release work");
  commit(root, "Next change");
  const stable = discover(root);
  assert.deepEqual(stable.baseline, { ref: "refs/tags/v1.0.0", sha: first, basis: "local-tag" });
  assert.equal(stable.baselineResolution.state, "resolved");
  assert.equal(
    stable.baselineResolution.candidates.find(({ sha }) => sha === first).provenance,
    "local-git",
  );
  assert.equal(stable.refProvenance.verifiedRemote, false);
  assert.equal(stable.refProvenance.publishedVersion, "unverified");
  assert.equal(discover(root, { releaseChannel: "prerelease" }).baseline.sha, prerelease);
  const explicit = discover(root, { baselineRef: "refs/tags/v1.1.0-rc.2+fixture" });
  assert.equal(explicit.baseline.basis, "explicit");
  assert.equal(explicit.baseline.sha, prerelease);
});

test("Phase 0 reports missing and ambiguous release history and requires an explicit initial release", (t) => {
  const { root, first } = repository(t);
  assert.equal(discover(root).baselineResolution.state, "needs-input");
  const initial = discover(root, { baselineMode: "initial" });
  assert.deepEqual(initial.baseline, { sha: null, basis: "initial" });
  assert.deepEqual(initial.commits, [first]);
  assert.deepEqual(initial.files, [{ status: "A", path: "package.json" }]);
  assert.equal(initial.baselineResolution.state, "resolved");
  git(root, "switch", "-c", "one");
  write(root, "one.md", "one");
  commit(root, "First parallel branch");
  git(root, "tag", "v1.0.0");
  git(root, "switch", "main");
  write(root, "two.md", "two");
  commit(root, "Second parallel branch");
  git(root, "tag", "v1.1.0");
  git(root, "merge", "--no-edit", "one");
  const ambiguous = discover(root);
  assert.equal(ambiguous.baselineResolution.reason, "ambiguous-local-tags");
  assert.equal(ambiguous.baselineResolution.candidates.length, 2);
});

test("Phase 0 separates staged, unstaged, and untracked work and preserves the index", (t) => {
  const { root } = repository(t);
  write(root, "both.md", "before");
  write(root, "unstaged.md", "before");
  commit(root, "Track fixtures");
  const originalScope = discover(root).scopeFingerprint;
  write(root, "both.md", "staged edit");
  git(root, "add", "--", "both.md");
  write(root, "both.md", "unstaged edit");
  write(root, "unstaged.md", "unstaged edit");
  write(root, "untracked new file.md", "local only");
  const before = git(root, "status", "--porcelain=v2");
  const facts = discover(root);
  assert.deepEqual(facts.workingTree, {
    staged: ["both.md"],
    unstaged: ["both.md", "unstaged.md"],
    untracked: ["untracked new file.md"],
  });
  assert.equal(facts.scopeFingerprint, originalScope);
  assert.equal(git(root, "status", "--porcelain=v2"), before);
  assert.equal(existsSync(join(root, ".local")), false);
});

test("Phase 0 discovers private workspace versions, tracked changes, and transitive dependents", (t) => {
  const { root } = repository(t);
  write(
    root,
    "packages/contracts/package.json",
    '{"name":"@everlast/contracts","private":true,"version":"0.0.0"}',
  );
  write(
    root,
    "apps/api/package.json",
    '{"name":"@everlast/api","private":true,"version":"0.0.0","dependencies":{"@everlast/contracts":"workspace:*"}}',
  );
  write(
    root,
    "apps/web/package.json",
    '{"name":"@everlast/web","private":true,"version":"0.0.0","dependencies":{"@everlast/api":"workspace:*"}}',
  );
  commit(root, "Workspace structure");
  git(root, "tag", "v4.0.0");
  write(root, "packages/contracts/schema.ts", "export const version = 1;");
  write(root, "packages/db/src/migrations/next.sql", "-- fixture change");
  write(root, ".github/workflows/check.yml", "name: Fixture");
  commit(root, "Scope changes");
  const facts = discover(root);
  assert.equal(facts.versions.policy, "private-coordinated");
  assert.equal(
    facts.versions.packages.find(({ name }) => name === "@everlast/api").current,
    "0.0.0",
  );
  assert.deepEqual(facts.workspace.impactedComponents, [
    "apps/api",
    "apps/web",
    "packages/contracts",
    "packages/db",
  ]);
  assert.deepEqual(
    facts.workspace.packages.find(({ name }) => name === "@everlast/api").dependencies,
    ["@everlast/contracts"],
  );
  assert.deepEqual(facts.changeKinds["public-contract"], ["packages/contracts/schema.ts"]);
  assert.deepEqual(facts.changeKinds["database"], ["packages/db/src/migrations/next.sql"]);
  assert.deepEqual(facts.changeKinds["ci"], [".github/workflows/check.yml"]);
});
