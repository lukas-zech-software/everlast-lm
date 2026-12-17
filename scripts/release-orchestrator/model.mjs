import { adapters, requiredProjectChecks } from "./project.mjs";
import {
  canonical,
  demand,
  hashPattern,
  idPattern,
  relativePath,
  safeText,
  sha256,
} from "./values.mjs";

const string = { type: "string", minLength: 1, maxLength: 1600 };
const pattern = (expression) => ({ ...string, pattern: expression.source });
const id = pattern(idPattern);
const digest = pattern(hashPattern);
const revision = pattern(/^[0-9a-f]{40,64}$/);
const bool = { type: "boolean" };
const integer = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const list = (items, minItems = 0) => ({ type: "array", minItems, maxItems: 600, items });
const enumeration = (...values) => ({ enum: values });
const object = (properties, optional = []) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
});
const record = { type: "object" };
const status = enumeration("PASSED", "FAILED", "BLOCKED", "NOT_APPLICABLE");
const identity = { runId: id, planDigest: digest, taskId: id, attemptId: id };
const scope = object({ read: list(string), write: list(string) });
const method = object({ id, method: string, expected: string, target: string, validator: string });
const evidence = object(
  {
    id,
    status,
    method: string,
    reason: string,
    validator: string,
    path: string,
    digest,
    revision,
    target: string,
    exitCode: integer(0, 255),
  },
  ["path", "digest", "exitCode"],
);
const operationSchema = object({ adapter: id, target: string, params: record, effect: string });

const attemptState = object(
  {
    id,
    reservedAt: string,
    workspace: string,
    workspaceHead: revision,
    workspaceBranch: string,
    workspaceEnvironment: digest,
    agent: string,
    dispatchedAt: string,
    specialApproval: record,
    operation: record,
    receipt: record,
    result: record,
    reportedAt: string,
    validation: record,
    completedAt: string,
    failure: string,
    reconciliation: record,
  },
  [
    "agent",
    "dispatchedAt",
    "specialApproval",
    "operation",
    "receipt",
    "result",
    "reportedAt",
    "validation",
    "completedAt",
    "failure",
    "reconciliation",
  ],
);
const taskState = object(
  {
    status: enumeration(
      "PENDING",
      "READY",
      "RESERVED",
      "RUNNING",
      "AWAITING_VALIDATION",
      "COMPLETED",
      "FAILED",
      "BLOCKED",
      "INTERRUPTED",
      "SKIPPED",
      "INVALIDATED",
    ),
    attempts: list(attemptState),
    reason: string,
  },
  ["reason"],
);
const taskMap = { type: "object", propertyNames: id, additionalProperties: taskState };
export const releasePlanReference = object({
  id,
  revision: integer(1, 100000),
  integrityHash: digest,
});
const requestProperties = {
  id,
  at: string,
  runId: id,
  planDigest: digest,
  scopeDigest: digest,
  releasePlan: releasePlanReference,
};
const request = object(requestProperties, ["releasePlan"]);
const approval = object(
  {
    ...requestProperties,
    recordedAt: string,
    simulation: bool,
    confirmation: string,
    revokedAt: string,
  },
  ["revokedAt", "releasePlan"],
);

