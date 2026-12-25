#!/usr/bin/env node
/**
 * Spec Kit Workflow Efficiency Benchmark Runner.
 *
 * Provisions an isolated Git worktree from a pinned `baseSha`, overlays current agent guidance
 * (`AGENTS.md`, `.agents/skills`, `.specify/templates/overrides`, `.specify/workflows`), seeds a
 * zero-input multi-app + Google Cloud OpenTofu benchmark case, runs the headless Spec Kit workflow,
 * collects wall-clock phase timings + CLI token usage + GCP skill telemetry, and grades completeness
 * with repo governance gates and author-blind holdout tests (`apps/api`, `apps/web`, `infra/`).
 */

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import {
  listCases,
  loadCase,
  resolveWorkflowYamlPath,
  VALID_INTEGRATIONS,
  VALID_MODES,
} from "./workflow-efficiency-eval/cases.mjs";
import { writeEvalReportBundle } from "./workflow-efficiency-eval/report.mjs";
import {
  auditCloudAndTerraformSkills,
  collectAgentSessionTelemetry,
  parseSpecifyRunTelemetry,
} from "./workflow-efficiency-eval/telemetry.mjs";
import {
  buildVerificationEnv,
  computeEfficiencyScorecard,
  verifyEvalWorktree,
} from "./workflow-efficiency-eval/verifier.mjs";
import {
  cleanupEvalWorktree,
  provisionEvalWorktree,
  resolveCommitSha,
} from "./workflow-efficiency-eval/worktree.mjs";

const USAGE = `Usage: node scripts/eval-workflow-efficiency.mjs [options]

Options:
  --case <id>               Benchmark case ID (default: compliance-bundle-export)
  --mode <frozen|full>      "frozen" runs tasks->analyze->implement->converge from frozen spec+plan;
                            "full" runs specify->plan->tasks->analyze->implement->converge from FR card
                            (default: frozen)
  --integration <name>      Specify integration: codex | agy | claude | copilot (default: codex)
  --base-sha <ref>          Git commit/ref for codebase baseline (default: case defaultBaseSha or HEAD)
  --no-overlay-harness      Do not overlay current AGENTS.md / skills / templates onto --base-sha
  --dry-run                 Validate worktree provisioning, overlay, and spec integrity without running agent
  --score-worktree <path>   Re-score an existing preserved eval worktree without running Specify
  --keep-worktree           Preserve the ephemeral /tmp worktree after scoring
  --output-dir <path>       Custom report directory (default: reports/workflow-efficiency/<runFolder>)
  --list-cases              List available benchmark cases and exit
  --json                    Print JSON summary to stdout
  --help                    Show this help message
`;

function readFlagValue(argv, index, flag) {
  const next = argv[index + 1];
  if (!next || next.startsWith("--")) {
    throw new Error(`Missing value for ${flag}`);
  }
  return next;
}

const VALUE_FLAG_KEYS = {
  "--case": "caseId",
  "--mode": "mode",
  "--integration": "integration",
  "--base-sha": "baseSha",
  "--score-worktree": "scoreWorktree",
  "--output-dir": "outputDir",
};

const BOOLEAN_FLAG_VALUES = {
  "--help": ["help", true],
  "-h": ["help", true],
  "--list-cases": ["listOnly", true],
  "--dry-run": ["dryRun", true],
  "--keep-worktree": ["keepWorktree", true],
  "--no-overlay-harness": ["overlayHarness", false],
  "--overlay-harness": ["overlayHarness", true],
  "--json": ["json", true],
};

export function parseCliArgs(argv) {
  const opts = {
    caseId: "compliance-bundle-export",
    mode: "frozen",
    integration: "codex",
    baseSha: undefined,
    overlayHarness: true,
    dryRun: false,
    keepWorktree: false,
    scoreWorktree: undefined,
    outputDir: undefined,
    listOnly: false,
    json: false,
    help: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const boolMapping = BOOLEAN_FLAG_VALUES[arg];
    if (boolMapping) {
      opts[boolMapping[0]] = boolMapping[1];
      continue;
    }
    const valueKey = VALUE_FLAG_KEYS[arg];
    if (!valueKey) {
      throw new Error(`Unknown option: ${arg}`);
    }
    opts[valueKey] = readFlagValue(argv, i, arg);
    i += 1;
  }

  if (!VALID_MODES.has(opts.mode)) {
    throw new Error(`Invalid --mode "${opts.mode}". Expected "frozen" or "full".`);
  }
  if (!VALID_INTEGRATIONS.has(opts.integration)) {
    throw new Error(`Invalid --integration "${opts.integration}".`);
  }
  return opts;
}

