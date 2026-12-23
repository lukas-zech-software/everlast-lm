import assert from "node:assert/strict";
import { test } from "node:test";
import { renderPricingReport } from "../../business-intelligence/pricing/render.mjs";
import { promoReportData } from "./helpers/pricing-report.mjs";

const data = await promoReportData();
const html = renderPricingReport(data);

/** Text a reader sees, without tables, chart labels and markup. */
const runningText = (page) =>
  page
    .replaceAll(/<(style|title|svg|table)\b[\s\S]*?<\/\1>/g, " ")
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ")
    .trim();
const allText = (page) =>
  page
    .replaceAll(/<(style|title)\b[\s\S]*?<\/\1>/g, " ")
    .replaceAll(/<[^>]+>/g, " ")
    .replaceAll(/\s+/g, " ");
const assertOrder = (text, parts) => {
  let position = -1;
  for (const part of parts) {
    const next = text.indexOf(part, position + 1);
    assert.ok(next > position, `"${part}" is missing or out of order`);
    position = next;
  }
};

test("FR-BI-03 / SC-001: the promo week is Watchlist because of 87.0% and 75.0%", () => {
  assert.equal(data.rating.overall, "watchlist");
  assert.deepEqual(data.rating.reasons, ["usableAnswerRate", "top10AccountShare"]);
  assert.equal(data.sample.directional, false);
});

test("FR-BI-03: the rating, label, reasons, period and sample come first", () => {
  assertOrder(allText(html), [
    "Watchlist",
    "Synthetic data",
    "87.0%",
    "75.0%",
    "2026-12-14 to 2026-12-20",
    "40 active notebooks",
    "How much is Chat used?",
  ]);
});

test("FR-BI-03: the four answers follow in order, and each starts with a sentence", () => {
  assertOrder(allText(html), [
    "How much is Chat used?",
    "What does a useful answer cost?",
    "Which features cause the cost?",
    "Do people come back?",
    "What this report cannot show",
  ]);
  const answers = [...html.matchAll(/<section class="answer"[\s\S]*?<\/section>/g)];
  assert.equal(answers.length, 4);
  for (const [section] of answers) {
    assert.match(section, /<\/h2>\s*<p class="lead">[A-Z0-9][^<]+\.<\/p>/);
  }
});

test("FR-BI-01 / FR-BI-02 / SC-001: every expected value of the promo week is on the page", () => {
  const text = allText(html);
  for (const value of [
    "87.0%",
    "$0.0129",
    "9.6%",
    "$0.0503",
    "$0.0250",
    "61.9%",
    "15.6%",
    "22.1%",
    "0.4%",
    "75.0%",
    "67.5%",
    "10.3%",
    "70.0%",
    "28.6%",
    "35.7%",
    "71.4%",
    "53.6%",
  ]) {
    assert.ok(text.includes(value), value);
  }
});

test("FR-BI-03: the limits are stated", () => {
  const limits = data.limits.join(" ");
  for (const expected of [
    /7 days/,
    /monthly/,
    /willing/,
    /excludes/,
    /question of its own/, // Chat's counter-questions count as answers
    /upper estimate.*15 pages/,
    /hosting.*estimate.*whole environment/i,
  ]) {
    assert.match(limits, expected);
  }
  for (const limit of data.limits) assert.ok(allText(html).includes(limit.replace("'", "&#39;")));
});

test("FR-BI-03 / SC-007: ratings are readable without colour", () => {
  const text = allText(html);
  assert.ok(text.includes("Ready to price"));
  assert.ok(text.includes("Watchlist"));
});

test("FR-BI-03: 1b says that it rests on two accounts", () => {
  assert.match(allText(html), /rests on only 2 accounts/);
});

test("FR-BI-03: 89.96% is not shown as 90.0%", async () => {
  const close = await promoReportData({
    change: (result) => {
      result.kpis.usableAnswerRate.numerator = 8_996n;
      result.kpis.usableAnswerRate.denominator = 10_000n;
      return result;
    },
  });
  assert.equal(close.kpis.usableAnswerRate.display, "89.96%");
  assert.equal(close.kpis.usableAnswerRate.rating, "watchlist");
  assert.ok(allText(renderPricingReport(close)).includes("89.96%"));
});

test("FR-BI-03: the label is repeated on every printed page", () => {
  const print = /@media print\s*\{([\s\S]*?)\n\s*\}\s*<\/style>/.exec(html)?.[1];
  assert.match(print, /\.print-label\s*\{[^}]*position:\s*fixed/);
  assert.match(html, /<div class="print-label"[^>]*>Synthetic data<\/div>/);
});

test("FR-BI-03 / SC-006: the running text has at most 600 words", async () => {
  const simulated = renderPricingReport(await promoReportData({ kind: "simulated" }));
  for (const page of [html, simulated]) {
    const words = runningText(page).split(" ").length;
    assert.ok(words <= 600, `${words} words`);
    assert.ok(words > 100, `${words} words`);
  }
});

test("FR-BI-03: the page needs no network and runs no script", () => {
  assert.match(html, /http-equiv="Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<script|<link|<iframe|<img|\bsrc=|\bhref=|url\(|@import/i);
  assert.doesNotMatch(html, /https?:/);
});

test("FR-BI-03: a small sample is marked as directional", async () => {
  const small = await promoReportData({
    change: (result) => {
      result.sample.activeNotebooks = 29;
      return result;
    },
  });
  assert.equal(small.sample.directional, true);
  assert.deepEqual(small.rating.reasons, ["usableAnswerRate", "top10AccountShare", "sample"]);
  assert.match(allText(renderPricingReport(small)), /directional/);
});

test("FR-BI-02 / FR-BI-03: a value that is not available is shown with its reason", async () => {
  const reason = "No billing export was given.";
  const withoutBill = await promoReportData({
    change: (result) => {
      result.kpis.fullCostPerAnswer = { status: "not_available", reason };
      result.costs.hosting = { status: "not_available", reason };
      return result;
    },
  });
  assert.deepEqual(withoutBill.kpis.fullCostPerAnswer, { status: "not_available", reason });
  assert.ok(allText(renderPricingReport(withoutBill)).includes(`Not available: ${reason}`));
});

test("NFR-SEC-01: text from the data file cannot become markup", async () => {
  const hostile = structuredClone(data);
  hostile.costs.otherServices = ["<b>service</b>"];
  assert.ok(!renderPricingReport(hostile).includes("<b>service</b>"));
});
