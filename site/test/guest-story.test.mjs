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

const contract = parse(
  await readFile(new URL("../spec/pitch_contract.yml", import.meta.url), "utf8"),
);
const html = normalize(await readFile(new URL("../dist/index.html", import.meta.url), "utf8"));
const story = contract.guest_story;
const section = /<section[^>]*id="guest-access"[\s\S]*?<\/section>/.exec(html)?.[0] ?? "";

test("guest access is the second story, after the pricing report and before the claims", () => {
  const positions = ["workflow", "guest-access", "claims"].map((id) =>
    html.search(new RegExp(`<section[^>]*id="${id}"`)),
  );
  assert(
    positions.every((position) => position >= 0),
    "Missing section",
  );
  assert.deepEqual(
    positions,
    positions.toSorted((a, b) => a - b),
  );
});

test("the story has five steps, all visible, each with its proof", () => {
  assert.deepEqual(
    story.steps.map(({ label }) => label),
    ["Need", "Decision", "Product change", "Live check", "Result"],
  );
  assert(!/<[^>]*\shidden[\s>=]/.test(section), "Every step is visible without a click");
  for (const step of story.steps) {
    assert(section.includes(`data-timeline-step="${step.id}"`), `Missing step ${step.id}`);
    for (const key of ["label", "headline", "summary"]) {
      assert(section.includes(escapeHtml(normalize(step[key]))), `Missing ${step.id}.${key}`);
    }
    for (const proof of [step, step.second_proof].filter(Boolean)) {
      assert(section.includes(`href="${proof.permalink}"`), `Missing proof of ${step.id}`);
    }
  }
});

test("the story says that the CEO is fictional and shows its measures", () => {
  assert(section.includes(escapeHtml(normalize(story.honesty_note))));
  assert.match(story.honesty_note, /fictional, and so are the guests: automated tests play them/);
  assert(!/real (?:guest|visitor|user)/i.test(section), "The guests are not real people");
  for (const { value, label } of story.result.kpis) {
    assert(section.includes(escapeHtml(value)), `Missing ${value}`);
    assert(section.includes(escapeHtml(label)), `Missing ${label}`);
  }
  assert(section.includes(escapeHtml(story.result.badge)));
});

test("the result shows the improvement with its starting point and links the full report", () => {
  assert.equal(story.result.status, "measured");
  const shown = story.result.kpis.map(({ value, label }) => `${value} ${label}`).join(" ");
  assert.match(shown, /30 of 30 .*15 of 20 before/, "The failed questions stay visible");
  assert.match(shown, /target was €1\.50/);
  assert.match(story.result.footnote, /automated guests.*up to two questions/);
  const result = story.steps.at(-1);
  assert.match(result.repo_path, /story\/16-report\.md$/);
  assert.match(result.second_proof.repo_path, /story\/03-measures\.md$/);
});

test("the story reads like a case study, not like a work log", () => {
  assert(!/still have to|not final yet|does not prove|not finished/i.test(section));
});

test("the story uses plain words and does not promise public access", () => {
  for (const word of ["FR-GA", "Cloud SQL", "IAM", "quota", "token", "smoke", "production"]) {
    assert(!section.includes(word), `Technical or wrong word '${word}'`);
  }
  assert(!/try it now|live demo|request access/i.test(section));
  assert(!/peer.review|agents (?:wrote|write)\b/i.test(section));
});
