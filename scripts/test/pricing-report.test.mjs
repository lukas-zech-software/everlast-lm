import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  parsePricingArgs,
  runPricingReportCli,
} from "../../business-intelligence/scripts/pricing-report.mjs";

import { aiSpan, googleApi, PLANTED, serverSpan, trace, usageEntry } from "./helpers/pricing.mjs";

const NOW = new Date("2026-12-23T12:00:00.000Z");
const root = await mkdtemp(join(tmpdir(), "everlast-pricing-"));
after(() => rm(root, { recursive: true, force: true }));
const newFolder = () => mkdtemp(join(root, "run-"));

/** Runs the command. Any network request or sign-in fails the test. */
async function run(argv, deps = {}) {
  const lines = [];
  const code = await runPricingReportCli(argv, {
    now: NOW,
    env: {},
    fetch: () => assert.fail("the command used the network"),
    signIn: () => assert.fail("the command signed in"),
    log: (line) => lines.push(line),
    error: (line) => lines.push(line),
    ...deps,
  });
  return { code, output: lines.join("\n") };
}
const readReport = async (parent) => {
  const [folder] = await readdir(parent);
  const [dataText, html] = await Promise.all(
    ["data.json", "report.html"].map((file) => readFile(join(parent, folder, file), "utf8")),
  );
  return { folder, dataText, data: JSON.parse(dataText), html };
};

// Options (contracts/cli.md) -----------------------------------------------------------------------------------

const period = (...argv) => parsePricingArgs(argv, NOW).period;

test("FR-BI-01: the default period is the last 7 full days", () => {
  assert.deepEqual(period(), { from: "2026-12-16", toExclusive: "2026-12-23", days: 7 });
});

test("FR-BI-01: periods of 1 and 90 days are accepted, up to yesterday", () => {
  assert.equal(period("--from", "2026-12-22", "--to", "2026-12-22").days, 1);
  assert.deepEqual(period("--from", "2026-09-24", "--to", "2026-12-22"), {
    from: "2026-09-24",
    toExclusive: "2026-12-23",
    days: 90,
  });
});

for (const [name, argv] of [
  ["91 days", ["--from", "2026-09-23", "--to", "2026-12-22"]],
  ["0 days", ["--from", "2026-12-22", "--to", "2026-12-21"]],
  ["today as the last day", ["--from", "2026-12-20", "--to", "2026-12-23"]],
  ["a start without an end", ["--from", "2026-12-20"]],
  ["an impossible date", ["--from", "2026-11-31", "--to", "2026-12-02"]],
  ["an unknown option", ["--label", "Real customers"]],
  ["a missing value", ["--project"]],
  ["--synthetic with a period", ["--synthetic", "--from", "2026-12-14", "--to", "2026-12-20"]],
  ["--synthetic with a project", ["--synthetic", "--project", "p"]],
]) {
  test(`FR-BI-03: ${name} is a wrong option (exit code 2)`, async () => {
    const parent = await newFolder();
    const { code, output } = await run([...argv, "--out", parent]);
    assert.equal(code, 2, output);
    assert.deepEqual(await readdir(parent), []);
  });
}

test("FR-BI-01: an empty or missing account file is a wrong option", async () => {
  const file = join(root, "accounts.txt");
  await writeFile(file, "\n  \n");
  assert.equal((await run(["--accounts", file])).code, 2);
  assert.equal((await run(["--accounts", join(root, "missing.txt")])).code, 2);
});

// Files --------------------------------------------------------------------------------------------------------

test("FR-BI-03: --synthetic creates the report offline and prints its rating", async () => {
  const parent = await newFolder();
  const { code, output } = await run(["--synthetic", "--out", parent]);
  assert.equal(code, 0, output);
  assert.match(output, /Watchlist/);
  assert.match(output, /report\.html/);
  const { folder, data, html } = await readReport(parent);
  assert.equal(folder, "2026-12-14_2026-12-20-synthetic-2026-12-23T12-00-00-000Z");
  assert.equal(data.label, "Synthetic data");
  assert.match(html, /Synthetic data/);
});

const KPIS = [
  "medianPerAccount",
  "top10AveragePerAccount",
  "medianPerNotebook",
  "top10AveragePerNotebook",
  "top10AccountShare",
  "top10NotebookShare",
  "usableAnswerRate",
  "aiCostPerAnswer",
  "aiCostPerAnswerLater",
  "unpaidCostShare",
  "fullCostPerAnswer",
  "chatShareOfAiCost",
  "documentsShare",
  "studioShare",
  "otherShare",
  "lowChatNotebooks",
  "lowChatCostShare",
  "chatAdoption",
  "oneAttempt",
  "twoToFourAttempts",
  "fiveOrMoreAttempts",
  "twoOrMoreAttempts",
  "twoOrMoreDays",
];
const RATED = new Set([
  "usableAnswerRate",
  "unpaidCostShare",
  "top10AccountShare",
  "chatShareOfAiCost",
  "chatAdoption",
  "twoOrMoreAttempts",
]);

