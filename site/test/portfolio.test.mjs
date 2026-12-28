import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parse } from "yaml";

const normalize = (value) => value.replace(/\s+/g, " ").trim();
const escapeHtml = (value) =>
  value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");

test("pitch_contract.yml drives the 3-layer landing page with immutable copy and vertical timeline", async () => {
  const contract = parse(
    await readFile(new URL("../spec/pitch_contract.yml", import.meta.url), "utf8"),
  );
  const html = await readFile(new URL("../dist/index.html", import.meta.url), "utf8");
  const normalizedHtml = normalize(html);

  // Immutable positioning copy
  for (const key of ["hero_headline", "hero_subline", "origin_story", "closing_hook"]) {
    const expected = normalize(escapeHtml(contract.positioning[key]));
    assert(normalizedHtml.includes(expected), `Missing frozen positioning.${key}`);
  }
  assert(
    normalizedHtml.includes(escapeHtml(contract.positioning.primary_cta.label)),
    "Missing frozen primary_cta.label",
  );
  assert.equal(contract.positioning.primary_cta.target, "https://github.com/lukas-zech-software");
  assert(
    html.includes('href="https://github.com/lukas-zech-software"'),
    "Primary CTA href missing in dist/index.html",
  );
  assert(!html.includes("[Your calendar link"), "Placeholder CTA leaked into rendered HTML");

  // Vertical workflow timeline (no KPI strip, no technical jargon in workflow section)
  assert(normalizedHtml.includes(escapeHtml(contract.commercial_sprint.title)));
  assert(normalizedHtml.includes(escapeHtml(contract.commercial_sprint.honesty_note)));
  assert(!html.includes("pf-kpi-grid"), "KPI results strip should be removed from workflow section");

  const workflowMatch = /<section[^>]*id="workflow"[\s\S]*?<\/section>/.exec(html);
  assert(workflowMatch, "Missing #workflow section");
  const workflowHtml = workflowMatch[0];
  for (const jargon of ["EARS", "Gherkin", "CC-01", "BigQuery", "pnpm"]) {
    assert(!workflowHtml.includes(jargon), `Technical jargon '${jargon}' found in #workflow`);
  }
  assert(!/\bfounder\b/i.test(workflowHtml), "Found 'founder' inside #workflow (should be 'CEO')");

  // Collapsible zoom-in timeline: only Input and Output visible initially
  assert(
    /id="timeline-zoom-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="timeline-middle-steps"/.test(
      workflowHtml,
    ),
    "Missing collapsed #timeline-zoom-toggle button",
  );
  assert(
    /<li[^>]*id="timeline-middle-steps"[^>]*\bhidden\b/.test(workflowHtml),
    "Expected #timeline-middle-steps to be hidden by default",
  );
  assert(
    workflowHtml.includes("Business input") && workflowHtml.includes("Business output"),
    "Expected Business input / Business output labels on first and last timeline steps",
  );

  assert.equal(contract.commercial_sprint.steps.length, 7);
  for (const step of contract.commercial_sprint.steps) {
    assert(html.includes(`data-timeline-step="${step.id}"`), `Missing timeline step ${step.id}`);
    assert(
      normalizedHtml.includes(escapeHtml(step.headline)),
      `Missing timeline headline for ${step.id}`,
    );
    assert(
      normalizedHtml.includes(escapeHtml(step.summary)),
      `Missing timeline summary for ${step.id}`,
    );
    assert(
      html.includes(`href="${step.permalink}"`),
      `Missing timeline permalink for ${step.id}`,
    );
  }

  // Executive report dialog modal
  assert(html.includes('<dialog class="pf-dialog" id="executive-report-modal"'));
  assert(normalizedHtml.includes("Not yet. Chat is cheap to run"));

  // All 5 claims with closed-by-default <details> proof drawers
  assert.equal(contract.claims.length, 5);
  const drawers = html.match(/<details\b[^>]*class="pf-drawer"[^>]*>/g) ?? [];
  assert.equal(drawers.length, 5, "Expected 5 claim proof drawers");
  for (const tag of drawers) {
    assert(!/\bopen\b/.test(tag), `Proof drawer must be collapsed by default: ${tag}`);
  }
  for (const claim of contract.claims) {
    assert(html.includes(`id="${claim.id}"`), `Missing claim card ${claim.id}`);
    for (const key of ["audience", "employer_pain", "headline", "narrative", "required_proof"]) {
      const expected = normalize(escapeHtml(claim[key]));
      assert(normalizedHtml.includes(expected), `Missing frozen ${claim.id}.${key}`);
    }
    for (const ev of claim.evidence) {
      assert(
        ev.permalink.includes(contract.audit_metadata.commit_sha),
        `Evidence permalink not pinned to audited commit: ${ev.permalink}`,
      );
      assert(html.includes(`href="${ev.permalink}"`), `Missing evidence permalink ${ev.permalink}`);
    }
  }
});
