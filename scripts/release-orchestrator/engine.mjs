import {
  attemptOf,
  checkArtifacts,
  checkEvidence,
  checkResults,
  evidenceExists,
  fresh,
  verifiedTask,
} from "./evidence.mjs";
import { approvalText, renderReports } from "./reports.mjs";
import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { join } from "node:path";
import { git, inspectRepository } from "./project.mjs";
import {
  digestFor,
  gated,
  operationFor,
  schemas,
  scopeFor,
  tasksConflict,
  validate,
  validatePlan,
} from "./model.mjs";
import {
  attemptDirectory,
  checkpoint,
  claimRepository,
  initializeStore,
  loadRun,
  ownsRepository,
  releaseRepository,
  savePlan,
  secureDirectory,
  sourceDigest,
  withLock,
  writeJson,
} from "./store.mjs";
import {
  bindExecutionPlan,
  candidateBaseline,
  checkpointInitialDiscovery,
  linkedReleaseSource,
  planningContext,
  markPlanningStale,
  planningDrift,
  planningStatus,
  recordAnalysis,
  recordReleasePlan,
  refreshDiscovery,
  validateReleaseRevision,
} from "./planning.mjs";
import {
  releaseExecutionBlockers,
  validateReleaseTraceability,
  verifyReportedVersion,
} from "./release-plan.mjs";
import { demand, relativePath, safeText, timestamp } from "./values.mjs";

const active = new Set(["RESERVED", "RUNNING", "AWAITING_VALIDATION", "INTERRUPTED"]);
const passed = (task, state) => state.tasks[task.id].status === "COMPLETED";
const newTasks = (plan) =>
  Object.fromEntries(plan.tasks.map(({ id }) => [id, { status: "PENDING", attempts: [] }]));

const baseline = (root, simulation) => candidateBaseline(inspectRepository(root, simulation));
const dirtyCandidate = "Candidate worktree has uncommitted changes";

function validateWorktreeAliases(store, plan) {
  demand(
    plan.tasks.every((task) => task.workspace !== store.root),
    "Use the canonical dot workspace for the candidate checkout",
  );
}

function verifyWorkspace(store, context, task) {
  const path = task.workspace === "." ? store.root : task.workspace;
  demand(
    typeof path === "string" &&
      path.startsWith("/") &&
      realpathSync(path) === path &&
      (task.workspace === "." || path !== store.root),
    "Task workspace must be an existing physical checkout",
  );
  const repository = inspectRepository(path, context.state.simulation);
  demand(
    repository.identity === context.state.baseline.identity,
    "Task workspace belongs to a different Git repository",
  );
  demand(
    context.state.simulation ||
      (repository.linked && !["main", "release/v4.5", "HEAD"].includes(repository.branch)),
    "Task workspace must be a dedicated linked worktree with its own branch",
  );
  return { path, repository };
}

function drift(store, context, allowCandidate = false) {
  const { state, plan } = context;
  if (state.phase === "PLANNING" || !plan) return planningDrift(store, context);
  try {
    const repository = inspectRepository(store.root, state.simulation);
    const reasons = [];
    for (const key of ["branch", "identity", "environment"]) {
      if (state.baseline[key] !== repository[key]) reasons.push(`Repository ${key} changed`);
    }
    if (!allowCandidate && repository.head !== state.expectedHead)
      reasons.push("Candidate revision changed");
    if (!allowCandidate && !repository.clean) reasons.push(dirtyCandidate);
    if (sourceDigest(store.root, plan.source.path) !== plan.source.digest)
      reasons.push("Source plan changed");
    return [
      ...reasons,
      ...planningDrift(store, context, {
        ...(allowCandidate ? { prospectiveHead: repository.head } : {}),
      }),
    ];
  } catch {
    return ["Candidate, environment or source plan could not be verified"];
  }
}

function validApproval(store, context) {
  const { state, plan } = context;
  const approval = state.approval;
  return Boolean(
    approval &&
    !approval.revokedAt &&
    approval.planDigest === state.planDigest &&
    digestFor(approval.releasePlan ?? null) === digestFor(plan.releasePlan ?? null) &&
    approval.scopeDigest === digestFor(scopeFor(plan)) &&
    approval.simulation === state.simulation &&
    (state.simulation || ownsRepository(store, inspectRepository(store.root))),
  );
}

function approvalBlock(store, context) {
  try {
    return validApproval(store, context)
      ? []
      : ["Exact plan approval is absent, inactive or unowned"];
  } catch {
    return ["Repository approval reservation could not be verified"];
  }
}

function requiredPreparation(store, plan, state) {
  return [
    ...plan.prerequisites
      .filter(
        (item) =>
          item.required &&
          item.timing === "preparation" &&
          !fresh(store, state.prerequisites[item.id]),
      )
      .map((item) => `Missing or expired prerequisite ${item.id}`),
    ...plan.tasks
      .filter((item) => item.mandatory && item.phase === "preparation" && !passed(item, state))
      .map((item) => `Preparation task not validated: ${item.id}`),
  ];
}

function dependencyProblems(store, context, task) {
  const { state, plan } = context;
  const messages = [];
  const checked = new Set();
  const remaining = [...task.dependsOn];
  while (remaining.length) {
    const id = remaining.pop();
    if (checked.has(id)) continue;
    checked.add(id);
    const entry = state.tasks[id];
    if (!verifiedTask(store, entry)) messages.push(`Dependency evidence missing or invalid: ${id}`);
    remaining.push(...plan.tasks.find((candidate) => candidate.id === id).dependsOn);
  }
  for (const input of task.inputs) {
    const producer = plan.tasks.find((candidate) => candidate.outputs.includes(input));
    const artifact = attemptOf(state.tasks[producer.id])?.result?.artifacts.find(
      (item) => item.id === input,
    );
    if (!artifact || !evidenceExists(store, artifact))
      messages.push(`Artifact missing or changed: ${input}`);
  }
  return messages;
}

