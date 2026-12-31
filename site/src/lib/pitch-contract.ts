import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { renderReportMarkdown } from "./markdown";

export interface AuditMetadata {
  commit_sha: string;
  repo_url: string;
  audited_at: string;
}

export interface Positioning {
  angle: string;
  availability_status: string;
  eyebrow: string;
  target_roles: string[];
  target_market: string;
  hero_headline: string;
  hero_subline: string;
  testbed_context: string;
  origin_story: string;
  closing_hook: string;
  primary_cta: {
    label: string;
    nav_label: string;
    closing_note: string;
    target: string;
    email: string;
    linkedin?: string;
    calendar_url?: string;
    /** File in `site/public/`. */
    cv_file?: string;
  };
}

export interface VerdictKpi {
  value: string;
  label: string;
}

export interface ExecutiveVerdict {
  badge: string;
  footnote: string;
  kpis: VerdictKpi[];
}

export interface StepProof {
  label: string;
  permalink: string;
}

export interface SprintStep {
  id: string;
  label: string;
  headline: string;
  summary: string;
  proof_label: string;
  repo_path: string;
  line_range: string | null;
  permalink: string;
  second_proof?: StepProof;
}

export interface CommercialSprint {
  title: string;
  release_tag: string;
  release_url: string;
  pr_url: string;
  honesty_note: string;
  initial_request_path: string;
  initial_request_permalink: string;
  executive_report_path: string;
  executive_report_permalink: string;
  executive_verdict: ExecutiveVerdict;
  steps: SprintStep[];
}

/** The second story. Its links are pinned to a commit of its own, `guest_story.commit_sha`. */
export interface GuestStory {
  title: string;
  intro: string;
  honesty_note: string;
  steps: SprintStep[];
  result: ExecutiveVerdict;
}

export interface EvidenceItem {
  summary: string;
  artifact_type: string;
  repo_path: string;
  line_range: string | null;
  permalink: string;
  why_it_proves_claim: string;
}

export interface Claim {
  id: string;
  audience: string;
  employer_pain: string;
  headline: string;
  narrative: string;
  required_proof: string;
  verification_status: string;
  evidence: EvidenceItem[];
}

export interface PitchContract {
  audit_metadata: AuditMetadata;
  positioning: Positioning;
  commercial_sprint: CommercialSprint;
  guest_story: GuestStory;
  claims: Claim[];
}

const here = dirname(fileURLToPath(import.meta.url));
function resolveSiteRoot(): string {
  const candidates = [
    process.cwd(),
    resolve(process.cwd(), "site"),
    resolve(here, "../.."),
    resolve(here, "../../.."),
  ];
  for (const candidate of candidates) {
    if (existsSync(resolve(candidate, "spec/pitch_contract.yml"))) {
      return candidate;
    }
  }
  return process.cwd();
}
const siteRoot = resolveSiteRoot();
const contractPath = resolve(siteRoot, "spec/pitch_contract.yml");
const repoRoot = resolve(siteRoot, "..");

function assertObject(value: unknown, label: string): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`pitch_contract.yml: expected object for ${label}`);
  }
  return value as Record<string, unknown>;
}

function assertString(value: unknown, label: string): string {
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`pitch_contract.yml: expected non-empty string for ${label}`);
  }
  return value;
}

function assertNullableString(value: unknown, label: string): string | null {
  if (value === null || value === undefined) return null;
  return assertString(value, label);
}

function assertArray(value: unknown, label: string): unknown[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`pitch_contract.yml: expected non-empty array for ${label}`);
  }
  return value;
}

function assertGitHubUrl(url: string, repoUrl: string, label: string): string {
  if (!url.startsWith("https://github.com/") || !url.startsWith(repoUrl)) {
    throw new Error(`pitch_contract.yml: ${label} must start with ${repoUrl}: ${url}`);
  }
  return url;
}

function optionalHttpsUrl(value: unknown, label: string): string | undefined {
  if (value === null || value === undefined) return undefined;
  const url = assertString(value, label).trim();
  if (!url.startsWith("https://")) {
    throw new Error(`pitch_contract.yml: ${label} must start with https://: ${url}`);
  }
  return url;
}

