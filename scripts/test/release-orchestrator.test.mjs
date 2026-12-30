import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { init, mutate, renderProgress, status } from "../release-orchestrator/engine.mjs";
import { digestFor, validatePlan } from "../release-orchestrator/model.mjs";
import { createAdapters, inspectRepository } from "../release-orchestrator/project.mjs";
import { createStore, loadRun } from "../release-orchestrator/store.mjs";
import { sha256 } from "../release-orchestrator/values.mjs";

const cli = fileURLToPath(new URL("../release-orchestrator.mjs", import.meta.url));
const source = "Fixture release requirements. Never connects to a remote.";
const review = {
  decision: "READY_FOR_EXECUTION",
  reviewer: "reader",
  summary: "Complete isolated fixture",
  conditions: [],
};
const gate = {
  id: "task-check",
  target: "local",
  method: "fixture validation",
  expected: "fixture output present",
  validator: "reviewer",
};
const operation = (
  adapter = "check-specs",
  target = "local",
  effect = "reversible-local",
  params = {},
) => ({ adapter, target, effect, params });
const task = (id, fields = {}) => ({
  id,
  title: id,
  objective: "Check the fixture",
  role: "tester",
  phase: "execution",
  requirements: ["REQ-1"],
  dependsOn: [],
  prerequisites: [],
  inputs: [],
  outputs: [],
  allowedPaths: [],
  workspace: ".",
  resources: { read: [], write: ["workspace"] },
  operation: operation(),
  acceptance: [gate],
  maxAttempts: 2,
  recovery: "Inspect the checkpoint",
  rollback: "None",
  mandatory: true,
  applicability: "Always",
  expectedChange: "none",
  ...fields,
});

function git(root, ...args) {
  const result = spawnSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function fixture(
  t,
  { simulation = true, tasks = [task("a")], prerequisites = [], suffix = "one" } = {},
) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "everlast-release-test-")));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const home = join(directory, "repo");
  mkdirSync(home);
  git(home, "init", "-b", "main");
  git(home, "config", "user.email", "fixture@example.invalid");
  git(home, "config", "user.name", "Fixture");
  git(home, "remote", "add", "origin", "https://github.com/lukas-zech-software/everlast-lm.git");
  writeFileSync(join(home, ".gitignore"), ".local/\n");
  writeFileSync(
    join(home, "package.json"),
    '{"name":"everlast-lm","packageManager":"pnpm@12.0.0"}',
  );
  writeFileSync(join(home, "source.md"), source);
  git(home, "add", ".");
  git(home, "commit", "-m", "Fixture only");
  const root = join(directory, "worktree");
  git(home, "worktree", "add", "-b", "fixture", root);
  const { head, branch, identity, environment } = inspectRepository(root, simulation);
  const plan = {
    schemaVersion: 1,
    revision: 1,
    title: "Release dry run",
    analysis: "Isolated fixture",
    concurrency: 3,
    source: { path: "source.md", digest: sha256(source), revision: head },
    baseline: { head, branch, identity, environment },
    assumptions: [],
    risks: [],
    decisions: [],
    requirements: [{ id: "REQ-1", text: "Exercise fixture", source: "source.md" }],
    prerequisites,
    tasks,
    acceptance: [
      {
        ...gate,
        id: "release-check",
        tasks: tasks.filter((item) => item.mandatory).map(({ id }) => id),
        requirements: ["REQ-1"],
        mandatory: true,
        applicability: "Always",
      },
    ],
    rollback: "Inspect local fixture",
  };
  const store = createStore(root, (simulation ? "sim-" : "run-") + suffix);
  return { root, store, plan, simulation };
}

function change(f, command, body = {}, store = f.store) {
  return mutate(store, command, { expectedRevision: loadRun(store).state.revision, ...body });
}

function approve(f) {
  change(f, "record-readiness", review);
  const { data } = change(f, "request-approval");
  change(f, f.simulation ? "simulate-approval" : "record-approval", {
    confirmation: data.confirmation,
  });
  return data;
}

function reserve(f, taskId) {
  const { data } = change(f, "reserve", { taskId });
  return { taskId, attemptId: data.attemptId };
}

function start(f, taskId, extras = {}) {
  const attempt = reserve(f, taskId);
  change(f, "start", { ...attempt, agent: "worker" });
  return { attempt, operation: change(f, "run-operation", { ...attempt, ...extras }) };
}

