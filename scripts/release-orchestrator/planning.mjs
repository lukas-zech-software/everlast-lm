import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import {
  componentForPath,
  discoverReleasePins,
  discoverReleaseScope,
  expandImpactedComponents,
  resolveRevision,
} from "./discovery.mjs";
import { digestFor, validatePlan } from "./model.mjs";
import { git, inspectRepository } from "./project.mjs";
import {
  createReleasePlan,
  releaseExecutionBlockers,
  releasePlanBlockers,
  releasePlanLink,
  renderChangelog,
  renderReleasePlan,
  validateReleaseTraceability,
} from "./release-plan.mjs";
import {
  loadPlanningEvidence,
  loadReleasePlan,
  planningArtifactPath,
  savePlanningEvidence,
  saveReleasePlan,
  sourceDigest,
} from "./store.mjs";
import { demand, idPattern, readJson, timestamp } from "./values.mjs";

export function candidateBaseline(repository) {
  const { head, branch, identity, environment } = repository;
  return { head, branch, identity, environment };
}

function explicitRequirements(userRequirements) {
  demand(
    Array.isArray(userRequirements) &&
      userRequirements.length <= 600 &&
      userRequirements.every(
        (item) =>
          item &&
          typeof item.id === "string" &&
          idPattern.test(item.id) &&
          typeof item.text === "string" &&
          item.text.trim() &&
          item.text.length <= 1600 &&
          Object.keys(item).length === 2,
      ) &&
      new Set(userRequirements.map(({ id }) => id)).size === userRequirements.length,
    "Explicit requirements need unique IDs and exact requirement text",
  );
  return userRequirements;
}

function validateRequestedVersion(value) {
  demand(
    typeof value === "string" && value.trim() === value && value.length > 0 && value.length <= 1600,
    "The requested release version must be explicit, nonempty text",
  );
  return value;
}

function importedOrigin(store, path) {
  return { mode: "imported", path, digest: sourceDigest(store.root, path) };
}

export function planningContext(store, state, input) {
  const { discovery, importPath, version, userRequirements = [] } = input;
  const origin =
    importPath === undefined ? { mode: "generated" } : importedOrigin(store, importPath);
  state.planning = {
    status: "DRAFT",
    origin,
    userRequirements: explicitRequirements(userRequirements),
    analysis: {},
    blockers: [],
    ...(version === undefined ? {} : { requestedVersion: validateRequestedVersion(version) }),
  };
  return {
    state,
    discovery,
    initialFacts: discovery === undefined ? undefined : collectDiscovery(store, state, discovery),
  };
}

export function checkpointInitialDiscovery(store, context) {
  const { state, discovery, initialFacts } = context;
  if (initialFacts) applyDiscovery(store, state, discovery, initialFacts);
}

function factsFor(store, planning) {
  demand(
    planning.factsDigest,
    "Discover the release scope before recording or reviewing a Release Plan",
  );
  return loadPlanningEvidence(store, "discovery", planning.factsDigest);
}

function changeScope(store, previous, next) {
  if (
    !previous ||
    previous.baseline.sha !== next.baseline.sha ||
    previous.target.sha !== next.target.sha
  )
    return null;
  if (previous.source.sha === next.source.sha) return [];
  return git(
    store.root,
    "diff",
    "--no-ext-diff",
    "--no-renames",
    "--name-only",
    "-z",
    previous.source.sha,
    next.source.sha,
    "--",
  )
    .split("\0")
    .filter(Boolean);
}

