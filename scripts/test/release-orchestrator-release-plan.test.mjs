import assert from "node:assert/strict";
import test from "node:test";

import {
  createReleasePlan,
  releasePlanBlockers,
  releasePlanLink,
  renderChangelog,
  renderReleasePlan,
  validateReleaseTraceability,
  verifyReleasePlan,
} from "../release-orchestrator/release-plan.mjs";

const source = { ref: "HEAD", sha: "1".repeat(40) };
const target = { ref: "refs/heads/main", sha: "2".repeat(40) };
const baseline = { ref: "refs/tags/v4.0", sha: "3".repeat(40), basis: "explicit" };
const evidence = ["apps/api/src/controller.ts", "SRS §5.4"];
const userRequirements = [{ id: "FR-1", text: "Preserve the deployed API contract." }];
const context = {
  runId: "run-fixture",
  revision: 1,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  repositoryIdentity: "4".repeat(64),
  source,
  target,
  baseline,
  origin: { mode: "generated" },
  factsDigest: "5".repeat(64),
};
const facts = {
  source,
  target,
  baseline,
  components: ["apps/api"],
  files: [{ path: "apps/api/src/controller.ts", status: "M" }],
  baselineResolution: { state: "resolved" },
};
const evidenceItem = { description: "Document the compatibility boundary.", evidence };
const draft = {
  title: "Everlast LM release plan",
  scope: "Deliver the authenticated notebook API.",
  objectives: ["Preserve the supported API."],
  includedChanges: [
    { description: "Include notebook API changes.", paths: [evidence[0]], evidence },
  ],
  excludedChanges: [{ description: "Exclude production deployment.", evidence }],
  components: ["apps/api"],
  proposedVersions: [
    {
      component: "Everlast LM",
      current: "v4.0",
      proposed: "v4.5",
      status: "proposed",
      rationale: "Use the governed release label from the SRS.",
      evidence,
    },
  ],
  requirements: [{ ...userRequirements[0], source: "User", kind: "functional", evidence }],
  compatibility: [evidenceItem],
  migrations: [evidenceItem],
  changelog: [
    { category: "breaking", description: "Changing this API requires a client update.", evidence },
  ],
  deliverables: [evidenceItem],
  environments: ["dev"],
  constraints: ["Use the development cutover runbook."],
  risks: [
    {
      id: "risk-1",
      description: "Client adoption can lag.",
      components: ["apps/api"],
      evidence,
      impact: "An outdated client fails to complete requests.",
      likelihood: "Uncertain",
      mitigation: "Document the client upgrade.",
      validation: "Exercise the documented upgrade.",
      blocking: "none",
    },
  ],
  assumptions: [],
  decisions: [],
  acceptance: [
    {
      id: "verify-api",
      requirements: ["FR-1"],
      description: "Check current API compatibility.",
      expected: "Notebook contract tests pass.",
      evidence,
    },
  ],
  evidence,
};

test("CC-06: release model pins provenance, protects its contents and renders plan/changelog", () => {
  const plan = createReleasePlan(draft, context);
  assert.deepEqual(releasePlanLink(plan), {
    id: context.runId,
    revision: 1,
    integrityHash: plan.integrityHash,
  });
  assert.doesNotThrow(() => verifyReleasePlan(plan));
  assert.deepEqual(releasePlanBlockers(plan, facts, userRequirements), []);
  const production = createReleasePlan({ ...draft, environments: ["prod"] }, context);
  assert.match(
    releasePlanBlockers(production, facts, userRequirements).join(" "),
    /no authorized release rollout.*prod/,
  );
  assert.throws(
    () => verifyReleasePlan({ ...plan, scope: "Unreviewed production deployment." }),
    /integrity/i,
  );
  assert.match(renderReleasePlan(plan, "VALIDATED"), /VALIDATED/);
  assert.match(renderReleasePlan(plan), /Migrations/);
  assert.match(renderReleasePlan(plan), /Client adoption can lag/);
  assert.match(renderChangelog(plan), /Changing this API requires a client update/);
  assert.throws(() => createReleasePlan({ ...draft, tasks: [] }, context), /unexpected property/i);
});

test("CC-06: legacy document provenance and contradictory imported scope are retained as a blocked draft", () => {
  const imported = { mode: "imported", path: "docs/existing-release.md", digest: "6".repeat(64) };
  const plan = createReleasePlan(
    {
      ...draft,
      excludedChanges: [
        { description: "Do not ship the notebook API changes.", paths: [evidence[0]], evidence },
      ],
      requirements: [{ ...draft.requirements[0], text: "Remove the deployed API contract." }],
      decisions: [
        {
          id: "release-environment",
          description: "Resolve deployment target.",
          blocking: "preparation",
        },
      ],
      proposedVersions: [{ ...draft.proposedVersions[0], status: "unresolved" }],
    },
    { ...context, origin: imported },
  );
  const blockers = releasePlanBlockers(
    plan,
    {
      ...facts,
      baselineResolution: { state: "needs-input" },
    },
    userRequirements,
  );
  assert.deepEqual(plan.origin, imported);
  assert.ok(blockers.some((item) => /both included and excluded/i.test(item)));
  assert.ok(blockers.some((item) => /explicit requirement FR-1/i.test(item)));
  assert.ok(blockers.some((item) => /release-environment/.test(item)));
  assert.ok(blockers.some((item) => /version/i.test(item)));
  assert.ok(blockers.some((item) => /baseline/i.test(item)));
});

test("CC-06: traceability requires the exact release revision and mandatory execution evidence", () => {
  const plan = createReleasePlan(draft, context);
  const executionPlan = {
    releasePlan: releasePlanLink(plan),
    requirements: [{ id: "FR-1", text: userRequirements[0].text, source: "User" }],
    tasks: [
      {
        id: "validate-api",
        mandatory: true,
        requirements: ["FR-1"],
        acceptance: [{ id: "api-suite" }],
      },
    ],
    acceptance: [
      {
        id: "accept-api",
        releaseCriteria: ["verify-api"],
        requirements: ["FR-1"],
        tasks: ["validate-api"],
        mandatory: true,
        expected: draft.acceptance[0].expected,
      },
    ],
  };
  assert.doesNotThrow(() => validateReleaseTraceability(plan, executionPlan));
  assert.throws(
    () =>
      validateReleaseTraceability(plan, {
        ...executionPlan,
        releasePlan: { ...executionPlan.releasePlan, revision: 2 },
      }),
    /release plan/i,
  );
  assert.throws(
    () =>
      validateReleaseTraceability(plan, {
        ...executionPlan,
        acceptance: [{ ...executionPlan.acceptance[0], expected: "Any run is acceptable." }],
      }),
    /verify-api/,
  );
  assert.throws(
    () =>
      validateReleaseTraceability(plan, {
        ...executionPlan,
        tasks: [{ ...executionPlan.tasks[0], mandatory: false }],
      }),
    /FR-1/,
  );
});
