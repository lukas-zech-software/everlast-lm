import assert from "node:assert/strict";
import { test } from "node:test";
import { queryHosting } from "../../business-intelligence/scripts/google-api.mjs";

const LAST_DAY = "2026-12-20";
const row = (service, app, currency, cost, lastDay = LAST_DAY) => ({
  f: [service, app, currency, cost, lastDay].map((v) => ({ v })),
});

async function hosting(rows, { field = "cost", currency = "EUR" } = {}) {
  const requests = [];
  const fetch = async (url, { method, body }) => {
    requests.push({ url, method, body: body && JSON.parse(body) });
    return method === "GET"
      ? Response.json({ location: "EU", schema: { fields: [{ name: field }] } })
      : Response.json({ rows });
  };
  const bill = await queryHosting(fetch, {
    projectId: "everlast-test",
    token: "fake-test-token",
    billingTable: "billing.export",
    environment: "dev",
    period: { from: "2026-12-14", toExclusive: "2026-12-21", days: 7 },
    currency,
  });
  return { bill, query: requests[1].body };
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

for (const [field, gross] of [
  ["cost", /SUM\(cost\)/],
  ["BilledCost", /SUM\(BilledCost\) - .*x_Credits/],
]) {
  test(`FR-BI-02: the ${field} export is read for the exact period and before credits`, async () => {
    const { query } = await hosting(HOSTING, { field });
    assert.match(query.query, gross);
    assert.match(query.query, />= TIMESTAMP\(@from\)/);
    assert.match(query.query, /< TIMESTAMP\(@toExclusive\)/);
    assert.ok(!query.query.includes("CURRENT_TIMESTAMP"));
    const values = Object.fromEntries(
      query.queryParameters.map(({ name, parameterValue }) => [name, parameterValue.value]),
    );
    assert.deepEqual(values, {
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
