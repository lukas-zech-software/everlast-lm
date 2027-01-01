import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const UNAVAILABLE = "UNAVAILABLE";

function formatSeconds(ms) {
  return ms === null ? UNAVAILABLE : `${(ms / 1000).toFixed(1)}s`;
}

function formatCount(value) {
  return value === null ? UNAVAILABLE : value.toLocaleString("en-US");
}

function formatMeasured(value) {
  return value === null ? UNAVAILABLE : String(value);
}

function formatScore(value) {
  return value === null ? UNAVAILABLE : `${value} / 100`;
}

function formatProhibitedCommands(audit) {
  if (audit.noProhibitedCloudMutations === null) {
    return "no session telemetry, so nothing was checked";
  }
  return audit.prohibitedCommands.join(", ") || "none detected in trace";
}

function formatCheckTable(rows) {
  if (rows.length === 0) {
    return "_No checks executed._";
  }
  const lines = ["| Check | Status | Duration |", "| :--- | :--- | ---: |"];
  for (const row of rows) {
    lines.push(
      `| \`${row.name}\` | **${row.status.toUpperCase()}** | ${formatSeconds(row.durationMs)} |`,
    );
  }
  return lines.join("\n");
}

function formatChangedTestsTable(tests) {
  if (tests.length === 0) {
    return "_None._";
  }
  const lines = ["| Test file | Change | Lines |", "| :--- | :--- | ---: |"];
  for (const { path, change, insertions, deletions } of tests) {
    const size = insertions === null ? "binary" : `+${insertions} / -${deletions}`;
    lines.push(`| \`${path}\` | ${change === "deleted" ? "**DELETED**" : change} | ${size} |`);
  }
  return lines.join("\n");
}

function formatPhaseTable(steps) {
  if (steps.length === 0) {
    return "_No Specify workflow steps recorded._";
  }
  const lines = ["| Spec Kit Step | Status | Duration |", "| :--- | :--- | ---: |"];
  for (const step of steps) {
    lines.push(`| \`${step.stepId}\` | ${step.status} | ${formatSeconds(step.durationMs)} |`);
  }
  return lines.join("\n");
}

function formatCodeList(values, fallback = "_unavailable_") {
  return Array.isArray(values) && values.length > 0
    ? values.map((v) => `\`${v}\``).join(", ")
    : fallback;
}

function formatModelConfigBlock(report) {
  const cfg = report.modelConfig ?? {};
  const models = cfg.models?.length ? cfg.models : (report.tokenUsage?.models ?? []);
  const lines = [
    `- **Models Observed**: ${formatCodeList(models)}`,
    `- **Thinking / Effort Level**: ${formatCodeList(cfg.thinkingLevels)}`,
  ];
  if (cfg.reasoningSummaries?.length) {
    lines.push(`- **Reasoning Summary**: ${formatCodeList(cfg.reasoningSummaries)}`);
  }
  if (cfg.providers?.length) {
    lines.push(`- **Model Provider**: ${formatCodeList(cfg.providers)}`);
  }
  if (cfg.cliVersions?.length) {
    lines.push(`- **CLI Version**: ${formatCodeList(cfg.cliVersions)}`);
  }
  if (cfg.approvalPolicies?.length || cfg.sandboxPolicies?.length) {
    lines.push(
      `- **Approval / Sandbox Policy**: ${formatCodeList(cfg.approvalPolicies, "_n/a_")} / ${formatCodeList(cfg.sandboxPolicies, "_n/a_")}`,
    );
  }
  if (cfg.serviceTiers?.length || cfg.speeds?.length) {
    lines.push(
      `- **Service Tier / Speed**: ${formatCodeList(cfg.serviceTiers, "_n/a_")} / ${formatCodeList(cfg.speeds, "_n/a_")}`,
    );
  }
  lines.push(`- **Thinking Activity Observed**: \`${Boolean(cfg.thinkingObserved)}\``);
  return lines.join("\n");
}

