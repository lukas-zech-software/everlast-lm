/**
 * Turns Google's price list (Cloud Billing Catalog) into entries of `prices.json` (FR-BI-02, D34, research R6).
 * Calculation only, no input or output.
 */
import { PriceError } from "./prices.mjs";

const PAGES = "per1000Pages";
/** Prices apply per 1,000,000 tokens or per 1,000 pages. */
const amountOf = (kind) => (kind === PAGES ? 1_000n : 1_000_000n);

/**
 * The entries of Google's price list that apply to `dev`, by service. The bill of `dev` names the same entries.
 * Gemini runs on the `eu` endpoint, which Google lists as "Regional" (D23).
 */
export const CATALOG_SKUS = {
  // Vertex AI
  "services/C7E2-9256-1C43": [
    {
      model: "gemini-3.8-flash",
      skus: {
        input: "1C52-4B3A-E3E7",
        cachedInput: "59CA-8986-F33C",
        output: "8C46-0EC8-54F9",
      },
      // The price list contains the full price only. The bill subtracts the promotion as a separate credit.
      promotion: { percent: 50n, lastDay: "2026-12-31" },
    },
    {
      model: "gemini-3.5-flash-lite",
      skus: {
        input: "A078-09CB-E461",
        cachedInput: "61D9-8ED5-A8CB",
        output: "A841-F27B-EE62",
      },
    },
    { model: "gemini-embedding-001", skus: { input: "E4FB-7AE2-9CAE" } },
  ],
  // Document AI: "Number of pages processed by Doc AI Layout Parser for parsing"
  "services/D870-408D-92A6": [
    { service: "document-recognition", skus: { [PAGES]: "7011-20A1-70DB" } },
  ],
};

const utcDay = (time) => new Date(time).toISOString().slice(0, 10);
const nextDay = (day) => utcDay(Date.parse(day) + 86_400_000);

/** The current price of one token or page in billionths of a euro, and the day since when it applies. */
function readSku(sku, reject) {
  const { effectiveTime, pricingExpression } = sku?.pricingInfo?.at(-1) ?? {};
  if (!pricingExpression) reject("has no entry in Google's price list");
  const { usageUnit, tieredRates } = pricingExpression;
  if (usageUnit !== "count") reject(`has the unknown unit "${usageUnit}"`);
  if (tieredRates.length !== 1) reject("depends on the amount used");
  const { currencyCode, units = 0, nanos = 0 } = tieredRates[0].unitPrice;
  if (currencyCode !== "EUR") reject(`is in ${currencyCode} instead of EUR`);
  return {
    billionths: BigInt(units) * 1_000_000_000n + BigInt(nanos),
    since: utcDay(Number(effectiveTime.seconds) * 1000),
  };
}

/** Decimal text with at most six decimal places. */
function toDecimal(millionths) {
  const digits = String(millionths).padStart(7, "0");
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`.replace(/\.?0+$/, "");
}

function entriesOf({ skus: ids, promotion, ...what }, skus, readOn) {
  const name = what.model ?? what.service;
  const prices = Object.entries(ids).map(([kind, id]) => {
    const reject = (problem) => {
      throw new PriceError(`${name}: the price "${kind}" (${id}) ${problem}.`);
    };
    const sku = skus.find(({ skuId }) => skuId === id);
    return { kind, ...readSku(sku, reject) };
  });
  const since = prices
    .map((price) => price.since)
    .toSorted()
    .at(-1);
  const list = `Google Cloud Billing Catalog, ${Object.values(ids).join(", ")}, read on ${readOn}`;
  const entry = (validFrom, source, percent = 100n) => ({
    ...what,
    currency: "EUR",
    ...Object.fromEntries(
      prices.map(({ kind, billionths }) => [
        kind,
        toDecimal((billionths * amountOf(kind) * percent) / 100_000n),
      ]),
    ),
    source,
    validFrom,
  });
  if (!promotion || since > promotion.lastDay) return [entry(since, list)];
  const { percent, lastDay } = promotion;
  const reduced = `${list}, minus the promotion of ${percent}% until ${lastDay}, which the bill shows as a credit`;
  return [entry(since, reduced, 100n - percent), entry(nextDay(lastDay), list)];
}

/**
 * @param {object[]} skus entries of Google's price list in euros
 * @param {{ readOn: string }} options the UTC day on which they were read
 */
export function pricesFromCatalog(skus, { readOn }) {
  return Object.values(CATALOG_SKUS)
    .flat()
    .flatMap((what) => entriesOf(what, skus, readOn));
}

const KINDS = ["input", "cachedInput", "output", PAGES];
const isSamePrice = (a, b) => KINDS.every((kind) => a?.[kind] === b[kind]);
const isSameProduct = (a, b) =>
  a.model === b.model && a.service === b.service && a.currency === b.currency;

/** Adds changed prices. Older ones stay, because an older report still needs them. */
export function mergePrices(list, updates) {
  const merged = [...list];
  for (const update of updates) {
    const own = merged.filter((entry) => isSameProduct(entry, update));
    const current = own
      .filter(({ validFrom }) => validFrom <= update.validFrom)
      .toSorted((a, b) => (a.validFrom < b.validFrom ? -1 : 1))
      .at(-1);
    if (isSamePrice(current, update)) continue;
    if (current?.validFrom === update.validFrom) merged[merged.indexOf(current)] = update;
    else merged.push(update);
  }
  return merged;
}