function taskReasons(store, context, task, runtime, ignoreStatus = false) {
  const { state, plan } = context;
  const reason = [...runtime];
  const entry = state.tasks[task.id];
  if (!ignoreStatus && !["PENDING", "READY"].includes(entry.status))
    reason.push(`Task is ${entry.status}`);
  if (state.phase !== (task.phase === "preparation" ? "PREPARING" : "EXECUTING"))
    reason.push("Run phase does not permit task");
  if (task.phase === "execution")
    reason.push(...approvalBlock(store, context), ...requiredPreparation(store, plan, state));
  reason.push(...dependencyProblems(store, context, task));
  for (const key of task.prerequisites)
    if (!fresh(store, state.prerequisites[key])) reason.push(`Prerequisite not current: ${key}`);
  const running = plan.tasks.filter((other) => active.has(state.tasks[other.id].status));
  for (const other of running) {
    if (other.id !== task.id && tasksConflict(task, other))
      reason.push(`Resource reserved by ${other.id}`);
  }
  if (!ignoreStatus && running.length >= plan.concurrency) reason.push("Concurrency limit reached");
  return [...new Set(reason)];
}

export function eligibility(store, context) {
  const runtime = drift(store, context);
  if (context.state.phase === "PLANNING" || !context.plan)
    return { eligible: [], blocked: {}, drift: runtime };
  const candidates = context.plan.tasks.filter((task) =>
    ["PENDING", "READY"].includes(context.state.tasks[task.id].status),
  );
  const eligible = [];
  const blocked = {};
  for (const task of candidates) {
    const reasons = taskReasons(store, context, task, runtime);
    if (reasons.length) blocked[task.id] = reasons;
    else eligible.push(task.id);
  }
  return { eligible, blocked, drift: runtime };
}

function render(store, context) {
  renderReports(store, context, eligibility(store, context));
}

function commit(store, context, type, details = {}) {
  return checkpoint(store, context, type, details, render);
}

function initialState(store, simulation, checkout, phase) {
  demand(
    typeof simulation === "boolean" && store.runId.startsWith(simulation ? "sim-" : "run-"),
    "Invalid initial run identity",
  );
  return {
    schemaVersion: 1,
    runId: store.runId,
    simulation,
    revision: 0,
    source: {},
    baseline: checkout,
    expectedHead: checkout.head,
    createdAt: timestamp(),
    phase,
    status: phase,
    blockers: [],
    prerequisites: {},
    tasks: {},
    final: {},
    exceptions: {},
  };
}

export function startPlanning(store, input) {
  safeText(input);
  demand(
    Object.keys(input).every((key) =>
      ["simulation", "discovery", "importPath", "userRequirements", "version"].includes(key),
    ),
    "Unexpected start-planning input field",
  );
  const { simulation = false } = input;
  const repository = inspectRepository(store.root, simulation);
  demand(
    simulation ||
      (repository.linked && !["main", "release/v4.5", "HEAD"].includes(repository.branch)),
    "Start planning from a dedicated linked worktree",
  );
  const state = initialState(store, simulation, candidateBaseline(repository), "PLANNING");
  const context = planningContext(store, state, input);
  initializeStore(store);
  return withLock(store, () => {
    checkpointInitialDiscovery(store, context);
    return commit(store, context, "planning-started");
  });
}

export function init(store, { plan, simulation = false }) {
  demand(!plan?.releasePlan, "Use prepare-release to link a canonical Release Plan");
  validatePlan(plan);
  validateWorktreeAliases(store, plan);
  demand(
    plan.revision === 1 &&
      typeof simulation === "boolean" &&
      store.runId.startsWith(simulation ? "sim-" : "run-"),
    "Invalid initial run identity",
  );
  const repository = inspectRepository(store.root, simulation);
  demand(
    repository.clean &&
      (simulation ||
        (repository.linked && !["main", "release/v4.5", "HEAD"].includes(repository.branch))),
    "Start from a clean dedicated linked worktree on a feature branch",
  );
  demand(
    digestFor(plan.baseline) === digestFor(baseline(store.root, simulation)),
    "Initial repository baseline differs",
  );
  demand(
    sourceDigest(store.root, plan.source.path) === plan.source.digest,
    "Source plan checksum differs",
  );
  initializeStore(store);
  return withLock(store, () => {
    const state = {
      ...initialState(store, simulation, plan.baseline, "PREPARING"),
      planDigest: savePlan(store, plan),
      planRevision: 1,
      source: plan.source,
      tasks: newTasks(plan),
    };
    return commit(store, { state, plan }, "run-created");
  });
}

function findAttempt(state, body, statuses) {
  demand(Object.hasOwn(state.tasks, body.taskId), "Unknown task");
  const entry = state.tasks[body.taskId];
  const attempt = attemptOf(entry);
  demand(
    statuses.includes(entry.status) && attempt?.id === body.attemptId,
    "Stale attempt or illegal transition",
  );
  return { entry, attempt };
}

function liveReservation(state) {
  return Object.values(state.tasks).some((task) => active.has(task.status));
}

function terminalGuard(state) {
  demand(state.phase !== "TERMINAL", "Run is terminal");
}

function invalidateEvidence(store, { state, plan }) {
  const invalid = new Set(
    plan.tasks
      .filter((task) => passed(task, state) && !verifiedTask(store, state.tasks[task.id]))
      .map((task) => task.id),
  );
  for (const id of invalid) {
    for (const task of plan.tasks.filter((item) => item.dependsOn.includes(id)))
      invalid.add(task.id);
  }
  for (const id of invalid) {
    const entry = state.tasks[id];
    if (entry.status === "COMPLETED") entry.status = "INVALIDATED";
  }
  if (invalid.size) {
    state.final = {};
    state.exceptions = {};
    if (state.phase === "FINAL_VALIDATION") state.phase = "EXECUTING";
  }
  return invalid;
}

function reconcile(store, context) {
  const { state, plan } = context;
  const candidate = plan.tasks.some(
    (task) => task.expectedChange === "candidate-commit" && active.has(state.tasks[task.id].status),
  );
  const changed = drift(store, context, candidate);
  const material = changed.filter((reason) => reason !== dirtyCandidate);
  if (material.length && state.approval && !state.approval.revokedAt)
    state.approval.revokedAt = timestamp();
  if (material.length && state.planning) markPlanningStale(store, state.planning, material);
  const invalid = invalidateEvidence(store, context);
  const uncertain = plan.tasks
    .filter((task) => active.has(state.tasks[task.id].status))
    .map((task) => ({
      taskId: task.id,
      status: state.tasks[task.id].status,
      attempt: attemptOf(state.tasks[task.id]),
    }));
  if (state.approval?.revokedAt && !changed.length)
    changed.push("Approval revoked; a renewed revision or explicit closure is required");
  state.blockers = [
    ...changed,
    ...[...invalid].map((id) => `Dependency evidence invalidated: ${id}`),
  ];
  state.status = state.blockers.length ? "BLOCKED" : state.phase;
  return { uncertain, invalidated: [...invalid], blocked: state.blockers };
}