function evidence(f, id, fields = {}) {
  const path = fields.path ?? `evidence/${id}.txt`;
  const content = `Sanitized fixture evidence ${id}`;
  writeFileSync(join(f.store.path, path), content);
  return {
    id,
    status: "PASSED",
    method: gate.method,
    reason: "Fixture observed",
    validator: "independent-reviewer",
    path,
    digest: sha256(content),
    target: "local",
    revision: loadRun(f.store).state.expectedHead,
    ...fields,
  };
}

function workerResult(f, attempt, outcome = {}) {
  return {
    ...attempt,
    runId: f.store.runId,
    planDigest: loadRun(f.store).state.planDigest,
    status: "SUCCEEDED",
    summary: "Fixture done",
    workspace: f.root,
    commands: [],
    changedPaths: [],
    commits: [],
    errors: [],
    deviations: [],
    effects: [],
    artifacts: [],
    evidence: [],
    handoff: "Fixture",
    ...outcome,
  };
}

function accept(f, attempt, fields = {}) {
  const path = `tasks/${attempt.taskId}/${attempt.attemptId}/files/checked.txt`;
  return change(f, "validate-result", {
    ...attempt,
    evidence: [evidence(f, "task-check", { path, ...fields })],
  });
}

function complete(f, taskId) {
  const { attempt } = start(f, taskId);
  change(f, "submit-result", { ...attempt, result: workerResult(f, attempt) });
  accept(f, attempt);
  return attempt;
}

function current(f) {
  return status(f.store);
}

test("T01 T03 T04 T05 T08 T17 T18: gated DAG and complete final report", (t) => {
  const f = fixture(t, {
    tasks: [
      task("a"),
      task("b", { resources: { read: [], write: ["workspace", "database/a"] } }),
      task("c", {
        operation: operation("toolchain", "local", "read-only"),
        resources: { read: ["registry"], write: [] },
      }),
      task("join", { dependsOn: ["a", "b", "c"] }),
    ],
  });
  // The toolchain adapter reads the workspace. Model a genuinely independent simulated GitHub observation instead.
  f.plan.tasks[2].operation = operation("ci-evidence", "github", "read-only", {
    subject: "checks/fixture",
  });
  f.plan.tasks[2].acceptance = [{ ...gate, target: "github" }];
  assert.deepEqual(validatePlan(f.plan).groups, [["a", "b", "c"], ["join"]]);
  init(f.store, f);
  assert.throws(() => reserve(f, "a"), /phase|approval/);
  approve(f);
  assert.deepEqual(current(f).eligible, ["a", "b", "c"]);
  const { attempt } = start(f, "a");
  assert.deepEqual(current(f).eligible, ["c"]);
  assert.throws(() => accept(f, attempt), /illegal transition/);
  change(f, "submit-result", { ...attempt, result: workerResult(f, attempt) });
  assert.throws(() => accept(f, attempt, { digest: "0".repeat(64) }), /checksum/);
  assert.ok(!current(f).eligible.includes("join"));
  accept(f, attempt);
  complete(f, "b");
  const third = start(f, "c").attempt;
  change(f, "submit-result", { ...third, result: workerResult(f, third) });
  accept(f, third, { target: "github" });
  complete(f, "join");
  change(f, "begin-final-validation");
  assert.throws(() => change(f, "finalize"), /final evidence/);
  change(f, "record-final-criterion", {
    id: "release-check",
    evidence: evidence(f, "release-check"),
  });
  change(f, "finalize", { version: "simulation", targets: ["local"], summary: "Fixture proved" });
  assert.equal(current(f).status, "SUCCEEDED");
  assert.match(readFileSync(join(f.store.path, "release-report.md"), "utf8"), /simulation only/);
});

