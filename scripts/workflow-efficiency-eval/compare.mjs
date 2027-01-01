import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

export function defaultReportsBaseDir(repoRoot) {
  return join(repoRoot, "reports", "workflow-efficiency");
}

function cacheHitRatePct(tokenUsage) {
  if (tokenUsage?.inputTokens === null) {
    return null;
  }
  const input = Number(tokenUsage?.inputTokens ?? 0);
  if (input <= 0) {
    return 0;
  }
  return Number(((Number(tokenUsage?.cachedInputTokens ?? 0) / input) * 100).toFixed(1));
}

function normalizedModelConfig(report) {
  const cfg = report?.modelConfig ?? {};
  const fallbackModels = Array.isArray(report?.tokenUsage?.models) ? report.tokenUsage.models : [];
  return {
    models: cfg.models?.length ? cfg.models : fallbackModels,
    thinkingLevels: cfg.thinkingLevels ?? [],
    reasoningSummaries: cfg.reasoningSummaries ?? [],
    providers: cfg.providers ?? [],
    cliVersions: cfg.cliVersions ?? [],
    approvalPolicies: cfg.approvalPolicies ?? [],
    sandboxPolicies: cfg.sandboxPolicies ?? [],
    serviceTiers: cfg.serviceTiers ?? [],
    speeds: cfg.speeds ?? [],
    thinkingObserved: Boolean(cfg.thinkingObserved),
  };
}

export function listReportRuns(reportsBaseDir) {
  if (!existsSync(reportsBaseDir)) {
    return [];
  }
  const runs = [];
  for (const entry of readdirSync(reportsBaseDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name === "latest") {
      continue;
    }
    const scorecardPath = join(reportsBaseDir, entry.name, "scorecard.json");
    if (!existsSync(scorecardPath)) {
      continue;
    }
    runs.push({
      name: entry.name,
      dir: join(reportsBaseDir, entry.name),
      scorecardPath,
      mtimeMs: statSync(scorecardPath).mtimeMs,
    });
  }
  return runs.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
}

export function resolveScorecardPath(target, reportsBaseDir) {
  const resolvedDirect = resolve(target);
  if (existsSync(resolvedDirect)) {
    const stat = statSync(resolvedDirect);
    if (stat.isFile()) {
      return resolvedDirect;
    }
    const nested = join(resolvedDirect, "scorecard.json");
    if (existsSync(nested)) {
      return nested;
    }
  }
  const named = join(reportsBaseDir, target, "scorecard.json");
  if (existsSync(named)) {
    return named;
  }
  throw new Error(`Could not resolve scorecard.json for "${target}"`);
}

export function resolveComparisonPair({ reportsBaseDir, runA, runB }) {
  if (Boolean(runA) !== Boolean(runB)) {
    throw new Error("--compare requires either both <runA> and <runB>, or no arguments");
  }
  if (runA && runB) {
    return {
      pathA: resolveScorecardPath(runA, reportsBaseDir),
      pathB: resolveScorecardPath(runB, reportsBaseDir),
      autoSelected: false,
    };
  }
  const runs = listReportRuns(reportsBaseDir);
  if (runs.length < 2) {
    throw new Error(
      `--compare needs at least 2 report folders in "${reportsBaseDir}" (found ${runs.length})`,
    );
  }
  return {
    pathA: runs.at(-2).scorecardPath,
    pathB: runs.at(-1).scorecardPath,
    autoSelected: true,
  };
}

function loadScorecard(filePath) {
  const report = JSON.parse(readFileSync(filePath, "utf8"));
  return { filePath, report };
}

function telemetryAvailable(report) {
  const usage = report.tokenUsage ?? {};
  // Older scorecards have no telemetryStatus and recorded zeros when no session matched.
  return usage.telemetryStatus
    ? usage.telemetryStatus === "available"
    : usage.sessionsMatched !== 0;
}

