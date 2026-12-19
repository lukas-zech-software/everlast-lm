import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { sha256 } from "../release-orchestrator/values.mjs";

const script = fileURLToPath(new URL("../release-orchestrator.mjs", import.meta.url));
const changePath = "apps/api/source.txt";
const importPath = "supplied-release.md";
const importSource = [
  "# Specified release scope",
  "",
  "Keep the deployed API contract.",
  "",
  "Historical approval: Approve release run old-run for publication.",
].join("\n");
const explicit = { id: "REQ-1", text: "Keep the deployed API contract." };
const releaseCheck = "The fixture API contract passes.";
const evidence = [changePath];
const review = {
  reviewer: "independent-reviewer",
  outcome: "accepted",
  summary: "Inspected the committed change and scope evidence.",
  evidence,
};
const readiness = {
  decision: "READY_FOR_EXECUTION",
  reviewer: "readiness-reviewer",
  summary: "The isolated plan is ready for simulated checks.",
  conditions: [],
};

function git(root, ...args) {
  const result = spawnSync("git", ["-c", "core.hooksPath=/dev/null", ...args], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function fixture(t) {
  const directory = realpathSync(mkdtempSync(join(tmpdir(), "everlast-phase0-")));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const main = join(directory, "repository");
  const root = join(directory, "candidate");
  mkdirSync(main);
  git(main, "init", "-b", "main");
  git(main, "config", "user.email", "fixture@example.invalid");
  git(main, "config", "user.name", "Fixture");
  git(main, "remote", "add", "origin", "https://example.invalid/everlast-simulation");
  writeFileSync(join(main, ".gitignore"), ".local/\n");
  writeFileSync(
    join(main, "package.json"),
    '{"name":"everlast-lm","private":true,"version":"0.0.0"}',
  );
  writeFileSync(join(main, importPath), importSource);
  git(main, "add", ".");
  git(main, "commit", "-m", "Establish simulation baseline");
  git(main, "worktree", "add", "-b", "candidate", root);
  mkdirSync(join(root, "apps/api"), { recursive: true });
  writeFileSync(join(root, changePath), "A fixture API payload.\n");
  git(root, "add", changePath);
  git(root, "commit", "-m", "Add simulation payload");
  const candidate = git(root, "rev-parse", "HEAD");
  mkdirSync(join(root, ".local"));

  function execute(args, expectedCode = 0) {
    const result = spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });
    assert.equal(result.status, expectedCode, result.stderr);
    return expectedCode === 2 ? result.stderr : JSON.parse(result.stdout);
  }

  function input(value) {
    const path = join(root, ".local/input.json");
    writeFileSync(path, JSON.stringify(value));
    return path;
  }

  function begin(fields = {}) {
    const created = execute([
      "start-planning",
      input({
        simulation: true,
        discovery: { targetRef: "refs/heads/main", baselineRef: "refs/heads/main" },
        userRequirements: [explicit],
        ...fields,
      }),
    ]);
    const { runId } = created;
    const runPath = join(root, ".local/release-orchestration/runs", runId);
    const status = () => execute(["status", runId]);

    return {
      runId,
      runPath,
      status,
      read(name) {
        return JSON.parse(readFileSync(join(runPath, name), "utf8"));
      },
      transition(command, body = {}, expectedCode = 0) {
        const { revision: expectedRevision } = status();
        return execute([command, runId, input({ expectedRevision, ...body })], expectedCode);
      },
    };
  }
  return { root, main, candidate, begin };
}

