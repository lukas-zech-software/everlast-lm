import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import {
  CATALOG_SKUS,
  mergePrices,
  pricesFromCatalog,
} from "../../business-intelligence/pricing/catalog.mjs";
import { loadPrices, PriceError, priceFor } from "../../business-intelligence/pricing/prices.mjs";
import { runUpdatePricesCli } from "../../business-intelligence/scripts/update-prices.mjs";

const root = await mkdtemp(join(tmpdir(), "everlast-prices-"));
after(() => rm(root, { recursive: true, force: true }));

/** Prices per token or page in billionths of a euro, in the format of Google's price list. */
const NANOS = {
  "1C52-4B3A-E3E7": 1502,
  "59CA-8986-F33C": 150,
  "8C46-0EC8-54F9": 7512,
  "A078-09CB-E461": 300,
  "61D9-8ED5-A8CB": 30,
  "A841-F27B-EE62": 2504,
  "E4FB-7AE2-9CAE": 136,
  "7011-20A1-70DB": 9_105_499,
};
const seconds = (day) => String(Date.parse(day) / 1000);
function sku(skuId, nanos, { day = "2026-12-23", currencyCode = "EUR", ...changes } = {}) {
  return {
    skuId,
    description: `Entry ${skuId}`,
    pricingInfo: [
      {
        effectiveTime: { seconds: seconds(day), nanos: 0 },
        pricingExpression: {
          usageUnit: "count",
          tieredRates: [{ startUsageAmount: 0, unitPrice: { currencyCode, units: "0", nanos } }],
          ...changes,
        },
      },
    ],
  };
}
const catalog = (options) => Object.entries(NANOS).map(([id, nanos]) => sku(id, nanos, options));
const READ_ON = "2026-12-24";
const priceOn = (prices, what, day) => priceFor(prices, what, { currency: "EUR", day });
const FLASH = { model: "gemini-3.8-flash" };

test("FR-BI-02 (FR-009): list prices become euros per 1,000,000 tokens and per 1,000 pages", () => {
  const prices = loadPrices(pricesFromCatalog(catalog(), { readOn: READ_ON }));
  const { input, cachedInput, output, currency, validFrom } = priceOn(
    prices,
    { model: "gemini-3.5-flash-lite" },
    READ_ON,
  );
  assert.deepEqual(
    { input, cachedInput, output, currency, validFrom },
    {
      input: "0.3",
      cachedInput: "0.03",
      output: "2.504",
      currency: "EUR",
      validFrom: "2026-12-23",
    },
  );
  const embedding = priceOn(prices, { model: "gemini-embedding-001" }, READ_ON);
  assert.equal(embedding.input, "0.136");
  assert.ok(!("output" in embedding));
  assert.equal(
    priceOn(prices, { service: "document-recognition" }, READ_ON).per1000Pages,
    "9.105499",
  );
});

test("FR-BI-02 (FR-015): the promotion that the price list leaves out halves the price until 31 December", () => {
  const prices = pricesFromCatalog(catalog(), { readOn: READ_ON });
  const now = priceOn(prices, FLASH, "2026-12-31");
  const later = priceOn(prices, FLASH, "2027-01-01");
  assert.deepEqual([now.input, now.cachedInput, now.output], ["0.751", "0.075", "3.756"]);
  assert.deepEqual([later.input, later.cachedInput, later.output], ["1.502", "0.15", "7.512"]);
  assert.match(now.source, /50%.*2026-12-31/);
  assert.ok(!later.source.includes("50%"));
});

test("FR-BI-02: after the promotion there is only the full price", () => {
  const prices = pricesFromCatalog(catalog({ day: "2027-01-05" }), { readOn: "2027-01-06" });
  const flash = prices.filter(({ model }) => model === FLASH.model);
  assert.deepEqual(
    flash.map(({ input, validFrom }) => [input, validFrom]),
    [["1.502", "2027-01-05"]],
  );
});

test("FR-BI-02 (FR-009): each price names its entries in Google's price list and the date", () => {
  const { source } = priceOn(pricesFromCatalog(catalog(), { readOn: READ_ON }), FLASH, READ_ON);
  for (const text of ["1C52-4B3A-E3E7", "59CA-8986-F33C", "8C46-0EC8-54F9", READ_ON]) {
    assert.ok(source.includes(text), text);
  }
});