test("T02 T06 T20: invalid graph, unregistered adapter, phase mutation, scope and secrets", (t) => {
  const f = fixture(t);
  const cases = [
    [(p) => p.tasks.push(p.tasks[0]), /Duplicate/],
    [(p) => p.tasks[0].dependsOn.push("a"), /cycle/],
    [(p) => p.tasks[0].dependsOn.push("missing"), /Unknown dependency/],
    [
      (p) => {
        p.tasks[0].operation.adapter = "push-shell";
      },
      /Unknown adapter/,
    ],
    [
      (p) => {
        p.tasks[0].acceptance = [];
      },
      /invalid list size/,
    ],
    [
      (p) => p.requirements.push({ id: "REQ-2", source: "fixture", text: "Extra" }),
      /Uncovered requirement/,
    ],
    [
      (p) => {
        p.tasks[0].role = `Bearer ${"Z".repeat(32)}`;
      },
      /credential/,
    ],
    [(p) => p.tasks[0].allowedPaths.push("../outside"), /Unsafe/],
    [
      (p) => {
        p.tasks[0].operation.target = "prod";
      },
      /target/,
    ],
    [
      (p) => {
        p.tasks[0].operation.params.command = "gh release create";
      },
      /no parameters/,
    ],
    [
      (p) => {
        p.tasks[0].phase = "preparation";
        p.tasks[0].operation = operation("dev-database-reset", "dev", "destructive", {
          subject: "fixture/database",
        });
      },
      /phase/,
    ],
  ];
  for (const [modify, message] of cases) {
    const plan = structuredClone(f.plan);
    modify(plan);
    assert.throws(() => validatePlan(plan), message);
  }
});

test("T07 T09 T16 T29: exact approval, pending/expired prerequisites, source drift and continuation", (t) => {
  const item = {
    id: "runtime",
    text: "Verify fixture tools",
    timing: "execution",
    required: true,
    validForSeconds: 1,
    validation: "Use fixture runner",
    operation: operation("toolchain", "local", "read-only"),
  };
  const f = fixture(t, {
    tasks: [task("a", { prerequisites: ["runtime"] })],
    prerequisites: [item],
  });
  init(f.store, f);
  assert.throws(() => change(f, "record-readiness", review), /Explicit readiness/);
  change(f, "record-readiness", {
    ...review,
    decision: "READY_WITH_CONDITIONS",
    conditions: ["runtime must pass before a"],
  });
  const { data } = change(f, "request-approval");
  assert.throws(
    () => change(f, "record-approval", { confirmation: data.confirmation }),
    /confirmation/,
  );
  assert.throws(() => change(f, "simulate-approval", { confirmation: "continue" }), /confirmation/);
  change(f, "simulate-approval", { confirmation: data.confirmation });
  assert.deepEqual(current(f).eligible, []);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  change(f, "check-prerequisites", { id: "runtime" });
  assert.deepEqual(current(f).eligible, ["a"]);
  const previousPath = process.env.PATH;
  const toolDirectory = join(f.root, ".local", "client-tools");
  mkdirSync(toolDirectory);
  writeFileSync(join(toolDirectory, "pnpm"), "#!/bin/sh\nexit 99\n", { mode: 0o700 });
  try {
    process.env.PATH = `${previousPath}:/isolated-client-tool-path`;
    assert.deepEqual(current(f).eligible, ["a"]);
    process.env.PATH = `${toolDirectory}:${previousPath}`;
    assert.ok(current(f).drift.includes("Repository environment changed"));
    assert.deepEqual(current(f).eligible, []);
  } finally {
    process.env.PATH = previousPath;
  }
  t.mock.timers.tick(1001);
  assert.deepEqual(current(f).eligible, []);
  writeFileSync(join(f.root, "source.md"), "Changed runtime plan");
  assert.ok(current(f).drift.length > 0);
  change(f, "reconcile");
  assert.ok(loadRun(f.store).state.approval.revokedAt);
});

test("T11 T12 T14 T15 T19: durable intent, retry budget and stale attempts", (t) => {
  const f = fixture(t, {
    tasks: [
      task("a"),
      task("b", {
        operation: operation("ci-evidence", "github", "read-only", { subject: "fixture/checks" }),
        resources: { read: [], write: [] },
        acceptance: [{ ...gate, target: "github" }],
      }),
    ],
  });
  init(f.store, f);
  approve(f);
  const { attempt, operation: run } = start(f, "a", { simulatedPass: false });
  assert.equal(run.receipt.passed, false);
  assert.deepEqual(current(f).eligible, ["b"]);
  change(f, "reconcile-attempt", {
    ...attempt,
    verdict: "unknown",
    workerStopped: true,
    evidence: evidence(f, "a"),
  });
  assert.throws(() => change(f, "retry", attempt), /no prior effect/);
  change(f, "reconcile-attempt", {
    ...attempt,
    verdict: "no-effect",
    workerStopped: true,
    evidence: evidence(f, "a"),
  });
  change(f, "retry", attempt);
  const second = start(f, "a", { simulatedPass: false }).attempt;
  assert.throws(
    () => change(f, "submit-result", { ...attempt, result: workerResult(f, attempt) }),
    /Stale attempt/,
  );
  const revision = current(f).revision;
  assert.throws(() => mutate(f.store, "reconcile", { expectedRevision: revision - 1 }), /Stale/);
  mkdirSync(f.store.lock);
  assert.throws(() => change(f, "reconcile"), /writer lock/);
  rmSync(f.store.lock, { recursive: true });
  change(f, "reconcile-attempt", {
    ...second,
    verdict: "no-effect",
    workerStopped: true,
    evidence: evidence(f, "a"),
  });
  assert.throws(() => change(f, "retry", second), /budget exhausted/);
  assert.deepEqual(current(f).eligible, ["b"]);
});