function optionalPublicFile(value: unknown, label: string): string | undefined {
  if (value === null || value === undefined) return undefined;
  const file = assertString(value, label).trim();
  if (!existsSync(resolve(siteRoot, "public", file))) {
    throw new Error(`pitch_contract.yml: ${label} is not in site/public: ${file}`);
  }
  return file;
}

function parseSecondProof(value: unknown, repoUrl: string, label: string): StepProof | undefined {
  if (value === null || value === undefined) return undefined;
  const obj = assertObject(value, label);
  return {
    label: assertString(obj.label, `${label}.label`),
    permalink: assertGitHubUrl(
      assertString(obj.permalink, `${label}.permalink`),
      repoUrl,
      `${label}.permalink`,
    ),
  };
}

function hasRepoContext(): boolean {
  return existsSync(resolve(repoRoot, ".git")) || existsSync(resolve(repoRoot, "package.json"));
}

function isPlaceholderTarget(target: string): boolean {
  const trimmed = target.trim();
  return trimmed.length === 0 || (trimmed.startsWith("[") && trimmed.endsWith("]"));
}

function parseSteps(value: unknown, label: string, repoUrl: string): SprintStep[] {
  const checkDisk = hasRepoContext();
  return assertArray(value, label).map((item, i) => {
    const obj = assertObject(item, `${label}[${i}]`);
    const repo_path = assertString(obj.repo_path, `${label}[${i}].repo_path`);
    if (checkDisk && !existsSync(resolve(repoRoot, repo_path))) {
      throw new Error(`pitch_contract.yml: missing ${label}[${i}].repo_path on disk: ${repo_path}`);
    }
    const second_proof = parseSecondProof(obj.second_proof, repoUrl, `${label}[${i}].second_proof`);
    return {
      ...(second_proof ? { second_proof } : {}),
      id: assertString(obj.id, `${label}[${i}].id`),
      label: assertString(obj.label, `${label}[${i}].label`),
      headline: assertString(obj.headline, `${label}[${i}].headline`),
      summary: assertString(obj.summary, `${label}[${i}].summary`),
      proof_label: assertString(obj.proof_label, `${label}[${i}].proof_label`),
      repo_path,
      line_range: assertNullableString(obj.line_range, `${label}[${i}].line_range`),
      permalink: assertGitHubUrl(
        assertString(obj.permalink, `${label}[${i}].permalink`),
        repoUrl,
        `${label}[${i}].permalink`,
      ),
    };
  });
}

function parseKpis(value: unknown, label: string): VerdictKpi[] {
  return assertArray(value, label).map((kpi, i) => {
    const obj = assertObject(kpi, `${label}[${i}]`);
    return {
      value: assertString(obj.value, `${label}[${i}].value`),
      label: assertString(obj.label, `${label}[${i}].label`),
    };
  });
}

function parseGuestStory(value: unknown, repoUrl: string): GuestStory {
  const obj = assertObject(value, "guest_story");
  const result = assertObject(obj.result, "guest_story.result");
  return {
    title: assertString(obj.title, "guest_story.title"),
    intro: assertString(obj.intro, "guest_story.intro"),
    honesty_note: assertString(obj.honesty_note, "guest_story.honesty_note"),
    steps: parseSteps(obj.steps, "guest_story.steps", repoUrl),
    result: {
      badge: assertString(result.badge, "guest_story.result.badge"),
      footnote: assertString(result.footnote, "guest_story.result.footnote"),
      kpis: parseKpis(result.kpis, "guest_story.result.kpis"),
    },
  };
}