export function status(store) {
  const context = loadRun(store);
  const { state } = context;
  const plan = state.phase === "PLANNING" ? undefined : context.plan;
  return {
    runId: state.runId,
    phase: state.phase,
    status: state.status,
    simulation: state.simulation,
    revision: state.revision,
    planDigest: state.phase === "PLANNING" ? undefined : state.planDigest,
    expectedHead: state.expectedHead,
    tasks: Object.fromEntries(
      (plan?.tasks ?? []).map(({ id }) => [
        id,
        { status: state.tasks[id].status, attemptId: attemptOf(state.tasks[id])?.id },
      ]),
    ),
    request: state.phase === "PLANNING" ? undefined : state.request,
    blockers: state.blockers,
    prerequisiteStatus: Object.fromEntries(
      (plan?.prerequisites ?? []).map(({ id }) => [id, fresh(store, state.prerequisites[id])]),
    ),
    planning: planningStatus(store, context),
    ...eligibility(store, context),
  };
}

function taskFor(plan, body) {
  const task = plan.tasks.find(({ id }) => id === body.taskId);
  demand(task, "Unknown task");
  return task;
}

function recordPrerequisite(store, context, body) {
  const { state, plan } = context;
  const item = plan.prerequisites.find(({ id }) => id === body.id);
  demand(
    item &&
      (item.timing === "preparation"
        ? ["PREPARING", "AWAITING_APPROVAL", "EXECUTING", "FINAL_VALIDATION"].includes(state.phase)
        : ["EXECUTING", "FINAL_VALIDATION"].includes(state.phase)),
    "Prerequisite is unavailable in this phase",
  );
  demand(!drift(store, context).length, "Cannot record prerequisite on a drifted candidate");
  const adapter = operationFor(item.operation, item.timing);
  demand(
    !liveReservation(state) || adapter.effect === "read-only",
    "A task reservation owns the workspace",
  );
  let outcome;
  if (state.simulation) outcome = { passed: body.simulatedPass !== false, simulated: true };
  else if (adapter.manual) {
    demand(
      body.evidence?.method === item.validation,
      "Prerequisite evidence method differs from the plan",
    );
    const evidence = checkEvidence(store, body.evidence, {
      id: item.id,
      target: item.operation.target,
      head: state.expectedHead,
    });
    outcome = { passed: evidence.status === "PASSED", evidence };
  } else {
    if (adapter.effect === "reversible-local") {
      claimRepository(store, inspectRepository(store.root));
      state.prerequisites[item.id] = { passed: false, pending: true, checkedAt: timestamp() };
      commit(store, context, "prerequisite-started", { id: item.id });
    }
    outcome = adapter.run({
      root: store.root,
      params: item.operation.params,
      target: item.operation.target,
    });
  }
  state.prerequisites[item.id] = {
    ...outcome,
    checkedAt: timestamp(),
    expiresAt: new Date(Date.now() + item.validForSeconds * 1000).toISOString(),
    revision: state.expectedHead,
    environment: state.baseline.environment,
  };
  return { id: item.id, passed: outcome.passed };
}

function reviewReadiness(store, context, body) {
  const { state, plan } = context;
  demand(
    state.phase === "PREPARING" && !liveReservation(state),
    "Readiness review requires settled preparation",
  );
  demand(
    typeof body.reviewer === "string" &&
      body.reviewer.trim() &&
      typeof body.summary === "string" &&
      body.summary.trim() &&
      ["READY_FOR_EXECUTION", "READY_WITH_CONDITIONS", "BLOCKED"].includes(body.decision) &&
      Array.isArray(body.conditions) &&
      body.conditions.every((item) => typeof item === "string" && item.trim()),
    "Readiness review requires an independent reviewer, decision, summary and conditions",
  );
  const blockers = [...drift(store, context), ...requiredPreparation(store, plan, state)];
  if (body.decision !== "BLOCKED") {
    demand(!blockers.length, blockers.join("; "));
    const remaining = plan.prerequisites.filter(
      (item) =>
        item.required && item.timing === "execution" && !fresh(store, state.prerequisites[item.id]),
    );
    if (remaining.length)
      demand(
        body.decision === "READY_WITH_CONDITIONS" &&
          remaining.every((item) =>
            body.conditions.some((condition) => condition.includes(item.id)),
          ),
        "Explicit readiness conditions are required for pending execution prerequisites",
      );
  }
  demand(
    body.decision !== "READY_WITH_CONDITIONS" || body.conditions.length,
    "Conditional readiness needs conditions",
  );
  state.readiness = {
    reviewer: body.reviewer,
    summary: body.summary,
    decision: body.decision,
    conditions: body.conditions,
    at: timestamp(),
  };
  state.blockers = blockers;
  if (body.decision === "BLOCKED") state.blockers.push(body.summary);
  state.status = state.blockers.length ? "BLOCKED" : "PREPARING";
  return state.readiness;
}

function requestApproval(store, context) {
  const { state, plan } = context;
  demand(
    state.phase === "PREPARING" &&
      state.readiness &&
      state.readiness.decision !== "BLOCKED" &&
      !liveReservation(state),
    "An independent readiness review and settled preparation are required",
  );
  const blockers = [
    ...drift(store, context),
    ...requiredPreparation(store, plan, state),
    ...releaseExecutionBlockers(context.releasePlan),
  ];
  demand(!blockers.length, blockers.join("; "));
  state.request = {
    id: randomUUID(),
    at: timestamp(),
    runId: state.runId,
    planDigest: state.planDigest,
    scopeDigest: digestFor(scopeFor(plan)),
    ...(plan.releasePlan ? { releasePlan: plan.releasePlan } : {}),
  };
  state.phase = "AWAITING_APPROVAL";
  state.status = state.phase;
  return { confirmation: approvalText(state.request), request: state.request };
}