export const schemas = {
  "execution-plan": object(
    {
      schemaVersion: enumeration(1),
      title: string,
      analysis: string,
      revision: integer(1, 100000),
      source: object({ path: string, digest, revision: string }),
      baseline: object({ head: revision, branch: string, identity: digest, environment: digest }),
      assumptions: list(string),
      concurrency: integer(1, 12),
      requirements: list(object({ id, source: string, text: string }), 1),
      prerequisites: list(
        object(
          {
            id,
            text: string,
            timing: enumeration("preparation", "execution"),
            required: bool,
            operation: operationSchema,
            validForSeconds: integer(1, 604800),
            validation: string,
            kind: id,
            recheckAtFinal: bool,
          },
          ["kind", "recheckAtFinal"],
        ),
      ),
      tasks: list(
        object({
          id,
          title: string,
          objective: string,
          role: string,
          phase: enumeration("preparation", "execution"),
          requirements: list(id, 1),
          dependsOn: list(id),
          prerequisites: list(id),
          inputs: list(id),
          outputs: list(id),
          allowedPaths: list(string),
          workspace: string,
          resources: scope,
          operation: operationSchema,
          acceptance: list(method, 1),
          maxAttempts: integer(1, 5),
          recovery: string,
          rollback: string,
          mandatory: bool,
          applicability: string,
          expectedChange: enumeration("none", "candidate-commit"),
        }),
        1,
      ),
      acceptance: list(
        object(
          {
            ...method.properties,
            requirements: list(id, 1),
            tasks: list(id, 1),
            mandatory: bool,
            applicability: string,
            exceptionAllowed: bool,
            releaseCriteria: list(id, 1),
          },
          ["exceptionAllowed", "releaseCriteria"],
        ),
        1,
      ),
      risks: list(string),
      decisions: list(string),
      rollback: string,
      releasePlan: releasePlanReference,
    },
    ["releasePlan"],
  ),
  "execution-state": object(
    {
      schemaVersion: enumeration(1),
      runId: id,
      simulation: bool,
      revision: integer(1, Number.MAX_SAFE_INTEGER),
      planDigest: digest,
      planRevision: integer(1, 100000),
      source: record,
      baseline: record,
      expectedHead: revision,
      phase: enumeration(
        "PLANNING",
        "PREPARING",
        "AWAITING_APPROVAL",
        "EXECUTING",
        "FINAL_VALIDATION",
        "TERMINAL",
      ),
      status: enumeration(
        "PLANNING",
        "PREPARING",
        "AWAITING_APPROVAL",
        "EXECUTING",
        "FINAL_VALIDATION",
        "BLOCKED",
        "FAILED",
        "CANCELLED",
        "SUCCEEDED",
        "COMPLETED_WITH_AUTHORIZED_EXCEPTIONS",
        "INCOMPLETE",
      ),
      createdAt: string,
      updatedAt: string,
      readiness: record,
      blockers: list(string),
      prerequisites: record,
      tasks: taskMap,
      approval,
      request,
      final: record,
      exceptions: record,
      release: record,
      checkpoint: record,
      planning: object(
        {
          status: enumeration("DRAFT", "NEEDS_USER_INPUT", "VALIDATED", "STALE", "BLOCKED"),
          origin: record,
          requestedVersion: string,
          userRequirements: list(object({ id, text: string })),
          discovery: record,
          factsDigest: digest,
          analysis: record,
          plan: releasePlanReference,
          previousPlan: releasePlanReference,
          planInputsDigest: digest,
          review: record,
          blockers: list(string),
        },
        [
          "discovery",
          "factsDigest",
          "plan",
          "previousPlan",
          "planInputsDigest",
          "review",
          "requestedVersion",
        ],
      ),
    },
    ["readiness", "approval", "request", "release", "planning", "planDigest", "planRevision"],
  ),
  "task-result": object({
    ...identity,
    status: enumeration("SUCCEEDED", "FAILED", "BLOCKED"),
    summary: string,
    workspace: string,
    commands: list(string),
    changedPaths: list(string),
    commits: list(revision),
    errors: list(string),
    deviations: list(string),
    effects: list(string),
    artifacts: list(object({ id, path: string, digest })),
    evidence: list(evidence),
    handoff: string,
  }),
  "criterion-evidence": evidence,
};

function validateObject(data, schema, label) {
  demand(data && typeof data === "object" && !Array.isArray(data), `${label} must be an object`);
  if (!schema.properties) {
    if (schema.additionalProperties) {
      for (const [key, value] of Object.entries(data)) {
        validate(key, schema.propertyNames, `${label} key`);
        validate(value, schema.additionalProperties, `${label}.${key}`);
      }
    }
    return;
  }
  for (const key of schema.required)
    demand(Object.hasOwn(data, key), `${label}.${key} is required`);
  for (const [key, value] of Object.entries(data)) {
    demand(Object.hasOwn(schema.properties, key), `${label} has an unexpected property`);
    validate(value, schema.properties[key], `${label}.${key}`);
  }
}