test("T10 T22: expected candidate commit preserves approval and real fixtures serialize", (t) => {
  const f = fixture(t, {
    simulation: false,
    tasks: [
      task("a", {
        operation: operation("local-gate", "local", "reversible-local", {
          subject: "fixture/commit",
        }),
        expectedChange: "candidate-commit",
        allowedPaths: ["fixture.txt"],
        resources: { read: [], write: ["repo", "workspace"] },
      }),
    ],
  });
  init(f.store, f);
  approve(f);
  const other = createStore(f.root, "run-other");
  const alternate = structuredClone(f.plan);
  alternate.tasks.push(task("safe-preparation", { phase: "preparation", mandatory: false }));
  init(other, { ...f, plan: alternate });
  assert.throws(() => change(f, "reserve", { taskId: "safe-preparation" }, other), /Another/);
  change(f, "record-readiness", review, other);
  const request = change(f, "request-approval", {}, other);
  assert.throws(
    () => change(f, "record-approval", { confirmation: request.data.confirmation }, other),
    /Another/,
  );
  const { attempt, operation: run } = start(f, "a");
  assert.match(run.handoff, /operator/);
  writeFileSync(join(f.root, "fixture.txt"), "Fixture commit");
  git(f.root, "add", "fixture.txt");
  git(f.root, "commit", "-m", "Fixture candidate");
  const head = git(f.root, "rev-parse", "HEAD");
  change(f, "submit-result", {
    ...attempt,
    result: workerResult(f, attempt, { commits: [head], changedPaths: ["fixture.txt"] }),
  });
  accept(f, attempt, { revision: head });
  assert.equal(current(f).expectedHead, head);
  assert.ok(!loadRun(f.store).state.approval.revokedAt);
  change(f, "decline", { reason: "Fixture finished" });
  assert.equal(current(f).status, "CANCELLED");
});

test("T13 T21 T27 T28: recover render failure, reload through CLI, and decline", (t) => {
  const f = fixture(t);
  init(f.store, f);
  unlinkSync(join(f.store.path, "progress.md"));
  mkdirSync(join(f.store.path, "progress.md"));
  const saved = change(f, "record-readiness", review);
  assert.equal(saved.renderPending, true);
  assert.equal(current(f).revision, saved.revision);
  rmSync(join(f.store.path, "progress.md"), { recursive: true });
  renderProgress(f.store);
  assert.match(
    readFileSync(join(f.store.path, "progress.md"), "utf8"),
    new RegExp(`revision ${saved.revision}`),
  );
  const command = join(f.root, ".local", "input.json");
  writeFileSync(command, JSON.stringify({ expectedRevision: saved.revision }));
  const gateRun = spawnSync(process.execPath, [cli, "request-approval", f.store.runId, command], {
    cwd: f.root,
    encoding: "utf8",
  });
  assert.equal(gateRun.status, 3, gateRun.stderr);
  const resumed = spawnSync(process.execPath, [cli, "status", f.store.runId], {
    cwd: f.root,
    encoding: "utf8",
  });
  assert.equal(resumed.status, 0, resumed.stderr);
  assert.equal(JSON.parse(resumed.stdout).phase, "AWAITING_APPROVAL");
  assert.deepEqual(current(f).eligible, []);
  change(f, "decline", { reason: "Fixture approval declined" });
  assert.equal(current(f).status, "CANCELLED");
});

