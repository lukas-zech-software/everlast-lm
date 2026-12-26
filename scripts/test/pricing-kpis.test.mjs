import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateKpis } from "../../business-intelligence/pricing/kpis.mjs";
import { loadPrices, PriceError } from "../../business-intelligence/pricing/prices.mjs";
import { promoWeek } from "../../business-intelligence/pricing/promo-week.mjs";
import { readDataset } from "../../business-intelligence/pricing/telemetry.mjs";
import { attempts, call, dataset, documentCall, event, rounded } from "./helpers/pricing.mjs";

async function promoWeekKpis() {
  const { source, prices, currency, bill } = promoWeek();
  return calculateKpis({
    dataset: await readDataset(source),
    prices: loadPrices(prices),
    currency,
    bill,
  });
}

const usage = (events, accounts) =>
  calculateKpis({ dataset: dataset({ events }), prices: [], currency: "EUR", accounts });

const assertValues = (kpis, expected, decimals) => {
  for (const [name, value] of Object.entries(expected)) {
    assert.equal(rounded(kpis[name], decimals), value, name);
  }
};

// User Story 1 -------------------------------------------------------------------------------------------------

test("FR-BI-01 / SC-001: usage values of the promo week match the expected results", async () => {
  const { sample, kpis } = await promoWeekKpis();
  assert.deepEqual(sample, {
    activeAccounts: 20,
    activeNotebooks: 40,
    attempts: { total: 400, answered: 348, refused: 40, failed: 12 },
  });
  assertValues(
    kpis,
    {
      medianPerAccount: "6",
      top10AveragePerAccount: "150",
      medianPerNotebook: "3", // 1.5 would include the notebooks without attempts
      top10AveragePerNotebook: "90",
    },
    0,
  );
  assertValues(
    kpis,
    {
      top10AccountShare: "75.0",
      top10NotebookShare: "67.5",
      chatAdoption: "70.0",
      oneAttempt: "28.6",
      twoToFourAttempts: "35.7",
      fiveOrMoreAttempts: "35.7",
      twoOrMoreAttempts: "71.4",
      twoOrMoreDays: "53.6",
    },
    1,
  );
  assert.equal(kpis.medianPerAccount.sample.count, 14);
  assert.equal(kpis.medianPerNotebook.sample.count, 28);
  assert.equal(kpis.top10AccountShare.sample.groupSize, 2);
  assert.equal(kpis.top10NotebookShare.sample.groupSize, 3);
  assert.equal(kpis.chatAdoption.sample.count, 40);
});

test("FR-BI-01: the promo week's rows list attempts by outcome and days, without internal IDs", async () => {
  const { accounts, notebooks } = await promoWeekKpis();
  assert.equal(accounts.length, 20);
  assert.equal(notebooks.length, 40);
  assert.deepEqual(notebooks[0], { answered: 113, refused: 13, failed: 4, days: 7 });
  assert.deepEqual(accounts[0], { answered: 162, refused: 18, failed: 6, days: 7 });
});

for (const [count, groupSize] of [
  [1, 1],
  [10, 1],
  [11, 2],
]) {
  test(`FR-BI-01: the top 10% of ${count} accounts is a group of ${groupSize}`, () => {
    const events = Array.from({ length: count }, (_, i) =>
      event({ account: `a${i}`, notebook: `n${i}` }),
    );
    const { top10AccountShare } = usage(events).kpis;
    assert.equal(top10AccountShare.sample.groupSize, groupSize);
    assert.equal(rounded(top10AccountShare, 1), ((groupSize / count) * 100).toFixed(1));
  });
}

test("FR-BI-01: a tie at the edge of the top 10% keeps the group size and the share", () => {
  const events = Array.from({ length: 11 }, (_, i) =>
    attempts(i < 3 ? 4 : 1, { account: `a${i}`, notebook: `n${i}` }),
  ).flat();
  for (const order of [events, events.toReversed()]) {
    const { top10AccountShare } = usage(order).kpis;
    assert.equal(top10AccountShare.sample.groupSize, 2);
    assert.equal(rounded(top10AccountShare, 1), "40.0"); // 8 of 20
  }
});

test("FR-BI-01: a notebook with only refused attempts has used Chat", () => {
  const { kpis } = usage([
    event({ outcome: "refused" }),
    event({ action: "notebook.opened", notebook: "n2" }),
  ]);
  assert.equal(rounded(kpis.chatAdoption, 1), "50.0");
});

