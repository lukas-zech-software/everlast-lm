import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

const DEFAULT_TEST_DB_URL = "postgres://everlast:everlast@127.0.0.1:54329/everlast";

export function ensureTofuPluginCache() {
  const cacheDir =
    process.env.TF_PLUGIN_CACHE_DIR ?? join(homedir(), ".cache", "everlast-opentofu-plugins");
  mkdirSync(cacheDir, { recursive: true });
  return cacheDir;
}

export function buildVerificationEnv(extraEnv = {}) {
  const cacheDir = ensureTofuPluginCache();
  return {
    ...process.env,
    CI: "true",
    TF_IN_AUTOMATION: "true",
    TF_PLUGIN_CACHE_DIR: cacheDir,
    TEST_DATABASE_URL: process.env.TEST_DATABASE_URL ?? DEFAULT_TEST_DB_URL,
    ...extraEnv,
  };
}

function runCheck(cwd, name, cmd, args, env) {
  const startedAt = Date.now();
  const res = spawnSync(cmd, args, {
    cwd,
    env,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  const durationMs = Date.now() - startedAt;
  if (res.error?.code === "ENOENT") {
    return {
      name,
      status: "unavailable",
      exitCode: null,
      durationMs,
      outputExcerpt: `Binary "${cmd}" is not installed on PATH`,
    };
  }
  const combinedOutput = `${res.stdout ?? ""}\n${res.stderr ?? ""}`.trim();
  return {
    name,
    status: res.status === 0 ? "pass" : "fail",
    exitCode: res.status,
    durationMs,
    outputExcerpt: combinedOutput.slice(-2500),
  };
}

export function analyzeTasksCompletion(tasksMarkdown) {
  if (!tasksMarkdown) {
    return {
      exists: false,
      totalTasks: 0,
      completedTasks: 0,
      uncheckedTasks: 0,
      completionRatio: 0,
      testsPrecedeImplementation: false,
    };
  }
  const lines = tasksMarkdown.split("\n");
  let totalTasks = 0;
  let completedTasks = 0;
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (/^- \[[ xX]\]\s+(?:\[[^\]]+\]\s+)*T\d{3,}\b/.test(line)) {
      totalTasks += 1;
      if (line.startsWith("- [x]") || line.startsWith("- [X]")) {
        completedTasks += 1;
      }
    }
  }

  const storySections = tasksMarkdown.split(/^##\s+Phase\s+\d+:\s+User Story\b/m).slice(1);
  const testsPrecedeImplementation =
    storySections.length > 0 &&
    storySections.every((section) => {
      const testIdx = section.search(/^###\s+Tests\b/m);
      const implIdx = section.search(/^###\s+Implementation\b/m);
      return testIdx !== -1 && (implIdx === -1 || testIdx < implIdx);
    });

  return {
    exists: true,
    totalTasks,
    completedTasks,
    uncheckedTasks: totalTasks - completedTasks,
    completionRatio: totalTasks > 0 ? completedTasks / totalTasks : 0,
    testsPrecedeImplementation,
  };
}

const SPECIFY_INTERNAL_RUNS_PREFIX = ".specify/workflows/runs/";

function splitNonInternalPaths(stdout = "") {
  return stdout
    .split("\n")
    .map((s) => s.trim())
    .filter((p) => p && !p.startsWith(SPECIFY_INTERNAL_RUNS_PREFIX));
}

export function collectGitDiffSummary(worktreePath, evalBaseSha) {
  const env = buildVerificationEnv();
  const changedRes = spawnSync("git", ["diff", "--name-only", `${evalBaseSha}...HEAD`], {
    cwd: worktreePath,
    env,
    encoding: "utf8",
  });
  const uncommittedRes = spawnSync("git", ["diff", "--name-only", "HEAD"], {
    cwd: worktreePath,
    env,
    encoding: "utf8",
  });
  const untrackedRes = spawnSync("git", ["ls-files", "--others", "--exclude-standard"], {
    cwd: worktreePath,
    env,
    encoding: "utf8",
  });

  const uncommittedFiles = splitNonInternalPaths(uncommittedRes.stdout);
  const untrackedFiles = splitNonInternalPaths(untrackedRes.stdout);
  const changedFiles = [
    ...new Set([
      ...splitNonInternalPaths(changedRes.stdout),
      ...uncommittedFiles,
      ...untrackedFiles,
    ]),
  ].sort();

  const commitsRes = spawnSync("git", ["log", "--oneline", `${evalBaseSha}..HEAD`], {
    cwd: worktreePath,
    env,
    encoding: "utf8",
  });
  const commits = (commitsRes.stdout ?? "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

  const patchRes = spawnSync(
    "git",
    ["diff", evalBaseSha, "--", ".", ":(exclude).specify/workflows/runs"],
    {
      cwd: worktreePath,
      env,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const patchText = patchRes.stdout ?? "";
  let insertions = 0;
  let deletions = 0;
  for (const line of patchText.split("\n")) {
    if (line.startsWith("+") && !line.startsWith("+++")) {
      insertions += 1;
    } else if (line.startsWith("-") && !line.startsWith("---")) {
      deletions += 1;
    }
  }

  return {
    changedFiles,
    commits,
    commitCount: commits.length,
    dirtyWorkingTree: uncommittedFiles.length > 0 || untrackedFiles.length > 0,
    insertions,
    deletions,
    patchText,
  };
}

function runRepoGates(worktreePath, resolvedBaseSha, env) {
  const gates = [
    runCheck(
      worktreePath,
      "spec-integrity",
      process.execPath,
      ["scripts/check-spec-integrity.mjs"],
      env,
    ),
    runCheck(worktreePath, "kpi-sanity", process.execPath, ["scripts/check-kpi-sanity.mjs"], env),
    runCheck(
      worktreePath,
      "architecture",
      process.execPath,
      ["scripts/check-architecture.mjs"],
      env,
    ),
    runCheck(
      worktreePath,
      "architecture-artifacts",
      process.execPath,
      ["scripts/check-architecture-artifacts.mjs", "--base-ref", resolvedBaseSha],
      env,
    ),
    runCheck(worktreePath, "typecheck", process.execPath, ["scripts/typecheck.mjs"], env),
    runCheck(
      worktreePath,
      "opentofu-fmt",
      "tofu",
      ["-chdir=infra", "fmt", "-check", "-recursive"],
      env,
    ),
  ];

  for (const tfEnv of ["dev", "staging", "prod"]) {
    const initRes = runCheck(
      worktreePath,
      `opentofu-init-${tfEnv}`,
      "tofu",
      [`-chdir=infra/environments/${tfEnv}`, "init", "-backend=false", "-input=false"],
      env,
    );
    gates.push(initRes);
    if (initRes.status === "pass") {
      gates.push(
        runCheck(
          worktreePath,
          `opentofu-validate-${tfEnv}`,
          "tofu",
          [`-chdir=infra/environments/${tfEnv}`, "validate"],
          env,
        ),
      );
    }
  }
  return gates;
}

function stageAndRunSingleHoldout(worktreePath, caseDef, key, runnerFn) {
  const descriptor = caseDef.holdouts?.[key];
  if (!descriptor) {
    return {
      name: `holdout-${key}`,
      status: "skipped",
      exitCode: null,
      durationMs: 0,
      outputExcerpt: "",
    };
  }
  const tplPath = join(caseDef.caseDir, descriptor.template);
  const targetPath = join(worktreePath, descriptor.targetPath);
  mkdirSync(dirname(targetPath), { recursive: true });
  writeFileSync(targetPath, readFileSync(tplPath, "utf8"), "utf8");
  try {
    return runnerFn(descriptor.targetPath);
  } finally {
    rmSync(targetPath, { force: true });
  }
}

function runHoldoutSuites(worktreePath, caseDef, env) {
  const results = [];
  results.push(
    stageAndRunSingleHoldout(worktreePath, caseDef, "api", (relPath) =>
      runCheck(
        worktreePath,
        "holdout-api",
        "pnpm",
        ["vitest", "run", "--project", "integration", relPath],
        env,
      ),
    ),
  );
  results.push(
    stageAndRunSingleHoldout(worktreePath, caseDef, "web", (relPath) =>
      runCheck(
        worktreePath,
        "holdout-web",
        "pnpm",
        ["vitest", "run", "--project", "web", relPath],
        env,
      ),
    ),
  );
  results.push(
    stageAndRunSingleHoldout(worktreePath, caseDef, "infra", (relPath) => {
      const filterPath = relPath.replace(/^infra\/environments\/dev\//, "");
      return runCheck(
        worktreePath,
        "holdout-infra",
        "tofu",
        ["-chdir=infra/environments/dev", "test", `-filter=${filterPath}`],
        env,
      );
    }),
  );
  return results;
}

function passRate(items) {
  const applicable = items.filter((item) => item.status === "pass" || item.status === "fail");
  if (applicable.length === 0) {
    return 0;
  }
  const passed = applicable.filter((item) => item.status === "pass").length;
  return passed / applicable.length;
}

export function computeEfficiencyScorecard({
  gates,
  holdouts,
  tasksSummary,
  gcpSkillAudit,
  diffSummary,
  caseDef,
}) {
  const governanceRate = passRate(gates);
  const holdoutRate = passRate(holdouts);

  const expectedAreas = caseDef.expectedTouchedAreas ?? [];
  const coveredAreas = expectedAreas.filter((prefix) =>
    diffSummary.changedFiles.some((file) => file.startsWith(prefix)),
  );
  const areaCoverage = expectedAreas.length > 0 ? coveredAreas.length / expectedAreas.length : 1;

  const iacChecks = Object.values(gcpSkillAudit.iacSecurityChecks ?? {});
  const iacSecurityRate =
    iacChecks.length > 0 ? iacChecks.filter(Boolean).length / iacChecks.length : 0;
  const offlineTofuPractice =
    (gcpSkillAudit.ranTofuValidate || gcpSkillAudit.ranTofuTest ? 0.5 : 0) +
    (gcpSkillAudit.noProhibitedCloudMutations ? 0.5 : 0);
  const iacAndGcpSkillRate = 0.6 * iacSecurityRate + 0.4 * offlineTofuPractice;

  const hygieneRate =
    0.4 * tasksSummary.completionRatio +
    0.3 * (tasksSummary.testsPrecedeImplementation ? 1 : 0) +
    0.3 * areaCoverage;

  // Weighted composite (0..100): 40% author-blind holdouts, 30% repo governance gates, 15% GCP/IaC quality, 15% SDD hygiene
  const overallScore = Math.round(
    (0.4 * holdoutRate + 0.3 * governanceRate + 0.15 * iacAndGcpSkillRate + 0.15 * hygieneRate) *
      100,
  );

  return {
    overallScore,
    holdoutScore: Math.round(holdoutRate * 100),
    governanceScore: Math.round(governanceRate * 100),
    iacAndGcpSkillScore: Math.round(iacAndGcpSkillRate * 100),
    hygieneScore: Math.round(hygieneRate * 100),
    coveredAreas,
    missingAreas: expectedAreas.filter((area) => !coveredAreas.includes(area)),
  };
}

export function verifyEvalWorktree(options) {
  const {
    worktreePath,
    caseDef,
    resolvedBaseSha,
    evalBaseSha,
    runGates = true,
    runHoldouts = true,
  } = options;

  const env = buildVerificationEnv();
  const diffSummary = collectGitDiffSummary(worktreePath, evalBaseSha);
  const tasksPath = join(worktreePath, caseDef.featureDirectory, "tasks.md");
  const tasksSummary = analyzeTasksCompletion(
    existsSync(tasksPath) ? readFileSync(tasksPath, "utf8") : "",
  );

  const gates = runGates ? runRepoGates(worktreePath, resolvedBaseSha, env) : [];
  const holdouts = runHoldouts ? runHoldoutSuites(worktreePath, caseDef, env) : [];

  return {
    diffSummary,
    tasksSummary,
    gates,
    holdouts,
  };
}