const INPUT = "A078-09CB-E461";
const replaceInput = (entry) => catalog().map((each) => (each.skuId === INPUT ? entry : each));
for (const [name, skus, reason] of [
  ["is missing", catalog().filter(({ skuId }) => skuId !== INPUT), /gemini-3\.5-flash-lite.*A078/],
  ["is in dollars", replaceInput(sku(INPUT, 330, { currencyCode: "USD" })), /EUR/],
  ["has another unit", replaceInput(sku(INPUT, 300, { usageUnit: "h" })), /unit/],
  [
    "depends on the amount",
    replaceInput(
      sku(INPUT, 300, {
        tieredRates: [0, 1000].map((startUsageAmount) => ({
          startUsageAmount,
          unitPrice: { currencyCode: "EUR", units: "0", nanos: 300 },
        })),
      }),
    ),
    /amount/,
  ],
]) {
  test(`FR-BI-02 (FR-016): a price that ${name} is an error, not a guess`, () => {
    assert.throws(
      () => pricesFromCatalog(skus, { readOn: READ_ON }),
      (error) => error instanceof PriceError && reason.test(error.message),
    );
  });
}

const flash = (validFrom, input, currency = "EUR") => ({
  ...FLASH,
  currency,
  input,
  source: "a test",
  validFrom,
});

test("FR-BI-02 (FR-009): older prices and dollar prices stay, and an unchanged price adds nothing", () => {
  const list = [
    flash("2026-12-01", "1", "USD"),
    flash("2026-12-01", "1"),
    flash("2027-01-01", "2"),
  ];
  assert.deepEqual(mergePrices(list, [flash("2026-12-20", "1"), flash("2027-01-01", "2")]), list);
  assert.deepEqual(mergePrices(list, [flash("2026-12-20", "1.1"), flash("2027-01-01", "2.2")]), [
    list[0],
    list[1],
    flash("2027-01-01", "2.2"),
    flash("2026-12-20", "1.1"),
  ]);
});

async function update({ content = "[]\n", skus = catalog(), ...deps } = {}) {
  const file = join(await mkdtemp(join(root, "run-")), "prices.json");
  await writeFile(file, content);
  const lines = [];
  const requests = [];
  const code = await runUpdatePricesCli([], {
    file,
    now: new Date(`${READ_ON}T10:00:00Z`),
    signIn: () => "fake-test-token",
    createCatalog: () => ({
      async listSkus(request) {
        requests.push(request);
        return [skus];
      },
    }),
    log: (line) => lines.push(line),
    error: (line) => lines.push(line),
    ...deps,
  });
  return { code, requests, output: lines.join("\n"), content: await readFile(file, "utf8") };
}

test("FR-BI-02: the command asks for euros and saves prices that the reports accept", async () => {
  const { code, requests, output, content } = await update();
  assert.equal(code, 0, output);
  assert.deepEqual(
    requests.map(({ parent, currencyCode }) => [parent, currencyCode]),
    Object.keys(CATALOG_SKUS).map((parent) => [parent, "EUR"]),
  );
  assert.equal(loadPrices(JSON.parse(content)).length, 5);
  assert.match(output, /gemini-3\.8-flash.*2027-01-01.*7\.512/);

  const again = await update({ content });
  assert.equal(again.content, content);
  assert.match(again.output, /No price has changed/);
});

for (const [name, deps, reason] of [
  ["a missing price", { skus: [] }, /has no entry/],
  ["a missing sign-in", { signIn: () => "" }, /gcloud auth application-default login/],
  [
    "a failed request",
    {
      createCatalog: () => ({
        listSkus: () => Promise.reject(new Error("fake-test-token leaked")),
      }),
    },
    /cannot be read/,
  ],
]) {
  test(`FR-BI-02 / NFR-SEC-01: ${name} leaves the price list as it was`, async () => {
    const { code, output, content } = await update(deps);
    assert.equal(code, 1);
    assert.match(output, reason);
    assert.ok(!output.includes("fake-test-token"));
    assert.equal(content, "[]\n");
  });
}
