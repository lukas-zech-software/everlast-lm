import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import {
  loadPrices,
  pageCost,
  PriceError,
  priceFor,
  readPriceList,
  tokenCost,
} from "../../business-intelligence/pricing/prices.mjs";

const entry = (changes = {}) => ({
  model: "model-a",
  currency: "USD",
  input: "1.00",
  cachedInput: "0.10",
  output: "4.00",
  source: "Test",
  validFrom: "2026-12-01",
  ...changes,
});
const DOCUMENTS = {
  service: "document-recognition",
  currency: "USD",
  per1000Pages: "10.00",
  source: "Test",
  validFrom: "2026-12-01",
};
/** Money is counted in millionths of a millionth of a currency unit. */
const money = (text) => BigInt(Math.round(Number(text) * 1e6)) * 1_000_000n;
const find = (prices, model, day, currency = "USD") =>
  priceFor(prices, { model }, { currency, day });

test("FR-BI-02: 10,000 input tokens (2,000 cached) and 750 output tokens cost $0.0112", () => {
  const price = find(loadPrices([entry()]), "model-a", "2026-12-15");
  const tokens = { input: 10_000, cached: 2_000, output: 750 };
  assert.equal(tokenCost(price, tokens), money("0.0112"));
  // Reasoning tokens are part of output and have no price of their own.
  assert.equal(tokenCost(price, { ...tokens, reasoning: 500 }), money("0.0112"));
});

test("FR-BI-02: price 0 and six decimal places are accepted", () => {
  const [free] = loadPrices([entry({ input: "0", cachedInput: "0", output: "0.000001" })]);
  assert.equal(tokenCost(free, { input: 5, cached: 0, output: 1 }), 1n);
});

for (const [name, changes] of [
  ["a negative price", { input: "-1" }],
  ["seven decimal places", { input: "0.0000001" }],
  ["a price that is not text", { input: 1 }],
  ["a missing input price", { input: undefined }],
  ["a missing source", { source: "" }],
  ["a missing currency", { currency: undefined }],
  ["a missing start date", { validFrom: undefined }],
  ["an impossible start date", { validFrom: "2026-02-30" }],
  ["neither model nor service", { model: undefined }],
]) {
  test(`FR-BI-02: the price list rejects ${name}`, () => {
    assert.throws(() => loadPrices([entry(changes)]), PriceError);
  });
}

test("FR-BI-02: a second entry with the same model, currency and start date is rejected", () => {
  assert.throws(() => loadPrices([entry(), entry({ input: "2" })]), /model-a.*USD.*2026-12-01/);
  assert.equal(loadPrices([entry(), entry({ currency: "EUR" })]).length, 2);
  assert.throws(() => loadPrices([DOCUMENTS, DOCUMENTS]), PriceError);
});

test("FR-BI-02: model names match exactly", () => {
  const prices = loadPrices([entry()]);
  assert.throws(() => find(prices, "model-a-lite", "2026-12-15"), /model-a-lite/);
  assert.throws(() => find(prices, "model", "2026-12-15"), PriceError);
});

test("FR-BI-02: a kind of token without a price is missing, but only if it occurs", () => {
  const [embedding] = loadPrices([
    entry({ model: "embed", cachedInput: undefined, output: undefined }),
  ]);
  assert.equal(tokenCost(embedding, { input: 20_000, cached: 0, output: 0 }), money("0.02"));
  assert.throws(() => tokenCost(embedding, { input: 5, cached: 1, output: 0 }), /embed.*cached/);
  assert.throws(() => tokenCost(embedding, { input: 5, cached: 0, output: 1 }), /embed.*output/);
});

test("FR-BI-02: 4 document recognition calls of 15 pages at $10.00 per 1,000 pages cost $0.60", () => {
  const price = priceFor(
    loadPrices([DOCUMENTS]),
    { service: "document-recognition" },
    { currency: "USD", day: "2026-12-15" },
  );
  assert.equal(pageCost(price, 4 * 15), money("0.60"));
});

test("FR-BI-02: a call uses the price that applies on its day", () => {
  const prices = loadPrices([entry({ input: "2", validFrom: "2027-01-01" }), entry()]);
  assert.equal(find(prices, "model-a", "2026-12-31").input, "1.00");
  assert.equal(find(prices, "model-a", "2027-01-01").input, "2");
  assert.throws(() => find(prices, "model-a", "2026-11-30"), /model-a/);
});

test("FR-BI-02: a price in another currency is missing, and both currencies are named", () => {
  assert.throws(
    () => find(loadPrices([entry()]), "model-a", "2026-12-15", "EUR"),
    (error) => {
      assert.ok(error instanceof PriceError);
      assert.match(error.message, /model-a.*EUR.*USD/);
      return true;
    },
  );
});

test("FR-BI-02: the reviewed price list is valid and covers the deployed models in dollars", async () => {
  const file = new URL("../../business-intelligence/pricing/prices.json", import.meta.url);
  const prices = loadPrices(JSON.parse(await readFile(file, "utf8")));
  for (const model of ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-embedding-001"]) {
    assert.ok(find(prices, model, "2026-12-31"));
  }
  assert.equal(find(prices, "gemini-3.8-flash", "2026-12-31").output, "4.125");
  assert.equal(find(prices, "gemini-3.8-flash", "2027-01-01").output, "8.25");
});

test("FR-BI-02 (FR-009, FR-015): it also covers the deployed models and document recognition in euros", async () => {
  const prices = await readPriceList();
  const euros = { currency: "EUR", day: "2026-12-24" };
  for (const model of ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-embedding-001"]) {
    assert.ok(priceFor(prices, { model }, euros));
  }
  assert.ok(priceFor(prices, { service: "document-recognition" }, euros));
  const [now, later] = ["2026-12-31", "2027-01-01"].map((day) =>
    priceFor(prices, { model: "gemini-3.8-flash" }, { currency: "EUR", day }),
  );
  assert.equal(Number(later.output), 2 * Number(now.output));
});

test("FR-BI-02: the price list covers the models on dev from the first day of the CEO's report", async () => {
  const prices = await readPriceList();
  for (const model of ["gemini-3.8-flash", "gemini-3.5-flash-lite", "gemini-embedding-001"]) {
    assert.ok(find(prices, model, "2026-12-18", "EUR"), model);
  }
});
