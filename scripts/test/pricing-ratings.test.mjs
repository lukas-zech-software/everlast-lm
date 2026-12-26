import assert from "node:assert/strict";
import { test } from "node:test";
import { rateReport } from "../../business-intelligence/pricing/ratings.mjs";

const share = (numerator, denominator = 10_000) => ({
  status: "available",
  kind: "share",
  numerator: BigInt(numerator),
  denominator: BigInt(denominator),
});
const READY = {
  usableAnswerRate: share(9_500),
  unpaidCostShare: share(500),
  top10AccountShare: share(4_000),
  chatShareOfAiCost: share(7_000),
  chatAdoption: share(8_000),
  twoOrMoreAttempts: share(8_000),
};
const ENOUGH = { activeNotebooks: 30, attempts: { total: 200 } };
const rate = (kpis = {}, sample = ENOUGH) => rateReport({ kpis: { ...READY, ...kpis }, sample });

/** KPI, hundredths of a percent, expected rating: on each threshold and just beside it. */
const CASES = [
  ["usableAnswerRate", 9_000, "ready"],
  ["usableAnswerRate", 8_999, "watchlist"],
  ["usableAnswerRate", 8_996, "watchlist"],
  ["usableAnswerRate", 8_000, "watchlist"],
  ["usableAnswerRate", 7_999, "blocker"],
  ["unpaidCostShare", 1_000, "ready"],
  ["unpaidCostShare", 1_001, "watchlist"],
  ["unpaidCostShare", 2_000, "watchlist"],
  ["unpaidCostShare", 2_001, "blocker"],
  ["top10AccountShare", 5_000, "ready"],
  ["top10AccountShare", 5_001, "watchlist"],
  ["top10AccountShare", 10_000, "watchlist"],
  ["chatShareOfAiCost", 6_000, "ready"],
  ["chatShareOfAiCost", 5_999, "watchlist"],
  ["chatShareOfAiCost", 0, "watchlist"],
  ["chatAdoption", 5_000, "ready"],
  ["chatAdoption", 4_999, "watchlist"],
  ["chatAdoption", 3_000, "watchlist"],
  ["chatAdoption", 2_999, "blocker"],
  ["twoOrMoreAttempts", 6_000, "ready"],
  ["twoOrMoreAttempts", 5_999, "watchlist"],
  ["twoOrMoreAttempts", 4_000, "watchlist"],
  ["twoOrMoreAttempts", 3_999, "blocker"],
];

for (const [name, hundredths, expected] of CASES) {
  test(`FR-BI-03: ${name} of ${hundredths / 100}% is rated ${expected}`, () => {
    const { ratings, overall, reasons } = rate({ [name]: share(hundredths) });
    assert.equal(ratings[name].rating, expected);
    assert.equal(overall, expected);
    assert.deepEqual(reasons, expected === "ready" ? [] : [name]);
  });
}

test("FR-BI-03: ratings use exact values, not decimal arithmetic", () => {
  // 0.1 + 0.2 style errors: 3 of 30 is exactly 10%.
  const money = (value) => BigInt(value) * 1_000_000_000_000n;
  const unpaidCostShare = { ...share(1), numerator: money(3), denominator: money(30) };
  assert.equal(rate({ unpaidCostShare }).ratings.unpaidCostShare.rating, "ready");
  const above = { ...unpaidCostShare, numerator: money(3) + 1n };
  assert.equal(rate({ unpaidCostShare: above }).ratings.unpaidCostShare.rating, "watchlist");
});

test("FR-BI-03: the worst rating wins, and a tie names every KPI", () => {
  const { overall, reasons } = rate({
    usableAnswerRate: share(7_000),
    chatAdoption: share(1_000),
    twoOrMoreAttempts: share(5_000),
  });
  assert.equal(overall, "blocker");
  assert.deepEqual(reasons, ["usableAnswerRate", "chatAdoption"]);
});

for (const [notebooks, attempts, directional] of [
  [30, 200, false],
  [29, 400, true],
  [400, 199, true],
]) {
  test(`FR-BI-03: ${notebooks} notebooks and ${attempts} attempts are ${directional ? "" : "not "}directional`, () => {
    const result = rate({}, { activeNotebooks: notebooks, attempts: { total: attempts } });
    assert.equal(result.directional, directional);
    assert.equal(result.overall, directional ? "watchlist" : "ready");
    assert.deepEqual(result.reasons, directional ? ["sample"] : []);
  });
}

test("FR-BI-03: a KPI that is not available is not rated and allows Watchlist at best", () => {
  const missing = { status: "not_available", reason: "Test" };
  const { overall, reasons, ratings } = rate({ chatShareOfAiCost: missing });
  assert.equal(ratings.chatShareOfAiCost.rating, "not_rated");
  assert.equal(overall, "watchlist");
  assert.deepEqual(reasons, ["chatShareOfAiCost"]);
});

test("FR-BI-03: next to a Blocker, a small sample and an unrated KPI are not reasons", () => {
  const { overall, reasons, directional } = rate(
    {
      usableAnswerRate: share(1_000),
      chatShareOfAiCost: { status: "not_available", reason: "Test" },
    },
    { activeNotebooks: 1, attempts: { total: 1 } },
  );
  assert.equal(overall, "blocker");
  assert.equal(directional, true);
  assert.deepEqual(reasons, ["usableAnswerRate"]);
});

test("FR-BI-03: a value that would round onto a threshold gets enough decimals", () => {
  const decimals = (numerator, denominator) =>
    rate({ usableAnswerRate: share(numerator, denominator) }).ratings.usableAnswerRate.decimals;
  assert.equal(decimals(8_996), 2);
  assert.equal(decimals(899_999, 1_000_000), 4);
  assert.equal(decimals(9_000), 1);
  assert.equal(decimals(8_700), 1);
});