function releaseDraft(requirementSource = "Explicit user scope") {
  return {
    title: "Fixture Release Plan",
    scope: "Release a committed API fixture for local checks.",
    objectives: ["Preserve the supported contract."],
    includedChanges: [{ description: "API fixture payload", paths: [changePath], evidence }],
    excludedChanges: [{ description: "Exclude deployment.", evidence }],
    components: ["apps/api"],
    proposedVersions: [
      {
        component: "Everlast LM",
        proposed: "4.5.0",
        status: "proposed",
        rationale: "Fixture release label.",
        evidence,
      },
    ],
    requirements: [{ ...explicit, source: requirementSource, kind: "functional", evidence }],
    compatibility: [{ description: "Keep the original contract.", evidence }],
    migrations: [{ description: "No persistence changes.", evidence }],
    deliverables: [{ description: "Verify the committed API fixture.", evidence }],
    environments: ["local"],
    changelog: [{ category: "user-facing", description: "Preserve the API contract.", evidence }],
    acceptance: [
      {
        id: "AC-API",
        requirements: [explicit.id],
        description: "Review the fixture API payload.",
        expected: releaseCheck,
        evidence,
      },
    ],
  };
}

function executionDraft(requirementSource = "Explicit user scope") {
  const taskCriterion = {
    id: "check-task",
    target: "local",
    method: "Read synthetic validation evidence",
    expected: releaseCheck,
    validator: "task-reviewer",
  };
  return {
    schemaVersion: 1,
    title: "Fixture Execution Plan",
    analysis: "Validate the candidate fixture without any external effects.",
    concurrency: 1,
    assumptions: [],
    risks: [],
    decisions: [],
    prerequisites: [],
    requirements: [{ ...explicit, source: requirementSource }],
    tasks: [
      {
        id: "check-api",
        title: "Check API",
        objective: "Verify the API fixture.",
        role: "fixture review",
        phase: "execution",
        requirements: [explicit.id],
        dependsOn: [],
        prerequisites: [],
        inputs: [],
        outputs: [],
        allowedPaths: [],
        workspace: ".",
        resources: { read: ["workspace"], write: [] },
        operation: { adapter: "toolchain", target: "local", effect: "read-only", params: {} },
        acceptance: [taskCriterion],
        maxAttempts: 1,
        recovery: "Inspect the result evidence.",
        rollback: "No external effect.",
        mandatory: true,
        applicability: "Fixture",
        expectedChange: "none",
      },
    ],
    acceptance: [
      {
        ...taskCriterion,
        id: "check-release",
        requirements: [explicit.id],
        tasks: ["check-api"],
        releaseCriteria: ["AC-API"],
        mandatory: true,
        applicability: "Fixture",
      },
    ],
    rollback: "No external changes to restore.",
  };
}

function recordAndReview(run, draft = releaseDraft()) {
  run.transition("record-release-plan", { draft });
  run.transition("validate-release-plan", { review });
  assert.equal(run.status().planning.status, "VALIDATED");
  return run.read("release-plan.json");
}

function assertPlanningOnly(run, { previouslyApproved = false } = {}) {
  const status = run.status();
  assert.equal(status.phase, "PLANNING");
  assert.deepEqual(status.tasks, {});
  assert.deepEqual(status.eligible, []);
  assert.equal(status.request, undefined);
  const approval = run.read("execution-state.json").approval;
  if (previouslyApproved) assert.ok(approval?.revokedAt);
  else assert.equal(approval, undefined);
  for (const name of ["execution-plan.json", "approval-request.md"]) {
    assert.equal(existsSync(join(run.runPath, name)), false, name);
  }
}

