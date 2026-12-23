import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { TOKENS } from "../../business-intelligence/pricing/page-style.mjs";
import { escapeHtml } from "../../business-intelligence/scripts/html.mjs";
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
const decode = (text) =>
  text.replaceAll("&#39;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
/** Headers and cell texts of all tables. */
const tablesOf = (page) =>
  [...page.matchAll(/<table[\s\S]*?<\/table>/g)].map(([table]) => {
    const [headers, ...rows] = [...table.matchAll(/<tr[\s\S]*?<\/tr>/g)].map(([row]) =>
      [...row.matchAll(/<(t[hd])\b[\s\S]*?<\/\1>/g)].map(([cell]) => decode(allText(cell)).trim()),
    );
    return { headers, rows };
  });
/** "$0.0129" and "$0.0503" are the same kind, "$0.01" and "$0.0503" are not. */
const kindOf = (text) => {
  if (text === "" || text === "–") return "none";
  if (/^[\d,]+$/.test(text)) return "whole number";
  if (/^[\d,]*\.\d+$/.test(text)) return "decimal number";
  if (/^\d+\.\d+%$/.test(text)) return "percentage";
  const money = /^\D[\d,]+\.(\d+)$/.exec(text);
  if (money) return `money with ${money[1].length} decimals`;
  return /^\d{4}-\d{2}-\d{2}$/.test(text) ? "date" : "text";
};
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

test("FR-BI-03: rating and label, key values, rated KPIs, period and sample come first", () => {
  assertOrder(allText(html), [
    "Is Chat ready to be priced?",
    "Watchlist",
    "Synthetic data",
    "chat attempts by a typical account",
    "Why it is on the watchlist",
    "14–20 Dec 2026",
    "How much is Chat used?",
  ]);
});

test("FR-BI-03 (FR-022): four key values stand in boxes above all other numbers, in the owner's order", () => {
  const boxes = [...html.matchAll(/<li class="hero"[\s\S]*?<\/li>/g)].map(([box]) =>
    allText(box).trim(),
  );
  assert.equal(boxes.length, 4);
  for (const [index, start] of ["6 ", "87.0% ", "61.9% ", "53.6% "].entries()) {
    assert.ok(boxes[index].startsWith(start), boxes[index]);
  }
  const body = html.slice(html.indexOf("<main"));
  assert.doesNotMatch(allText(body.slice(0, body.indexOf('<li class="hero"'))), /\d/);
});

test("FR-BI-03 (FR-022): the reasons for the rating lead the list of rated KPIs, each with its target", () => {
  const [checks] = tablesOf(html);
  assert.equal(checks.rows.length, 6);
  assert.deepEqual(
    checks.rows.slice(0, 3).map((row) => row.slice(-3)),
    [
      ["87.0%", "at least 90%", "! Watchlist"],
      ["75.0%", "at most 50%", "! Watchlist"],
      ["9.6%", "at most 10%", "✓ Ready to price"],
    ],
  );
});

const withLaterPrices = (kpi) =>
  promoReportData({
    change: (result) => {
      const later = kpi ?? { ...result.kpis.aiCostPerAnswer, validFrom: "2027-01-01" };
      result.kpis.aiCostPerAnswerLater = later;
      result.costs.pricesValidUntil = "2026-12-31";
      return result;
    },
  });
const costRows = (page) =>
  tablesOf(page)
    .find(({ headers }) => headers.includes("Per answer"))
    .rows.map(([name]) => name);

test("FR-BI-02 (FR-015): without later prices there is no empty row, only a sentence", () => {
  assert.deepEqual(costRows(html), ["AI use", "AI use and hosting, estimated"]);
  assert.ok(
    allText(html).includes(
      "The current prices have no known end date, and no new prices are known.",
    ),
  );
});

test("FR-BI-02 (FR-015): with later prices the page says until when the current ones are valid", async () => {
  const page = renderPricingReport(await withLaterPrices());
  assert.deepEqual(costRows(page), [
    "AI use",
    "AI use with the prices from 1 Jan 2027",
    "AI use and hosting, estimated",
  ]);
  assert.ok(allText(page).includes("The current prices are valid until 31 Dec 2026."));

  const reason = "Not every price from 2027-01-01 is known.";
  const incomplete = renderPricingReport(
    await withLaterPrices({ status: "not_available", reason }),
  );
  assert.equal(costRows(incomplete).length, 2);
  assert.ok(
    allText(incomplete).includes(
      "The current prices are valid until 31 Dec 2026. Not every price after that is known.",
    ),
  );
});

test("FR-BI-03 (FR-023): costs are sorted, highest first", () => {
  const tables = tablesOf(html);
  const groups = tables.find(({ headers }) => headers[0] === "Group").rows;
  assert.deepEqual(
    groups.map(([name]) => name),
    ["Chat", "Studio", "Documents", "Other"],
  );
  const features = tables.find(({ headers }) => headers[0] === "Feature").rows;
  const amounts = features.map((row) => Number(row.at(-1).slice(1)));
  assert.deepEqual(
    amounts,
    amounts.toSorted((a, b) => b - a),
  );
});

test("FR-BI-03 (FR-023): a single value column has no visible header, but keeps its sample size", () => {
  const single = [...html.matchAll(/<table class="([^"]*)">[\s\S]*?<\/table>/g)].filter(
    ([table]) => (table.match(/<th scope="col"/g) ?? []).length === 2,
  );
  assert.equal(single.length, 4);
  for (const [, className] of single) assert.match(className, /\bsingle\b/);
  assert.match(html, /\.single thead \{[^}]*clip-path/);
  assertOrder(allText(html), [
    "Active notebooks that used Chat of 40 active notebooks 70.0%",
    "Chat notebooks used on two or more days of 28 chat notebooks 53.6%",
  ]);
});