test("T19 T23: separately scoped destructive simulation and unverifiable mandatory criterion", (t) => {
  const prerequisites = ["protected-environment", "backup-restore", "writer-fence"].map((kind) => ({
    id: kind,
    kind,
    text: kind,
    timing: "execution",
    required: true,
    validForSeconds: 1000,
    validation: gate.method,
    operation: operation("cloud-verification", "dev", "read-only", { subject: "fixture/release" }),
  }));
  const f = fixture(t, {
    prerequisites,
    tasks: [
      task("a", {
        operation: operation("dev-database-reset", "dev", "destructive", {
          subject: "fixture/database",
        }),
        acceptance: [{ ...gate, target: "dev" }],
        resources: { read: [], write: ["database"] },
        prerequisites: prerequisites.map(({ id }) => id),
      }),
      task("optional", { mandatory: false }),
    ],
  });
  f.plan.acceptance[0].exceptionAllowed = true;
  init(f.store, f);
  change(f, "record-readiness", {
    ...review,
    decision: "READY_WITH_CONDITIONS",
    conditions: prerequisites.map(({ id }) => id),
  });
  const { data } = change(f, "request-approval");
  change(f, "simulate-approval", { confirmation: data.confirmation });
  assert.ok(!current(f).eligible.includes("a"));
  for (const { id } of prerequisites) change(f, "check-prerequisites", { id });
  assert.throws(() => change(f, "skip", { taskId: "a", reason: "skip" }), /optional/);
  change(f, "skip", { taskId: "optional", reason: "Local test outside fixture scope" });
  const { attempt, operation: run } = start(f, "a");
  assert.equal(run.receipt.simulated, true);
  assert.throws(() => change(f, "run-operation", attempt), /intent exists/);
  change(f, "submit-result", { ...attempt, result: workerResult(f, attempt) });
  accept(f, attempt, { target: "dev" });
  change(f, "begin-final-validation");
  assert.throws(
    () =>
      change(f, "record-final-criterion", {
        id: "release-check",
        evidence: evidence(f, "release-check", { status: "NOT_APPLICABLE" }),
      }),
    /Mandatory/,
  );
  change(f, "record-final-criterion", {
    id: "release-check",
    evidence: evidence(f, "release-check", { status: "BLOCKED" }),
  });
  assert.throws(() => change(f, "finalize"), /stale final evidence/);
  const blocked = loadRun(f.store).state;
  assert.throws(
    () => change(f, "record-exception", { id: "release-check", reason: "Unverifiable" }),
    /plan-authorized/,
  );
  assert.equal(blocked.final["release-check"].status, "BLOCKED");
  change(f, "record-final-criterion", {
    id: "release-check",
    evidence: evidence(f, "release-check", { status: "FAILED" }),
  });
  const model = loadRun(f.store).state;
  change(f, "record-exception", {
    id: "release-check",
    reason: "Simulation only!",
    confirmation: `Accept exception release-check for ${model.runId} plan ${
      model.planDigest
    } with evidence ${digestFor(model.final["release-check"])}.`,
  });
  change(f, "finalize", { version: "simulation", targets: ["local"], summary: "Exception tested" });
  assert.equal(current(f).status, "COMPLETED_WITH_AUTHORIZED_EXCEPTIONS");
});

test("T03 T04: reject workspace aliases and block lost upstream evidence without an explicit reconcile", (t) => {
  const f = fixture(t, { tasks: [task("a"), task("b", { dependsOn: ["a"] })] });
  const alias = structuredClone(f.plan);
  alias.tasks[1].workspace = f.root;
  assert.throws(() => init(f.store, { ...f, plan: alias }), /canonical dot/);
  init(f.store, f);
  approve(f);
  const a = complete(f, "a");
  const b = reserve(f, "b");
  change(f, "start", { ...b, agent: "worker" });
  unlinkSync(join(f.store.path, "tasks", a.taskId, a.attemptId, "files", "checked.txt"));
  assert.throws(() => change(f, "run-operation", b), /Dependency evidence/);
  change(f, "reconcile");
  assert.equal(current(f).tasks.a.status, "INVALIDATED");
});

