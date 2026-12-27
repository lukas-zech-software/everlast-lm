#!/usr/bin/env node
/**
 * Reads the euro prices of the models on `dev` from Google's price list and saves them in `pricing/prices.json`
 * (FR-BI-02, D34, contracts/cli.md). The reports read only that file, so a report never changes its values later.
 *
 *   pnpm bi:prices
 */
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOG_SKUS, mergePrices, pricesFromCatalog } from "../pricing/catalog.mjs";
import { loadPrices, PriceError } from "../pricing/prices.mjs";
import { createCatalog, resolveAccessToken } from "./google-api.mjs";

const PRICE_FILE = fileURLToPath(new URL("../pricing/prices.json", import.meta.url));

async function readCatalog(catalog) {
  const lists = await Promise.all(
    Object.keys(CATALOG_SKUS).map((parent) => catalog.listSkus({ parent, currencyCode: "EUR" })),
  ).catch(() => {
    throw new PriceError("Google's price list cannot be read.");
  });
  return lists.flatMap(([skus]) => skus);
}

function describe({ model, service, validFrom, currency, ...entry }) {
  const amounts = ["input", "cachedInput", "output", "per1000Pages"]
    .filter((kind) => entry[kind] !== undefined)
    .map((kind) => `${kind} ${entry[kind]}`);
  return `  ${model ?? service}, from ${validFrom}: ${amounts.join(", ")} ${currency}`;
}

export async function runUpdatePricesCli(argv, deps = {}) {
  const {
    file = PRICE_FILE,
    now = new Date(),
    signIn = resolveAccessToken,
    createCatalog: connect = createCatalog,
    log = (line) => console.log(line),
    error: logError = (line) => console.error(line),
  } = deps;
  if (argv.length > 0) {
    logError("Usage: pnpm bi:prices (without options)");
    return 2;
  }
  try {
    const token = signIn();
    if (!token) {
      throw new PriceError("You are not signed in. Run: gcloud auth application-default login");
    }
    const list = loadPrices(JSON.parse(await readFile(file, "utf8")));
    const skus = await readCatalog(connect({ token }));
    const merged = loadPrices(
      mergePrices(list, pricesFromCatalog(skus, { readOn: now.toISOString().slice(0, 10) })),
    );
    const changed = merged.filter((entry) => !list.includes(entry));
    if (changed.length === 0) {
      log("No price has changed.");
      return 0;
    }
    await writeFile(file, `${JSON.stringify(merged, null, 2)}\n`);
    log("New prices per 1,000,000 tokens or 1,000 pages. Check them and commit the file:");
    for (const entry of changed) log(describe(entry));
    return 0;
  } catch (error) {
    const reason =
      error instanceof PriceError
        ? error.message
        : `An unexpected error occurred (${error?.name}).`;
    logError(`The price list was not changed. ${reason}`);
    return 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  process.exitCode = await runUpdatePricesCli(process.argv.slice(2));
}