export function loadPitchContract(): PitchContract {
  const raw = readFileSync(contractPath, "utf8");
  const parsed = assertObject(parse(raw), "root");

  const metaObj = assertObject(parsed.audit_metadata, "audit_metadata");
  const repoUrl = assertString(metaObj.repo_url, "audit_metadata.repo_url").replace(/\/+$/, "");
  const audit_metadata: AuditMetadata = {
    commit_sha: assertString(metaObj.commit_sha, "audit_metadata.commit_sha"),
    repo_url: repoUrl,
    audited_at: assertString(metaObj.audited_at, "audit_metadata.audited_at"),
  };

  const posObj = assertObject(parsed.positioning, "positioning");
  const ctaObj = assertObject(posObj.primary_cta, "positioning.primary_cta");
  const ctaTarget = assertString(ctaObj.target, "positioning.primary_cta.target");
  if (isPlaceholderTarget(ctaTarget)) {
    console.warn(
      `[pitch-contract] WARNING: primary_cta.target is still a placeholder: ${ctaTarget}`,
    );
  }

  const linkedin = optionalHttpsUrl(ctaObj.linkedin, "positioning.primary_cta.linkedin");
  const calendarUrl = optionalHttpsUrl(ctaObj.calendar_url, "positioning.primary_cta.calendar_url");
  const cvFile = optionalPublicFile(ctaObj.cv_file, "positioning.primary_cta.cv_file");

  const positioning: Positioning = {
    angle: assertString(posObj.angle, "positioning.angle"),
    availability_status: assertString(
      posObj.availability_status,
      "positioning.availability_status",
    ),
    eyebrow: assertString(posObj.eyebrow, "positioning.eyebrow"),
    target_roles: assertArray(posObj.target_roles, "positioning.target_roles").map((role, i) =>
      assertString(role, `positioning.target_roles[${i}]`),
    ),
    target_market: assertString(posObj.target_market, "positioning.target_market"),
    hero_headline: assertString(posObj.hero_headline, "positioning.hero_headline"),
    hero_subline: assertString(posObj.hero_subline, "positioning.hero_subline"),
    testbed_context: assertString(posObj.testbed_context, "positioning.testbed_context"),
    origin_story: assertString(posObj.origin_story, "positioning.origin_story"),
    closing_hook: assertString(posObj.closing_hook, "positioning.closing_hook"),
    primary_cta: {
      label: assertString(ctaObj.label, "positioning.primary_cta.label"),
      nav_label: assertString(ctaObj.nav_label, "positioning.primary_cta.nav_label"),
      closing_note: assertString(ctaObj.closing_note, "positioning.primary_cta.closing_note"),
      target: ctaTarget,
      email: assertString(ctaObj.email, "positioning.primary_cta.email"),
      ...(linkedin ? { linkedin } : {}),
      ...(calendarUrl ? { calendar_url: calendarUrl } : {}),
      ...(cvFile ? { cv_file: cvFile } : {}),
    },
  };

  const checkDisk = hasRepoContext();

  const sprintObj = assertObject(parsed.commercial_sprint, "commercial_sprint");
  const initialRequestPath = assertString(
    sprintObj.initial_request_path,
    "commercial_sprint.initial_request_path",
  );
  if (checkDisk && !existsSync(resolve(repoRoot, initialRequestPath))) {
    throw new Error(
      `pitch_contract.yml: missing commercial_sprint.initial_request_path on disk: ${initialRequestPath}`,
    );
  }
  const executiveReportPath = assertString(
    sprintObj.executive_report_path,
    "commercial_sprint.executive_report_path",
  );
  if (checkDisk && !existsSync(resolve(repoRoot, executiveReportPath))) {
    throw new Error(
      `pitch_contract.yml: missing commercial_sprint.executive_report_path on disk: ${executiveReportPath}`,
    );
  }

  const steps = parseSteps(sprintObj.steps, "commercial_sprint.steps", repoUrl);

  const verdictObj = assertObject(
    sprintObj.executive_verdict,
    "commercial_sprint.executive_verdict",
  );
  const verdictKpis = parseKpis(verdictObj.kpis, "commercial_sprint.executive_verdict.kpis");

  const commercial_sprint: CommercialSprint = {
    title: assertString(sprintObj.title, "commercial_sprint.title"),
    release_tag: assertString(sprintObj.release_tag, "commercial_sprint.release_tag"),
    release_url: assertGitHubUrl(
      assertString(sprintObj.release_url, "commercial_sprint.release_url"),
      repoUrl,
      "commercial_sprint.release_url",
    ),
    pr_url: assertGitHubUrl(
      assertString(sprintObj.pr_url, "commercial_sprint.pr_url"),
      repoUrl,
      "commercial_sprint.pr_url",
    ),
    honesty_note: assertString(sprintObj.honesty_note, "commercial_sprint.honesty_note"),
    initial_request_path: initialRequestPath,
    initial_request_permalink: assertGitHubUrl(
      assertString(
        sprintObj.initial_request_permalink,
        "commercial_sprint.initial_request_permalink",
      ),
      repoUrl,
      "commercial_sprint.initial_request_permalink",
    ),
    executive_report_path: executiveReportPath,
    executive_report_permalink: assertGitHubUrl(
      assertString(
        sprintObj.executive_report_permalink,
        "commercial_sprint.executive_report_permalink",
      ),
      repoUrl,
      "commercial_sprint.executive_report_permalink",
    ),
    executive_verdict: {
      badge: assertString(verdictObj.badge, "commercial_sprint.executive_verdict.badge"),
      footnote: assertString(verdictObj.footnote, "commercial_sprint.executive_verdict.footnote"),
      kpis: verdictKpis,
    },
    steps,
  };

  const claims: Claim[] = assertArray(parsed.claims, "claims").map((item, i) => {
    const obj = assertObject(item, `claims[${i}]`);
    const id = assertString(obj.id, `claims[${i}].id`);
    const verification_status = assertString(
      obj.verification_status,
      `claims[${i}].verification_status`,
    );
    if (verification_status !== "VERIFIED") {
      console.warn(
        `[pitch-contract] WARNING: claim ${id} has status ${verification_status} (expected VERIFIED)`,
      );
    }

    const evidence: EvidenceItem[] = assertArray(obj.evidence, `claims[${i}].evidence`).map(
      (ev, j) => {
        const evObj = assertObject(ev, `claims[${i}].evidence[${j}]`);
        const repo_path = assertString(evObj.repo_path, `claims[${i}].evidence[${j}].repo_path`);
        if (checkDisk && !existsSync(resolve(repoRoot, repo_path))) {
          throw new Error(
            `pitch_contract.yml: missing claims[${i}].evidence[${j}].repo_path on disk: ${repo_path}`,
          );
        }
        return {
          summary: assertString(evObj.summary, `claims[${i}].evidence[${j}].summary`),
          artifact_type: assertString(
            evObj.artifact_type,
            `claims[${i}].evidence[${j}].artifact_type`,
          ),
          repo_path,
          line_range: assertNullableString(
            evObj.line_range,
            `claims[${i}].evidence[${j}].line_range`,
          ),
          permalink: assertGitHubUrl(
            assertString(evObj.permalink, `claims[${i}].evidence[${j}].permalink`),
            repoUrl,
            `claims[${i}].evidence[${j}].permalink`,
          ),
          why_it_proves_claim: assertString(
            evObj.why_it_proves_claim,
            `claims[${i}].evidence[${j}].why_it_proves_claim`,
          ),
        };
      },
    );

    return {
      id,
      audience: assertString(obj.audience, `claims[${i}].audience`),
      employer_pain: assertString(obj.employer_pain, `claims[${i}].employer_pain`),
      headline: assertString(obj.headline, `claims[${i}].headline`),
      narrative: assertString(obj.narrative, `claims[${i}].narrative`),
      required_proof: assertString(obj.required_proof, `claims[${i}].required_proof`),
      verification_status,
      evidence,
    };
  });

  const guest_story = parseGuestStory(parsed.guest_story, repoUrl);

  return { audit_metadata, positioning, commercial_sprint, guest_story, claims };
}

function loadStoryMarkdownHtml(contract: PitchContract, repoPath: string): string | null {
  const fileAbs = resolve(repoRoot, repoPath);
  if (!existsSync(fileAbs)) {
    return null;
  }
  const markdown = readFileSync(fileAbs, "utf8");
  const baseDir = dirname(repoPath).replaceAll("\\", "/");
  return renderReportMarkdown(markdown, {
    repoUrl: contract.audit_metadata.repo_url,
    commitSha: contract.audit_metadata.commit_sha,
    baseDir,
  });
}

export function loadInitialRequestHtml(contract: PitchContract): string | null {
  return loadStoryMarkdownHtml(contract, contract.commercial_sprint.initial_request_path);
}

export function loadExecutiveReportHtml(contract: PitchContract): string | null {
  return loadStoryMarkdownHtml(contract, contract.commercial_sprint.executive_report_path);
}

export function formatArtifactType(type: string): string {
  return type.replaceAll("_", " ").toUpperCase();
}