function approve(store, context, body, simulation) {
  const { state, plan } = context;
  demand(
    simulation === state.simulation &&
      state.phase === "AWAITING_APPROVAL" &&
      state.request &&
      body.confirmation === approvalText(state.request),
    "Exact run, plan, approval request and scope confirmation are required",
  );
  const blockers = [
    ...drift(store, context),
    ...requiredPreparation(store, plan, state),
    ...releaseExecutionBlockers(context.releasePlan),
  ];
  demand(!blockers.length, blockers.join("; "));
  if (!simulation) claimRepository(store, inspectRepository(store.root));
  state.approval = {
    ...state.request,
    simulation,
    recordedAt: timestamp(),
    confirmation: body.confirmation,
  };
  state.phase = "EXECUTING";
  state.status = state.phase;
  return { requestId: state.request.id, simulation };
}

function reserve(store, context, body) {
  const { state, plan } = context;
  const task = taskFor(plan, body);
  const reasons = taskReasons(store, context, task, drift(store, context));
  demand(!reasons.length, reasons.join("; "));
  const { path, repository } = verifyWorkspace(store, context, task);
  demand(
    repository.clean && repository.head === state.expectedHead,
    "Task workspace is dirty or not at the expected candidate",
  );
  if (
    !state.simulation &&
    task.phase === "preparation" &&
    task.operation.effect === "reversible-local"
  ) {
    claimRepository(store, repository);
  }
  const entry = state.tasks[task.id];
  const attempt = {
    id: randomUUID(),
    reservedAt: timestamp(),
    workspace: path,
    workspaceHead: repository.head,
    workspaceBranch: repository.branch,
    workspaceEnvironment: repository.environment,
  };
  entry.attempts.push(attempt);
  entry.status = "RESERVED";
  const directory = attemptDirectory(store, task.id, attempt.id);
  secureDirectory(join(directory, "files"));
  const dependencies = Object.fromEntries(
    task.dependsOn.map((id) => [id, attemptOf(state.tasks[id]).result.artifacts]),
  );
  const contract = {
    runId: state.runId,
    planDigest: state.planDigest,
    taskId: task.id,
    attemptId: attempt.id,
    source: state.source,
    ...(plan.releasePlan ? { releasePlan: plan.releasePlan } : {}),
    revision: state.expectedHead,
    simulation: state.simulation,
    workspace: path,
    task,
    dependencies,
    result: `tasks/${task.id}/${attempt.id}/result.json`,
    instructions: [
      "AGENTS.md",
      ".specify/memory/constitution.md",
      "docs/agent-architecture-guardrails.md",
    ],
  };
  writeJson(join(directory, "contract.json"), contract);
  return { taskId: task.id, attemptId: attempt.id, contractPath: join(directory, "contract.json") };
}

function dispatch(context, body) {
  const { attempt, entry } = findAttempt(context.state, body, ["RESERVED"]);
  demand(
    body.agent === undefined || (typeof body.agent === "string" && body.agent.trim()),
    "Invalid agent identifier",
  );
  attempt.agent = body.agent ?? "unavailable";
  attempt.dispatchedAt = timestamp();
  entry.status = "RUNNING";
  return { taskId: body.taskId, attemptId: attempt.id, agent: attempt.agent };
}

function operationIntent(store, context, body) {
  const { state, plan } = context;
  const task = taskFor(plan, body);
  const { attempt } = findAttempt(state, body, ["RUNNING"]);
  demand(!attempt.operation, "Operation intent exists; reconcile the original attempt");
  const reasons = taskReasons(store, context, task, drift(store, context), true);
  demand(!reasons.length, reasons.join("; "));
  const { path, repository } = verifyWorkspace(store, context, task);
  demand(
    path === attempt.workspace &&
      repository.clean &&
      repository.head === attempt.workspaceHead &&
      repository.branch === attempt.workspaceBranch &&
      repository.environment === attempt.workspaceEnvironment &&
      repository.head === state.expectedHead,
    "Reserved task workspace changed",
  );
  const adapter = operationFor(task.operation, task.phase);
  if (gated(task)) {
    const confirmation = `Authorize ${state.runId} plan ${state.planDigest} task ${
      task.id
    } attempt ${attempt.id} for ${task.operation.adapter} on ${task.operation.target}.`;
    if (!state.simulation)
      demand(
        body.confirmation === confirmation,
        `Separate operator authorization required: ${confirmation}`,
      );
    attempt.specialApproval = { confirmation, at: timestamp(), simulation: state.simulation };
  }
  attempt.operation = {
    id: randomUUID(),
    requestedAt: timestamp(),
    adapter: task.operation.adapter,
    target: task.operation.target,
    revision: repository.head,
    manual: Boolean(adapter.manual),
    pid: process.pid,
  };
  return {
    taskId: task.id,
    attemptId: attempt.id,
    operationId: attempt.operation.id,
    manual: Boolean(adapter.manual),
    simulation: state.simulation,
    workspace: path,
    operation: task.operation,
  };
}

function submit(store, context, body) {
  const { state, plan } = context;
  const task = taskFor(plan, body);
  const { entry, attempt } = findAttempt(state, body, ["RUNNING"]);
  const result = body.result;
  validate(result, schemas["task-result"], "result");
  demand(
    result.runId === state.runId &&
      result.planDigest === state.planDigest &&
      result.taskId === task.id &&
      result.attemptId === attempt.id &&
      result.workspace === attempt.workspace,
    "Result identity does not match the reserved attempt",
  );
  demand(
    attempt.operation && (attempt.receipt || attempt.operation.manual),
    "The operation is still in flight or never acquired intent",
  );
  demand(
    !result.changedPaths.some(
      (path) =>
        !relativePath(path) ||
        !task.allowedPaths.some((allowed) => path === allowed || path.startsWith(`${allowed}/`)),
    ),
    "Reported change is outside the task scope",
  );
  if (result.status === "SUCCEEDED") {
    demand(
      result.deviations.length === 0 && (!attempt.receipt || attempt.receipt.passed),
      "Operation failed or reported a material deviation",
    );
    checkArtifacts(store, result.artifacts, task, attempt);
  }
  const scope = `tasks/${task.id}/${attempt.id}/files/`;
  demand(
    result.artifacts.every((item) => item.path.startsWith(scope) && evidenceExists(store, item)),
    "Result artifact escapes its attempt or has changed",
  );
  for (const criterion of result.evidence) {
    demand(
      task.acceptance.some(({ id, target }) => id === criterion.id && target === criterion.target),
      "Unexpected worker criterion evidence",
    );
    checkEvidence(store, criterion, {
      id: criterion.id,
      target: task.operation.target,
      head: task.expectedChange === "candidate-commit" ? result.commits.at(-1) : state.expectedHead,
      scope,
    });
  }
  writeJson(join(attemptDirectory(store, task.id, attempt.id), "result.json"), result);
  attempt.result = result;
  attempt.reportedAt = timestamp();
  entry.status = result.status;
  if (result.status === "SUCCEEDED") entry.status = "AWAITING_VALIDATION";
  else if (gated(task) || task.expectedChange === "candidate-commit" || attempt.receipt?.signal)
    entry.status = "INTERRUPTED";
  return { taskId: task.id, status: entry.status };
}