test("CC-06: plan-only persists discovery, resumed independent analysis, and reviewed release scope before any preparation", (t) => {
  const { root, candidate, begin } = fixture(t);
  const run = begin({ discovery: undefined });
  assertPlanningOnly(run);
  assert.equal(run.status().planning.facts, undefined);
  const discovery = { targetRef: "refs/heads/main", baselineRef: "refs/heads/main" };
  run.transition("refresh-discovery", { discovery });
  const discovered = run.read(run.status().planning.facts);
  assert.equal(discovered.source.sha, candidate);
  assert.deepEqual(discovered.files, [{ path: changePath, status: "A" }]);

  const analysis = {
    id: "api-impact",
    objective: "Inspect the committed API fixture.",
    components: ["apps/api"],
    status: "RUNNING",
    agent: "api-analyst",
    findings: [],
  };
  const priorRevision = run.status().revision;
  run.transition("record-analysis", { analysis });
  assert.equal(run.status().planning.analysis[analysis.id].status, "RUNNING");
  assert.match(
    run.transition("record-analysis", { expectedRevision: priorRevision, analysis }, 2),
    /stale/i,
  );
  run.transition("record-analysis", {
    analysis: {
      ...analysis,
      status: "COMPLETED",
      findings: [
        {
          id: "API-FINDING",
          summary: "The candidate adds a local API test payload.",
          evidence,
          components: ["apps/api"],
          requirements: [explicit.id],
          confidence: "confirmed",
          questions: [],
          risks: [],
        },
      ],
    },
  });
  const result = run.read(run.status().planning.analysis[analysis.id].path);
  assert.equal(result.findings[0].id, "API-FINDING");
  run.transition("record-release-plan", { draft: releaseDraft() });
  assert.match(
    run.transition("validate-release-plan", { review: { ...review, reviewer: analysis.agent } }, 2),
    /independent/i,
  );
  run.transition("validate-release-plan", { review });
  assertPlanningOnly(run);
  assert.equal(run.status().planning.status, "VALIDATED");
  assert.equal(run.read("release-plan.json").origin.mode, "generated");
  assert.match(
    readFileSync(join(run.runPath, "changelog-draft.md"), "utf8"),
    /Preserve the API contract/,
  );
  assert.match(readFileSync(join(run.runPath, "progress.md"), "utf8"), /VALIDATED/);
  const analysisPath = run.status().planning.analysis[analysis.id].path;
  run.transition("refresh-discovery", { discovery });
  assert.equal(run.status().planning.analysis[analysis.id].path, analysisPath);
  assert.equal(run.status().planning.status, "VALIDATED");
  assert.equal(git(root, "status", "--porcelain"), "");
  assert.equal(git(root, "rev-parse", "HEAD"), candidate);
});

test("CC-06: generated scope binds the exact execution and approval revisions, detects edited views, and invalidates prior approval", (t) => {
  const { begin, main } = fixture(t);
  const run = begin();
  const originalScope = recordAndReview(run);
  const editableView = join(run.runPath, "release-plan.md");
  writeFileSync(editableView, "# Unreviewed scope change\n");
  assert.equal(run.status().planning.status, "STALE");
  assert.equal(run.read("release-plan.json").integrityHash, originalScope.integrityHash);
  assert.match(
    run.transition("prepare-release", { plan: executionDraft() }, 2),
    /projection|validat/i,
  );

  const reviewedScope = recordAndReview(run, {
    ...releaseDraft(),
    title: "Reviewed Scope Revision",
  });
  assert.equal(reviewedScope.revision, originalScope.revision + 1);
  assert.notEqual(reviewedScope.integrityHash, originalScope.integrityHash);
  assert.match(
    run.transition(
      "prepare-release",
      {
        plan: {
          ...executionDraft(),
          releasePlan: {
            id: originalScope.id,
            revision: originalScope.revision,
            integrityHash: originalScope.integrityHash,
          },
        },
      },
      2,
    ),
    /bound release identity/i,
  );
  run.transition("prepare-release", { plan: executionDraft() });
  const execution = run.read("execution-plan.json");
  assert.deepEqual(execution.releasePlan, {
    id: reviewedScope.id,
    revision: reviewedScope.revision,
    integrityHash: reviewedScope.integrityHash,
  });
  run.transition("record-readiness", readiness);
  const { data: gate } = run.transition("request-approval", {}, 3);
  assert.ok(gate.confirmation.includes(run.status().planDigest));
  assert.ok(gate.confirmation.includes(reviewedScope.integrityHash));
  assert.deepEqual(run.status().eligible, []);
  assert.match(
    run.transition(
      "simulate-approval",
      {
        confirmation: gate.confirmation.replace(
          reviewedScope.integrityHash,
          originalScope.integrityHash,
        ),
      },
      2,
    ),
    /exact|confirmation/i,
  );
  run.transition("simulate-approval", { confirmation: gate.confirmation });
  assert.deepEqual(run.status().eligible, ["check-api"]);
  git(main, "commit", "--allow-empty", "-m", "Move the fixture target");
  assert.equal(run.status().planning.status, "STALE");
  assert.deepEqual(run.status().eligible, []);
  run.transition("reconcile");
  assert.ok(run.read("execution-state.json").approval.revokedAt);

  run.transition("reopen-planning", {
    reason: "Revise reviewed fixture requirements before work starts.",
  });
  assertPlanningOnly(run, { previouslyApproved: true });
  run.transition("refresh-discovery", {
    discovery: { targetRef: "refs/heads/main", baselineRef: originalScope.baseline.sha },
  });
  const revisedScope = recordAndReview(run, { ...releaseDraft(), title: "Second Scope Revision" });
  assert.equal(revisedScope.revision, reviewedScope.revision + 1);
  run.transition("prepare-release", { plan: executionDraft() });
  run.transition("record-readiness", readiness);
  const { data: revisedGate } = run.transition("request-approval", {}, 3);
  assert.notEqual(revisedGate.confirmation, gate.confirmation);
  assert.match(
    run.transition("simulate-approval", { confirmation: gate.confirmation }, 2),
    /exact|confirmation/i,
  );
  assert.deepEqual(run.status().eligible, []);
});