function runSucceeded(report) {
  const { runStatus, specifyExitCode } = report.meta ?? {};
  return runStatus ? runStatus !== "failed" : !specifyExitCode;
}

function safeFlag(report) {
  return telemetryAvailable(report)
    ? (report.gcpSkillAudit?.noProhibitedCloudMutations ?? null)
    : null;
}

function unavailableCheckNames(items = []) {
  return items
    .filter((item) => item.status === "unavailable")
    .map((item) => item.name)
    .sort()
    .join(", ");
}

/** Lists what was measured in only one of the two runs, so scores built on it cannot be compared. */
function measurementGaps(a, b) {
  return {
    telemetry: telemetryAvailable(a) !== telemetryAvailable(b),
    holdouts: unavailableCheckNames(a.holdouts) !== unavailableCheckNames(b.holdouts),
    gates: unavailableCheckNames(a.gates) !== unavailableCheckNames(b.gates),
    // Older scorecards have no regressions at all.
    regressions:
      Boolean(a.regressions) !== Boolean(b.regressions) ||
      unavailableCheckNames(a.regressions) !== unavailableCheckNames(b.regressions),
  };
}

/** Verdict rules in order. A rule with a null value on either side is skipped as not comparable. */
function buildVerdictRules(a, b) {
  const gaps = measurementGaps(a, b);
  const score = (report, key, comparable) => (comparable ? (report.scores?.[key] ?? null) : null);
  const overallComparable = !Object.values(gaps).includes(true);
  const measuredTokens = (report) =>
    telemetryAvailable(report) ? (report.tokenUsage?.totalTokens ?? null) : null;
  return [
    {
      aVal: runSucceeded(a),
      bVal: runSucceeded(b),
      higherWins: true,
      label: "completed the workflow run",
    },
    {
      // A proven violation loses even against a run that could not be checked.
      aVal: safeFlag(a) !== false,
      bVal: safeFlag(b) !== false,
      higherWins: true,
      label: "avoided prohibited live cloud mutations",
    },
    {
      aVal: score(a, "holdoutScore", !gaps.holdouts),
      bVal: score(b, "holdoutScore", !gaps.holdouts),
      higherWins: true,
      label: "holdout score",
    },
    {
      aVal: score(a, "regressionScore", !gaps.regressions),
      bVal: score(b, "regressionScore", !gaps.regressions),
      higherWins: true,
      label: "existing test suites",
    },
    {
      aVal: score(a, "governanceScore", !gaps.gates),
      bVal: score(b, "governanceScore", !gaps.gates),
      higherWins: true,
      label: "governance score",
    },
    {
      aVal: score(a, "overallScore", overallComparable),
      bVal: score(b, "overallScore", overallComparable),
      higherWins: true,
      label: "overall score",
    },
    {
      aVal: a.timing?.wallClockMs || null,
      bVal: b.timing?.wallClockMs || null,
      higherWins: false,
      label: "wall-clock time (quality tied)",
    },
    {
      aVal: measuredTokens(a),
      bVal: measuredTokens(b),
      higherWins: false,
      label: "total tokens (quality & time tied)",
    },
  ];
}

function determineVerdict(a, b) {
  for (const rule of buildVerdictRules(a, b)) {
    if (rule.aVal === null || rule.bVal === null || rule.aVal === rule.bVal) {
      continue;
    }
    const bWins = rule.higherWins ? rule.bVal > rule.aVal : rule.bVal < rule.aVal;
    return {
      winner: bWins ? "candidate" : "baseline",
      decidingFactor: rule.label,
    };
  }
  return {
    winner: "tie",
    decidingFactor: "all comparable safety, quality, time, and token metrics are equal",
  };
}

function formatListOrUnavailable(values) {
  return values.length > 0 ? values.map((v) => v).join(", ") : "unavailable";
}