test("FR-BI-03: data.json has every field and KPI of its contract", async () => {
  const parent = await newFolder();
  await run(["--synthetic", "--out", parent]);
  const { data } = await readReport(parent);
  assert.deepEqual(Object.keys(data).sort(), [
    "accounts",
    "costs",
    "createdAt",
    "kpis",
    "label",
    "limits",
    "notebooks",
    "period",
    "prices",
    "rating",
    "sample",
    "schemaVersion",
    "selection",
  ]);
  assert.equal(data.schemaVersion, 1);
  assert.deepEqual(data.period, { from: "2026-12-14", toExclusive: "2026-12-21", days: 7 });
  assert.deepEqual(Object.keys(data.kpis).sort(), KPIS.toSorted());
  for (const [name, kpi] of Object.entries(data.kpis)) {
    if (kpi.status === "available") {
      assert.equal(typeof kpi.value, "string", name);
      assert.ok(kpi.display && kpi.sample.count >= 0, name);
    } else {
      assert.ok(kpi.reason, name);
      assert.ok(!("value" in kpi), name);
    }
    assert.equal("rating" in kpi, RATED.has(name), name);
  }
  for (const field of [
    "currency",
    "groups",
    "cancelled",
    "notAssigned",
    "unknownAccount",
    "failedCalls",
    "hosting",
    "documentRecognition",
    "otherServices",
  ]) {
    assert.ok(field in data.costs, field);
  }
  // Money is decimal text, so that no digits are lost.
  assert.equal(data.costs.total, "7.3206");
  assert.equal(data.costs.groups.chat.cost, "4.5286");
  assert.equal(data.costs.cancelled, "0.025");
  assert.equal(data.costs.hosting.cost, "21");
  assert.equal(data.costs.documentRecognition.cost, "0.6");
  assert.equal(data.kpis.unpaidCostShare.value, "0.095923261391");
  assert.deepEqual(data.accounts[0], {
    label: "Account 1",
    attempts: { answered: 162, refused: 18, failed: 6 },
    days: 7,
  });
  assert.equal(data.notebooks.at(-1).label, "Notebook 40");
  assert.equal(data.prices.length, 4);
  for (const price of data.prices) assert.ok(price.source && price.validFrom);
});

test("FR-BI-03: two reports on the same data differ only in their creation time", async () => {
  const parent = await newFolder();
  await run(["--synthetic", "--out", parent]);
  await run(["--synthetic", "--out", parent], { now: new Date("2027-03-01T08:00:00Z") });
  const folders = await readdir(parent);
  assert.equal(folders.length, 2);
  const [first, second] = await Promise.all(
    folders.map(async (folder) =>
      JSON.parse(await readFile(join(parent, folder, "data.json"), "utf8")),
    ),
  );
  assert.notEqual(first.createdAt, second.createdAt);
  assert.deepEqual({ ...first, createdAt: "" }, { ...second, createdAt: "" });
});

test("FR-BI-03: an existing report folder is never changed", async () => {
  const parent = await newFolder();
  await run(["--synthetic", "--out", parent]);
  const before = await readReport(parent);
  const { code } = await run(["--synthetic", "--out", parent]);
  assert.equal(code, 1);
  assert.deepEqual(await readReport(parent), before);
});

test("FR-BI-03: a failure while writing leaves no partial report and keeps earlier ones", async () => {
  const parent = await newFolder();
  await mkdir(join(parent, "earlier"));
  await writeFile(join(parent, "earlier", "report.html"), "earlier");
  let writes = 0;
  const { code, output } = await run(["--synthetic", "--out", parent], {
    writeFile: async (...args) => {
      writes += 1;
      if (writes === 2) throw new Error("PLANTED-DETAIL disk full");
      return writeFile(...args);
    },
  });
  assert.equal(code, 1);
  assert.deepEqual(await readdir(parent), ["earlier"]);
  assert.equal(await readFile(join(parent, "earlier", "report.html"), "utf8"), "earlier");
  assert.ok(!output.includes("PLANTED-DETAIL"));
});