test("FR-BI-01: a notebook that was only deleted is not active", () => {
  const { sample } = usage([event({}), event({ action: "notebook.deleted", notebook: "n2" })]);
  assert.equal(sample.activeNotebooks, 1);
});

test("FR-BI-01: attempts of one account are added up across its notebooks", () => {
  const { kpis } = usage([
    ...attempts(3, { notebook: "n1" }),
    ...attempts(4, { notebook: "n2" }),
    event({ account: "a2", notebook: "n3" }),
  ]);
  assert.equal(rounded(kpis.top10AveragePerAccount, 0), "7");
  assert.equal(rounded(kpis.medianPerAccount, 0), "4");
  assert.equal(rounded(kpis.medianPerNotebook, 0), "3");
});

test("FR-BI-01: attempts outside the period change nothing", () => {
  const { sample } = usage([
    event({}),
    event({ at: "2026-12-13T23:59:59Z", notebook: "n2" }),
    event({ at: "2026-12-21T00:00:00Z", notebook: "n3" }),
  ]);
  assert.equal(sample.attempts.total, 1);
  assert.equal(sample.activeNotebooks, 1);
});

test("FR-BI-01: without attempts, adoption is 0.0% and the other usage values are not available", () => {
  const events = Array.from({ length: 5 }, (_, i) =>
    event({ action: "notebook.opened", notebook: `n${i}` }),
  );
  const { sample, kpis } = usage(events);
  assert.equal(sample.activeNotebooks, 5);
  assert.equal(rounded(kpis.chatAdoption, 1), "0.0");
  for (const name of [
    "medianPerAccount",
    "top10AveragePerAccount",
    "medianPerNotebook",
    "top10AveragePerNotebook",
    "top10AccountShare",
    "top10NotebookShare",
    "oneAttempt",
    "twoToFourAttempts",
    "fiveOrMoreAttempts",
    "twoOrMoreAttempts",
    "twoOrMoreDays",
  ]) {
    assert.equal(kpis[name].status, "not_available", name);
    assert.ok(kpis[name].reason, name);
  }
});

test("FR-BI-01: an account list limits every usage value and counts who is left out or inactive", () => {
  const listed = Array.from({ length: 20 }, (_, i) => `a${i}`);
  const events = [...listed, "other-1", "other-2"].flatMap((account, i) =>
    attempts(account.startsWith("other") ? 50 : 1, { account, notebook: `n${i}` }),
  );
  const everything = usage(events);
  assert.deepEqual(everything.selection, {
    limited: false,
    otherActiveAccounts: 0,
    inactiveListedAccounts: 0,
  });

  const limited = usage(events, [...listed, "unknown-account"]);
  assert.deepEqual(limited.selection, {
    limited: true,
    otherActiveAccounts: 2,
    inactiveListedAccounts: 1,
  });
  assert.equal(limited.sample.activeAccounts, 20);
  assert.equal(limited.sample.activeNotebooks, 20);
  assert.equal(limited.sample.attempts.total, 20);
  assert.equal(rounded(limited.kpis.top10AccountShare, 1), "10.0");
  assert.equal(limited.accounts.length, 20);
});

// User Story 2 -------------------------------------------------------------------------------------------------

const PRICE = { currency: "EUR", source: "Test", validFrom: "2026-12-01" };
/** 1 token of input costs 1, of cached input 0.1 and of output 4 millionths of a euro. */
const MODEL_A = { model: "model-a", input: "1", cachedInput: "0.1", output: "4", ...PRICE };
const MODEL_B = { model: "model-b", input: "2", cachedInput: "0.2", output: "8", ...PRICE };
const PAGES = { service: "document-recognition", per1000Pages: "10", ...PRICE };
/** Input tokens of model-a that cost this many millionths of a euro. */
const euros = (millionths) => BigInt(millionths) * 1_000_000n;

const cost = (records, { prices = [MODEL_A], ...options } = {}) =>
  calculateKpis({
    dataset: dataset(records),
    prices: loadPrices(prices),
    currency: "EUR",
    ...options,
  });

