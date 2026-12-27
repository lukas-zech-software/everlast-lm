/**
 * The price list of both local reports (FR-BI-02, D34, research R6 and R7).
 *
 * Money is calculated in whole numbers, as millionths of a millionth of a currency unit (`BigInt`): prices have at most
 * six decimal places and apply per 1,000,000 tokens, so one token always costs a whole number.
 */
import { readFile } from "node:fs/promises";

const DECIMAL = /^\d+(?:\.\d{1,6})?$/;
const TOKEN_KINDS = { input: "input", cachedInput: "cached input", output: "output" };

/** A price is missing or wrong. The message names models and currencies only, so it is safe to show. */
export class PriceError extends Error {}

const nameOf = ({ model, service }) => model ?? service;

/** Millionths of a currency unit. */
function toMillionths(decimal) {
  const [whole, fraction = ""] = decimal.split(".");
  return BigInt(whole + fraction.padEnd(6, "0"));
}

function isUtcDate(text) {
  const time = Date.parse(`${text}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().startsWith(text);
}

function checkEntry(entry) {
  const name = nameOf(entry);
  const reject = (problem) => {
    throw new PriceError(`Price list, ${name ?? "entry without a name"}: ${problem}.`);
  };
  if (!entry.model === !entry.service) reject("needs either a model or a service");
  if (!/^[A-Z]{3}$/.test(entry.currency ?? "")) reject("the currency is missing");
  if (!entry.source) reject("the source is missing");
  if (!isUtcDate(entry.validFrom ?? "")) reject("the start date is missing or wrong");
  const kinds = entry.model ? Object.keys(TOKEN_KINDS) : ["per1000Pages"];
  const [required, ...optional] = kinds;
  if (entry[required] === undefined) reject(`the price "${required}" is missing`);
  for (const kind of [
    required,
    ...optional.filter((optionalKind) => entry[optionalKind] !== undefined),
  ]) {
    if (typeof entry[kind] !== "string" || !DECIMAL.test(entry[kind])) {
      reject(`the price "${kind}" must be text, 0 or higher, with at most six decimal places`);
    }
  }
}

/** Checks the entries of `prices.json`. */
export function loadPrices(entries) {
  const seen = new Set();
  for (const entry of entries) {
    checkEntry(entry);
    const key = `${nameOf(entry)}, ${entry.currency}, ${entry.validFrom}`;
    if (seen.has(key)) throw new PriceError(`Price list: there are two entries for ${key}.`);
    seen.add(key);
  }
  return entries;
}

/** The checked-in price list. */
export async function readPriceList() {
  return loadPrices(JSON.parse(await readFile(new URL("prices.json", import.meta.url), "utf8")));
}

/**
 * The entry that applies on a UTC day.
 * @param {{ model?: string, service?: string }} what matched exactly, never by similarity
 * @param {{ currency: string, day: string }} when
 */
export function priceFor(prices, what, { currency, day }) {
  const name = nameOf(what);
  const entries = prices.filter((entry) => nameOf(entry) === name);
  const own = entries.filter((entry) => entry.currency === currency);
  const valid = own
    .filter(({ validFrom }) => validFrom <= day)
    .toSorted((a, b) => (a.validFrom < b.validFrom ? 1 : -1));
  if (valid.length > 0) return valid[0];

  const others = [...new Set(entries.map((entry) => entry.currency))].join(", ");
  let detail = "";
  if (own.length > 0) detail = " for every day of the period";
  else if (others) detail = `, only in ${others}`;
  const label = what.service ? "Document recognition" : (name ?? "A model without a name");
  throw new PriceError(`${label} has no price in ${currency}${detail}.`);
}

/** Cost of one call. Input includes cached tokens, and output includes reasoning tokens. */
export function tokenCost(price, { input, cached, output }) {
  const tokens = { input: input - cached, cachedInput: cached, output };
  let cost = 0n;
  for (const [kind, count] of Object.entries(tokens)) {
    if (count === 0) continue;
    if (price[kind] === undefined) {
      throw new PriceError(`${price.model} has no price for ${TOKEN_KINDS[kind]} tokens.`);
    }
    cost += BigInt(count) * toMillionths(price[kind]);
  }
  return cost;
}

/** Cost of document recognition, whose price applies per 1,000 pages. */
export const pageCost = (price, pages) => BigInt(pages) * toMillionths(price.per1000Pages) * 1_000n;