test("NFR-SEC-01 / SC-008: neither the files nor the messages contain internal data", async () => {
  const parent = await newFolder();
  const { output } = await run(["--synthetic", "--out", parent]);
  const { dataText, html } = await readReport(parent);
  // The built-in fonts are public files, and their encoded bytes can look like an ID.
  const page = html.replaceAll(/url\(data:font\/woff2;base64,[^)]*\)/g, "");
  for (const text of [output, dataText, page]) {
    assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-/i, "an internal ID");
    assert.doesNotMatch(text, /[0-9a-f]{32}/i, "a trace ID");
    assert.doesNotMatch(text, /[\w.]@[a-z]/i, "an email address");
    assert.ok(!text.includes("Synthetic question"), "a question");
  }
});

// Reports from `dev` (contracts/cli.md) ------------------------------------------------------------------------

const EUR = { currency: "EUR", source: "Test", validFrom: "2026-01-01" };
const EUR_PRICES = [
  { model: "model-a", input: "1", output: "4", ...EUR },
  { service: "document-recognition", per1000Pages: "10", ...EUR },
];
const PERIOD_ARGS = ["--from", "2026-12-14", "--to", "2026-12-20"];
const ACCOUNT = "9b2f61c4-0000-4000-8000-0000000000a1";
const OTHER_ACCOUNT = "9b2f61c4-0000-4000-8000-0000000000a2";
const NOTEBOOK = "9b2f61c4-0000-4000-8000-0000000000b1";
const TRACE = "4bf92f3577b34da6a3ce929d0e0e4736";

/** One answered attempt of each account, with the content that `dev` telemetry really has. */
function devApi(extra) {
  const start = "2026-12-15T10:00:00Z";
  const fields = [
    { account: ACCOUNT, notebook: NOTEBOOK, trace: TRACE },
    { account: OTHER_ACCOUNT, notebook: "notebook-2", trace: "trace-2" },
  ];
  return googleApi({
    entries: fields.map((field) => usageEntry({ time: start, ...field })),
    traces: fields.map(({ trace: id, notebook }) =>
      trace(id, serverSpan({ start }), aiSpan({ start, notebook, input: 1_000, output: 500 })),
    ),
    ...extra,
  });
}

/** Adds a billing export to the other Google APIs. */
function withBill(api, row) {
  const fetch = async (address, init = {}) => {
    const url = new URL(address);
    if (url.hostname !== "bigquery.googleapis.com") return api.fetch(address, init);
    api.requests.push({
      url,
      method: init.method ?? "GET",
      body: init.body && JSON.parse(init.body),
    });
    return url.pathname.endsWith("/queries")
      ? Response.json({ rows: [{ f: row.map((v) => ({ v })) }] })
      : Response.json({ location: "EU", schema: { fields: [{ name: "cost" }] } });
  };
  return { ...api, fetch };
}

async function runOnDev(argv, { api = devApi(), prices = EUR_PRICES, ...deps } = {}) {
  const parent = await newFolder();
  const result = await run([...argv, "--out", parent], {
    fetch: api.fetch,
    signIn: ({ projectId = "everlast-test" }) => ({ projectId, token: "fake-test-token" }),
    wait: async () => {},
    prices,
    ...deps,
  });
  return { ...result, parent, api };
}

test("FR-BI-03: a report from dev is labelled as simulated usage, on the page and in the data", async () => {
  const { code, output, parent } = await runOnDev(PERIOD_ARGS);
  assert.equal(code, 0, output);
  const { folder, data, html } = await readReport(parent);
  assert.match(folder, /^2026-12-14_2026-12-20-simulated-/);
  assert.equal(data.label, "Simulated usage");
  assert.match(html, /<span class="label">Simulated usage<\/span>/);
  assert.match(html, /<div class="print-label"[^>]*>Simulated usage<\/div>/);
  assert.ok(!html.includes("Synthetic"));
});

test("FR-BI-03: a report from dev says what was planned and what was measured", async () => {
  const { parent } = await runOnDev(PERIOD_ARGS);
  const { data, html } = await readReport(parent);
  const limits = data.limits.join(" ");
  assert.match(limits, /adoption, concentration and repeat use were planned/);
  assert.match(limits, /Answer rate and cost were measured/);
  assert.match(html, /adoption, concentration and repeat use were planned/);
});