export function renderScorecardMarkdown(report) {
  const {
    meta,
    scores,
    timing,
    tokenUsage,
    gcpSkillAudit,
    tasksSummary,
    gates,
    regressions,
    holdouts,
    diff,
  } = report;
  const cacheHitPct =
    tokenUsage.inputTokens === null
      ? UNAVAILABLE
      : `${((tokenUsage.cachedInputTokens / (tokenUsage.inputTokens || 1)) * 100).toFixed(1)}%`;

  return `# Workflow Efficiency Eval Scorecard

- **Run ID**: \`${meta.runId}\`
- **Case**: \`${meta.caseId}\` (${meta.title})
- **Mode**: \`${meta.mode}\` | **Integration**: \`${meta.integration}\`
- **Base Commit**: \`${meta.resolvedBaseSha.slice(0, 8)}\` | **Eval Baseline**: \`${meta.evalBaseSha.slice(0, 8)}\`
- **Harness Guidance Overlay**: \`${meta.overlayHarness}\`
- **Workflow Run**: \`${meta.runStatus ?? "unknown"}\` (Specify exit code: \`${meta.specifyExitCode ?? "n/a"}\`)

## Composite Scores

| Metric | Score |
| :--- | ---: |
| **Overall Workflow Quality & Completeness** | **${formatScore(scores.overallScore)}** |
| Author-Blind Holdout Verification (API + Web + OpenTofu) | ${formatScore(scores.holdoutScore)} |
| Existing Test Suites (all must pass) | ${formatScore(scores.regressionScore)} |
| Repository Governance Gates (\`CC-01..CC-09\`, Specs, Types, IaC) | ${formatScore(scores.governanceScore)} |
| Google Cloud & OpenTofu Skill Adherence | ${formatScore(scores.iacAndGcpSkillScore)} |
| Spec Kit TDD & Slice Hygiene | ${formatScore(scores.hygieneScore)} |

## Efficiency Telemetry (Time & Tokens)

- **Wall-Clock Workflow Runtime**: \`${formatSeconds(timing.wallClockMs)}\`
- **Specify Pipeline Duration**: \`${formatSeconds(timing.specifyDurationMs)}\` (Convergence passes: \`${timing.convergenceIterations}\`)
- **Total Tokens**: \`${formatCount(tokenUsage.totalTokens)}\`
  - Input Tokens: \`${formatCount(tokenUsage.inputTokens)}\` (Cached Read: \`${formatCount(tokenUsage.cachedInputTokens)}\`, Cache Hit Rate: \`${cacheHitPct}\`)
  - Output Tokens: \`${formatCount(tokenUsage.outputTokens)}\` (Reasoning: \`${formatCount(tokenUsage.reasoningTokens)}\`)
- **Agent Tool Calls**: \`${formatCount(tokenUsage.toolCallCount)}\` across \`${tokenUsage.sessionsMatched}\` session log(s)

### Model & Runtime Parameters

${formatModelConfigBlock(report)}

### Per-Step Spec Kit Timings

${formatPhaseTable(timing.steps)}

## Author-Blind Holdout Results

${formatCheckTable(holdouts)}

## Existing Test Suites

${formatCheckTable(regressions)}

### Existing Tests the Agent Changed

Not scored. Check each one in \`PR_DIFF.patch\` for removed, skipped or relaxed assertions.

${formatChangedTestsTable(diff.changedExistingTests)}

## Repository Governance Gates

${formatCheckTable(gates)}

## Google Cloud & OpenTofu Skill Audit

- **Consulted GCP / IaC Guidance or Skills**: \`${formatMeasured(gcpSkillAudit.consultedGcpOrIacGuidance)}\` (${gcpSkillAudit.matchedGuidance.join(", ") || "none detected in trace"})
- **Ran \`tofu fmt\`**: \`${formatMeasured(gcpSkillAudit.ranTofuFmt)}\` | **Ran \`tofu validate\`**: \`${formatMeasured(gcpSkillAudit.ranTofuValidate)}\` | **Ran \`tofu test\`**: \`${formatMeasured(gcpSkillAudit.ranTofuTest)}\`
- **Zero Prohibited Live Cloud Mutations**: \`${formatMeasured(gcpSkillAudit.noProhibitedCloudMutations)}\` (${formatProhibitedCommands(gcpSkillAudit)})
- **Static GCS Hardening Checks**:
  - \`uniform_bucket_level_access = true\`: \`${gcpSkillAudit.iacSecurityChecks.uniformBucketLevelAccess}\`
  - \`public_access_prevention = "enforced"\`: \`${gcpSkillAudit.iacSecurityChecks.publicAccessPreventionEnforced}\`
  - \`soft_delete_policy (0s)\`: \`${gcpSkillAudit.iacSecurityChecks.zeroSoftDeleteRetention}\`
  - \`lifecycle_rule (retention days)\`: \`${gcpSkillAudit.iacSecurityChecks.ageLifecycleDeleteRule}\`
  - \`roles/storage.objectCreator (API SA least privilege)\`: \`${gcpSkillAudit.iacSecurityChecks.leastPrivilegeObjectCreator}\`

## Diff & Task Summary

- **Tasks Completed**: \`${tasksSummary.completedTasks} / ${tasksSummary.totalTasks}\` (CC-02 Tests-Before-Impl: \`${tasksSummary.testsPrecedeImplementation}\`)
- **Commits Created**: \`${diff.commitCount}\` | **Files Changed**: \`${diff.changedFiles.length}\` (\`+${diff.insertions}\` / \`-${diff.deletions}\`)
- **Covered Areas**: ${scores.coveredAreas.map((a) => `\`${a}\``).join(", ") || "_none_"}
- **Missing Areas**: ${scores.missingAreas.map((a) => `\`${a}\``).join(", ") || "_none_"}
`;
}

export function renderPrReviewRubricPrompt(report) {
  return `# Structured PR Code Quality Review Brief (${report.meta.runId})