export function validate(data, schema, label = "input") {
  if (schema.enum) {
    demand(schema.enum.includes(data), `${label} has an unsupported value`);
    return;
  }
  switch (schema.type) {
    case "object": {
      validateObject(data, schema, label);
      break;
    }
    case "array": {
      demand(
        Array.isArray(data) && data.length >= schema.minItems && data.length <= schema.maxItems,
        `${label} has an invalid list size`,
      );
      for (const [position, item] of data.entries())
        validate(item, schema.items, `${label}[${position}]`);
      break;
    }
    case "string":
      demand(
        typeof data === "string" &&
          data.length >= schema.minLength &&
          data.length <= schema.maxLength &&
          (!schema.pattern || new RegExp(schema.pattern).test(data)),
        `${label} has invalid text`,
      );
      break;
    case "integer":
      demand(
        Number.isSafeInteger(data) && data >= schema.minimum && data <= schema.maximum,
        `${label} has an invalid integer`,
      );
      break;
    case "boolean":
      demand(typeof data === "boolean", `${label} must be a boolean`);
      break;
    default:
      throw new Error("Unsupported schema field");
  }
}

function index(items, label) {
  const values = new Map(items.map((item) => [item.id, item]));
  demand(items.length === values.size, `Duplicate ${label} ID`);
  return values;
}

export function operationFor(operation, phase) {
  validate(operation, operationSchema, "operation");
  demand(Object.hasOwn(adapters, operation.adapter), `Unknown adapter: ${operation.adapter}`);
  const adapter = adapters[operation.adapter];
  demand(
    adapter.phases.includes(phase) &&
      adapter.targets.includes(operation.target) &&
      adapter.effect === operation.effect,
    `Adapter phase, target or effect is not permitted: ${operation.adapter}`,
  );
  adapter.checkParameters(operation.params);
  return adapter;
}

export const overlaps = (a, b) => a === b || a.startsWith(`${b}/`) || b.startsWith(`${a}/`);

function validateScopes(task, adapter) {
  const resources = [...task.resources.read, ...task.resources.write];
  demand(resources.every(relativePath), `Invalid resource declaration in ${task.id}`);
  demand(
    new Set(task.allowedPaths).size === task.allowedPaths.length &&
      task.allowedPaths.every(relativePath),
    `Unsafe or duplicate allowed path in ${task.id}`,
  );
  for (const path of adapter.resources.read) {
    demand(
      resources.some((resource) => overlaps(resource, path)),
      `Missing read resource in ${task.id}: ${path}`,
    );
  }
  for (const path of adapter.resources.write) {
    demand(
      task.resources.write.some((resource) => resource === path || path.startsWith(`${resource}/`)),
      `Missing write resource in ${task.id}: ${path}`,
    );
  }
  if (task.expectedChange === "candidate-commit") {
    demand(
      task.workspace === "." &&
        task.resources.write.includes("repo") &&
        adapter.manual &&
        task.allowedPaths.length > 0 &&
        task.phase === "execution",
      "Candidate changes require a fenced manual candidate task",
    );
  }
}

function validateTask(task, { requirements, prerequisites, producers }) {
  const adapter = operationFor(task.operation, task.phase);
  demand(
    task.phase !== "preparation" ||
      adapter.effect === "read-only" ||
      (adapter.effect === "reversible-local" && !adapter.manual),
    "Preparation cannot authorize a release mutation",
  );
  validateScopes(task, adapter);
  index(task.acceptance, "task criterion");
  demand(
    task.acceptance.every((criterion) => criterion.target === task.operation.target),
    "Task criterion target differs from operation target",
  );
  demand(
    task.requirements.every((key) => requirements.has(key)),
    `Unknown requirement in ${task.id}`,
  );
  for (const key of task.prerequisites) {
    demand(prerequisites.has(key), `Unknown prerequisite: ${key}`);
    demand(
      task.phase !== "preparation" || prerequisites.get(key).timing === "preparation",
      "Preparation task requires an execution prerequisite",
    );
  }
  for (const output of task.outputs) {
    demand(!producers.has(output), `Duplicate artifact producer: ${output}`);
    producers.set(output, task.id);
  }
  const checks = requiredProjectChecks[task.operation.adapter] ?? [];
  for (const kind of checks) {
    demand(
      task.prerequisites
        .map((key) => prerequisites.get(key))
        .some(
          (item) =>
            item.kind === kind &&
            item.required &&
            item.operation.target === task.operation.target &&
            operationFor(item.operation, item.timing).manual,
        ),
      `Missing project prerequisite ${kind} for ${task.id}`,
    );
  }
}