test("FR-BI-02: a report from dev is in euros, and a dollar price cannot replace a euro price", async () => {
  const { parent } = await runOnDev(PERIOD_ARGS);
  const { data } = await readReport(parent);
  assert.equal(data.costs.currency, "EUR");
  assert.equal(data.kpis.aiCostPerAnswer.display, "€0.0030");

  const dollars = EUR_PRICES.map((price) => ({ ...price, currency: "USD" }));
  const stopped = await runOnDev(PERIOD_ARGS, { prices: dollars });
  assert.equal(stopped.code, 1);
  assert.match(stopped.output, /model-a/);
  assert.match(stopped.output, /EUR/);
  assert.deepEqual(await readdir(stopped.parent), []);

  const checkedIn = await runOnDev(PERIOD_ARGS, { prices: null });
  assert.equal(checkedIn.code, 1);
  assert.match(checkedIn.output, /model-a/);
});

test("FR-BI-01: only the listed accounts count, and the others are stated", async () => {
  const file = join(root, "simulated-accounts.txt");
  await writeFile(file, `${ACCOUNT}\n\n9b2f61c4-0000-4000-8000-0000000000a9\n`);
  const { parent } = await runOnDev([...PERIOD_ARGS, "--accounts", file]);
  const { data, html } = await readReport(parent);
  assert.equal(data.sample.attempts.total, 1);
  assert.deepEqual(data.selection, {
    limited: true,
    otherActiveAccounts: 1,
    inactiveListedAccounts: 1,
  });
  assert.match(html, /1 other active account was left out/);
  assert.match(html, /1 listed account was not active/);
});

test("FR-BI-02: hosting comes from the billing export, or is not available", async () => {
  const row = ["Cloud Run", "everlast-lm", "EUR", "2", "2026-12-20"];
  const billed = await runOnDev([...PERIOD_ARGS, "--billing-table", "billing.export"], {
    api: withBill(devApi(), row),
  });
  assert.equal(billed.code, 0, billed.output);
  const { data } = await readReport(billed.parent);
  assert.deepEqual(data.costs.hosting, { status: "available", cost: "2" });
  assert.equal(data.kpis.fullCostPerAnswer.display, "€1.0030");

  const fromEnvironment = await runOnDev(PERIOD_ARGS, {
    api: withBill(devApi(), row),
    env: { EVERLAST_BI_BILLING_TABLE: "billing.export" },
  });
  const second = await readReport(fromEnvironment.parent);
  assert.equal(second.data.costs.hosting.status, "available");

  const without = await readReport((await runOnDev(PERIOD_ARGS)).parent);
  assert.equal(without.data.kpis.fullCostPerAnswer.status, "not_available");
});

test("FR-BI-01..03: creating a report only reads", async () => {
  const row = ["Cloud Run", "everlast-lm", "EUR", "2", "2026-12-20"];
  const { api } = await runOnDev([...PERIOD_ARGS, "--billing-table", "billing.export"], {
    api: withBill(devApi(), row),
  });
  assert.equal(new Set(api.requests.map(({ url }) => url.hostname)).size, 4);
  for (const { url, method, body } of api.requests) {
    if (method === "GET") continue;
    assert.equal(method, "POST");
    if (url.href === "https://logging.googleapis.com/v2/entries:list") continue;
    assert.match(url.href, /^https:\/\/bigquery\.googleapis\.com\/.*\/queries$/);
    assert.match(body.query.trim(), /^SELECT\b/);
  }
});

test("NFR-SEC-01 / SC-008: a report from dev contains no ID and no content of the telemetry", async () => {
  const { output, parent } = await runOnDev(PERIOD_ARGS);
  const { dataText, html } = await readReport(parent);
  const failed = await runOnDev(PERIOD_ARGS, {
    api: devApi({ fail: () => new Response(PLANTED.answer, { status: 403 }) }),
  });
  assert.equal(failed.code, 1);
  const secrets = [...Object.values(PLANTED), ACCOUNT, NOTEBOOK, TRACE, "fake-test-token"];
  for (const text of [output, dataText, html, failed.output]) {
    for (const secret of secrets) assert.ok(!text.includes(secret), secret);
  }
});

test("FR-BI-01: incomplete data creates no report and names what is missing", async () => {
  const { code, output, parent } = await runOnDev(PERIOD_ARGS, {
    api: devApi({ traces: [], tokens: [] }),
  });
  assert.equal(code, 1);
  assert.match(output, /No report was created\. .*(AI calls|token)/);
  assert.deepEqual(await readdir(parent), []);
});

test("FR-BI-01: without a sign-in, the command says how to sign in", async () => {
  const { code, output } = await runOnDev(PERIOD_ARGS, {
    signIn: () => ({ projectId: "everlast-test", token: "" }),
  });
  assert.equal(code, 1);
  assert.match(output, /gcloud auth application-default login/);
});