test("FR-BI-02 / SC-001: cost values of the promo week match the expected results", async () => {
  const { kpis, costs } = await promoWeekKpis();
  // Known mistakes: $0.0149 charges cached tokens twice, $0.0117 ignores refused and failed attempts.
  assertValues(kpis, { aiCostPerAnswer: "0.0129", fullCostPerAnswer: "0.0503" }, 4);
  assertValues(
    kpis,
    {
      usableAnswerRate: "87.0",
      unpaidCostShare: "9.6",
      chatShareOfAiCost: "61.9",
      documentsShare: "15.6",
      studioShare: "22.1",
      otherShare: "0.4",
      lowChatCostShare: "10.3",
    },
    1,
  );
  assertValues(kpis, { lowChatNotebooks: "17" }, 0);
  assert.equal(kpis.aiCostPerAnswerLater.status, "not_available");
  assert.equal(costs.pricesValidUntil, null);
  assert.equal(costs.cancelled, euros(25_000));
  assert.equal(costs.notAssigned, 0n);
  assert.equal(costs.total, euros(7_320_600));
  assert.deepEqual(costs.documentRecognition, {
    calls: 4,
    pagesPerCall: 15,
    cost: euros(600_000),
    upperEstimate: true,
  });
});

test("FR-BI-02 / SC-004: the four groups add up exactly to total AI cost", async () => {
  const { costs } = await promoWeekKpis();
  const groups = Object.values(costs.groups);
  assert.equal(
    groups.reduce((sum, group) => sum + group.cost, 0n),
    costs.total,
  );
  for (const group of groups) {
    const features = Object.values(group.features).reduce((sum, value) => sum + value, 0n);
    assert.equal(features, group.cost);
  }
});

test("FR-BI-02: notes assistant calls belong to their attempt and to Chat", () => {
  const { costs, kpis } = cost({
    events: [event({ outcome: "refused", trace: "t1" }), event({ trace: "t2" })],
    aiCalls: [
      call({ feature: "notes_assistant", trace: "t1", input: 100 }),
      call({ feature: "code_execution", trace: "t2", input: 300 }),
    ],
  });
  assert.equal(costs.groups.chat.cost, euros(400));
  assert.equal(rounded(kpis.unpaidCostShare, 1), "25.0");
});

test("FR-BI-02: follow-ups belong to the latest earlier answer in the same notebook", () => {
  const followUps = (at, fields = {}) => call({ feature: "follow_ups", at, input: 10, ...fields });
  const { costs } = cost({
    events: [
      event({ at: "2026-12-15T10:00:00Z" }),
      event({ at: "2026-12-15T10:05:00Z", outcome: "refused" }),
      event({ at: "2026-12-15T10:06:00Z", notebook: "n2" }),
    ],
    aiCalls: [
      followUps("2026-12-15T10:05:10Z"),
      followUps("2026-12-15T09:00:00Z"),
      followUps("2026-12-15T11:00:00Z", { notebook: "n3" }),
    ],
  });
  assert.equal(costs.attempts.answered, euros(10));
  assert.equal(costs.attempts.refused, 0n);
  assert.equal(costs.notAssigned, euros(20));
  assert.equal(costs.groups.chat.cost, euros(30));
});

test("FR-BI-02: follow-ups after midnight stay on the day of their answer, at both ends of the period", () => {
  const { costs } = cost({
    events: [
      event({ at: "2026-12-13T23:59:59Z", notebook: "before" }),
      event({ at: "2026-12-20T23:59:59Z", notebook: "last" }),
    ],
    aiCalls: [
      call({ feature: "follow_ups", at: "2026-12-14T00:00:05Z", notebook: "before", input: 7 }),
      call({ feature: "follow_ups", at: "2026-12-21T00:00:05Z", notebook: "last", input: 5 }),
    ],
  });
  assert.equal(costs.total, euros(5));
  assert.equal(costs.attempts.answered, euros(5));
});

test("FR-BI-02: an attempt belongs to the day on which it was recorded, with all its calls", () => {
  const { costs } = cost({
    events: [
      event({ at: "2026-12-14T00:00:03Z", trace: "first" }),
      event({ at: "2026-12-21T00:00:03Z", trace: "after" }),
    ],
    aiCalls: [
      call({ at: "2026-12-13T23:59:55Z", trace: "first", input: 3 }),
      call({ at: "2026-12-20T23:59:55Z", trace: "after", input: 9 }),
    ],
  });
  assert.equal(costs.attempts.answered, euros(3));
  assert.equal(costs.total, euros(3));
  assert.equal(costs.cancelled, 0n);
});