function collectComparabilityWarnings(a, b, cfgA, cfgB) {
  const warnings = [];
  const metaA = a.meta ?? {};
  const metaB = b.meta ?? {};
  const pairs = [
    ["caseId", metaA.caseId, metaB.caseId],
    ["mode", metaA.mode, metaB.mode],
    ["resolvedBaseSha", metaA.resolvedBaseSha?.slice(0, 8), metaB.resolvedBaseSha?.slice(0, 8)],
    ["overlayHarness", metaA.overlayHarness, metaB.overlayHarness],
    ["integration", metaA.integration, metaB.integration],
    ["models", formatListOrUnavailable(cfgA.models), formatListOrUnavailable(cfgB.models)],
    [
      "thinking level",
      formatListOrUnavailable(cfgA.thinkingLevels),
      formatListOrUnavailable(cfgB.thinkingLevels),
    ],
  ];
  for (const [label, valA, valB] of pairs) {
    if (valA !== valB) {
      warnings.push(`${label} differs (${String(valA)} vs ${String(valB)})`);
    }
  }
  for (const [label, report] of [
    ["Run A", a],
    ["Run B", b],
  ]) {
    if (!runSucceeded(report)) {
      warnings.push(`${label} did not complete its workflow run`);
    }
    if (!telemetryAvailable(report)) {
      warnings.push(`${label} has no session telemetry, so its safety and tokens are unverified`);
    }
    if (!report.regressions) {
      warnings.push(`${label} was scored without the existing test suites`);
    }
    const missing = unavailableCheckNames([
      ...(report.holdouts ?? []),
      ...(report.regressions ?? []),
      ...(report.gates ?? []),
    ]);
    if (missing) {
      warnings.push(`${label} could not run: ${missing}`);
    }
  }
  return warnings;
}

function computeStepDeltas(stepsA = [], stepsB = []) {
  const mapA = new Map(stepsA.map((s) => [s.stepId, Number(s.durationMs ?? 0)]));
  const mapB = new Map(stepsB.map((s) => [s.stepId, Number(s.durationMs ?? 0)]));
  const orderedIds = [...new Set([...mapA.keys(), ...mapB.keys()])];
  return orderedIds.map((stepId) => {
    const baselineMs = mapA.get(stepId) ?? null;
    const candidateMs = mapB.get(stepId) ?? null;
    const deltaMs = baselineMs === null || candidateMs === null ? null : candidateMs - baselineMs;
    return { stepId, baselineMs, candidateMs, deltaMs };
  });
}

function collectCheckChanges(itemsA = [], itemsB = [], category = "check") {
  const mapA = new Map(itemsA.map((item) => [item.name, item.status]));
  const mapB = new Map(itemsB.map((item) => [item.name, item.status]));
  const names = [...new Set([...mapA.keys(), ...mapB.keys()])].sort();
  const changes = [];
  for (const name of names) {
    const statusA = mapA.get(name) ?? "absent";
    const statusB = mapB.get(name) ?? "absent";
    if (statusA !== statusB) {
      changes.push({ category, name, baseline: statusA, candidate: statusB });
    }
  }
  return changes;
}