function accept(store, context, body) {
  const { state, plan } = context;
  const task = taskFor(plan, body);
  const { entry, attempt } = findAttempt(state, body, ["AWAITING_VALIDATION"]);
  const changesCandidate = task.expectedChange === "candidate-commit";
  const reasons = taskReasons(store, context, task, drift(store, context, changesCandidate), true);
  demand(!reasons.length, reasons.join("; "));
  const { repository } = verifyWorkspace(store, context, task);
  const head = repository.head;
  demand(
    repository.clean &&
      repository.branch === attempt.workspaceBranch &&
      repository.environment === attempt.workspaceEnvironment,
    "Task workspace is dirty or its branch/environment changed",
  );
  if (changesCandidate) {
    demand(
      head !== state.expectedHead && attempt.result.commits.at(-1) === head,
      "Expected candidate commit not observed",
    );
    demand(
      git(store.root, "rev-list", "--ancestry-path", `${state.expectedHead}..${head}`)
        .split("\n")
        .includes(head) &&
        git(store.root, "merge-base", state.expectedHead, head) === state.expectedHead,
      "Candidate is not descended from approved head",
    );
    const changed = git(store.root, "diff", "--name-only", "--no-renames", state.expectedHead, head)
      .split("\n")
      .filter(Boolean);
    demand(
      changed.length &&
        changed.every(
          (path) =>
            relativePath(path) &&
            attempt.result.changedPaths.includes(path) &&
            task.allowedPaths.some((allowed) => path === allowed || path.startsWith(`${allowed}/`)),
        ),
      "Candidate changed a path outside the reported and approved scope",
    );
  } else {
    demand(
      head === state.expectedHead && !attempt.result.commits.length,
      "Unexpected workspace commit",
    );
  }
  checkArtifacts(store, attempt.result.artifacts, task, attempt);
  attempt.validation = checkResults(store, task, body.evidence, attempt, {
    head,
    simulation: state.simulation,
  });
  attempt.completedAt = timestamp();
  entry.status = "COMPLETED";
  if (changesCandidate) {
    state.expectedHead = head;
    // Candidate-dependent tests and observed prerequisite evidence must be rechecked.
    state.prerequisites = {};
  }
  return { taskId: task.id, candidate: head };
}

function retry(store, context, body) {
  const { state, plan } = context;
  const task = taskFor(plan, body);
  const { entry, attempt } = findAttempt(state, body, [
    "FAILED",
    "BLOCKED",
    "INTERRUPTED",
    "INVALIDATED",
  ]);
  demand(entry.attempts.length < task.maxAttempts, "Retry budget exhausted");
  demand(
    attempt.reconciliation?.workerStopped && attempt.reconciliation.verdict === "no-effect",
    "Independent reconciliation must establish no prior effect",
  );
  const adapter = operationFor(task.operation, task.phase);
  demand(
    adapter.idempotent || !attempt.operation,
    "Operation has no safe automated retry after intent; use an approved recovery plan",
  );
  demand(
    !drift(store, context).length &&
      (task.phase === "preparation" || validApproval(store, context)),
    "Retry requires current scope",
  );
  entry.status = "READY";
  return { taskId: task.id, previousAttempt: attempt.id };
}