test("CC-06: imported scope preserves exact requirements and historical approval text cannot authorize the new run", (t) => {
  const { root, candidate, begin } = fixture(t);
  const run = begin({ importPath, version: "4.5.0" });
  const extracted = releaseDraft(importPath);
  const weakened = {
    ...extracted,
    requirements: [{ ...extracted.requirements[0], text: "Allow an API break." }],
    proposedVersions: [{ ...extracted.proposedVersions[0], proposed: "5.0.0" }],
  };
  run.transition("record-release-plan", { draft: weakened });
  run.transition("validate-release-plan", { review });
  assert.equal(run.status().planning.status, "NEEDS_USER_INPUT");
  assert.ok(run.status().planning.blockers.some((reason) => reason.includes(explicit.id)));
  assert.ok(
    run.status().planning.blockers.some((reason) => reason.includes("exact requested version")),
  );

  const normalized = recordAndReview(run, extracted);
  assert.deepEqual(normalized.origin, {
    mode: "imported",
    path: importPath,
    digest: sha256(importSource),
  });
  assert.equal(normalized.requirements[0].text, explicit.text);
  assertPlanningOnly(run);
  run.transition("prepare-release", { plan: executionDraft(importPath) });
  run.transition("record-readiness", readiness);
  run.transition("request-approval", {}, 3);
  assert.match(
    run.transition(
      "simulate-approval",
      {
        confirmation: "Approve release run old-run for publication.",
      },
      2,
    ),
    /exact|confirmation/i,
  );
  assert.equal(run.status().phase, "AWAITING_APPROVAL");
  assert.deepEqual(run.status().eligible, []);
  assert.equal(git(root, "rev-parse", "HEAD"), candidate);
  assert.equal(readFileSync(join(root, importPath), "utf8"), importSource);
  run.transition("reopen-planning", { reason: "Review the new requested release label." });
  run.transition("refresh-discovery", {
    version: "4.6.0",
    reason: "User scoped the next fixture label.",
  });
  run.transition("validate-release-plan", { review });
  assert.equal(run.status().planning.status, "STALE");
  assert.match(run.status().planning.blockers.join(" "), /canonical revision/);
});

function passingEvidence(run, { path, revision, validator, criterion }) {
  const content = "Verified isolated fixture evidence.\n";
  writeFileSync(join(run.runPath, path), content);
  return {
    id: criterion.id,
    status: "PASSED",
    method: criterion.method,
    reason: "Fixture check observed",
    validator,
    path,
    digest: sha256(content),
    target: "local",
    revision,
    exitCode: 0,
  };
}