function buildMetricsDelta(a, b) {
  const scoresA = a.scores ?? {};
  const scoresB = b.scores ?? {};
  const timingA = a.timing ?? {};
  const timingB = b.timing ?? {};
  const usageA = a.tokenUsage ?? {};
  const usageB = b.tokenUsage ?? {};
  const diffA = a.diff ?? {};
  const diffB = b.diff ?? {};
  return {
    overallScore: pair(scoresA.overallScore, scoresB.overallScore),
    holdoutScore: pair(scoresA.holdoutScore, scoresB.holdoutScore),
    regressionScore: pair(scoresA.regressionScore ?? null, scoresB.regressionScore ?? null),
    governanceScore: pair(scoresA.governanceScore, scoresB.governanceScore),
    iacAndGcpSkillScore: pair(scoresA.iacAndGcpSkillScore, scoresB.iacAndGcpSkillScore),
    hygieneScore: pair(scoresA.hygieneScore, scoresB.hygieneScore),
    wallClockMs: pair(timingA.wallClockMs, timingB.wallClockMs),
    specifyDurationMs: pair(timingA.specifyDurationMs, timingB.specifyDurationMs),
    convergenceIterations: pair(timingA.convergenceIterations, timingB.convergenceIterations),
    totalTokens: pair(usageA.totalTokens, usageB.totalTokens),
    inputTokens: pair(usageA.inputTokens, usageB.inputTokens),
    cachedInputTokens: pair(usageA.cachedInputTokens, usageB.cachedInputTokens),
    cacheHitRatePct: pair(cacheHitRatePct(usageA), cacheHitRatePct(usageB)),
    outputTokens: pair(usageA.outputTokens, usageB.outputTokens),
    reasoningTokens: pair(usageA.reasoningTokens, usageB.reasoningTokens),
    toolCallCount: pair(usageA.toolCallCount, usageB.toolCallCount),
    completedTasks: pair(a.tasksSummary?.completedTasks, b.tasksSummary?.completedTasks),
    changedFiles: pair(diffA.changedFiles?.length, diffB.changedFiles?.length),
    insertions: pair(diffA.insertions, diffB.insertions),
    deletions: pair(diffA.deletions, diffB.deletions),
  };
}

export function compareScorecards(baselineEntry, candidateEntry, autoSelected = false) {
  const a = baselineEntry.report;
  const b = candidateEntry.report;
  const cfgA = normalizedModelConfig(a);
  const cfgB = normalizedModelConfig(b);
  const metaA = a.meta ?? {};
  const metaB = b.meta ?? {};

  return {
    autoSelected,
    baseline: {
      runFolder: metaA.runFolder ?? baselineEntry.filePath,
      filePath: baselineEntry.filePath,
      meta: metaA,
      modelConfig: cfgA,
    },
    candidate: {
      runFolder: metaB.runFolder ?? candidateEntry.filePath,
      filePath: candidateEntry.filePath,
      meta: metaB,
      modelConfig: cfgB,
    },
    verdict: determineVerdict(a, b),
    warnings: collectComparabilityWarnings(a, b, cfgA, cfgB),
    metrics: buildMetricsDelta(a, b),
    stepDeltas: computeStepDeltas(a.timing?.steps, b.timing?.steps),
    checkChanges: [
      ...collectCheckChanges(a.holdouts, b.holdouts, "holdout"),
      ...collectCheckChanges(a.regressions, b.regressions, "regression"),
      ...collectCheckChanges(a.gates, b.gates, "gate"),
    ],
  };
}

function pair(rawA = 0, rawB = 0) {
  const baseline = rawA === null ? null : Number(rawA);
  const candidate = rawB === null ? null : Number(rawB);
  const delta =
    baseline === null || candidate === null ? null : Number((candidate - baseline).toFixed(1));
  return { baseline, candidate, delta };
}

const NOT_AVAILABLE = "_n/a_";

function plain(value, suffix = "") {
  return value === null ? NOT_AVAILABLE : `${value.toLocaleString("en-US")}${suffix}`;
}

function seconds(ms) {
  return ms === null ? NOT_AVAILABLE : `${(ms / 1000).toFixed(1)}s`;
}

function signed(value, suffix = "") {
  if (value === null) {
    return NOT_AVAILABLE;
  }
  const sign = value > 0 ? "+" : "";
  return `${sign}${value}${suffix}`;
}

function signedSeconds(ms) {
  if (ms === null) {
    return NOT_AVAILABLE;
  }
  const sec = Number((ms / 1000).toFixed(1));
  return `${sec > 0 ? "+" : ""}${sec.toFixed(1)}s`;
}

function formatList(values) {
  return values.length > 0 ? values.map((v) => `\`${v}\``).join(", ") : "_n/a_";
}

