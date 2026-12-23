import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateKpis } from "../../business-intelligence/pricing/kpis.mjs";
import { promoWeek } from "../../business-intelligence/pricing/promo-week.mjs";
import { readDataset } from "../../business-intelligence/pricing/telemetry.mjs";
import { attempts, dataset, event, rounded } from "./helpers/pricing.mjs";

async function promoWeekKpis() {
  const { source, prices, currency, bill } = promoWeek();
  return calculateKpis({ dataset: await readDataset(source), prices, currency, bill });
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