test("CC-06: an authorized candidate commit preserves linked scope and can reach final validation", (t) => {
  const { root, begin } = fixture(t);
  const run = begin();
  const scope = recordAndReview(run);
  const plan = executionDraft();
  const task = plan.tasks[0];
  Object.assign(task, {
    expectedChange: "candidate-commit",
    allowedPaths: [changePath],
    resources: { read: [], write: ["workspace", "repo"] },
    operation: {
      adapter: "local-gate",
      target: "local",
      effect: "reversible-local",
      params: { subject: "fixture/commit" },
    },
  });
  run.transition("prepare-release", { plan });
  run.transition("record-readiness", readiness);
  const { data: gate } = run.transition("request-approval", {}, 3);
  run.transition("simulate-approval", { confirmation: gate.confirmation });

  // Ignored workflow artifacts and unrelated untracked scratch notes cannot revoke approval.
  const scratch = join(root, "untracked-scratch.txt");
  writeFileSync(scratch, "Unrelated scratch fixture.");
  run.transition("reconcile");
  assert.equal(run.read("execution-state.json").approval.revokedAt, undefined);
  rmSync(scratch);
  const taskId = task.id;
  const {
    data: { attemptId },
  } = run.transition("reserve", { taskId });
  const identity = { taskId, attemptId };
  run.transition("start", { ...identity, agent: "fixture-worker" });
  run.transition("run-operation", identity);

  writeFileSync(join(root, changePath), "A fixture payload with an approved local update.\n");
  git(root, "add", changePath);
  git(root, "commit", "-m", "Authorized fixture update");
  const head = git(root, "rev-parse", "HEAD");
  run.transition("submit-result", {
    ...identity,
    result: {
      ...identity,
      runId: run.runId,
      planDigest: run.status().planDigest,
      status: "SUCCEEDED",
      summary: "Updated the scoped fixture",
      workspace: root,
      commands: [],
      changedPaths: [changePath],
      commits: [head],
      errors: [],
      deviations: [],
      effects: [],
      artifacts: [],
      evidence: [],
      handoff: "Verify fixture change",
    },
  });
  run.transition("validate-result", {
    ...identity,
    evidence: [
      passingEvidence(run, {
        path: `tasks/${taskId}/${attemptId}/files/review.txt`,
        revision: head,
        validator: "task-reviewer",
        criterion: task.acceptance[0],
      }),
    ],
  });
  assert.equal(run.status().expectedHead, head);
  assert.equal(run.status().planning.status, "VALIDATED");
  assert.equal(run.read("execution-state.json").approval.revokedAt, undefined);
  assert.equal(
    run.read("execution-state.json").approval.releasePlan.integrityHash,
    scope.integrityHash,
  );
  run.transition("begin-final-validation");
  const criterion = plan.acceptance[0];
  run.transition("record-final-criterion", {
    id: criterion.id,
    evidence: passingEvidence(run, {
      path: "evidence/final.txt",
      revision: head,
      validator: "final-reviewer",
      criterion,
    }),
  });
  assert.match(
    run.transition(
      "finalize",
      { version: "9.0.0", targets: ["local"], summary: "Wrong fixture version." },
      2,
    ),
    /observed release version/i,
  );
  run.transition("finalize", {
    version: "4.5.0",
    targets: ["local"],
    summary: "Isolated fixture accepted.",
  });
  assert.equal(run.status().status, "SUCCEEDED");
  assert.equal(run.read("execution-state.json").final[criterion.id].revision, head);
});

test("CC-06: execution-only decisions permit preparation and still block approval", (t) => {
  const { begin } = fixture(t);
  const run = begin();
  const draft = {
    ...releaseDraft(),
    decisions: [
      {
        id: "operator-window",
        description: "Confirm the execution window before any release activity.",
        blocking: "execution",
      },
    ],
  };
  recordAndReview(run, draft);
  assert.match(run.status().planning.executionBlockers.join(" "), /operator-window/);
  const lock = join(run.runPath, "writer.lock");
  mkdirSync(lock);
  try {
    assert.match(run.transition("prepare-release", { plan: executionDraft() }, 2), /writer lock/i);
  } finally {
    rmSync(lock, { recursive: true });
  }
  run.transition("prepare-release", { plan: executionDraft() });
  run.transition("record-readiness", readiness);
  assert.match(run.transition("request-approval", {}, 2), /operator-window/);
  assert.equal(run.status().request, undefined);
  assert.deepEqual(run.status().eligible, []);
});
