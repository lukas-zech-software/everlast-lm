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
  for (const key of [
    "availability_status",
    "hero_headline",
    "hero_subline",
    "testbed_context",
    "origin_story",
    "closing_hook",
  ]) {
    const expected = normalize(escapeHtml(contract.positioning[key]));
    assert(normalizedHtml.includes(expected), `Missing frozen positioning.${key}`);
  }
  for (const ctaKey of ["label", "nav_label", "closing_note"]) {
    assert(
      normalizedHtml.includes(escapeHtml(contract.positioning.primary_cta[ctaKey])),
      `Missing primary_cta.${ctaKey}`,
    );
  }
  assert.equal(contract.positioning.primary_cta.label, "Discuss an open role");
  assert.equal(contract.positioning.primary_cta.nav_label, "Discuss a role");
  assert.equal(contract.positioning.primary_cta.email, "product-engineer@lukas-zech-software.de");
  assert(
    html.includes('href="#contact"'),
    "Primary CTA buttons should link to on-page #contact section",
  );
  assert(
    html.includes('href="mailto:product-engineer@lukas-zech-software.de?subject='),
    "Contact card mailto link with subject missing in dist/index.html",
  );
  assert(html.includes('id="copy-email-btn"'), "Copy email button missing in dist/index.html");
  assert(!html.includes("[Your calendar link"), "Placeholder CTA leaked into rendered HTML");
  assert(html.includes('href="https://github.com/lukas-zech-software"'), "Missing profile link");

  // Authorship and environment are stated on the page itself, not only in a proof drawer
  const visibleHtml = normalizedHtml.replace(/<details\b[\s\S]*?<\/details>/g, "");
  assert(
    visibleHtml.includes("The agentic workflow I engineered runs implementation and testing"),
    "Missing agentic development in the hero",
  );
  assert(
    visibleHtml.includes("requirements drafted with Gemini"),
    "Missing origin of requirements",
  );
  assert(
    visibleHtml.includes("My agentic workflow handles the steps in between"),
    "Missing agentic development in the workflow introduction",
  );
  assert(!/agents (?:wrote|write)\b/i.test(html), "Agents are not the author");
  assert(!/direct(?:ed|s|ing)? (?:the )?coding agents/i.test(html), "The workflow runs by itself");
  assert(!/\btoday and after\b/i.test(html), "Prices need a month, 'today' goes out of date");
  assert(visibleHtml.includes("run in a private dev environment"), "Missing environment statement");
  assert(!/peer-reviewed/i.test(html), "An agent review is not a peer review");
  assert(!/\d (?:verified )?proofs\)|verified proofs/i.test(html), "Self-awarded 'verified' label");

  // Vertical workflow timeline (no KPI strip, no technical jargon in workflow section)
  assert(normalizedHtml.includes(escapeHtml(contract.commercial_sprint.title)));
  assert(normalizedHtml.includes(escapeHtml(contract.commercial_sprint.honesty_note)));
  assert(
    !html.includes("pf-kpi-grid"),
    "KPI results strip should be removed from workflow section",
  );

  const workflowMatch = /<section[^>]*id="workflow"[\s\S]*?<\/section>/.exec(html);
  assert(workflowMatch, "Missing #workflow section");
  const workflowHtml = workflowMatch[0];
  for (const jargon of ["EARS", "Gherkin", "CC-01", "BigQuery", "pnpm"]) {
    assert(!workflowHtml.includes(jargon), `Technical jargon '${jargon}' found in #workflow`);
  }
  assert(!/\bfounder\b/i.test(workflowHtml), "Found 'founder' inside #workflow (should be 'CEO')");
  assert(
    !/behind the scenes/i.test(workflowHtml),
    "Found passive 'behind the scenes' wording inside #workflow",
  );
  assert(
    workflowHtml.includes("Inspect the 5 engineering steps I owned end to end"),
    "Missing single-role ownership toggle label",
  );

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
    assert(html.includes(`href="${step.permalink}"`), `Missing timeline permalink for ${step.id}`);
    if (step.second_proof) {
      assert(html.includes(`href="${step.second_proof.permalink}"`), `Missing proof ${step.id}`);
    }
  }

  // Step 7 Executive Verdict Preview Card
  assert(
    workflowHtml.includes(escapeHtml(contract.commercial_sprint.executive_verdict.badge)),
    "Missing Executive Verdict badge in #workflow",
  );
  for (const kpi of contract.commercial_sprint.executive_verdict.kpis) {
    assert(
      workflowHtml.includes(escapeHtml(kpi.value)),
      `Missing verdict KPI value ${kpi.value} in #workflow`,
    );
    assert(
      normalize(workflowHtml).includes(escapeHtml(kpi.label)),
      `Missing verdict KPI label ${kpi.label} in #workflow`,
    );
  }
  assert(workflowHtml.includes("€65 including hosting"), "Cost with hosting must stay visible");
  assert(
    !workflowHtml.includes("Business input: The CEO"),
    "Redundant 'Business input:' prefix should be removed from Step 1 headline",
  );
  assert(
    !workflowHtml.includes("Business output: A delivered"),
    "Redundant 'Business output:' prefix should be removed from Step 7 headline",
  );

  // CEO's initial request dialog modal
  assert(html.includes('<dialog class="pf-dialog" id="ceo-request-modal"'));
  assert(normalizedHtml.includes("We need real numbers before we put a price tag on Chat"));
  assert(workflowHtml.includes("Read the CEO's Request"));
  assert(workflowHtml.includes("Inspect the business brief on GitHub"));
  assert(workflowHtml.includes("Inspect the final report on GitHub"));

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
  // Claim 1 cites v4.6.0 Executive Report (no v4.5 dev data.json mismatch)
  const claim1 = contract.claims.find((claim) => claim.id === "claim-01-end-to-end-ownership");
  assert(claim1, "Missing claim-01-end-to-end-ownership");
  assert(
    claim1.evidence.some(
      (ev) => ev.repo_path === "specs/023-chat-monetization-report/story/16-report.md",
    ),
    "Claim 1 should cite v4.6.0 16-report.md",
  );
  assert(
    !claim1.evidence.some((ev) => ev.repo_path.includes("2026-12-22-dev/data.json")),
    "Claim 1 should no longer cite older v4.5 2026-12-22-dev/data.json",
  );
});
