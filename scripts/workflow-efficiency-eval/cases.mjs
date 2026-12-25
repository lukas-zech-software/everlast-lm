import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
export const FIXTURES_ROOT = join(MODULE_DIR, "fixtures");
export const WORKFLOWS_ROOT = join(MODULE_DIR, "workflows");

export const VALID_MODES = new Set(["frozen", "full"]);
export const VALID_INTEGRATIONS = new Set(["codex", "agy", "claude", "copilot", "gemini"]);

export function listCases() {
  if (!existsSync(FIXTURES_ROOT)) {
    return [];
  }
  return readdirSync(FIXTURES_ROOT, { withFileTypes: true })
    .filter(
      (entry) => entry.isDirectory() && existsSync(join(FIXTURES_ROOT, entry.name, "case.json")),
    )
    .map((entry) => entry.name)
    .sort();
}

export function loadCase(caseId) {
  if (!/^[a-z0-9-]+$/.test(caseId)) {
    throw new Error(`Invalid benchmark case ID: "${caseId}"`);
  }
  const caseDir = join(FIXTURES_ROOT, caseId);
  const manifestPath = join(caseDir, "case.json");
  if (!existsSync(manifestPath)) {
    const available = listCases().join(", ") || "none";
    throw new Error(`Unknown benchmark case "${caseId}". Available cases: ${available}`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  return {
    ...manifest,
    caseDir,
  };
}

export function resolveWorkflowYamlPath(mode) {
  if (!VALID_MODES.has(mode)) {
    throw new Error(`Invalid eval mode "${mode}". Expected "frozen" or "full".`);
  }
  const fileName = mode === "frozen" ? "mode-frozen-exec.yml" : "mode-full-sdd.yml";
  const fullPath = resolve(WORKFLOWS_ROOT, fileName);
  if (!existsSync(fullPath)) {
    throw new Error(`Missing workflow definition: ${fullPath}`);
  }
  return fullPath;
}

/**
 * Deterministically inserts the synthetic SRS requirement bullet right after `anchorAfterId`
 * so `scripts/check-spec-integrity.mjs` validates the ephemeral worktree using production rules.
 */
export function injectSrsBullet(srsContent, anchorAfterId, bulletLine) {
  if (srsContent.includes(bulletLine)) {
    return srsContent;
  }
  const lines = srsContent.split("\n");
  const anchorPrefix = `* **${anchorAfterId} `;
  const idx = lines.findIndex((line) => line.startsWith(anchorPrefix));
  if (idx === -1) {
    throw new Error(`Could not find SRS anchor requirement "${anchorAfterId}" in SRS document`);
  }
  lines.splice(idx + 1, 0, bulletLine);
  return lines.join("\n");
}