function reconcileAttempt(store, context, body) {
  const { state } = context;
  const task = taskFor(context.plan, body);
  const { entry, attempt } = findAttempt(state, body, [
    "RESERVED",
    "RUNNING",
    "AWAITING_VALIDATION",
    "FAILED",
    "BLOCKED",
    "INTERRUPTED",
    "INVALIDATED",
  ]);
  demand(
    ["unknown", "no-effect", "effect-observed"].includes(body.verdict) &&
      typeof body.workerStopped === "boolean",
    "Reconciliation requires a verdict and observed process state",
  );
  const evidence = checkEvidence(store, body.evidence, {
    id: task.id,
    target: task.operation.target,
    head: state.expectedHead,
  });
  demand(
    evidence.validator !== attempt.agent &&
      (body.verdict === "unknown" || evidence.status === "PASSED"),
    "Reconciliation must be independently evidenced",
  );
  const settle = body.settleWithoutAcceptance === true;
  demand(
    !settle || (body.workerStopped && body.verdict === "effect-observed" && attempt.operation),
    "Unaccepted settlement requires an independently observed effect and a stopped worker",
  );
  attempt.reconciliation = {
    verdict: body.verdict,
    workerStopped: body.workerStopped,
    evidence,
    settledWithoutAcceptance: settle,
  };
  if (settle) {
    entry.status = "BLOCKED";
    state.status = "BLOCKED";
    state.blockers = [`Observed effect requires approved recovery: ${task.id}`];
    return { taskId: task.id, status: entry.status, verdict: body.verdict };
  }
  if (active.has(entry.status) && body.workerStopped && body.verdict !== "unknown") {
    if (body.verdict === "no-effect") entry.status = "FAILED";
    else if (entry.status !== "AWAITING_VALIDATION") {
      demand(attempt.operation, "Cannot reconcile effect without original intent");
      attempt.receipt ??= { passed: true, reconciled: true };
      entry.status = "RUNNING";
    }
  } else if (active.has(entry.status)) {
    entry.status = "INTERRUPTED";
  }
  return { taskId: task.id, status: entry.status, verdict: body.verdict };
}
function revise(store, context, body) {
  const { state, plan } = context;
  const next = body.plan;
  validatePlan(next);
  if (context.releasePlan) {
    validateReleaseTraceability(context.releasePlan, next);
    const blockers = planningDrift(store, context);
    demand(!blockers.length, blockers.join("; "));
    demand(
      digestFor(next.source) ===
        digestFor(linkedReleaseSource(store, context.releasePlan, next.baseline.head)),
      "An Execution Plan revision cannot replace its Release Plan source",
    );
  } else demand(!next.releasePlan, "Use prepare-release to link a canonical Release Plan");
  validateWorktreeAliases(store, next);
  demand(
    next.source.revision === next.baseline.head,
    "Source revision must identify the captured baseline",
  );
  demand(
    !liveReservation(state) &&
      typeof body.reason === "string" &&
      body.reason.trim() &&
      next.revision === plan.revision + 1,
    "Revision requires an impact assessment and no unresolved reservations",
  );
  const repository = inspectRepository(store.root, state.simulation);
  demand(
    repository.clean &&
      digestFor(next.baseline) === digestFor(baseline(store.root, state.simulation)) &&
      next.baseline.identity === state.baseline.identity &&
      sourceDigest(store.root, next.source.path) === next.source.digest,
    "New plan does not bind the clean current repository and source",
  );
  const carried = newTasks(next);
  for (const task of plan.tasks) {
    const entry = state.tasks[task.id];
    const prior = attemptOf(entry);
    const replacement = next.tasks.find(({ id }) => id === task.id);
    if (gated(task) && prior?.operation && prior.reconciliation?.verdict !== "no-effect") {
      demand(
        entry.status === "COMPLETED" && replacement && digestFor(replacement) === digestFor(task),
        "Effect-bearing attempt must be verified and preserved before revising",
      );
      demand(
        Object.values(prior.validation).every((item) => evidenceExists(store, item)) &&
          prior.result.artifacts.every((item) => evidenceExists(store, item)),
        "Preserved external task evidence has changed",
      );
      carried[task.id] = entry;
    }
  }
  context.plan = next;
  Object.assign(state, {
    phase: "PREPARING",
    status: "PREPARING",
    planDigest: savePlan(store, next),
    planRevision: next.revision,
    source: next.source,
    baseline: next.baseline,
    expectedHead: next.baseline.head,
    blockers: [],
    prerequisites: {},
    tasks: carried,
    final: {},
    exceptions: {},
  });
  for (const key of ["request", "approval", "readiness", "release"]) delete state[key];
  return { reason: body.reason, planRevision: next.revision, planDigest: state.planDigest };
}

function finalValidation(store, context) {
  const { state, plan } = context;
  demand(
    state.phase === "EXECUTING" && validApproval(store, context) && !drift(store, context).length,
    "Final validation needs active approval and a current candidate",
  );
  demand(
    plan.prerequisites.every(
      (item) =>
        !item.required ||
        (item.timing === "execution" && !item.recheckAtFinal) ||
        fresh(store, state.prerequisites[item.id]),
    ),
    "Required prerequisites must be current for final validation",
  );
  const reconciliation = reconcile(store, context);
  demand(
    !reconciliation.blocked.length && !liveReservation(state),
    "Resolve unsettled attempts and invalidated evidence before final validation",
  );
  demand(
    plan.tasks.every((task) => !task.mandatory || passed(task, state)),
    "Mandatory tasks have not completed",
  );
  demand(
    plan.tasks.every((task) => passed(task, state) || state.tasks[task.id].status === "SKIPPED"),
    "Record a disposition for every optional task before final validation",
  );
  state.phase = "FINAL_VALIDATION";
  state.status = state.phase;
  return {};
}

function finalCriterion(store, context, body) {
  const { state, plan } = context;
  demand(
    state.phase === "FINAL_VALIDATION" &&
      validApproval(store, context) &&
      !drift(store, context).length,
    "Final evidence requires current approval and candidate",
  );
  const criterion = plan.acceptance.find(({ id }) => id === body.id);
  demand(
    criterion && body.evidence?.method === criterion.method,
    "Unknown final criterion or mismatched method",
  );
  const evidence = checkEvidence(store, body.evidence, {
    id: criterion.id,
    target: criterion.target,
    head: state.expectedHead,
  });
  demand(
    evidence.status !== "NOT_APPLICABLE" || !criterion.mandatory,
    "Mandatory criteria cannot be marked inapplicable",
  );
  demand(
    criterion.tasks.every(
      (id) => !state.tasks[id].attempts.some((attempt) => attempt.agent === evidence.validator),
    ),
    "Final validator must be independent of applicable task workers",
  );
  if (evidence.status === "PASSED")
    demand(
      criterion.tasks.every((id) => state.tasks[id].status === "COMPLETED"),
      "Final criterion depends on a skipped task",
    );
  Object.defineProperty(state.final, criterion.id, {
    value: evidence,
    writable: true,
    enumerable: true,
    configurable: true,
  });
  delete state.exceptions[criterion.id];
  return { criterion: criterion.id, status: evidence.status };
}

function exceptionPermitted(criterion, result) {
  return (
    criterion?.exceptionAllowed === true &&
    (result?.status === "FAILED" || (!criterion.mandatory && result?.status === "BLOCKED"))
  );
}

function finalCriterionSettled(store, state, criterion) {
  const result = Object.hasOwn(state.final, criterion.id) ? state.final[criterion.id] : null;
  if (result?.status === "PASSED") return evidenceExists(store, result);
  if (result?.status === "NOT_APPLICABLE") return !criterion.mandatory;
  return exceptionPermitted(criterion, result) && Object.hasOwn(state.exceptions, criterion.id);
}

