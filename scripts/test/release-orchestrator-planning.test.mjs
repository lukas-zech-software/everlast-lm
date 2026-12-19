import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { discoverReleaseScope } from "../release-orchestrator/discovery.mjs";

function git(root, ...args) {
  return execFileSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function commit(root, path, contents, subject) {
  writeFileSync(join(root, path), contents);
  git(root, "add", "--", path);
  git(root, "commit", "-m", subject);
  return git(root, "rev-parse", "HEAD");
}

function fixture(t) {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), "everlast-release-discovery-")));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const main = join(temp, "main");
  mkdirSync(main);
  git(main, "init", "-b", "main");
  git(main, "config", "user.email", "fixture@example.invalid");
  git(main, "config", "user.name", "Everlast fixture");
  git(main, "remote", "add", "origin", "https://example.invalid/simulation");
  const baseline = commit(
    main,
    "package.json",
    '{"name":"everlast-lm","version":"0.0.0","private":true}',
    "Base",
  );
  const worktree = join(temp, "worktree");
  git(main, "worktree", "add", "-b", "release-fixture", worktree);
  const target = commit(main, "target-only.md", "Target history", "Independent target change");
  mkdirSync(join(worktree, "apps", "web"), { recursive: true });
  const source = commit(worktree, "apps/web/view example.md", "Fixture", "Candidate change");
  return { worktree, baseline, target, source };
}

test("Phase 0 discovers only candidate scope from a fixed comparison base", (t) => {
  const fixtureState = fixture(t);
  const { worktree, baseline, target, source } = fixtureState;
  const before = git(worktree, "for-each-ref");
  const facts = discoverReleaseScope(worktree, { targetRef: "refs/heads/main", simulation: true });
  assert.equal(facts.source.sha, source);
  assert.equal(facts.target.sha, target);
  assert.deepEqual(facts.baseline, { sha: baseline, basis: "merge-base" });
  assert.deepEqual(facts.commits, [source]);
  assert.deepEqual(facts.files, [{ status: "A", path: "apps/web/view example.md" }]);
  assert.deepEqual(facts.components, ["apps/web"]);
  assert.deepEqual(facts.divergence, { ahead: 1, behind: 1 });
  assert.equal(git(worktree, "for-each-ref"), before);
  assert.equal(git(worktree, "status", "--porcelain"), "");
  assert.equal(existsSync(join(worktree, ".local")), false);
});

test("Phase 0 rejects invalid selectors and unsupported baseline history", (t) => {
  const { worktree, baseline, target } = fixture(t);
  for (const targetRef of ["--all", "HEAD@{1}", "HEAD..main", "missing-ref"]) {
    assert.throws(
      () => discoverReleaseScope(worktree, { targetRef, simulation: true }),
      /revision/i,
    );
  }
  assert.throws(
    () =>
      discoverReleaseScope(worktree, {
        targetRef: "refs/heads/main",
        baselineRef: target,
        simulation: true,
      }),
    /ancestor/i,
  );
  const facts = discoverReleaseScope(worktree, {
    targetRef: "refs/heads/main",
    baselineRef: baseline,
    simulation: true,
  });
  assert.deepEqual(facts.baseline, { ref: baseline, sha: baseline, basis: "explicit" });
});

test("The release CLI exposes the same read-only inventory", (t) => {
  const { worktree, source } = fixture(t);
  const input = join(dirname(worktree), "scope-input.json");
  const cli = fileURLToPath(new URL("../release-orchestrator.mjs", import.meta.url));
  writeFileSync(input, JSON.stringify({ targetRef: "refs/heads/main", simulation: true }));
  const result = execFileSync(process.execPath, [cli, "discover-scope", input], {
    cwd: worktree,
    encoding: "utf8",
  });
  assert.equal(JSON.parse(result).source.sha, source);
  assert.equal(existsSync(join(worktree, ".local")), false);
});
