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
  assert.match(story.honesty_note, /guests are fictional\. Automated tests play the guests/);
  assert(!/real (?:guest|visitor|user)/i.test(section), "The guests are not real people");
  for (const { value, label } of story.result.kpis) {
    assert(section.includes(escapeHtml(value)), `Missing ${value}`);
    assert(section.includes(escapeHtml(label)), `Missing ${label}`);
  }
  assert(section.includes(escapeHtml(story.result.badge)));
});

test("until there are results, the story shows targets and does not claim any", () => {
  if (story.result.status !== "open") return;
  assert.match(story.result.badge, /not measured yet/i);
  for (const { label } of story.result.kpis) assert.match(label, /^Target:/);
});

test("the story uses plain words and does not promise public access", () => {
  for (const word of ["FR-GA", "Cloud SQL", "IAM", "quota", "token", "smoke", "production"]) {
    assert(!section.includes(word), `Technical or wrong word '${word}'`);
  }
  assert(!/try it now|live demo|request access/i.test(section));
  assert(!/peer.review|agents (?:wrote|write)\b/i.test(section));
});
