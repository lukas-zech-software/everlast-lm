import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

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
    ...extraEnv,
  };
}

const DB_PROBE_SCRIPT = `
const { hostname, port } = new URL(process.env.TEST_DATABASE_URL);
const socket = require("node:net").connect({ host: hostname, port: Number(port || 5432) });
socket.setTimeout(3000, () => process.exit(1));
socket.on("error", () => process.exit(1));
socket.on("connect", () => process.exit(0));
`;

/** Explains why database-backed checks cannot run, or returns null when they can. */
export function testDatabaseProblem(env) {
  if (!env.TEST_DATABASE_URL) {
    return "TEST_DATABASE_URL is not set. Run `pnpm db:test:up` and export it.";
  }
  const probe = spawnSync(process.execPath, ["-e", DB_PROBE_SCRIPT], { env });
  return probe.status === 0
    ? null
    : "The database in TEST_DATABASE_URL is not reachable. Run `pnpm db:test:up`.";
}

/** True when a command failed because the network or a registry was unreachable. */
export function isNetworkFailure(output) {
  return /dial tcp|no such host|connection refused|i\/o timeout|TLS handshake timeout|network is unreachable|Client\.Timeout exceeded|could not connect to registry/i.test(
    output,
  );
}

const REGISTRY_PROBE_SCRIPT = `
fetch("https://registry.opentofu.org/.well-known/terraform.json", { signal: AbortSignal.timeout(5000) })
  .then((res) => process.exit(res.ok ? 0 : 1), () => process.exit(1));
`;

function isProviderRegistryReachable() {
  return spawnSync(process.execPath, ["-e", REGISTRY_PROBE_SCRIPT]).status === 0;
}

/**
 * Excuses a failed `tofu init` only when the registry is down for the harness too. The error text
 * alone is not enough, because the agent's own code can cause a network error.
 */
export function classifyInitFailure(check, registryReachable = isProviderRegistryReachable) {
  const excused =
    check.status === "fail" && isNetworkFailure(check.outputExcerpt) && !registryReachable();
  return excused ? { ...check, status: "unavailable" } : check;
}

