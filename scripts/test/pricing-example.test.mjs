import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

// The committed report behind specs/023-chat-monetization-report/story/16-report.md. Google deletes the telemetry it was
// made from after 30 days, so these files are the only record of the published numbers.
const folder = new URL(
  "../../business-intelligence/examples/2026-12-23-pricing-dev/",
  import.meta.url,
);
const read = (file) => readFile(new URL(file, folder), "utf8");
const story = await readFile(
  new URL("../../specs/023-chat-monetization-report/story/16-report.md", import.meta.url),
  "utf8",
);

test("FR-BI-03: the committed report is the final run for 18 to 23 December", async () => {
  const data = JSON.parse(await read("data.json"));
  assert.equal(data.label, "Simulated usage");
  assert.deepEqual(data.period, { from: "2026-12-18", toExclusive: "2026-12-24", days: 6 });
  assert.deepEqual(data.sample, {
    activeAccounts: 6,
    activeNotebooks: 16,
    attempts: { total: 58, answered: 51, refused: 7, failed: 0 },
    directional: true,
  });
  assert.equal(data.rating.overall, "watchlist");
  // An earlier run without the server cost showed €0.0503.
  assert.equal(data.kpis.fullCostPerAnswer.display, "€0.0652");
});

test("FR-BI-03: every published number can be traced to the committed file", async () => {
  const { kpis, costs } = JSON.parse(await read("data.json"));
  for (const [key, display] of [
    ["usableAnswerRate", "87.9%"],
    ["unpaidCostShare", "8.5%"],
    ["top10AccountShare", "56.9%"],
    ["chatShareOfAiCost", "41.3%"],
    ["studioShare", "48.8%"],
    ["chatAdoption", "81.3%"],
    ["twoOrMoreAttempts", "84.6%"],
  ]) {
    assert.equal(kpis[key].display, display, key);
    assert.ok(story.includes(display), `${display} is in the answer to the CEO`);
  }

  const per1000 = (key) => Number(kpis[key].value) * 1000;
  assert.equal(per1000("aiCostPerAnswer").toFixed(1), "3.7");
  assert.equal(per1000("aiCostPerAnswerLater").toFixed(1), "6.9");
  assert.equal(per1000("fullCostPerAnswer").toFixed(0), "65");
  for (const amount of ["€3.70", "€6.90", "€65"]) assert.ok(story.includes(amount), amount);

  // The published figures also follow from the amounts in the same file.
  const chat = Number(costs.groups.chat.cost);
  const share = chat / Number(costs.total);
  assert.ok(Math.abs(share - Number(kpis.chatShareOfAiCost.value)) < 1e-9);
  const attempts = Object.values(costs.attempts).reduce((sum, cost) => sum + Number(cost), 0);
  const withHosting = (attempts + Number(costs.hosting.cost) * share) / 51;
  assert.ok(Math.abs(withHosting - Number(kpis.fullCostPerAnswer.value)) < 1e-6);
});

const FORBIDDEN = {
  "an email address": /[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
  "an internal ID": /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i,
  "a trace or span ID": /\b(?:[0-9a-f]{32}|[0-9a-f]{16})\b/i,
  "a project name": /gcloud|playground|projects\//i,
  "a billing table name":
    /gcp_billing|billing_export|\b[0-9A-F]{6}[-_][0-9A-F]{6}[-_][0-9A-F]{6}\b/i,
  "a person's name": /\b(?:lukas|luke|zech)\b/i,
  "a local path": /\/Users\/|\/home\//,
};

for (const file of ["data.json", "report.html"]) {
  test(`NFR-SEC-01: the committed ${file} has no forbidden content`, async () => {
    // Embedded fonts are random text and could match by chance.
    const text = (await read(file)).replace(/data:[\w/+.-]+;base64,[\w+/=]+/g, "");
    for (const [name, pattern] of Object.entries(FORBIDDEN)) {
      assert.doesNotMatch(text, pattern, `${file} contains ${name}`);
    }
  });
}

test("NFR-SEC-01: accounts and notebooks only have neutral labels", async () => {
  const data = JSON.parse(await read("data.json"));
  for (const [name, entries] of [
    ["Account", data.accounts],
    ["Notebook", data.notebooks],
  ]) {
    entries.forEach((entry, index) => {
      assert.deepEqual(Object.keys(entry).sort(), ["attempts", "days", "label"]);
      assert.equal(entry.label, `${name} ${index + 1}`);
    });
  }
});
