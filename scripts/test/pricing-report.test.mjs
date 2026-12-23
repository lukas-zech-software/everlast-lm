import assert from "node:assert/strict";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  parsePricingArgs,
  runPricingReportCli,
} from "../../business-intelligence/scripts/pricing-report.mjs";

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
  for (const text of [output, dataText, html]) {
    assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-/i, "an internal ID");
    assert.doesNotMatch(text, /[0-9a-f]{32}/i, "a trace ID");
    assert.doesNotMatch(text, /[\w.]@[a-z]/i, "an email address");
    assert.ok(!text.includes("Synthetic question"), "a question");
  }
});
