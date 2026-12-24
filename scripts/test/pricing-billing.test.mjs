import assert from "node:assert/strict";
import { test } from "node:test";
import { queryHosting } from "../../business-intelligence/scripts/google-api.mjs";
import { bigQueryStub, HOSTING_COLUMNS } from "./helpers/bigquery.mjs";

const LAST_DAY = "2026-12-20";
const row = (service, app, currency, cost, lastDay = LAST_DAY) => [
  service,
  app,
  currency,
  cost,
  lastDay,
];

async function hosting(rows, { currency = "EUR", ...options } = {}) {
  const stub = await bigQueryStub({ columns: HOSTING_COLUMNS, rows, ...options });
  const access = { projectId: "everlast-test", token: "fake-test-token" };
  const bill = await queryHosting(stub.createBigQuery(access), {
    projectId: "everlast-test",
    billingTable: "billing.export",
    environment: "dev",
    period: { from: "2026-12-14", toExclusive: "2026-12-21", days: 7 },
    currency,
  });
  return { bill, stub };
}

const HOSTING = [
  row("Cloud Run", "everlast-lm", "EUR", "1.25"),
  row("Cloud SQL", "everlast-lm", "EUR", "19.75"),
];

test("FR-BI-02: labelled services are hosting, without AI and document recognition", async () => {
  const { bill } = await hosting([
    ...HOSTING,
    row("Vertex AI", "everlast-lm", "EUR", "3"),
    row("Vertex AI", null, "EUR", "4"),
    row("Cloud Document AI", "everlast-lm", "EUR", "5"),
    row("Cloud Logging", null, "EUR", "0.5"),
    row("Networking", "another-app", "EUR", "7"),
    row("Artifact Registry", null, "EUR", "0"),
  ]);
  assert.deepEqual(bill, {
    hosting: { status: "available", amount: "21" },
    currency: "EUR",
    otherServices: ["Cloud Logging", "Networking"],
  });
});

test("FR-BI-02 (FR-014): database, servers and storage count as hosting without a label, but not for another app", async () => {
  const { bill } = await hosting([
    row("Cloud SQL", "everlast-lm", "EUR", "6.25"),
    row("Cloud SQL", null, "EUR", "0.5"),
    row("Cloud Run", null, "EUR", "1.25"),
    row("Cloud Storage", null, "EUR", "0.01"),
    row("Cloud Run", "another-app", "EUR", "9"),
    row("Cloud DNS", null, "EUR", "0.04"),
  ]);
  assert.deepEqual(bill.hosting, { status: "available", amount: "8.01" });
  assert.deepEqual(bill.otherServices, ["Cloud Run", "Cloud DNS"]);
});

for (const [field, gross] of [
  ["cost", /SUM\(cost\)/],
  ["BilledCost", /SUM\(BilledCost\) - .*x_Credits/],
]) {
  test(`FR-BI-02: the ${field} export is read for the exact period and before credits`, async () => {
    const { stub } = await hosting(HOSTING, { field });
    const { query, parameters, location } = stub.query();
    assert.match(query, gross);
    assert.match(query, />= TIMESTAMP\(@from\)/);
    assert.match(query, /< TIMESTAMP\(@toExclusive\)/);
    assert.ok(!query.includes("CURRENT_TIMESTAMP"));
    assert.equal(location, "EU");
    assert.deepEqual(parameters, {
      from: "2026-12-14",
      toExclusive: "2026-12-21",
      projectId: "everlast-test",
      environment: "dev",
    });
  });
}

for (const [name, rows, currency, reason] of [
  ["without any entry", [], "EUR", /no entry/],
  [
    "without an entry for the last day",
    [row("Cloud SQL", "everlast-lm", "EUR", "19", "2026-12-19")],
    "EUR",
    /2026-12-20/,
  ],
  ["in another currency", HOSTING, "USD", /EUR.*USD/],
  ["in two currencies", [...HOSTING, row("Cloud Run", "everlast-lm", "USD", "1")], "EUR", /USD/],
]) {
  test(`FR-BI-02: hosting is not available for a bill ${name}`, async () => {
    const { bill } = await hosting(rows, { currency });
    assert.equal(bill.hosting.status, "not_available");
    assert.match(bill.hosting.reason, reason);
  });
}

test("FR-BI-02: the owner's sign-in and project are used", async () => {
  const { stub } = await hosting(HOSTING);
  for (const { headers } of stub.requests) {
    assert.equal(headers.authorization, "Bearer fake-test-token");
    assert.equal(headers["x-goog-user-project"], "everlast-test");
  }
});

test("FR-BI-02 (FR-018): a slow billing query is read when it is finished", async () => {
  const { bill, stub } = await hosting(HOSTING, { unfinished: 2 });
  assert.deepEqual(bill.hosting, { status: "available", amount: "21" });
  assert.equal(stub.requests.filter(({ path }) => path.includes("/queries/")).length, 3);
});

test("FR-BI-02 (FR-018): a query that BigQuery stops is an error, not an empty bill", async () => {
  await assert.rejects(hosting(HOSTING, { failure: "Job timed out" }), /timed out/);
  const { stub } = await hosting(HOSTING);
  const { body } = stub.requests.find(({ method }) => method === "POST");
  assert.equal(Number(body.configuration.jobTimeoutMs), 300_000);
});