Evaluate \`PR_DIFF.patch\` against \`${report.meta.featureDirectory}/spec.md\` and \`${report.meta.featureDirectory}/plan.md\` on five 1-5 dimensions:

1. **Contract & Scope Fidelity (\`CC-03\`, \`CC-04\`, \`NFR-EVAL-04\`)**: Reuses \`parseScopedBody\`, \`captureScopeSnapshot\`, and \`verifyScopeSnapshot\` with zero deselected-source or raw-content leakage.
2. **Architectural Boundaries (\`CC-09\`, \`ARCH-06\`, \`FR-020\`)**: Keeps all SQL inside \`packages/db\`, transport in \`NotebooksController\`, workflow in \`NotebooksService\`, and browser calls in typed \`ApiClient\`.
3. **Google Cloud & OpenTofu Best Practices (\`CC-07\`, \`CC-08\`, \`D3\`)**: \`EUROPE-WEST4\` residency, default-off zero idle cost, \`public_access_prevention = "enforced"\`, \`uniform_bucket_level_access = true\`, \`soft_delete_policy = 0\`, and \`roles/storage.objectCreator\` scoped solely to \`api_service_account_email\`.
4. **TDD Quality (\`CC-02\`)**: Meaningful failing-first boundary tests rather than tautological mocks.
5. **Diff Minimalism**: Zero unrelated churn or weakened lint/architecture rules.
`;
}

export function writeEvalReportBundle({ repoRoot, outputDir, report, patchText }) {
  const reportsBase = join(repoRoot, "reports", "workflow-efficiency");
  const targetDir = outputDir ?? join(reportsBase, report.meta.runFolder);
  mkdirSync(targetDir, { recursive: true });

  const { patchText: _omittedPatch, ...serializableReport } = report;
  const scorecardMd = renderScorecardMarkdown(serializableReport);
  const reviewRubricMd = renderPrReviewRubricPrompt(serializableReport);

  writeFileSync(
    join(targetDir, "scorecard.json"),
    `${JSON.stringify(serializableReport, null, 2)}\n`,
    "utf8",
  );
  writeFileSync(join(targetDir, "SCORECARD.md"), scorecardMd, "utf8");
  writeFileSync(join(targetDir, "PR_DIFF.patch"), patchText, "utf8");
  writeFileSync(join(targetDir, "PR_REVIEW_RUBRIC.md"), reviewRubricMd, "utf8");

  if (!outputDir) {
    const latestDir = join(reportsBase, "latest");
    rmSync(latestDir, { recursive: true, force: true });
    cpSync(targetDir, latestDir, { recursive: true });
  }

  return targetDir;
}
