import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";

const here = dirname(fileURLToPath(import.meta.url));
const siteRoot = resolve(here, "..");
const repoRoot = resolve(siteRoot, "..");
const contractPath = resolve(siteRoot, "spec/pitch_contract.yml");

const errors = [];
const warnings = [];

function checkPath(repoPath, label) {
  if (typeof repoPath !== "string" || repoPath.trim().length === 0) {
    errors.push(`${label}: missing repo_path`);
    return;
  }
  if (!existsSync(resolve(repoRoot, repoPath))) {
    errors.push(`${label}: repo_path does not exist on disk: ${repoPath}`);
  }
}

function checkGitHubUrl(url, repoUrl, label) {
  if (typeof url !== "string" || !url.startsWith("https://github.com/")) {
    errors.push(`${label}: URL must start with https://github.com/: ${String(url)}`);
    return;
  }
  if (!url.startsWith(repoUrl)) {
    errors.push(`${label}: URL does not match audit_metadata.repo_url (${repoUrl}): ${url}`);
  }
}

const contract = parse(readFileSync(contractPath, "utf8"));
const repoUrl = String(contract?.audit_metadata?.repo_url ?? "").replace(/\/+$/, "");

if (!repoUrl.startsWith("https://github.com/")) {
  errors.push(`audit_metadata.repo_url must start with https://github.com/: ${repoUrl}`);
}

const ctaTarget = String(contract?.positioning?.primary_cta?.target ?? "").trim();
if (!ctaTarget || (ctaTarget.startsWith("[") && ctaTarget.endsWith("]"))) {
  warnings.push(`positioning.primary_cta.target is still a placeholder: ${ctaTarget || "(empty)"}`);
}

const sprint = contract?.commercial_sprint;
if (sprint) {
  checkGitHubUrl(sprint.release_url, repoUrl, "commercial_sprint.release_url");
  checkGitHubUrl(sprint.pr_url, repoUrl, "commercial_sprint.pr_url");
  checkGitHubUrl(
    sprint.initial_request_permalink,
    repoUrl,
    "commercial_sprint.initial_request_permalink",
  );
  checkPath(sprint.initial_request_path, "commercial_sprint.initial_request_path");
  checkGitHubUrl(
    sprint.executive_report_permalink,
    repoUrl,
    "commercial_sprint.executive_report_permalink",
  );
  checkPath(sprint.executive_report_path, "commercial_sprint.executive_report_path");

  for (const [idx, step] of (sprint.steps ?? []).entries()) {
    const label = `commercial_sprint.steps[${idx}] (${step.id})`;
    checkPath(step.repo_path, label);
    checkGitHubUrl(step.permalink, repoUrl, `${label}.permalink`);
  }
} else {
  errors.push("Missing top-level commercial_sprint block");
}

let evidenceCount = 0;
for (const [idx, claim] of (contract?.claims ?? []).entries()) {
  const label = `claims[${idx}] (${claim.id})`;
  if (claim.verification_status !== "VERIFIED") {
    warnings.push(
      `${label}: verification_status is ${claim.verification_status} (expected VERIFIED)`,
    );
  }
  for (const [evIdx, ev] of (claim.evidence ?? []).entries()) {
    evidenceCount += 1;
    const evLabel = `${label}.evidence[${evIdx}]`;
    checkPath(ev.repo_path, evLabel);
    checkGitHubUrl(ev.permalink, repoUrl, `${evLabel}.permalink`);
  }
}

for (const warning of warnings) {
  console.warn(`WARN: ${warning}`);
}

if (errors.length > 0) {
  for (const error of errors) {
    console.error(`ERROR: ${error}`);
  }
  process.exit(1);
}

process.stdout.write(
  `OK: pitch_contract.yml validated (${contract.claims.length} claims, ${evidenceCount} evidence proofs, ${sprint.steps.length} sprint steps, ${warnings.length} warnings).\n`,
);
