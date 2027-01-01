import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { injectSrsBullet } from "./cases.mjs";

const SRS_REL_PATH = "spec/System_Requirements_Specification_Gemeni_Notebook.md";

/**
 * Portable agent-guidance and workflow paths overlaid from the current checkout onto a pinned
 * `baseSha` before the benchmark timer starts (`eval-base`). Codebase-coupled linters stay matched
 * to `baseSha` so legacy baseline commits never fail on newer static rules before the agent starts.
 */
export const AGENT_GUIDANCE_OVERLAY_PATHS = [
  "AGENTS.md",
  ".agents/skills",
  ".specify/templates/overrides",
  ".specify/workflows/pipeline",
  ".specify/workflows/overlays",
  ".specify/workflows/workflow-registry.json",
];

function runGit(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

export function resolveCommitSha(repoRoot, ref) {
  return runGit(repoRoot, ["rev-parse", "--verify", `${ref}^{commit}`]);
}

function applyGuidanceOverlay(sourceRoot, worktreePath) {
  const overlaid = [];
  for (const relPath of AGENT_GUIDANCE_OVERLAY_PATHS) {
    const src = join(sourceRoot, relPath);
    if (existsSync(src)) {
      const dest = join(worktreePath, relPath);
      mkdirSync(dirname(dest), { recursive: true });
      cpSync(src, dest, { recursive: true, force: true });
      overlaid.push(relPath);
    }
  }
  return overlaid;
}

function materializeCaseFixtures(worktreePath, caseDef, mode) {
  const frTemplatePath = join(caseDef.caseDir, "fr-card.md.tpl");
  const frTargetPath = join(worktreePath, caseDef.frCardTarget);
  mkdirSync(dirname(frTargetPath), { recursive: true });
  writeFileSync(frTargetPath, readFileSync(frTemplatePath, "utf8"), "utf8");

  const srsPath = join(worktreePath, SRS_REL_PATH);
  if (existsSync(srsPath) && caseDef.srsBulletLine) {
    const updatedSrs = injectSrsBullet(
      readFileSync(srsPath, "utf8"),
      caseDef.srsAnchorAfterId,
      caseDef.srsBulletLine,
    );
    writeFileSync(srsPath, updatedSrs, "utf8");
  }

  const seededFiles = [caseDef.frCardTarget, SRS_REL_PATH];
  if (mode === "frozen") {
    const featureDir = join(worktreePath, caseDef.featureDirectory);
    mkdirSync(featureDir, { recursive: true });
    for (const artifact of ["spec", "plan"]) {
      const tpl = join(caseDef.caseDir, `${artifact}.md.tpl`);
      const targetRel = `${caseDef.featureDirectory}/${artifact}.md`;
      writeFileSync(join(worktreePath, targetRel), readFileSync(tpl, "utf8"), "utf8");
      seededFiles.push(targetRel);
    }
  }
  return seededFiles;
}

const SEED_AUTHOR_EMAIL = "eval-harness@everlast.local";

function seedSubjectPrefix(caseId) {
  return `chore(eval): seed ${caseId} (`;
}

/** Finds the harness seed commit in a preserved worktree, and the codebase commit it was put on. */
export function findEvalBaseline(worktreePath, caseId) {
  const seeds = runGit(worktreePath, [
    "log",
    "--format=%H",
    "--fixed-strings",
    `--author=${SEED_AUTHOR_EMAIL}`,
    `--grep=${seedSubjectPrefix(caseId)}`,
  ])
    .split("\n")
    .filter(Boolean);
  if (seeds.length > 1) {
    throw new Error(`Found ${seeds.length} eval seed commits in ${worktreePath}, expected one`);
  }
  const [evalBaseSha] = seeds;
  if (!evalBaseSha) {
    throw new Error(
      `No eval seed commit for case "${caseId}" in ${worktreePath}. Is it a preserved eval worktree?`,
    );
  }
  return { evalBaseSha, resolvedBaseSha: resolveCommitSha(worktreePath, `${evalBaseSha}^`) };
}

export function commitBaselineSetup(worktreePath, caseId, mode) {
  runGit(worktreePath, ["add", "-A"]);
  const status = runGit(worktreePath, ["status", "--porcelain"]);
  if (!status) {
    return runGit(worktreePath, ["rev-parse", "HEAD"]);
  }
  runGit(worktreePath, [
    "-c",
    "user.name=Everlast Eval Harness",
    "-c",
    `user.email=${SEED_AUTHOR_EMAIL}`,
    "commit",
    "--no-verify",
    "-m",
    `${seedSubjectPrefix(caseId)}${mode}) baseline`,
  ]);
  return runGit(worktreePath, ["rev-parse", "HEAD"]);
}

export function pinSpecifyFeature(worktreePath, featureDirectory) {
  const specifyDir = join(worktreePath, ".specify");
  mkdirSync(specifyDir, { recursive: true });
  writeFileSync(
    join(specifyDir, "feature.json"),
    `${JSON.stringify({ feature_directory: featureDirectory }, null, 2)}\n`,
    "utf8",
  );
}

export function provisionEvalWorktree(options) {
  const {
    repoRoot,
    caseDef,
    baseSha = caseDef.defaultBaseSha ?? "HEAD",
    overlayHarness = true,
    runId,
    worktreeBaseDir = tmpdir(),
    installDeps = true,
  } = options;

  const resolvedBaseSha = resolveCommitSha(repoRoot, baseSha);
  const rawWorktreePath = join(worktreeBaseDir, `everlast-wf-eval-${runId}`);
  const branchName = `eval/${caseDef.id}/${runId}`;

  mkdirSync(worktreeBaseDir, { recursive: true });
  runGit(repoRoot, ["worktree", "add", "-b", branchName, rawWorktreePath, resolvedBaseSha]);
  try {
    return prepareWorktree({ ...options, overlayHarness, installDeps }, rawWorktreePath, {
      branchName,
      resolvedBaseSha,
    });
  } catch (error) {
    // No agent work exists yet, so a half-provisioned worktree has nothing worth keeping.
    cleanupEvalWorktree({ repoRoot, worktreePath: rawWorktreePath, branchName });
    throw error;
  }
}

function prepareWorktree(options, rawWorktreePath, { branchName, resolvedBaseSha }) {
  const { repoRoot, caseDef, mode, overlayHarness, installDeps } = options;
  const worktreePath = realpathSync(rawWorktreePath);

  // Remove any historical `.specify/workflows/runs` inherited from `baseSha` so run discovery is unambiguous.
  rmSync(join(worktreePath, ".specify", "workflows", "runs"), { recursive: true, force: true });

  const overlaidPaths = overlayHarness ? applyGuidanceOverlay(repoRoot, worktreePath) : [];
  const seededFiles = materializeCaseFixtures(worktreePath, caseDef, mode);
  if (installDeps) {
    execFileSync("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], {
      cwd: worktreePath,
      stdio: "inherit",
    });
  }

  // Seeded after the install because pnpm may rewrite the lockfile, which is not the agent's work.
  const evalBaseSha = commitBaselineSetup(worktreePath, caseDef.id, mode);

  pinSpecifyFeature(worktreePath, caseDef.featureDirectory);

  return {
    worktreePath,
    branchName,
    resolvedBaseSha,
    evalBaseSha,
    overlaidPaths,
    seededFiles,
  };
}

export function cleanupEvalWorktree({ repoRoot, worktreePath, branchName }) {
  if (worktreePath && existsSync(worktreePath)) {
    try {
      runGit(repoRoot, ["worktree", "remove", "--force", worktreePath]);
    } catch {
      rmSync(worktreePath, { recursive: true, force: true });
      runGit(repoRoot, ["worktree", "prune"]);
    }
  }
  if (branchName) {
    try {
      runGit(repoRoot, ["branch", "-D", branchName]);
    } catch {
      // Branch may already be absent if worktree creation failed partway.
    }
  }
}