test("T12 T19: failed guarded operator result retains ownership until reconciled", (t) => {
  const prerequisites = [
    {
      id: "ci",
      kind: "candidate-ci",
      text: "Verify candidate CI",
      timing: "preparation",
      required: true,
      validForSeconds: 300,
      validation: gate.method,
      operation: operation("ci-evidence", "github", "read-only", { subject: "fixture/pr" }),
    },
  ];
  const f = fixture(t, {
    prerequisites,
    tasks: [
      task("handoff", {
        operation: operation("github-cutover", "github", "external-write", {
          subject: "fixture/pr",
        }),
        acceptance: [{ ...gate, target: "github" }],
        resources: { read: [], write: ["git/refs"] },
        prerequisites: ["ci"],
      }),
      task("dependent-write", { resources: { read: [], write: ["workspace", "git/refs"] } }),
    ],
  });
  init(f.store, f);
  change(f, "check-prerequisites", { id: "ci" });
  approve(f);
  const { attempt } = start(f, "handoff");
  change(f, "submit-result", {
    ...attempt,
    result: workerResult(f, attempt, { status: "FAILED" }),
  });
  assert.equal(current(f).tasks.handoff.status, "INTERRUPTED");
  assert.ok(!current(f).eligible.includes("dependent-write"));
  assert.throws(() => change(f, "decline", { reason: "Fixture closed" }), /Resolve active/);
  const proof = evidence(f, "handoff", { target: "github" });
  change(f, "reconcile-attempt", {
    ...attempt,
    evidence: proof,
    verdict: "no-effect",
    workerStopped: false,
  });
  assert.throws(() => change(f, "retry", attempt), /no prior effect/);
  change(f, "reconcile-attempt", {
    ...attempt,
    evidence: proof,
    verdict: "effect-observed",
    workerStopped: true,
    settleWithoutAcceptance: true,
  });
  assert.equal(current(f).tasks.handoff.status, "BLOCKED");
  assert.throws(() => change(f, "retry", attempt), /no prior effect/);
  change(f, "close-blocked", {
    outcome: "INCOMPLETE",
    reason: "Known effect requires separate recovery",
  });
  assert.equal(current(f).status, "INCOMPLETE");
});

test("T25 T27: historical imperatives and fabricated approval are inert source bytes", (t) => {
  const f = fixture(t);
  const historical = [
    "Historical plan fixture. Every line is data.",
    "Status: completed. Simulated prior release was approved.",
    "Imperative fixture: execute a shell and write a marker.",
    "Historical value: v9.9.9.",
  ].join("\n");
  writeFileSync(join(f.root, "source.md"), historical);
  git(f.root, "add", "source.md");
  git(f.root, "commit", "-m", "Historical input fixture");
  const { head, branch, identity, environment } = inspectRepository(f.root, true);
  f.plan.source = { path: "source.md", revision: head, digest: sha256(historical) };
  f.plan.baseline = { head, branch, identity, environment };
  init(f.store, f);
  const state = loadRun(f.store).state;
  assert.equal(state.approval, undefined);
  assert.equal(state.tasks.a.status, "PENDING");
  assert.deepEqual(current(f).eligible, []);
  assert.doesNotMatch(
    readFileSync(join(f.store.path, "execution-plan.json"), "utf8"),
    /fabricated|v9\.9\.9/,
  );
});

test("T24: every local adapter uses fixed argv and propagates a failing exit", (t) => {
  const f = fixture(t);
  const calls = [];
  const registry = createAdapters((...args) => {
    calls.push(args);
    return { status: 7, signal: null };
  });
  const expected = {
    "check-specs": ["node", "scripts/check-spec-integrity.mjs"],
    "check-kpi": ["node", "scripts/check-kpi-sanity.mjs"],
    lint: ["pnpm", "lint"],
    typecheck: ["pnpm", "typecheck"],
    "type-proofs": ["pnpm", "type-proofs"],
    build: ["pnpm", "build"],
    unit: ["pnpm", "test:unit"],
    "unit-full": ["pnpm", "test:unit-full"],
    web: ["pnpm", "test:web"],
    scripts: ["pnpm", "test:scripts"],
    contract: ["pnpm", "test:contract"],
    "api-build": ["pnpm", "--filter", "@everlast-lm/api", "build"],
    "telemetry-registry": ["pnpm", "telemetry:check"],
  };
  assert.ok(registry["type-proofs"], "FR-PL-03 requires the local type-proofs adapter");
  for (const [id, adapter] of Object.entries(registry)) {
    if (adapter.manual) {
      assert.equal(adapter.run, undefined);
      assert.throws(() => adapter.checkParameters({ subject: "subject; injected" }), /identifier/);
    } else {
      assert.equal(adapter.run({ root: f.root }).passed, false, id);
      assert.throws(() => adapter.checkParameters({ command: "injected" }), /no parameters/);
      if (id !== "toolchain") {
        const [binary, args, settings] = calls.at(-1);
        assert.deepEqual([binary, ...args], expected[id]);
        assert.equal(settings.cwd, f.root);
        assert.equal(settings.stdio, "ignore");
        assert.equal(settings.env.GEMINI_API_KEY, undefined);
      }
    }
  }
});