function executeSpecifyWorkflow({ worktreePath, workflowYamlPath, prompt, integration }) {
  const env = buildVerificationEnv();
  delete env.SPECIFY_FEATURE_DIRECTORY;

  const startedAtMs = Date.now();
  const res = spawnSync(
    "specify",
    [
      "workflow",
      "run",
      workflowYamlPath,
      "-i",
      `spec=${prompt}`,
      "-i",
      `integration=${integration}`,
      "--json",
    ],
    {
      cwd: worktreePath,
      env,
      stdio: ["ignore", "pipe", "inherit"],
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const finishedAtMs = Date.now();

  let parsedJson = null;
  const stdout = (res.stdout ?? "").trim();
  if (stdout) {
    try {
      parsedJson = JSON.parse(stdout);
    } catch {
      // Specify CLI may emit non-JSON diagnostic lines before JSON on failure.
    }
  }

  return {
    exitCode: res.status ?? 1,
    error: res.error ? res.error.message : null,
    startedAtMs,
    finishedAtMs,
    wallClockMs: finishedAtMs - startedAtMs,
    specifyOutcome: parsedJson,
  };
}

function runDryValidation(repoRoot, opts, caseDef, workflowYamlPath, runId) {
  const provisioned = provisionEvalWorktree({
    repoRoot,
    caseDef,
    mode: opts.mode,
    baseSha: opts.baseSha ?? caseDef.defaultBaseSha ?? "HEAD",
    overlayHarness: opts.overlayHarness,
    runId,
    installDeps: false,
  });

  try {
    const specCheck = spawnSync(process.execPath, ["scripts/check-spec-integrity.mjs"], {
      cwd: provisioned.worktreePath,
      encoding: "utf8",
    });
    const kpiCheck = spawnSync(process.execPath, ["scripts/check-kpi-sanity.mjs"], {
      cwd: provisioned.worktreePath,
      encoding: "utf8",
    });

    const summary = {
      dryRun: true,
      runId,
      caseId: caseDef.id,
      mode: opts.mode,
      integration: opts.integration,
      workflowYamlPath,
      worktreePath: provisioned.worktreePath,
      resolvedBaseSha: provisioned.resolvedBaseSha,
      evalBaseSha: provisioned.evalBaseSha,
      overlaidPaths: provisioned.overlaidPaths,
      seededFiles: provisioned.seededFiles,
      checks: {
        specIntegrityPassed: specCheck.status === 0,
        kpiSanityPassed: kpiCheck.status === 0,
        specIntegrityOutput: `${specCheck.stdout ?? ""}${specCheck.stderr ?? ""}`.trim(),
        kpiSanityOutput: `${kpiCheck.stdout ?? ""}${kpiCheck.stderr ?? ""}`.trim(),
      },
    };
    if (!summary.checks.specIntegrityPassed || !summary.checks.kpiSanityPassed) {
      process.exitCode = 1;
    }
    return summary;
  } finally {
    if (!opts.keepWorktree) {
      cleanupEvalWorktree({
        repoRoot,
        worktreePath: provisioned.worktreePath,
        branchName: provisioned.branchName,
      });
    }
  }
}

function evaluateAndWriteReport({ repoRoot, opts, caseDef, provisioned, execStats, runId }) {
  const specifyTelemetry = parseSpecifyRunTelemetry(
    provisioned.worktreePath,
    execStats.specifyOutcome?.run_id,
  );
  const tokenUsage = collectAgentSessionTelemetry({
    integration: opts.integration,
    worktreePath: provisioned.worktreePath,
    startedAtMs: execStats.startedAtMs,
  });

  const storageTfPath = join(provisioned.worktreePath, "infra/modules/storage_secrets/main.tf");
  const storageTfText = existsSync(storageTfPath) ? readFileSync(storageTfPath, "utf8") : "";
  const gcpSkillAudit = auditCloudAndTerraformSkills({
    toolEvents: tokenUsage.toolEvents,
    storageTfText,
  });

  const verification = verifyEvalWorktree({
    worktreePath: provisioned.worktreePath,
    caseDef,
    resolvedBaseSha: provisioned.resolvedBaseSha,
    evalBaseSha: provisioned.evalBaseSha,
  });

  const scores = computeEfficiencyScorecard({
    gates: verification.gates,
    holdouts: verification.holdouts,
    tasksSummary: verification.tasksSummary,
    gcpSkillAudit,
    diffSummary: verification.diffSummary,
    caseDef,
  });

  const timestampSlug = new Date()
    .toISOString()
    .replaceAll(":", "-")
    .replace(/\.\d+Z$/, "Z");
  const runFolder = `${timestampSlug}-${caseDef.id}-${opts.mode}-${opts.integration}`;
  const { patchText, ...diffWithoutPatch } = verification.diffSummary;
  const { toolEvents: _rawToolEvents, ...tokenSummary } = tokenUsage;

  const report = {
    meta: {
      runId,
      runFolder,
      caseId: caseDef.id,
      title: caseDef.title,
      featureDirectory: caseDef.featureDirectory,
      mode: opts.mode,
      integration: opts.integration,
      resolvedBaseSha: provisioned.resolvedBaseSha,
      evalBaseSha: provisioned.evalBaseSha,
      overlayHarness: opts.overlayHarness,
      worktreePreservedAt:
        opts.keepWorktree || Boolean(opts.scoreWorktree) ? provisioned.worktreePath : null,
      specifyExitCode: execStats.exitCode,
    },
    scores,
    timing: {
      wallClockMs: execStats.wallClockMs || specifyTelemetry.totalDurationMs,
      specifyDurationMs: specifyTelemetry.totalDurationMs,
      specifyStatus: specifyTelemetry.status,
      convergenceIterations: specifyTelemetry.convergenceIterations,
      steps: specifyTelemetry.steps,
    },
    tokenUsage: tokenSummary,
    gcpSkillAudit,
    tasksSummary: verification.tasksSummary,
    gates: verification.gates,
    holdouts: verification.holdouts,
    diff: diffWithoutPatch,
  };

  const reportDir = writeEvalReportBundle({
    repoRoot,
    outputDir: opts.outputDir,
    report,
    patchText,
  });

  return { report, reportDir };
}

function runExistingWorktreeScore(repoRoot, opts, caseDef, runId) {
  const worktreePath = realpathSync(opts.scoreWorktree);
  const resolvedBaseSha = resolveCommitSha(
    worktreePath,
    opts.baseSha ?? caseDef.defaultBaseSha ?? "HEAD~1",
  );
  return evaluateAndWriteReport({
    repoRoot,
    opts,
    caseDef,
    provisioned: {
      worktreePath,
      branchName: null,
      resolvedBaseSha,
      evalBaseSha: resolvedBaseSha,
    },
    execStats: { exitCode: 0, startedAtMs: 0, wallClockMs: 0, specifyOutcome: null },
    runId,
  });
}

function main() {
  const opts = parseCliArgs(process.argv.slice(2));
  if (opts.help) {
    console.log(USAGE);
    return;
  }
  if (opts.listOnly) {
    console.log(JSON.stringify({ cases: listCases() }, null, 2));
    return;
  }

  const repoRoot = realpathSync(process.cwd());
  const caseDef = loadCase(opts.caseId);
  const workflowYamlPath = resolveWorkflowYamlPath(opts.mode);
  const runId = randomUUID().slice(0, 8);

  if (opts.dryRun) {
    const drySummary = runDryValidation(repoRoot, opts, caseDef, workflowYamlPath, runId);
    console.log(JSON.stringify(drySummary, null, 2));
    return;
  }

  if (opts.scoreWorktree) {
    const { report, reportDir } = runExistingWorktreeScore(repoRoot, opts, caseDef, runId);
    printOutcome(report, reportDir, opts.json);
    return;
  }

  const provisioned = provisionEvalWorktree({
    repoRoot,
    caseDef,
    mode: opts.mode,
    baseSha: opts.baseSha ?? caseDef.defaultBaseSha ?? "HEAD",
    overlayHarness: opts.overlayHarness,
    runId,
    installDeps: true,
  });

  try {
    const execStats = executeSpecifyWorkflow({
      worktreePath: provisioned.worktreePath,
      workflowYamlPath,
      prompt: caseDef.prompts[opts.mode],
      integration: opts.integration,
    });
    const { report, reportDir } = evaluateAndWriteReport({
      repoRoot,
      opts,
      caseDef,
      provisioned,
      execStats,
      runId,
    });
    printOutcome(report, reportDir, opts.json);
  } finally {
    if (!opts.keepWorktree) {
      cleanupEvalWorktree({
        repoRoot,
        worktreePath: provisioned.worktreePath,
        branchName: provisioned.branchName,
      });
    }
  }
}

function printOutcome(report, reportDir, asJson) {
  if (asJson) {
    console.log(JSON.stringify({ reportDir, ...report }, null, 2));
    return;
  }
  console.log(
    `\n✓ Workflow Efficiency Eval completed: ${report.meta.caseId} (${report.meta.mode} / ${report.meta.integration})`,
  );
  console.log(
    `  Overall Score : ${report.scores.overallScore} / 100 (Holdouts: ${report.scores.holdoutScore}, Governance: ${report.scores.governanceScore}, GCP/IaC: ${report.scores.iacAndGcpSkillScore})`,
  );
  console.log(
    `  Wall-Clock    : ${(report.timing.wallClockMs / 1000).toFixed(1)}s | Tokens: ${report.tokenUsage.totalTokens.toLocaleString("en-US")}`,
  );
  console.log(`  Report Bundle : ${reportDir}/SCORECARD.md`);
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(new URL(import.meta.url))) {
  try {
    main();
  } catch (error) {
    console.error(
      `eval-workflow-efficiency: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}