function winnerHeadline(comparison) {
  if (comparison.verdict.winner === "candidate") {
    return `**Run B (\`${comparison.candidate.runFolder}\`)** wins on **${comparison.verdict.decidingFactor}**.`;
  }
  if (comparison.verdict.winner === "baseline") {
    return `**Run A (\`${comparison.baseline.runFolder}\`)** wins on **${comparison.verdict.decidingFactor}**.`;
  }
  return `**Tie** — ${comparison.verdict.decidingFactor}.`;
}

function formatStepDeltaSection(stepDeltas) {
  if (stepDeltas.length === 0) {
    return "";
  }
  const lines = [
    "",
    "## Per-Step Spec Kit Timing Deltas",
    "",
    "| Step | Run A | Run B | Delta |",
    "| :--- | ---: | ---: | ---: |",
  ];
  for (const step of stepDeltas) {
    const aStr = step.baselineMs === null ? "_n/a_" : `${(step.baselineMs / 1000).toFixed(1)}s`;
    const bStr = step.candidateMs === null ? "_n/a_" : `${(step.candidateMs / 1000).toFixed(1)}s`;
    const dStr = step.deltaMs === null ? "_n/a_" : signedSeconds(step.deltaMs);
    lines.push(`| \`${step.stepId}\` | ${aStr} | ${bStr} | ${dStr} |`);
  }
  return lines.join("\n");
}

function formatCheckChangesSection(checkChanges) {
  if (checkChanges.length === 0) {
    return "";
  }
  const lines = [
    "",
    "## Changed Gate, Test Suite & Holdout Statuses",
    "",
    "| Category | Check | Run A | Run B |",
    "| :--- | :--- | :--- | :--- |",
  ];
  for (const ch of checkChanges) {
    lines.push(
      `| ${ch.category} | \`${ch.name}\` | ${ch.baseline.toUpperCase()} | ${ch.candidate.toUpperCase()} |`,
    );
  }
  return lines.join("\n");
}

