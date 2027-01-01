import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, "..");
const repoRoot = resolve(siteRoot, "..");
const contractPath = resolve(siteRoot, "spec/pitch_contract.yml");

function git(...args) {
  try {
    return execFileSync("git", args, {
      cwd: repoRoot,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
  } catch {
    return null;
  }
}

function lastLine(sha, repoPath) {
  const content = git("show", `${sha}:${repoPath}`);
  return content === null ? 0 : content.replace(/\n$/, "").split("\n").length;
}

/** Problem with a line range such as `L10-L20` in a file at the audited commit, or null. */
function lineRangeProblem(sha, repoPath, lineRange) {
  const match = /^L(\d+)(?:-L(\d+))?$/.exec(lineRange);
  if (!match) return `line_range must look like L10-L20: ${lineRange}`;
  const from = Number(match[1]);
  const to = Number(match[2] ?? match[1]);
  const lines = lastLine(sha, repoPath);
  if (from < 1 || from > to || to > lines) {
    return `line_range ${lineRange} is outside ${repoPath} (${lines} lines at ${sha.slice(0, 7)})`;
  }
  return null;
}

/** Problems of a link into the repository's files: it has to show this path and range at the audited commit. */
function pinnedLinkProblems(item, { repoUrl, sha }) {
  const [address, fragment = ""] = item.permalink.split("#");
  const [, ref, path] =
    /^\/(?:blob|tree)\/([^/]+)\/([^?]+)/.exec(address.slice(repoUrl.length)) ?? [];
  const problems = [];
  if (ref !== sha)
    problems.push(`link is not pinned to audit_metadata.commit_sha: ${item.permalink}`);
  if (path !== item.repo_path) {
    problems.push(`link does not match repo_path ${item.repo_path}: ${item.permalink}`);
  }
  if (fragment !== (item.line_range ?? "")) {
    problems.push(
      `link does not match line_range ${item.line_range ?? "(none)"}: ${item.permalink}`,
    );
  }
  return problems;
}

/** `mustBePinned` is false for steps, which may also link to a pull request or a release. */
function proofProblems(item, audit, mustBePinned) {
  if (typeof item.repo_path !== "string" || item.repo_path.trim().length === 0) {
    return ["missing repo_path"];
  }
  if (typeof item.permalink !== "string" || !item.permalink.startsWith(`${audit.repoUrl}/`)) {
    return [`link must start with ${audit.repoUrl}/: ${String(item.permalink)}`];
  }
  const problems = [];
  if (git("cat-file", "-e", `${audit.sha}:${item.repo_path}`) === null) {
    problems.push(`${item.repo_path} not found at ${audit.sha.slice(0, 7)}`);
  } else if (item.line_range) {
    const problem = lineRangeProblem(audit.sha, item.repo_path, item.line_range);
    if (problem) problems.push(problem);
  }
  if (!existsSync(resolve(repoRoot, item.repo_path))) {
    problems.push(`repo_path does not exist on disk: ${item.repo_path}`);
  }
  if (mustBePinned || /\/(?:blob|tree)\//.test(item.permalink)) {
    problems.push(...pinnedLinkProblems(item, audit));
  }
  return problems;
}

function stepProofs(story, steps = []) {
  return steps.flatMap((step, i) => {
    const label = `${story}.steps[${i}] (${step.id})`;
    const proof = { label, item: step, pinned: false };
    if (!step.second_proof) return [proof];
    return [proof, { label: `${label}.second_proof`, item: step.second_proof, pinned: true }];
  });
}

function sprintProofs(sprint) {
  const reports = ["initial_request", "executive_report"].map((name) => ({
    label: `commercial_sprint.${name}`,
    item: { repo_path: sprint[`${name}_path`], permalink: sprint[`${name}_permalink`] },
    pinned: true,
  }));
  return [...reports, ...stepProofs("commercial_sprint", sprint.steps)];
}

function claimProofs(claims) {
  return claims.flatMap((claim, i) =>
    (claim.evidence ?? []).map((item, j) => ({
      label: `claims[${i}] (${claim.id}).evidence[${j}]`,
      item,
      pinned: true,
    })),
  );
}

function contractWarnings(contract) {
  const warnings = [];
  const target = String(contract.positioning?.primary_cta?.target ?? "").trim();
  if (!target || (target.startsWith("[") && target.endsWith("]"))) {
    warnings.push(`positioning.primary_cta.target is still a placeholder: ${target || "(empty)"}`);
  }
  for (const claim of contract.claims ?? []) {
    if (claim.verification_status !== "VERIFIED") {
      warnings.push(
        `${claim.id}: verification_status is ${claim.verification_status} (expected VERIFIED)`,
      );
    }
  }
  return warnings;
}

const isKnownCommit = (sha) =>
  /^[0-9a-f]{40}$/.test(sha) && git("cat-file", "-e", `${sha}^{commit}`) !== null;

/** The guest story is newer than the audited commit, so its links are pinned to a merged commit of its own. */
function guestStoryErrors(story, repoUrl) {
  if (!story) return ["Missing top-level guest_story block"];
  const sha = String(story.commit_sha ?? "");
  if (!isKnownCommit(sha)) {
    return [`guest_story.commit_sha ${sha} is not in this clone. Fetch the full history first.`];
  }
  return stepProofs("guest_story", story.steps).flatMap(({ label, item, pinned }) =>
    proofProblems(item, { repoUrl, sha }, pinned).map((problem) => `${label}: ${problem}`),
  );
}

/** Checks that every link of the contract shows what it names at the audited commit. */
export function validateContract(contract) {
  const warnings = contractWarnings(contract);
  const sprint = contract.commercial_sprint;
  const audit = {
    repoUrl: String(contract.audit_metadata?.repo_url ?? "").replace(/\/+$/, ""),
    sha: String(contract.audit_metadata?.commit_sha ?? ""),
  };
  if (!audit.repoUrl.startsWith("https://github.com/")) {
    return { warnings, errors: [`repo_url must start with https://github.com/: ${audit.repoUrl}`] };
  }
  if (!isKnownCommit(audit.sha)) {
    return {
      warnings,
      errors: [`commit_sha ${audit.sha} is not in this clone. Fetch the full history first.`],
    };
  }
  if (!sprint) return { warnings, errors: ["Missing top-level commercial_sprint block"] };

  const errors = [];
  for (const name of ["release_url", "pr_url"]) {
    if (!String(sprint[name]).startsWith(`${audit.repoUrl}/`)) {
      errors.push(`commercial_sprint.${name} must start with ${audit.repoUrl}/: ${sprint[name]}`);
    }
  }
  for (const { label, item, pinned } of [
    ...sprintProofs(sprint),
    ...claimProofs(contract.claims ?? []),
  ]) {
    errors.push(...proofProblems(item, audit, pinned).map((problem) => `${label}: ${problem}`));
  }
  errors.push(...guestStoryErrors(contract.guest_story, audit.repoUrl));
  return { warnings, errors };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const contract = parse(readFileSync(contractPath, "utf8"));
  const { warnings, errors } = validateContract(contract);
  for (const warning of warnings) console.warn(`WARN: ${warning}`);
  for (const error of errors) console.error(`ERROR: ${error}`);
  if (errors.length > 0) process.exit(1);
  const evidenceCount = claimProofs(contract.claims).length;
  process.stdout.write(
    `OK: pitch_contract.yml validated (${contract.claims.length} claims, ${evidenceCount} evidence proofs, ${contract.commercial_sprint.steps.length} sprint steps, ${contract.guest_story.steps.length} guest story steps, ${warnings.length} warnings).\n`,
  );
}