test("FR-BI-03 (FR-023): every table column holds one kind of value in one format", async () => {
  for (const page of [html, renderPricingReport(await withLaterPrices())]) {
    const tables = tablesOf(page);
    assert.ok(tables.length >= 8, `${tables.length} tables`);
    for (const { headers, rows } of tables) {
      for (const [column, header] of headers.entries()) {
        const kinds = new Set(
          rows.map((row) => kindOf(row[column])).filter((kind) => kind !== "none"),
        );
        assert.ok(kinds.size <= 1, `${header}: ${[...kinds].join(" and ")}`);
      }
      for (const row of rows) assert.equal(row.length, headers.length);
    }
  }
});

test("FR-BI-03 (FR-023): the page uses the application's colours in both themes", () => {
  const css = readFileSync(new URL("../../apps/web/src/app/globals.css", import.meta.url), "utf8");
  const [light, dark] = [/:root \{([^}]*)\}/, /:root\[data-theme="dark"\] \{([^}]*)\}/].map(
    (block) => block.exec(css)[1],
  );
  for (const [theme, source] of Object.entries({ light, dark })) {
    assert.ok(Object.keys(TOKENS[theme]).length >= 10);
    for (const [name, value] of Object.entries(TOKENS[theme])) {
      assert.ok(source.includes(`--${name}: ${value};`), `${theme} --${name}`);
    }
  }
  assert.match(html, /@media screen and \(prefers-color-scheme: dark\)/);
});

test("FR-BI-03: the four answers follow in order, and each starts with a sentence", () => {
  assertOrder(allText(html), [
    "How much is Chat used?",
    "What does a useful answer cost?",
    "Which features cause the cost?",
    "Do people come back?",
    "What this report cannot show",
  ]);
  const answers = [...html.matchAll(/<section class="answer\b[\s\S]*?<\/section>/g)];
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
    /hosting.*estimate.*whole environment.*ended at least 3 days ago/i,
  ]) {
    assert.match(limits, expected);
  }
  for (const limit of data.limits) assert.ok(allText(html).includes(escapeHtml(limit)));
});

test("FR-BI-03 / SC-007: ratings are readable without colour", () => {
  const text = allText(html);
  assert.ok(text.includes("Ready to price"));
  assert.ok(text.includes("Watchlist"));
});

test("FR-BI-01 / FR-BI-03: the sentence about typical use shows the same number as the box", async () => {
  for (const [numerator, expected] of [
    [13n, "A typical account made 6.5 chat attempts"],
    [2n, "A typical account made 1 chat attempt,"],
  ]) {
    const changed = await promoReportData({
      change: (result) => {
        const median = { ...result.kpis.medianPerAccount, numerator, denominator: 2n };
        result.kpis.medianPerAccount = median;
        return result;
      },
    });
    assert.ok(allText(renderPricingReport(changed)).includes(expected), expected);
  }
});

test("FR-BI-02 / FR-BI-03: amounts for scanned pages always have two or more decimals", async () => {
  for (const [cents, expected] of [
    [60n, "up to $0.60 for"],
    [300n, "up to $3.00 for"],
    [10_000n, "up to $100.00 for"],
  ]) {
    const changed = await promoReportData({
      change: (result) => {
        result.costs.documentRecognition.cost = cents * 10_000_000_000n;
        return result;
      },
    });
    assert.ok(allText(renderPricingReport(changed)).includes(expected), expected);
  }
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
  assert.doesNotMatch(
    html,
    /<script|<link|<iframe|<img|\bsrc=|\bhref=|url\((?!data:font\/woff2;base64,)|@import/i,
  );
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