test("FR-BI-02: chat calls without an event are cancelled if the request finished, else not assigned", () => {
  const { costs, kpis } = cost({
    events: [event({ trace: "t1" })],
    aiCalls: [
      call({ trace: "t1", input: 100 }),
      call({ trace: "t2", input: 20 }),
      call({ trace: "t3", input: 3, finished: false }),
    ],
  });
  assert.equal(costs.cancelled, euros(20));
  assert.equal(costs.notAssigned, euros(3));
  assert.equal(costs.groups.chat.cost, euros(123));
  assert.equal(rounded(kpis.aiCostPerAnswer, 6), "0.000100");
  assert.equal(rounded(kpis.unpaidCostShare, 1), "0.0");
});

test("FR-BI-02: an attempt that fails before any AI call costs 0", () => {
  const { costs, kpis } = cost({
    events: [event({ trace: "t1" }), event({ trace: "t2", outcome: "failed" })],
    aiCalls: [call({ trace: "t1", input: 100 })],
  });
  assert.equal(costs.attempts.failed, 0n);
  assert.equal(rounded(kpis.usableAnswerRate, 1), "50.0");
});

test("FR-BI-02: an unlisted feature appears under Other by name", () => {
  const { costs } = cost({
    aiCalls: [
      call({ feature: "podcast", input: 5 }),
      call({ feature: "overview", input: 1 }),
      call({ feature: "quiz", input: 2 }),
      call({ feature: "source_guide", input: 3 }),
    ],
  });
  assert.deepEqual(costs.groups.other, {
    cost: euros(6),
    features: { podcast: euros(5), overview: euros(1) },
  });
  assert.deepEqual(costs.groups.studio.features, { quiz: euros(2) });
  assert.deepEqual(costs.groups.documents.features, { source_guide: euros(3) });
});

// Missing and mixed data ---------------------------------------------------------------------------------------

test("FR-BI-02 / SC-002: a missing price stops the calculation and names every model", () => {
  const records = {
    aiCalls: [
      call({ input: 1 }),
      call({ model: "no-price", input: 1 }),
      call({ model: "model-b", input: 1 }),
    ],
  };
  const prices = [MODEL_A, { ...MODEL_B, currency: "USD" }];
  assert.throws(
    () => cost(records, { prices }),
    (error) => {
      assert.ok(error instanceof PriceError);
      assert.match(error.message, /no-price/);
      assert.match(error.message, /model-b.*EUR.*USD/);
      return true;
    },
  );
});

test("FR-BI-02: unused prices in another currency change nothing", () => {
  const records = { aiCalls: [call({ input: 1 })] };
  const other = { ...MODEL_A, currency: "USD", input: "9" };
  assert.deepEqual(cost(records, { prices: [other, MODEL_A] }), cost(records));
  assert.deepEqual(
    cost(records, { prices: [other, MODEL_A] }).prices.map(({ currency }) => currency),
    ["EUR"],
  );
});

test("FR-BI-02: document recognition needs a price only if there is a call", () => {
  const withCalls = { documentCalls: [documentCall(), documentCall()] };
  assert.throws(() => cost(withCalls), /[Dd]ocument recognition/);
  const { costs, kpis } = cost(withCalls, { prices: [PAGES] });
  assert.equal(costs.documentRecognition.cost, euros(300_000));
  assert.equal(costs.groups.documents.cost, euros(300_000));
  assert.equal(rounded(kpis.documentsShare, 1), "100.0");
  assert.deepEqual(cost({}).costs.documentRecognition, {
    calls: 0,
    pagesPerCall: 15,
    cost: 0n,
    upperEstimate: true,
  });
});