function exception(context, body) {
  const { state, plan } = context;
  const recorded = Object.hasOwn(state.final, body.id) && state.final[body.id];
  const criterion = plan.acceptance.find(({ id }) => id === body.id);
  demand(
    state.phase === "FINAL_VALIDATION" &&
      exceptionPermitted(criterion, recorded) &&
      typeof body.reason === "string" &&
      body.reason.trim(),
    "An exception requires a plan-authorized waiver and a recorded non-pass result",
  );
  demand(
    body.confirmation ===
      `Accept exception ${body.id} for ${state.runId} plan ${
        state.planDigest
      } with evidence ${digestFor(recorded)}.`,
    "Exact approval of this criterion exception is required",
  );
  Object.defineProperty(state.exceptions, body.id, {
    value: { reason: body.reason, at: timestamp(), confirmation: body.confirmation },
    enumerable: true,
    configurable: true,
  });
  return { criterion: body.id };
}

function finalize(store, context, body) {
  const { state, plan } = context;
  demand(
    state.phase === "FINAL_VALIDATION" &&
      validApproval(store, context) &&
      !drift(store, context).length,
    "Finalization requires a current plan and candidate",
  );
  demand(
    plan.prerequisites.every(
      (item) =>
        !item.required ||
        (item.timing === "execution" && !item.recheckAtFinal) ||
        fresh(store, state.prerequisites[item.id]),
    ),
    "Required prerequisites must be current for final validation",
  );
  const reconciliation = reconcile(store, context);
  demand(
    !reconciliation.blocked.length &&
      !liveReservation(state) &&
      plan.tasks.every(
        (task) =>
          passed(task, state) || (!task.mandatory && state.tasks[task.id].status === "SKIPPED"),
      ),
    "Tasks or evidence remain unresolved",
  );
  const problems = plan.acceptance.filter(
    (criterion) => !finalCriterionSettled(store, state, criterion),
  );
  demand(
    !problems.length,
    `Missing, failed or stale final evidence: ${problems.map(({ id }) => id).join(", ")}`,
  );
  demand(
    typeof body.version === "string" &&
      body.version.trim() &&
      Array.isArray(body.targets) &&
      body.targets.length &&
      body.targets.every((item) =>
        plan.acceptance.some((criterion) => criterion.target === item),
      ) &&
      plan.acceptance
        .filter((criterion) => criterion.mandatory)
        .every((criterion) => body.targets.includes(criterion.target)) &&
      typeof body.summary === "string" &&
      body.summary.trim(),
    "Provide the verified release version, targets and summary",
  );
  verifyReportedVersion(context.releasePlan, state.planning?.requestedVersion, body.version);
  state.release = {
    version: body.version,
    targets: body.targets,
    summary: body.summary,
    revision: state.expectedHead,
  };
  state.status = Object.keys(state.exceptions).length
    ? "COMPLETED_WITH_AUTHORIZED_EXCEPTIONS"
    : "SUCCEEDED";
  state.phase = "TERMINAL";
  return state.release;
}

function end(context, body, outcome) {
  const { state } = context;
  demand(
    !liveReservation(state) && typeof body.reason === "string" && body.reason.trim(),
    "Resolve active attempts and provide a reason before ending the run",
  );
  state.phase = "TERMINAL";
  state.status = outcome;
  state.blockers = [body.reason];
  if (state.approval) state.approval.revokedAt = timestamp();
  state.release = { summary: body.reason, revision: state.expectedHead };
  return { reason: body.reason };
}

function revoke({ state }, body) {
  demand(
    state.approval &&
      !state.approval.revokedAt &&
      typeof body.reason === "string" &&
      body.reason.trim(),
    "No active approval or reason missing",
  );
  state.approval.revokedAt = timestamp();
  state.status = "BLOCKED";
  state.blockers = [body.reason];
  return { reason: body.reason };
}

function reject({ state, plan }, body) {
  const { entry, attempt } = findAttempt(state, body, ["AWAITING_VALIDATION"]);
  demand(typeof body.reason === "string" && body.reason.trim(), "A rejection reason is required");
  attempt.failure = body.reason;
  const task = taskFor(plan, body);
  entry.status =
    gated(task) || task.expectedChange === "candidate-commit" ? "INTERRUPTED" : "FAILED";
  return { taskId: body.taskId, reason: body.reason };
}

function skip({ state, plan }, body) {
  const task = taskFor(plan, body);
  const entry = state.tasks[task.id];
  demand(
    !task.mandatory &&
      ["PENDING", "READY"].includes(entry.status) &&
      typeof body.reason === "string" &&
      body.reason.trim(),
    "Skip requires an optional unstarted task and an applicability reason",
  );
  demand(
    !plan.tasks.some(
      (consumer) =>
        consumer.dependsOn.includes(task.id) && state.tasks[consumer.id].status !== "SKIPPED",
    ),
    "A dependent task still requires this task",
  );
  entry.status = "SKIPPED";
  entry.reason = body.reason;
  return { taskId: task.id, reason: body.reason };
}

function closeBlocked(context, body) {
  demand(
    ["BLOCKED", "FAILED", "INCOMPLETE"].includes(body.outcome),
    "Unsupported incomplete outcome",
  );
  return end(context, body, body.outcome);
}

function prepareRelease(store, context, body) {
  const next = bindExecutionPlan(store, context, body.plan);
  validateWorktreeAliases(store, next);
  if (context.plan)
    return revise(store, context, { plan: next, reason: "Re-derived from validated Release Plan" });
  context.plan = next;
  Object.assign(context.state, {
    phase: "PREPARING",
    status: "PREPARING",
    planDigest: savePlan(store, next),
    planRevision: next.revision,
    source: next.source,
    baseline: next.baseline,
    expectedHead: next.baseline.head,
    blockers: [],
    tasks: newTasks(next),
  });
  return {
    planRevision: next.revision,
    planDigest: context.state.planDigest,
    releasePlan: next.releasePlan,
  };
}

function reopenPlanning(_store, { state }, { reason }) {
  demand(
    state.planning && typeof reason === "string" && reason.trim() && !liveReservation(state),
    "Reopening planning requires a reason, an existing Release Plan, and no active attempts",
  );
  if (state.approval && !state.approval.revokedAt) state.approval.revokedAt = timestamp();
  state.phase = "PLANNING";
  state.status = "PLANNING";
  state.blockers = [];
  return { reason, releasePlan: state.planning.plan, priorExecutionPlan: state.planDigest };
}

function reconcilePlanning(store, context) {
  const changes = planningDrift(store, context);
  if (changes.length) {
    markPlanningStale(store, context.state.planning, changes);
    context.state.blockers = changes;
  }
  return { planningStatus: context.state.planning.status, drift: changes };
}