function invalidateAnalysis(store, planning, previous, next) {
  if (!previous || previous.scopeFingerprint === next.scopeFingerprint) return [];
  const paths = changeScope(store, previous, next);
  const localChanges = paths?.filter((path) => /^(?:apps|packages)\/[^/]+\//.test(path));
  const global =
    !paths ||
    paths.length !== localChanges.length ||
    paths.some((path) => /\/package\.json$/.test(path));
  const direct = (localChanges ?? []).map(componentForPath);
  const affected = new Set([
    ...expandImpactedComponents(direct, previous.workspace.packages),
    ...expandImpactedComponents(direct, next.workspace.packages),
  ]);
  const changed = [];
  for (const [id, entry] of Object.entries(planning.analysis)) {
    if (entry.inputs && !entry.inputs.includes("git")) continue;
    if (global || !entry.components.length || entry.components.some((name) => affected.has(name))) {
      entry.status = "STALE";
      changed.push(id);
    }
  }
  return changed;
}

function collectDiscovery(store, state, discovery) {
  demand(
    discovery &&
      typeof discovery === "object" &&
      !Array.isArray(discovery) &&
      !Object.hasOwn(discovery, "simulation"),
    "Use this run's simulation mode for discovery",
  );
  const next = discoverReleaseScope(store.root, { ...discovery, simulation: state.simulation });
  demand(
    next.repositoryIdentity === state.baseline.identity,
    "The planning repository identity changed",
  );
  return next;
}

function applyDiscovery(store, state, discovery, next) {
  const { planning } = state;
  const previous = planning.factsDigest && factsFor(store, planning);
  const invalidatedAnalysis = invalidateAnalysis(store, planning, previous, next);
  const scopeChanged = previous && previous.scopeFingerprint !== next.scopeFingerprint;
  Object.assign(planning, {
    discovery,
    factsDigest: savePlanningEvidence(store, "discovery", next),
  });
  if (scopeChanged) {
    delete planning.review;
    planning.status = planning.plan ? "STALE" : "DRAFT";
    planning.blockers = planning.plan
      ? ["Discovery changed; record and review the updated release scope"]
      : [];
  }
  if (next.baselineResolution.state === "needs-input") {
    planning.blockers = [...new Set([...planning.blockers, next.baselineResolution.reason])];
    if (!planning.plan) planning.status = "NEEDS_USER_INPUT";
  }
  state.blockers = [...planning.blockers];
  const repository = inspectRepository(store.root, state.simulation);
  state.baseline = candidateBaseline(repository);
  state.expectedHead = repository.head;
  return {
    factsDigest: planning.factsDigest,
    source: next.source,
    target: next.target,
    baseline: next.baselineResolution,
    components: next.components,
    invalidatedAnalysis,
  };
}

const analysisInputs = new Set(["git", "requirements", "version", "import"]);

function updatePlanningRequest(store, planning, { importPath, userRequirements, version, reason }) {
  const changes = new Map(
    [
      [
        "import",
        ["origin", importPath === undefined ? undefined : importedOrigin(store, importPath)],
      ],
      [
        "requirements",
        [
          "userRequirements",
          userRequirements === undefined ? undefined : explicitRequirements(userRequirements),
        ],
      ],
      [
        "version",
        ["requestedVersion", version === undefined ? undefined : validateRequestedVersion(version)],
      ],
    ].filter(
      ([, [key, value]]) =>
        value !== undefined && digestFor(value) !== digestFor(planning[key] ?? null),
    ),
  );
  if (!changes.size) return [];
  demand(
    typeof reason === "string" && reason.trim(),
    "Record the user decision for an import, version or explicit requirement change",
  );
  for (const [key, value] of changes.values()) planning[key] = value;
  const invalidated = [];
  for (const [id, entry] of Object.entries(planning.analysis)) {
    if ((entry.inputs ?? [...analysisInputs]).some((input) => changes.has(input))) {
      entry.status = "STALE";
      invalidated.push(id);
    }
  }
  delete planning.review;
  planning.status = planning.plan ? "STALE" : "DRAFT";
  planning.blockers = ["Release inputs changed; record and review the updated release scope"];
  return invalidated;
}

export function refreshDiscovery(store, { state }, input) {
  const { planning } = state;
  const discovery = input.discovery ?? planning.discovery;
  const invalidated = updatePlanningRequest(store, planning, input);
  const next = collectDiscovery(store, state, discovery);
  const result = applyDiscovery(store, state, discovery, next);
  return {
    ...result,
    invalidatedAnalysis: [...new Set([...result.invalidatedAnalysis, ...invalidated])],
    ...(input.reason ? { reason: input.reason } : {}),
  };
}

function strings(items) {
  return Array.isArray(items) && items.every((text) => typeof text === "string" && text.trim());
}

function validFinding(item) {
  return (
    item &&
    idPattern.test(item.id) &&
    typeof item.summary === "string" &&
    item.summary.trim() &&
    ["evidence", "components", "requirements", "questions", "risks"].every((key) =>
      strings(item[key]),
    ) &&
    ["confirmed", "inferred", "unverified"].includes(item.confidence) &&
    (item.confidence !== "confirmed" || item.evidence.length > 0)
  );
}

export function recordAnalysis(store, context, { analysis }) {
  const { state } = context;
  const { planning } = state;
  factsFor(store, planning);
  const changed = planningDrift(store, context, { ignoreProjection: true, useCurrentFacts: true });
  demand(!changed.length, changed.join("; "));
  demand(
    analysis &&
      idPattern.test(analysis.id) &&
      typeof analysis.objective === "string" &&
      analysis.objective.trim() &&
      strings(analysis.components) &&
      ["PENDING", "RUNNING", "COMPLETED"].includes(analysis.status) &&
      Array.isArray(analysis.findings) &&
      analysis.findings.every(validFinding) &&
      (analysis.status === "COMPLETED" || !analysis.findings.length),
    "Invalid analysis work package",
  );
  demand(
    new Set(analysis.findings.map(({ id }) => id)).size === analysis.findings.length,
    "Duplicate finding ID",
  );
  demand(
    analysis.inputs === undefined ||
      (Array.isArray(analysis.inputs) &&
        analysis.inputs.length &&
        analysis.inputs.every((input) => analysisInputs.has(input))),
    "Unknown analysis input category",
  );
  const existing = planning.analysis[analysis.id];
  demand(
    existing?.status !== "COMPLETED",
    "This analysis is completed and current; use a new work package for supplementary findings",
  );
  demand(
    existing?.status !== "STALE" || analysis.status !== "COMPLETED",
    "Restart stale analysis against refreshed evidence before completing it",
  );
  const digest = savePlanningEvidence(store, "analysis", {
    ...analysis,
    factsDigest: planning.factsDigest,
  });
  planning.analysis[analysis.id] = {
    digest,
    status: analysis.status,
    objective: analysis.objective,
    components: analysis.components,
    ...(analysis.inputs ? { inputs: analysis.inputs } : {}),
    ...(analysis.agent ? { agent: analysis.agent } : {}),
  };
  if (planning.review) {
    delete planning.review;
    planning.status = "DRAFT";
    planning.blockers = ["Review the updated analysis evidence"];
    state.blockers = planning.blockers;
  }
  return { id: analysis.id, status: analysis.status, findings: analysis.findings.length, digest };
}

function planningRequestDigest({ origin, userRequirements, requestedVersion = null }) {
  return digestFor({ origin, userRequirements, requestedVersion });
}

export function recordReleasePlan(store, context, { draft }) {
  const { state, releasePlan: previous } = context;
  const { planning } = state;
  const facts = factsFor(store, planning);
  const drift = planningDrift(store, context, { ignoreProjection: true, useCurrentFacts: true });
  demand(!drift.length, drift.join("; "));
  const time = timestamp();
  const plan = createReleasePlan(draft, {
    runId: state.runId,
    revision: (previous?.revision ?? 0) + 1,
    createdAt: previous?.createdAt ?? time,
    updatedAt: time,
    repositoryIdentity: state.baseline.identity,
    source: facts.source,
    target: facts.target,
    baseline: facts.baseline,
    origin: planning.origin,
    factsDigest: planning.factsDigest,
  });
  const blockers = releasePlanBlockers(
    plan,
    facts,
    planning.userRequirements,
    planning.requestedVersion,
  );
  const priorLink = planning.plan;
  planning.plan = saveReleasePlan(store, plan);
  planning.planInputsDigest = planningRequestDigest(planning);
  if (priorLink) planning.previousPlan = priorLink;
  delete planning.review;
  planning.blockers = blockers;
  planning.status = blockers.length ? "NEEDS_USER_INPUT" : "DRAFT";
  state.blockers = blockers;
  context.releasePlan = plan;
  context.replacePlanningProjections = true;
  return { releasePlan: planning.plan, planningStatus: planning.status, blockers };
}

function projectionConflicts(store, context) {
  if (!context.releasePlan) return [];
  const { state, releasePlan } = context;
  const previous =
    state.planning.previousPlan && loadReleasePlan(store, state.planning.previousPlan);
  const candidates = [releasePlan, previous].filter(Boolean);
  const json = join(store.path, "release-plan.json");
  const checks = [
    ["release-plan.md", renderReleasePlan],
    ["changelog-draft.md", renderChangelog],
  ];
  try {
    if (
      existsSync(json) &&
      !candidates.some((plan) => digestFor(readJson(json)) === digestFor(plan))
    )
      return ["Release Plan JSON projection was edited"];
    for (const [name, render] of checks) {
      const file = join(store.path, name);
      if (
        existsSync(file) &&
        !candidates.some((plan) => render(plan) === readFileSync(file, "utf8"))
      ) {
        return ["Release Plan Markdown projection was edited"];
      }
    }
  } catch {
    return ["Release Plan projections could not be verified"];
  }
  return [];
}

function taintedAnalysis(store, planning) {
  const invalid = [];
  for (const [id, digest] of Object.entries(planning.review?.analysis ?? {})) {
    try {
      loadPlanningEvidence(store, "analysis", digest);
    } catch {
      invalid.push(id);
    }
  }
  return invalid;
}

export function markPlanningStale(store, planning, reasons) {
  for (const id of taintedAnalysis(store, planning)) planning.analysis[id].status = "STALE";
  delete planning.review;
  planning.status = "STALE";
  planning.blockers = reasons;
}

function revisionProblems(store, state, facts, prospectiveHead) {
  const { planning } = state;
  const drift = [];
  if (facts.source.ref !== (planning.discovery.sourceRef ?? "HEAD")) {
    drift.push("Release Plan source selection changed");
  }
  const source = resolveRevision(store.root, facts.source.ref);
  const canAdvance =
    state.phase !== "PLANNING" &&
    ["HEAD", state.baseline.branch, `refs/heads/${state.baseline.branch}`].includes(
      facts.source.ref,
    );
  if (
    source.sha !== facts.source.sha &&
    !(canAdvance && [state.expectedHead, prospectiveHead].includes(source.sha))
  ) {
    drift.push("Release Plan source revision changed");
  }
  const current = discoverReleasePins(store.root, {
    ...planning.discovery,
    sourceRef: facts.source.sha,
  });
  if (digestFor(current.target) !== digestFor(facts.target))
    drift.push("Release Plan target revision changed");
  if (
    digestFor(current.baseline) !== digestFor(facts.baseline) ||
    current.baselineResolution.state !== facts.baselineResolution.state
  ) {
    drift.push("Release Plan baseline changed");
  }
  if (
    planning.origin.mode === "imported" &&
    sourceDigest(store.root, planning.origin.path) !== planning.origin.digest
  )
    drift.push("Imported Release Plan document changed");
  return drift;
}

export function planningDrift(
  store,
  context,
  { ignoreProjection = false, useCurrentFacts = false, prospectiveHead } = {},
) {
  const { state, releasePlan } = context;
  const { planning } = state;
  if (!planning?.factsDigest) return [];
  const drift = ignoreProjection ? [] : projectionConflicts(store, context);
  if (
    !useCurrentFacts &&
    releasePlan &&
    (digestFor(releasePlan.origin) !== digestFor(planning.origin) ||
      (planning.planInputsDigest && planning.planInputsDigest !== planningRequestDigest(planning)))
  ) {
    drift.push("Release Plan inputs changed; record a new canonical revision");
  }
  drift.push(
    ...taintedAnalysis(store, planning).map((id) => `Reviewed analysis evidence changed: ${id}`),
  );
  try {
    const chosen = !useCurrentFacts && releasePlan ? releasePlan.factsDigest : planning.factsDigest;
    const facts = loadPlanningEvidence(store, "discovery", chosen);
    drift.push(...revisionProblems(store, state, facts, prospectiveHead));
  } catch {
    drift.push("Release Plan revisions or imported document could not be verified");
  }
  return drift;
}

export function validateReleaseRevision(store, context, { review }) {
  const { state, releasePlan } = context;
  const { planning } = state;
  demand(releasePlan, "Record a Release Plan before validation");
  demand(
    review &&
      typeof review.reviewer === "string" &&
      review.reviewer.trim() &&
      typeof review.summary === "string" &&
      review.summary.trim() &&
      strings(review.evidence) &&
      review.evidence.length &&
      ["accepted", "needs-input", "blocked"].includes(review.outcome),
    "Record the independent review outcome, reviewer, summary, and evidence",
  );
  demand(
    !Object.values(planning.analysis).some((entry) => entry.agent === review.reviewer),
    "Release Plan review must be independent from delegated analysis",
  );
  const drift = planningDrift(store, context);
  const facts = loadPlanningEvidence(store, "discovery", releasePlan.factsDigest);
  const issues = releasePlanBlockers(
    releasePlan,
    facts,
    planning.userRequirements,
    planning.requestedVersion,
  );
  const analysis = Object.fromEntries(
    Object.entries(planning.analysis)
      .filter(([, entry]) => entry.status === "COMPLETED")
      .map(([id, entry]) => [id, entry.digest]),
  );
  if (Object.values(planning.analysis).some((entry) => entry.status !== "COMPLETED")) {
    issues.push("Settle unfinished or stale analysis before validation");
  }
  for (const digest of Object.values(analysis)) loadPlanningEvidence(store, "analysis", digest);
  planning.review = {
    ...review,
    releasePlan: releasePlanLink(releasePlan),
    analysis,
    reviewedAt: timestamp(),
  };
  planning.blockers = [...drift, ...issues];
  if (review.outcome !== "accepted") planning.blockers.push(review.summary);
  planning.status = "VALIDATED";
  if (review.outcome === "blocked") planning.status = "BLOCKED";
  else if (planning.blockers.length) planning.status = "NEEDS_USER_INPUT";
  if (drift.length) planning.status = "STALE";
  state.blockers = planning.blockers;
  return {
    planningStatus: planning.status,
    releasePlan: planning.plan,
    blockers: planning.blockers,
  };
}

export function linkedReleaseSource(store, releasePlan, revision) {
  const path = relative(
    store.root,
    planningArtifactPath(store, "release", releasePlan.integrityHash),
  );
  return { path, revision, digest: sourceDigest(store.root, path) };
}

export function bindExecutionPlan(store, context, draft) {
  const { state, releasePlan, plan } = context;
  demand(
    draft && typeof draft === "object" && !Array.isArray(draft),
    "Expected an Execution Plan draft",
  );
  const link = state.planning.plan;
  demand(
    releasePlan &&
      state.planning.status === "VALIDATED" &&
      digestFor(state.planning.review?.releasePlan ?? null) === digestFor(link),
    "Review and validate the exact Release Plan before execution preparation",
  );
  const drift = planningDrift(store, context);
  demand(!drift.length, drift.join("; "));
  const repository = inspectRepository(store.root, state.simulation);
  demand(
    repository.clean &&
      repository.head === releasePlan.source.sha &&
      repository.identity === releasePlan.repositoryIdentity,
    "Use a clean checkout at the validated candidate for preparation",
  );
  const binding = {
    source: linkedReleaseSource(store, releasePlan, repository.head),
    baseline: candidateBaseline(repository),
    releasePlan: link,
    revision: (plan?.revision ?? 0) + 1,
  };
  for (const [key, value] of Object.entries(binding)) {
    demand(
      !Object.hasOwn(draft, key) || digestFor(draft[key]) === digestFor(value),
      `Execution Plan redefines bound release identity: ${key}`,
    );
  }
  const execution = { ...draft, ...binding };
  validatePlan(execution);
  validateReleaseTraceability(releasePlan, execution);
  return execution;
}

export function planningStatus(store, context, drift = planningDrift(store, context)) {
  const { planning } = context.state;
  if (!planning) return undefined;
  return {
    status: drift.length ? "STALE" : planning.status,
    releasePlan: planning.plan,
    requestedVersion: planning.requestedVersion,
    facts:
      planning.factsDigest &&
      relative(store.path, planningArtifactPath(store, "discovery", planning.factsDigest)),
    analysis: Object.fromEntries(
      Object.entries(planning.analysis).map(([id, entry]) => [
        id,
        {
          status: entry.status,
          path: relative(store.path, planningArtifactPath(store, "analysis", entry.digest)),
        },
      ]),
    ),
    decisions: context.releasePlan?.decisions.filter((item) => !item.resolution) ?? [],
    blockers: [...new Set([...planning.blockers, ...drift])],
    executionBlockers: releaseExecutionBlockers(context.releasePlan),
    drift,
  };
}

export function releaseDocuments(store, context) {
  if (
    !context.releasePlan ||
    (!context.replacePlanningProjections && projectionConflicts(store, context).length)
  )
    return {};
  return {
    "release-plan.json": `${JSON.stringify(context.releasePlan, null, 2)}\n`,
    "release-plan.md": renderReleasePlan(context.releasePlan),
    "changelog-draft.md": renderChangelog(context.releasePlan),
  };
}