test("FR-BI-02: without a bill, only hosting and the full cost are not available", () => {
  const records = {
    events: [event({ trace: "t1" })],
    aiCalls: [call({ trace: "t1", input: 100 }), call({ feature: "report", input: 100 })],
  };
  const { kpis, costs } = cost(records);
  assert.equal(costs.hosting.status, "not_available");
  assert.equal(kpis.fullCostPerAnswer.status, "not_available");
  assert.equal(kpis.fullCostPerAnswer.reason, costs.hosting.reason);
  assert.equal(rounded(kpis.chatShareOfAiCost, 1), "50.0");
  assert.equal(rounded(kpis.aiCostPerAnswer, 6), "0.000100");

  const bill = { hosting: { status: "available", amount: "0.001" }, otherServices: ["Networking"] };
  const billed = cost(records, { bill });
  assert.equal(rounded(billed.kpis.fullCostPerAnswer, 6), "0.000600");
  assert.deepEqual(billed.costs.otherServices, ["Networking"]);
});

test("FR-BI-02: without an answer there is no cost per answer", () => {
  const { kpis } = cost({
    events: [event({ trace: "t1", outcome: "refused" })],
    aiCalls: [call({ trace: "t1", input: 100 })],
  });
  for (const name of ["aiCostPerAnswer", "aiCostPerAnswerLater", "fullCostPerAnswer"]) {
    assert.equal(kpis[name].status, "not_available", name);
  }
  assert.equal(rounded(kpis.unpaidCostShare, 1), "100.0");
});

test("FR-BI-02: the next later price date is used and shown, also for a model outside Chat", () => {
  const records = {
    events: [event({ trace: "t1" })],
    aiCalls: [
      call({ trace: "t1", input: 100 }),
      call({ trace: "t1", feature: "code_execution", model: "model-b", input: 100 }),
    ],
  };
  const prices = [
    { ...MODEL_A, validFrom: "2026-12-16", input: "5" }, // within the period, so not later
    MODEL_A,
    { ...MODEL_A, validFrom: "2027-02-01", input: "9" },
    MODEL_B,
    { ...MODEL_B, validFrom: "2027-01-01", input: "4" },
    { ...MODEL_B, validFrom: "2026-12-22", currency: "USD" },
  ];
  const { kpis, costs } = cost(records, { prices });
  assert.equal(costs.pricesValidUntil, "2026-12-31");
  assert.equal(rounded(kpis.aiCostPerAnswer, 6), "0.000300");
  assert.equal(kpis.aiCostPerAnswerLater.validFrom, "2027-01-01");
  assert.equal(rounded(kpis.aiCostPerAnswerLater, 6), "0.000900"); // 100 x 5 + 100 x 4
});

test("FR-BI-02: failed AI calls are counted and need no price", () => {
  const { costs } = cost({
    aiCalls: [
      call({ model: "no-price", failed: true }),
      call({ failed: true, at: "2026-12-13T23:30:00Z" }),
    ],
  });
  assert.equal(costs.failedCalls, 1);
  assert.equal(costs.total, 0n);
});

test("FR-BI-02: an account list limits token values, but not document recognition", () => {
  const records = {
    events: [
      event({ trace: "t1", notebook: "n1", account: "listed" }),
      event({ trace: "t2", notebook: "n2", account: "other" }),
    ],
    aiCalls: [
      call({ trace: "t1", notebook: "n1", input: 100 }),
      call({ trace: "t2", notebook: "n2", input: 1_000, model: "no-price" }),
      call({ notebook: "n9", feature: "overview", input: 7 }),
    ],
    documentCalls: [documentCall()],
  };
  const { costs, kpis } = cost(records, { prices: [MODEL_A, PAGES], accounts: ["listed"] });
  assert.equal(costs.groups.chat.cost, euros(100));
  assert.equal(costs.groups.other.cost, 0n);
  assert.equal(costs.unknownAccount, euros(7));
  assert.equal(costs.documentRecognition.cost, euros(150_000));
  assert.equal(costs.total, euros(150_100));
  assert.equal(rounded(kpis.aiCostPerAnswer, 6), "0.000100");
});

test("FR-BI-02: without an account list, calls in a notebook without events are included", () => {
  const { costs } = cost({ aiCalls: [call({ notebook: "n9", feature: "overview", input: 7 })] });
  assert.equal(costs.groups.other.cost, euros(7));
  assert.equal(costs.unknownAccount, 0n);
});

test("FR-BI-02: without AI cost, the shares of AI cost are not available", () => {
  const { kpis } = cost({ events: [event({})] });
  for (const name of [
    "chatShareOfAiCost",
    "documentsShare",
    "unpaidCostShare",
    "lowChatCostShare",
  ]) {
    assert.equal(kpis[name].status, "not_available", name);
  }
});