const planningCommands = new Set([
  "refresh-discovery",
  "record-analysis",
  "record-release-plan",
  "validate-release-plan",
  "prepare-release",
]);
const transitions = {
  "refresh-discovery": refreshDiscovery,
  "record-analysis": recordAnalysis,
  "record-release-plan": recordReleasePlan,
  "validate-release-plan": validateReleaseRevision,
  "prepare-release": prepareRelease,
  "reopen-planning": reopenPlanning,
  "check-prerequisites": recordPrerequisite,
  "record-readiness": reviewReadiness,
  "request-approval": requestApproval,
  "record-approval": (store, context, body) => approve(store, context, body, false),
  "simulate-approval": (store, context, body) => approve(store, context, body, true),
  "revoke-approval": (_store, context, body) => revoke(context, body),
  reserve,
  start: (_store, context, body) => dispatch(context, body),
  "run-operation": operationIntent,
  "submit-result": submit,
  "validate-result": accept,
  "reject-result": (_store, context, body) => reject(context, body),
  retry,
  reconcile: (store, context) =>
    context.state.phase === "PLANNING"
      ? reconcilePlanning(store, context)
      : reconcile(store, context),
  "reconcile-attempt": reconcileAttempt,
  "revise-plan": revise,
  skip: (_store, context, body) => skip(context, body),
  "begin-final-validation": finalValidation,
  "record-final-criterion": finalCriterion,
  "record-exception": (_store, context, body) => exception(context, body),
  finalize,
  decline: (_store, context, body) => end(context, body, "CANCELLED"),
  "close-blocked": (_store, context, body) => closeBlocked(context, body),
};

const attemptFields = ["taskId", "attemptId"];
const inputFields = {
  "refresh-discovery": ["discovery", "importPath", "userRequirements", "version", "reason"],
  "record-analysis": ["analysis"],
  "record-release-plan": ["draft"],
  "validate-release-plan": ["review"],
  "prepare-release": ["plan"],
  "reopen-planning": ["reason"],
  "check-prerequisites": ["id", "evidence", "simulatedPass"],
  "record-readiness": ["decision", "reviewer", "summary", "conditions"],
  "request-approval": [],
  "record-approval": ["confirmation"],
  "simulate-approval": ["confirmation"],
  "revoke-approval": ["reason"],
  reserve: ["taskId"],
  start: [...attemptFields, "agent"],
  "run-operation": [...attemptFields, "confirmation", "simulatedPass"],
  "submit-result": [...attemptFields, "result"],
  "validate-result": [...attemptFields, "evidence"],
  "reject-result": [...attemptFields, "reason"],
  retry: attemptFields,
  reconcile: [],
  "reconcile-attempt": [
    ...attemptFields,
    "verdict",
    "workerStopped",
    "evidence",
    "settleWithoutAcceptance",
  ],
  "revise-plan": ["plan", "reason"],
  skip: ["taskId", "reason"],
  "begin-final-validation": [],
  "record-final-criterion": ["id", "evidence"],
  "record-exception": ["id", "confirmation", "reason"],
  finalize: ["version", "targets", "summary"],
  decline: ["reason"],
  "close-blocked": ["outcome", "reason"],
};

function transition(store, context, command, body) {
  if (command === "release-settled-reservation") {
    demand(
      context.state.phase === "TERMINAL" &&
        !context.state.simulation &&
        !liveReservation(context.state),
      "Only a settled terminal real run can release its repository reservation",
    );
    return {};
  }
  terminalGuard(context.state);
  demand(Object.hasOwn(transitions, command), "Unsupported transition");
  if (context.state.phase === "PLANNING") {
    demand(
      planningCommands.has(command) || ["reconcile", "decline", "close-blocked"].includes(command),
      "Phase 0 cannot perform preparation or release operations",
    );
  } else demand(!planningCommands.has(command), "This operation requires Phase 0");
  demand(
    Object.keys(body).every(
      (key) => key === "expectedRevision" || inputFields[command].includes(key),
    ),
    "Unexpected command input field",
  );
  demand(
    context.state.simulation || !Object.hasOwn(body, "simulatedPass"),
    "Simulation input cannot affect a real run",
  );
  return transitions[command](store, context, body);
}

export function mutate(store, command, body) {
  safeText(body);
  const completed = withLock(store, () => {
    const context = loadRun(store);
    demand(
      Number.isSafeInteger(body.expectedRevision) &&
        body.expectedRevision === context.state.revision,
      "Stale or missing expected state revision",
    );
    const data = transition(store, context, command, body);
    const saved = commit(store, context, command, data);
    if (context.state.phase === "TERMINAL" && !context.state.simulation) {
      releaseRepository(store, inspectRepository(store.root));
    }
    return { ...saved, data, status: context.state.status };
  });
  if (command !== "run-operation") return completed;
  const intent = completed.data;
  if (intent.manual && !intent.simulation)
    return {
      ...completed,
      handoff: "Authorized operator handoff. Reconcile this intent before another attempt.",
    };

  const adapter = operationFor(
    intent.operation,
    loadRun(store).plan.tasks.find(({ id }) => id === intent.taskId).phase,
  );
  let receipt;
  try {
    receipt = intent.simulation
      ? { passed: body.simulatedPass !== false, simulated: true }
      : adapter.run({
          root: intent.workspace,
          params: intent.operation.params,
          target: intent.operation.target,
        });
  } catch {
    receipt = { passed: false, outcome: "adapter-error" };
  }
  return withLock(
    store,
    () => {
      const context = loadRun(store);
      const { attempt } = findAttempt(context.state, body, ["RUNNING"]);
      demand(
        attempt.operation?.id === intent.operationId && !attempt.receipt,
        "Stale operation receipt",
      );
      attempt.receipt = { ...receipt, completedAt: timestamp() };
      const saved = commit(store, context, "operation-returned", {
        taskId: intent.taskId,
        attemptId: intent.attemptId,
        receipt,
      });
      return { ...completed, ...saved, receipt };
    },
    true,
  );
}

export function renderProgress(store) {
  return withLock(store, () => {
    const context = loadRun(store);
    render(store, context);
    return { revision: context.state.revision };
  });
}