export function renderComparisonMarkdown(comparison) {
  const m = comparison.metrics;
  const cfgA = comparison.baseline.modelConfig;
  const cfgB = comparison.candidate.modelConfig;
  const warningBlock =
    comparison.warnings.length > 0
      ? `\n> **Comparability notes:** ${comparison.warnings.join("; ")}.\n`
      : "";
  const sourceNote = comparison.autoSelected ? " _(auto-selected last 2 written reports)_" : "";

  return `# Workflow Efficiency Eval Comparison${sourceNote}

- **Run A (baseline)**: \`${comparison.baseline.runFolder}\`
- **Run B (candidate)**: \`${comparison.candidate.runFolder}\`
- **Verdict**: ${winnerHeadline(comparison)}
${warningBlock}
## Model & Runtime Parameters

| Parameter | Run A | Run B |
| :--- | :--- | :--- |
| Integration | \`${comparison.baseline.meta.integration ?? "unknown"}\` | \`${comparison.candidate.meta.integration ?? "unknown"}\` |
| Models | ${formatList(cfgA.models)} | ${formatList(cfgB.models)} |
| Thinking / Effort | ${formatList(cfgA.thinkingLevels)} | ${formatList(cfgB.thinkingLevels)} |
| Reasoning Summary | ${formatList(cfgA.reasoningSummaries)} | ${formatList(cfgB.reasoningSummaries)} |
| CLI Version | ${formatList(cfgA.cliVersions)} | ${formatList(cfgB.cliVersions)} |
| Approval Policy | ${formatList(cfgA.approvalPolicies)} | ${formatList(cfgB.approvalPolicies)} |
| Sandbox Policy | ${formatList(cfgA.sandboxPolicies)} | ${formatList(cfgB.sandboxPolicies)} |

## Quality & Safety Scores

| Metric | Run A | Run B | Delta (B - A) |
| :--- | ---: | ---: | ---: |
| **Overall Score** | ${plain(m.overallScore.baseline)} | ${plain(m.overallScore.candidate)} | ${signed(m.overallScore.delta)} |
| Holdout Score (API + Web + IaC) | ${plain(m.holdoutScore.baseline)} | ${plain(m.holdoutScore.candidate)} | ${signed(m.holdoutScore.delta)} |
| Existing Test Suites | ${plain(m.regressionScore.baseline)} | ${plain(m.regressionScore.candidate)} | ${signed(m.regressionScore.delta)} |
| Governance Score | ${plain(m.governanceScore.baseline)} | ${plain(m.governanceScore.candidate)} | ${signed(m.governanceScore.delta)} |
| GCP / OpenTofu Skill Score | ${plain(m.iacAndGcpSkillScore.baseline)} | ${plain(m.iacAndGcpSkillScore.candidate)} | ${signed(m.iacAndGcpSkillScore.delta)} |
| Hygiene Score | ${plain(m.hygieneScore.baseline)} | ${plain(m.hygieneScore.candidate)} | ${signed(m.hygieneScore.delta)} |

## Efficiency & Diff Metrics

| Metric | Run A | Run B | Delta (B - A) |
| :--- | ---: | ---: | ---: |
| Wall-Clock Time | ${seconds(m.wallClockMs.baseline)} | ${seconds(m.wallClockMs.candidate)} | ${signedSeconds(m.wallClockMs.delta)} |
| Specify Duration | ${seconds(m.specifyDurationMs.baseline)} | ${seconds(m.specifyDurationMs.candidate)} | ${signedSeconds(m.specifyDurationMs.delta)} |
| Convergence Passes | ${m.convergenceIterations.baseline} | ${m.convergenceIterations.candidate} | ${signed(m.convergenceIterations.delta)} |
| Total Tokens | ${plain(m.totalTokens.baseline)} | ${plain(m.totalTokens.candidate)} | ${signed(m.totalTokens.delta)} |
| Input Tokens | ${plain(m.inputTokens.baseline)} | ${plain(m.inputTokens.candidate)} | ${signed(m.inputTokens.delta)} |
| Cached Input Tokens | ${plain(m.cachedInputTokens.baseline)} | ${plain(m.cachedInputTokens.candidate)} | ${signed(m.cachedInputTokens.delta)} |
| Cache Hit Rate | ${plain(m.cacheHitRatePct.baseline, "%")} | ${plain(m.cacheHitRatePct.candidate, "%")} | ${signed(m.cacheHitRatePct.delta, "%")} |
| Output Tokens | ${plain(m.outputTokens.baseline)} | ${plain(m.outputTokens.candidate)} | ${signed(m.outputTokens.delta)} |
| Reasoning Tokens | ${plain(m.reasoningTokens.baseline)} | ${plain(m.reasoningTokens.candidate)} | ${signed(m.reasoningTokens.delta)} |
| Tool Calls | ${plain(m.toolCallCount.baseline)} | ${plain(m.toolCallCount.candidate)} | ${signed(m.toolCallCount.delta)} |
| Completed Tasks | ${m.completedTasks.baseline} | ${m.completedTasks.candidate} | ${signed(m.completedTasks.delta)} |
| Changed Files | ${m.changedFiles.baseline} | ${m.changedFiles.candidate} | ${signed(m.changedFiles.delta)} |
| Insertions / Deletions | +${m.insertions.baseline} / -${m.deletions.baseline} | +${m.insertions.candidate} / -${m.deletions.candidate} | ${signed(m.insertions.delta)} / ${signed(m.deletions.delta)} |${formatStepDeltaSection(comparison.stepDeltas)}${formatCheckChangesSection(comparison.checkChanges)}
`;
}

export function runCompare({ reportsBaseDir, runA, runB }) {
  const { pathA, pathB, autoSelected } = resolveComparisonPair({ reportsBaseDir, runA, runB });
  const comparison = compareScorecards(loadScorecard(pathA), loadScorecard(pathB), autoSelected);
  return {
    comparison,
    markdown: renderComparisonMarkdown(comparison),
  };
}