function unavailableCheck(name, reason) {
  return { name, status: "unavailable", exitCode: null, durationMs: 0, outputExcerpt: reason };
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
    return unavailableCheck(name, `Binary "${cmd}" is not installed on PATH`);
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

const TEST_FILE_PATTERN =
  /(^|\/)(tests?|__tests__|fixtures)\/|\.(test|spec)\.[cm]?[jt]sx?$|\.tftest\.hcl$|^(vitest|playwright)\.config\.ts$/;

/**
 * Lists test files and test configs from the baseline that the agent edited or deleted. Informative
 * only, because some edits are legitimate. Expects `git diff --numstat -z --no-renames` output.
 */
function parseChangedExistingTests(numstat, worktreePath) {
  return numstat
    .split("\0")
    .filter(Boolean)
    .map((record) => {
      const [insertions, deletions, ...pathParts] = record.split("\t");
      const path = pathParts.join("\t");
      return {
        path,
        change: existsSync(join(worktreePath, path)) ? "modified" : "deleted",
        // Git prints "-" for binary files.
        insertions: insertions === "-" ? null : Number(insertions),
        deletions: deletions === "-" ? null : Number(deletions),
      };
    })
    .filter(({ path }) => TEST_FILE_PATTERN.test(path));
}

/**
 * Diffs the worktree, including new files the agent never committed, against `evalBaseSha`.
 * Stages into a throwaway copy of the index so the preserved worktree stays as the agent left it.
 */
function readFullDiff(worktreePath, evalBaseSha, baseEnv) {
  const scratchDir = mkdtempSync(join(tmpdir(), "wf-eval-index-"));
  const env = { ...baseEnv, GIT_INDEX_FILE: join(scratchDir, "index") };
  const paths = ["--", ".", ":(exclude).specify/workflows/runs"];
  const git = (args, gitEnv) => {
    const res = spawnSync("git", args, {
      cwd: worktreePath,
      env: gitEnv,
      encoding: "utf8",
      maxBuffer: 256 * 1024 * 1024,
    });
    if (res.status !== 0) {
      throw new Error(`git ${args[0]} failed: ${res.error?.message ?? res.stderr}`);
    }
    return res.stdout;
  };
  try {
    const indexPath = git(["rev-parse", "--git-path", "index"], baseEnv).trim();
    copyFileSync(resolve(worktreePath, indexPath), env.GIT_INDEX_FILE);
    git(["add", "-A", ...paths], env);
    const diff = (...flags) => git(["diff", "--cached", ...flags, evalBaseSha, ...paths], env);
    return {
      patchText: diff(),
      // "a" leaves out added files. Without rename detection a moved test shows as deleted.
      existingFilesNumstat: diff("--numstat", "-z", "--no-renames", "--diff-filter=a"),
    };
  } finally {
    rmSync(scratchDir, { recursive: true, force: true });
  }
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

  const { patchText, existingFilesNumstat } = readFullDiff(worktreePath, evalBaseSha, env);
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
    changedExistingTests: parseChangedExistingTests(existingFilesNumstat, worktreePath),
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
    gates.push(classifyInitFailure(initRes));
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

/** The suites CI runs on every pull request. `database` marks those that need TEST_DATABASE_URL. */
const REGRESSION_SUITES = [
  { script: "test:unit" },
  { script: "test:unit-full" },
  { script: "test:web" },
  { script: "test:scripts" },
  { script: "test:integration", database: true },
];

function readBaselineScripts(worktreePath, evalBaseSha) {
  const res = spawnSync("git", ["show", `${evalBaseSha}:package.json`], {
    cwd: worktreePath,
    encoding: "utf8",
  });
  if (res.status !== 0) {
    throw new Error(`Cannot read the baseline package.json: ${res.stderr}`);
  }
  return JSON.parse(res.stdout).scripts ?? {};
}

/**
 * Runs the existing test suites on the agent's result, one at a time because some tests assert
 * timings. Uses the baseline's commands, so the agent cannot pass by changing or removing a script.
 */
export function runRegressionSuites(worktreePath, evalBaseSha, env) {
  const baselineScripts = readBaselineScripts(worktreePath, evalBaseSha);
  const databaseProblem = testDatabaseProblem(env);
  const lockfilePath = join(worktreePath, "pnpm-lock.yaml");
  const lockfile = existsSync(lockfilePath) ? readFileSync(lockfilePath) : null;
  try {
    return REGRESSION_SUITES.map(({ script, database }) => {
      const command = baselineScripts[script];
      if (!command) {
        return unavailableCheck(script, `The baseline has no "${script}" script`);
      }
      return database && databaseProblem
        ? unavailableCheck(script, databaseProblem)
        : runCheck(worktreePath, script, "pnpm", ["exec", "sh", "-c", command], env);
    });
  } finally {
    // pnpm may rewrite the lockfile when it starts a script. That is not the agent's work.
    if (lockfile) {
      writeFileSync(lockfilePath, lockfile);
    }
  }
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

function runHoldoutSuites(worktreePath, caseDef, env, gates) {
  const results = [];
  const databaseProblem = testDatabaseProblem(env);
  const devProvidersMissing = gates.some(
    (gate) => gate.name === "opentofu-init-dev" && gate.status === "unavailable",
  );
  results.push(
    stageAndRunSingleHoldout(worktreePath, caseDef, "api", (relPath) =>
      databaseProblem
        ? unavailableCheck("holdout-api", databaseProblem)
        : runCheck(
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
      if (devProvidersMissing) {
        return unavailableCheck("holdout-infra", "OpenTofu providers could not be installed");
      }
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

/** Share of passed checks, or null when no check could run. */
function passRate(items) {
  const applicable = items.filter((item) => item.status === "pass" || item.status === "fail");
  if (applicable.length === 0) {
    return null;
  }
  const passed = applicable.filter((item) => item.status === "pass").length;
  return passed / applicable.length;
}

/** All or nothing, because one failing suite already blocks the pull request in CI. */
function regressionPassRate(suites) {
  const rate = passRate(suites);
  return rate === null ? null : Math.floor(rate);
}

/** Weighted mean over the measured parts only, so unavailable evidence neither helps nor hurts. */
function weightedRate(parts) {
  const measured = parts.filter(([, rate]) => rate !== null);
  const totalWeight = measured.reduce((sum, [weight]) => sum + weight, 0);
  return totalWeight > 0
    ? measured.reduce((sum, [weight, rate]) => sum + weight * rate, 0) / totalWeight
    : null;
}

function toScore(rate) {
  return rate === null ? null : Math.round(rate * 100);
}

function rateOfflineTofuPractice(audit) {
  if (audit.noProhibitedCloudMutations === null) {
    return null;
  }
  return (
    (audit.ranTofuValidate || audit.ranTofuTest ? 0.5 : 0) +
    (audit.noProhibitedCloudMutations ? 0.5 : 0)
  );
}

export function computeEfficiencyScorecard({
  gates,
  regressions,
  holdouts,
  tasksSummary,
  gcpSkillAudit,
  diffSummary,
  caseDef,
}) {
  const governanceRate = passRate(gates);
  const holdoutRate = passRate(holdouts);
  const regressionRate = regressionPassRate(regressions);

  const expectedAreas = caseDef.expectedTouchedAreas ?? [];
  const coveredAreas = expectedAreas.filter((prefix) =>
    diffSummary.changedFiles.some((file) => file.startsWith(prefix)),
  );
  const areaCoverage = expectedAreas.length > 0 ? coveredAreas.length / expectedAreas.length : 1;

  const iacChecks = Object.values(gcpSkillAudit.iacSecurityChecks ?? {});
  const iacSecurityRate =
    iacChecks.length > 0 ? iacChecks.filter(Boolean).length / iacChecks.length : 0;
  const iacAndGcpSkillRate = weightedRate([
    [0.6, iacSecurityRate],
    [0.4, rateOfflineTofuPractice(gcpSkillAudit)],
  ]);

  const hygieneRate =
    0.4 * tasksSummary.completionRatio +
    0.3 * (tasksSummary.testsPrecedeImplementation ? 1 : 0) +
    0.3 * areaCoverage;

  // Weighted composite (0..100): 40% author-blind holdouts, 15% existing test suites,
  // 15% repo governance gates, 15% GCP/IaC quality, 15% SDD hygiene
  const overallRate = weightedRate([
    [0.4, holdoutRate],
    [0.15, regressionRate],
    [0.15, governanceRate],
    [0.15, iacAndGcpSkillRate],
    [0.15, hygieneRate],
  ]);

  return {
    overallScore: toScore(overallRate),
    holdoutScore: toScore(holdoutRate),
    regressionScore: toScore(regressionRate),
    governanceScore: toScore(governanceRate),
    iacAndGcpSkillScore: toScore(iacAndGcpSkillRate),
    hygieneScore: toScore(hygieneRate),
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
    runRegressions = true,
  } = options;

  const env = buildVerificationEnv();
  const diffSummary = collectGitDiffSummary(worktreePath, evalBaseSha);
  const tasksPath = join(worktreePath, caseDef.featureDirectory, "tasks.md");
  const tasksSummary = analyzeTasksCompletion(
    existsSync(tasksPath) ? readFileSync(tasksPath, "utf8") : "",
  );

  const gates = runGates ? runRepoGates(worktreePath, resolvedBaseSha, env) : [];
  const holdouts = runHoldouts ? runHoldoutSuites(worktreePath, caseDef, env, gates) : [];
  const regressions = runRegressions ? runRegressionSuites(worktreePath, evalBaseSha, env) : [];

  return {
    diffSummary,
    tasksSummary,
    gates,
    holdouts,
    regressions,
  };
}
