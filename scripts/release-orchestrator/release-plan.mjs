import { validate } from "./model.mjs";
import { adapters } from "./project.mjs";
import { canonical, demand, hashPattern, idPattern, safeText, sha256 } from "./values.mjs";

const string = { type: "string", minLength: 1, maxLength: 1600 };
const pattern = (expression) => ({ ...string, pattern: expression.source });
const id = pattern(idPattern);
const digest = pattern(hashPattern);
const gitCommit = pattern(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
const enumOf = (...values) => ({ enum: values });
const list = (items) => ({ type: "array", minItems: 0, maxItems: 600, items });
const object = (properties, optional = []) => ({
  type: "object",
  additionalProperties: false,
  properties,
  required: Object.keys(properties).filter((key) => !optional.includes(key)),
});
const textList = list(string);
const blocker = enumOf("preparation", "execution", "none");
const statement = object({ description: string, evidence: textList });
const change = object(
  {
    ...statement.properties,
    paths: textList,
    verification: enumOf("confirmed", "inferred", "unverified"),
  },
  ["paths", "verification"],
);
const compatibility = object({ ...statement.properties, breaking: { type: "boolean" } }, [
  "breaking",
]);
const migration = object(
  {
    ...statement.properties,
    required: { type: "boolean" },
    type: enumOf("database", "configuration", "other"),
  },
  ["required", "type"],
);
const changelogCategories = [
  ["user-facing", "User-facing changes"],
  ["developer-facing", "Developer-facing changes"],
  ["breaking", "Breaking changes"],
  ["migration", "Migration instructions"],
  ["operational", "Operational changes"],
  ["internal", "Internal changes"],
];
const draftProperties = {
  title: string,
  scope: string,
  objectives: textList,
  includedChanges: list(change),
  excludedChanges: list(change),
  components: textList,
  proposedVersions: list(
    object(
      {
        component: string,
        current: string,
        declared: string,
        proposed: string,
        rationale: string,
        evidence: textList,
        status: enumOf("proposed", "unchanged", "unresolved", "not-applicable"),
      },
      ["current", "declared", "proposed", "status"],
    ),
  ),
  requirements: list(
    object({
      id,
      text: string,
      source: string,
      kind: enumOf("functional", "technical"),
      evidence: textList,
    }),
  ),
  compatibility: list(compatibility),
  migrations: list(migration),
  changelog: list(
    object({
      ...statement.properties,
      category: enumOf(...changelogCategories.map(([name]) => name)),
    }),
  ),
  deliverables: list(statement),
  environments: textList,
  constraints: textList,
  risks: list(
    object(
      {
        ...statement.properties,
        id,
        components: textList,
        impact: string,
        likelihood: string,
        mitigation: string,
        validation: string,
        blocking: blocker,
        decision: id,
      },
      ["decision"],
    ),
  ),
  assumptions: textList,
  decisions: list(
    object({ id, description: string, blocking: blocker, resolution: string }, ["resolution"]),
  ),
  acceptance: list(
    object({
      ...statement.properties,
      id,
      requirements: { ...list(id), minItems: 1 },
      expected: string,
    }),
  ),
  evidence: textList,
};

const pins = object({ ref: string, sha: gitCommit });
const revision = { type: "integer", minimum: 1, maximum: 100000 };
const origin = object({ mode: enumOf("generated", "imported"), path: string, digest }, [
  "path",
  "digest",
]);
export const releasePlanSchema = {
  ...object({
    ...draftProperties,
    schemaVersion: enumOf(1),
    id,
    runId: id,
    revision,
    integrityHash: digest,
    createdAt: string,
    updatedAt: string,
    repositoryIdentity: digest,
    source: pins,
    target: pins,
    baseline: object(
      {
        ref: string,
        sha: { anyOf: [gitCommit, { type: "null" }] },
        basis: string,
      },
      ["ref"],
    ),
    origin,
    factsDigest: digest,
  }),
  $schema: "https://json-schema.org/draft/2020-12/schema",
};

// The execution schema validator handles common schemas. A null baseline is exclusive to a first release.
const baselineProperties = releasePlanSchema.properties.baseline.properties;
function validateReleaseStructure(plan) {
  const resolvedBaseline = {
    ...releasePlanSchema.properties.baseline,
    properties: {
      ...baselineProperties,
      sha: plan?.baseline?.sha === null ? enumOf(null) : gitCommit,
    },
  };
  validate(
    plan,
    {
      ...releasePlanSchema,
      properties: { ...releasePlanSchema.properties, baseline: resolvedBaseline },
    },
    "release plan",
  );
  safeText(plan);
  demand(plan.runId === plan.id, "Release Plan identity does not match the run");
  demand(
    (plan.origin.mode === "imported") === Boolean(plan.origin.path && plan.origin.digest) &&
      (plan.origin.mode === "imported" || (!plan.origin.path && !plan.origin.digest)),
    "Imported Release Plans require the exact input path and byte digest",
  );
  demand(
    Date.parse(plan.createdAt) <= Date.parse(plan.updatedAt),
    "Release Plan timestamps are invalid",
  );
  demand(
    plan.baseline.sha !== null || ["initial", "unresolved"].includes(plan.baseline.basis),
    "Only an initial release or unresolved baseline can omit the baseline commit",
  );
}

function releasePayload(plan) {
  const { integrityHash: _hash, ...payload } = plan;
  return payload;
}

export function createReleasePlan(draft, context) {
  const defaults = Object.fromEntries(
    Object.entries(draftProperties)
      .filter(([, schema]) => schema.type === "array")
      .map(([key]) => [key, []]),
  );
  const normalized = { ...defaults, ...draft };
  validate(normalized, object(draftProperties), "release draft");
  const {
    runId,
    revision: planRevision,
    createdAt,
    updatedAt,
    repositoryIdentity,
    source,
    target,
    baseline,
    origin: planOrigin,
    factsDigest,
  } = context;
  const payload = {
    ...normalized,
    schemaVersion: 1,
    id: runId,
    runId,
    revision: planRevision,
    createdAt,
    updatedAt,
    repositoryIdentity,
    source,
    target,
    baseline,
    origin: planOrigin,
    factsDigest,
  };
  const plan = { ...payload, integrityHash: sha256(canonical(payload)) };
  verifyReleasePlan(plan);
  return plan;
}

export function verifyReleasePlan(plan) {
  validateReleaseStructure(plan);
  demand(
    plan.integrityHash === sha256(canonical(releasePayload(plan))),
    "Release Plan integrity mismatch",
  );
  return plan;
}

export function releasePlanLink(plan) {
  const { id: planId, revision: planRevision, integrityHash } = plan;
  return { id: planId, revision: planRevision, integrityHash };
}

function scopeConflicts(plan, changedPaths) {
  const issues = [];
  const excludedPaths = new Set(plan.excludedChanges.flatMap(({ paths = [] }) => paths));
  const excludedStatements = new Set(
    plan.excludedChanges.map(({ description }) => description.trim().toLowerCase()),
  );
  for (const { description, paths = [] } of plan.includedChanges) {
    if (
      excludedStatements.has(description.trim().toLowerCase()) ||
      paths.some((path) => excludedPaths.has(path))
    ) {
      issues.push("A release change is both included and excluded");
    }
    for (const path of paths) {
      if (!changedPaths.has(path)) issues.push(`Included release path was not observed: ${path}`);
    }
  }
  return issues;
}

function scopeBlockers(plan, facts) {
  const issues = [];
  if (facts.baselineResolution?.state === "needs-input" || plan.baseline.basis === "unresolved") {
    issues.push("The release baseline requires a decision");
  }
  for (const key of ["source", "target", "baseline"]) {
    if (canonical(plan[key]) !== canonical(facts[key]))
      issues.push(`The ${key} revision differs from observed repository facts`);
  }
  const changedPaths = new Set(facts.files.map(({ path }) => path));
  issues.push(...scopeConflicts(plan, changedPaths));
  if (changedPaths.size && !plan.includedChanges.length && !plan.excludedChanges.length) {
    issues.push("The committed candidate changes have no inclusion or exclusion decisions");
  }
  if (plan.includedChanges.length && !plan.components.length)
    issues.push("Affected components are missing");
  return issues;
}

function requirementBlockers(plan, userRequirements) {
  const issues = [];
  const requirements = new Map(
    plan.requirements.map((requirement) => [requirement.id, requirement]),
  );
  const criteria = new Set(plan.acceptance.map((criterion) => criterion.id));
  if (requirements.size !== plan.requirements.length)
    issues.push("Release requirement identifiers must be unique");
  if (criteria.size !== plan.acceptance.length)
    issues.push("Release acceptance identifiers must be unique");
  if (!requirements.size) issues.push("Release requirements are missing");
  for (const { id: requirementId, text } of userRequirements) {
    if (requirements.get(requirementId)?.text !== text)
      issues.push(`Missing or altered explicit requirement ${requirementId}`);
  }
  if (!criteria.size) issues.push("Release acceptance criteria are missing");
  for (const criterion of plan.acceptance) {
    if (!criterion.requirements.every((key) => requirements.has(key))) {
      issues.push(`Unknown release requirement in acceptance criterion ${criterion.id}`);
    }
  }
  for (const requirementId of requirements.keys()) {
    if (!plan.acceptance.some((criterion) => criterion.requirements.includes(requirementId))) {
      issues.push(`Missing acceptance criterion for release requirement ${requirementId}`);
    }
  }
  return issues;
}

function decisionBlockers(plan, boundary) {
  const issues = [];
  const decisions = new Map(plan.decisions.map((decision) => [decision.id, decision]));
  if (decisions.size !== plan.decisions.length)
    issues.push("Release decision identifiers must be unique");
  if (new Set(plan.risks.map((risk) => risk.id)).size !== plan.risks.length)
    issues.push("Release risk identifiers must be unique");
  for (const decision of plan.decisions) {
    if (decision.blocking === boundary && !decision.resolution?.trim())
      issues.push(`Unresolved release decision ${decision.id}`);
  }
  for (const risk of plan.risks) {
    if (risk.decision && !decisions.has(risk.decision))
      issues.push(`Unknown decision for release risk ${risk.id}`);
    if (risk.blocking === boundary && !decisions.get(risk.decision)?.resolution?.trim())
      issues.push(`Unresolved release risk ${risk.id}`);
  }
  return issues;
}

function evidenceBlockers(plan) {
  const issues = [];
  const collections = [
    ["included change", plan.includedChanges],
    ["excluded change", plan.excludedChanges],
    ["version", plan.proposedVersions],
    ["requirement", plan.requirements],
    ["compatibility assessment", plan.compatibility],
    ["migration assessment", plan.migrations],
    ["changelog entry", plan.changelog],
    ["deliverable", plan.deliverables],
    ["risk", plan.risks],
    ["acceptance criterion", plan.acceptance],
  ];
  for (const [label, items] of collections) {
    if (items.some((item) => !item.evidence.some((reference) => reference.trim()))) {
      issues.push(`Missing evidence for a release ${label}`);
    }
  }
  return issues;
}

function versionBlockers(plan, facts) {
  const versions = facts.versions?.packages ?? [];
  const observed = new Map(
    versions.flatMap(({ name, path, current }) => [
      [name, current],
      [path, current],
    ]),
  );
  const result = [];
  for (const version of plan.proposedVersions) {
    if (version.status === "unresolved" || (version.status === "proposed" && !version.proposed)) {
      result.push("A proposed release version remains unresolved");
    }
    if (
      version.declared &&
      observed.has(version.component) &&
      observed.get(version.component) !== version.declared
    ) {
      result.push(`Declared version contradicts the repository for ${version.component}`);
    }
    if (version.status === "not-applicable" && version.proposed) {
      result.push("A non-applicable version cannot have a proposed value");
    }
  }
  return result;
}

export function releasePlanBlockers(plan, facts, userRequirements = [], requestedVersion) {
  verifyReleasePlan(plan);
  const issues = [
    ...scopeBlockers(plan, facts),
    ...requirementBlockers(plan, userRequirements),
    ...decisionBlockers(plan, "preparation"),
    ...evidenceBlockers(plan),
  ];
  if (!plan.objectives.length) issues.push("Release objectives are missing");
  if (!plan.deliverables.length) issues.push("Release deliverables are missing");
  if (!plan.environments.length) issues.push("Release environments are missing");
  for (const target of plan.environments) {
    if (
      adapters["cloud-verification"].targets.includes(target) &&
      !adapters["cloud-rollout"].targets.includes(target)
    ) {
      issues.push(`The project has no authorized release rollout for environment ${target}`);
    }
  }
  issues.push(...versionBlockers(plan, facts));
  if (
    requestedVersion !== undefined &&
    !plan.proposedVersions.some(({ proposed }) => proposed === requestedVersion)
  ) {
    issues.push("The exact requested version is missing from the release version proposals");
  }
  return [...new Set(issues)];
}

export function releaseExecutionBlockers(plan) {
  return plan ? decisionBlockers(plan, "execution") : [];
}

export function verifyReportedVersion(plan, requested, observed) {
  if (!plan) return;
  const proposals = new Set(plan.proposedVersions.map(({ proposed }) => proposed).filter(Boolean));
  const expected = requested ?? (proposals.size === 1 ? [...proposals][0] : undefined);
  demand(
    expected === undefined || observed === expected,
    "The observed release version differs from the approved Release Plan",
  );
}

function hasReleaseCoverage(criterion, executionPlan) {
  return executionPlan.acceptance.some(
    (candidate) =>
      candidate.mandatory &&
      candidate.releaseCriteria?.includes(criterion.id) &&
      candidate.expected === criterion.expected &&
      criterion.requirements.every(
        (key) =>
          candidate.requirements.includes(key) &&
          executionPlan.tasks.some(
            (task) =>
              candidate.tasks.includes(task.id) &&
              task.mandatory &&
              task.requirements.includes(key) &&
              task.acceptance.length > 0,
          ),
      ),
  );
}

function validateExecutionEnvironments(releasePlan, executionPlan) {
  for (const { operation } of executionPlan.tasks) {
    if (!operation || !["external-write", "destructive"].includes(operation.effect)) continue;
    demand(
      releasePlan.environments.includes(operation.target),
      `Execution operation exceeds Release Plan environment scope: ${operation.target}`,
    );
  }
}

export function validateReleaseTraceability(releasePlan, executionPlan) {
  verifyReleasePlan(releasePlan);
  demand(
    canonical(executionPlan.releasePlan) === canonical(releasePlanLink(releasePlan)),
    "Execution Plan does not reference the exact Release Plan revision and integrity hash",
  );
  validateExecutionEnvironments(releasePlan, executionPlan);
  for (const { id: requirementId, text, source } of releasePlan.requirements) {
    demand(
      executionPlan.requirements.some(
        (requirement) =>
          requirement.id === requirementId &&
          requirement.text === text &&
          requirement.source === source,
      ),
      `Execution Plan changed or omitted release requirement ${requirementId}`,
    );
    demand(
      executionPlan.tasks.some(
        (task) =>
          task.mandatory && task.requirements.includes(requirementId) && task.acceptance.length > 0,
      ),
      `Execution Plan has no mandatory validated task for release requirement ${requirementId}`,
    );
  }
  const releaseCriteria = new Set(releasePlan.acceptance.map((criterion) => criterion.id));
  for (const criterion of executionPlan.acceptance) {
    demand(
      (criterion.releaseCriteria ?? []).every((key) => releaseCriteria.has(key)),
      "Unknown release acceptance linkage",
    );
  }
  for (const criterion of releasePlan.acceptance) {
    demand(
      hasReleaseCoverage(criterion, executionPlan),
      `Missing corresponding mandatory final acceptance for release criterion ${criterion.id}`,
    );
  }
  return true;
}

function markdownText(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replace(/\s*\n\s*/g, " ");
}

function section(title, rows) {
  return [
    `## ${title}`,
    "",
    ...(rows.length ? rows.map((row) => `- ${markdownText(row)}`) : ["None recorded."]),
    "",
  ].join("\n");
}

function observation(row, description = row.description) {
  const detail = row.evidence.length ? ` (Evidence: ${row.evidence.join(", ")})` : "";
  return description + detail;
}

function renderChange(item) {
  const values = [item.description];
  if (item.verification) values.push(`verification ${item.verification}`);
  if (item.paths?.length) values.push(item.paths.join(", "));
  return observation(item, values.join(" · "));
}

export function renderChangelog(plan) {
  verifyReleasePlan(plan);
  return [
    "# Changelog draft",
    "",
    markdownText(plan.title),
    "",
    ...changelogCategories.map(([category, label]) =>
      section(
        label,
        plan.changelog
          .filter((entry) => entry.category === category)
          .map((entry) => observation(entry)),
      ),
    ),
  ].join("\n");
}

export function renderReleasePlan(plan, status = "review status in progress.md") {
  verifyReleasePlan(plan);
  const baseline = plan.baseline.sha ?? plan.baseline.basis;
  return [
    `# ${markdownText(plan.title)}`,
    "",
    `**Release Plan** ${plan.id} · revision ${plan.revision} · ${markdownText(status)}`,
    "",
    `Integrity SHA-256: ${plan.integrityHash}`,
    "",
    markdownText(plan.scope),
    "",
    section("Revision evidence", [
      `Source ${plan.source.ref} at ${plan.source.sha}`,
      `Target ${plan.target.ref} at ${plan.target.sha}`,
      `Baseline ${baseline} (${plan.baseline.ref ?? plan.baseline.basis})`,
      `Repository identity ${plan.repositoryIdentity}`,
      plan.origin.mode === "imported"
        ? `Imported from ${plan.origin.path} (bytes ${plan.origin.digest})`
        : "Generated from repository discovery",
    ]),
    section("Objectives", plan.objectives),
    section("Included changes", plan.includedChanges.map(renderChange)),
    section("Excluded changes", plan.excludedChanges.map(renderChange)),
    section("Affected components", plan.components),
    section(
      "Proposed versions",
      plan.proposedVersions.map((item) =>
        observation(
          item,
          `${item.component} · ${item.current ?? "unspecified"} → ${
            item.proposed ?? item.status ?? "unspecified"
          }${item.declared ? ` · declared ${item.declared}` : ""}. ${item.rationale}`,
        ),
      ),
    ),
    section(
      "Release requirements",
      plan.requirements.map((item) =>
        observation(item, `${item.id} · ${item.kind} · ${item.text} (Source: ${item.source})`),
      ),
    ),
    section(
      "Compatibility",
      plan.compatibility.map((item) =>
        observation(item, item.breaking ? `Breaking · ${item.description}` : item.description),
      ),
    ),
    section(
      "Migrations",
      plan.migrations.map((item) =>
        observation(
          item,
          [item.type, item.required ? "required" : null, item.description]
            .filter(Boolean)
            .join(" · "),
        ),
      ),
    ),
    section(
      "Deliverables",
      plan.deliverables.map((item) => observation(item)),
    ),
    section("Target environments", plan.environments),
    section("Operational constraints", plan.constraints),
    section(
      "Risks",
      plan.risks.map((item) =>
        observation(
          item,
          `${item.id} · ${item.description} · impact ${item.impact} · likelihood ${
            item.likelihood
          } · mitigation ${item.mitigation} · validation ${item.validation} · blocks ${item.blocking}`,
        ),
      ),
    ),
    section("Assumptions", plan.assumptions),
    section(
      "Decisions",
      plan.decisions.map(
        (item) =>
          `${item.id} · ${item.description} · blocks ${item.blocking} · ${item.resolution ?? "unresolved"}`,
      ),
    ),
    section(
      "Release acceptance criteria",
      plan.acceptance.map((item) =>
        observation(
          item,
          `${item.id} (${item.requirements.join(", ")}) · ${item.description} · expected ${item.expected}`,
        ),
      ),
    ),
    section("Evidence references", plan.evidence),
    section(
      "Changelog draft",
      plan.changelog.map((item) => observation(item, `${item.category} · ${item.description}`)),
    ),
  ].join("\n");
}