export function validatePlan(plan) {
  safeText(plan);
  validate(plan, schemas["execution-plan"], "plan");
  demand(
    plan.source.revision === plan.baseline.head,
    "Source revision must identify the captured baseline",
  );
  const requirements = index(plan.requirements, "requirement");
  const prerequisites = index(plan.prerequisites, "prerequisite");
  const tasks = index(plan.tasks, "task");
  index(plan.acceptance, "final criterion");
  const producers = new Map();
  for (const prerequisite of plan.prerequisites) {
    const adapter = operationFor(prerequisite.operation, prerequisite.timing);
    demand(
      adapter.effect === "read-only" ||
        (prerequisite.timing === "preparation" &&
          adapter.effect === "reversible-local" &&
          !adapter.manual),
      `Prerequisite must be a read-only check or registered bounded preparation check: ${prerequisite.id}`,
    );
  }
  for (const task of plan.tasks) validateTask(task, { requirements, prerequisites, producers });

  const ancestors = new Map();
  const levels = new Map();
  const visiting = new Set();
  function visit(task) {
    if (ancestors.has(task.id)) return ancestors.get(task.id);
    demand(!visiting.has(task.id), `Dependency cycle through ${task.id}`);
    visiting.add(task.id);
    const all = new Set();
    let level = 0;
    for (const predecessor of task.dependsOn) {
      demand(tasks.has(predecessor), `Unknown dependency: ${predecessor}`);
      const parent = tasks.get(predecessor);
      demand(
        task.phase !== "preparation" || parent.phase === "preparation",
        "Preparation cannot depend on execution",
      );
      demand(!task.mandatory || parent.mandatory, "Mandatory task depends on an optional task");
      all.add(predecessor);
      for (const prior of visit(parent)) all.add(prior);
      level = Math.max(level, levels.get(predecessor) + 1);
    }
    visiting.delete(task.id);
    ancestors.set(task.id, all);
    levels.set(task.id, level);
    return all;
  }

  for (const task of plan.tasks) {
    const upstream = visit(task);
    for (const input of task.inputs)
      demand(
        upstream.has(producers.get(input)),
        `Artifact input lacks an ordered producer: ${input}`,
      );
  }
  for (const prerequisite of plan.prerequisites) {
    if (prerequisite.required && prerequisite.timing === "execution") {
      demand(
        plan.tasks.some((task) => task.prerequisites.includes(prerequisite.id)),
        `Required execution prerequisite has no consumer: ${prerequisite.id}`,
      );
    }
  }
  for (const criterion of plan.acceptance) {
    demand(
      criterion.tasks.every((key) => tasks.has(key)),
      `Unknown task in final criterion ${criterion.id}`,
    );
    demand(
      criterion.requirements.every(
        (key) =>
          requirements.has(key) &&
          criterion.tasks.some((task) => tasks.get(task).requirements.includes(key)),
      ),
      `Final criterion has an uncovered requirement: ${criterion.id}`,
    );
  }
  for (const key of requirements.keys())
    demand(
      plan.acceptance.some((criterion) => criterion.requirements.includes(key)),
      `Uncovered requirement: ${key}`,
    );
  const groups = [];
  for (const [key, level] of levels) (groups[level] ??= []).push(key);
  const criticalPath = [];
  let next = groups.at(-1)?.[0];
  while (next) {
    criticalPath.unshift(next);
    next = tasks.get(next).dependsOn.find((key) => levels.get(key) === levels.get(next) - 1);
  }
  return { groups, criticalPath };
}

export const scopeFor = (plan) =>
  plan.tasks
    .filter((task) => task.phase === "execution")
    .map((task) => ({
      taskId: task.id,
      operation: task.operation,
      workspace: task.workspace,
      resources: task.resources,
      allowedPaths: task.allowedPaths,
    }));
export const digestFor = (value) => sha256(canonical(value));
export const gated = (task) => ["external-write", "destructive"].includes(task.operation.effect);
export function tasksConflict(left, right) {
  const a = left.resources;
  const b = right.resources;
  const conflict = (writers, resources) =>
    writers.some((write) =>
      resources.some(
        (read) =>
          overlaps(write, read) &&
          (!(write === "workspace" || write.startsWith("workspace/")) ||
            left.workspace === right.workspace),
      ),
    );
  return (
    left.expectedChange === "candidate-commit" ||
    right.expectedChange === "candidate-commit" ||
    conflict(a.write, [...b.read, ...b.write]) ||
    conflict(b.write, a.read)
  );
}
