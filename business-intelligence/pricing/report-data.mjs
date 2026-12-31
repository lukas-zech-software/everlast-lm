/**
 * Builds the content of `data.json` (FR-BI-03, NFR-SEC-01, contracts/report-data.md): exact values as text, rounded
 * values for display, neutral labels and the stated limits. The page is created from this content only.
 */
import { formatCurrency } from "../scripts/html.mjs";
import { roundedPercent } from "./ratings.mjs";

const LABELS = {
  synthetic: "Synthetic data",
  simulated: "Simulated usage",
  guests: "Guest usage",
};
const VALUE_DECIMALS = 12;
const MONEY_UNIT = 1_000_000_000_000n;

/** `numerator / denominator` as decimal text, rounded half up. */
function decimalText(numerator, denominator, decimals = VALUE_DECIMALS) {
  const scale = 10n ** BigInt(decimals);
  const rounded = (numerator * scale * 2n + denominator) / (denominator * 2n);
  const digits = String(rounded).padStart(decimals + 1, "0");
  const fraction = digits.slice(-decimals).replace(/0+$/, "");
  return digits.slice(0, -decimals) + (fraction && `.${fraction}`);
}

const moneyText = (amount) => decimalText(amount, MONEY_UNIT);

function percentText(share, decimals) {
  const digits = String(roundedPercent(share, decimals)).padStart(decimals + 1, "0");
  return `${digits.slice(0, -decimals)}.${digits.slice(-decimals)}%`;
}

/** Value and display text of one KPI. */
function toText({ kind, numerator, denominator }, { currency, decimals = 1 }) {
  switch (kind) {
    case "share": {
      return {
        value: decimalText(numerator, denominator),
        display: percentText({ numerator, denominator }, decimals),
      };
    }
    case "money": {
      const value = decimalText(numerator, denominator * MONEY_UNIT);
      return { value, display: formatCurrency(value, currency, 4) };
    }
    default: {
      return {
        value: decimalText(numerator, denominator),
        display: decimalText(numerator, denominator, 1),
      };
    }
  }
}

function toKpi(kpi, rated, currency) {
  const rating = rated && { rating: rated.rating, readyAt: rated.readyAt };
  if (kpi.status !== "available") {
    return { status: "not_available", reason: kpi.reason, ...rating };
  }
  return {
    status: "available",
    ...toText(kpi, { currency, decimals: rated?.decimals }),
    sample: kpi.sample,
    ...(kpi.validFrom && { validFrom: kpi.validFrom }),
    ...rating,
  };
}

function toCosts(costs) {
  const mapValues = (object, change) =>
    Object.fromEntries(Object.entries(object).map(([key, value]) => [key, change(value)]));
  return {
    currency: costs.currency,
    total: moneyText(costs.total),
    groups: mapValues(costs.groups, ({ cost, features }) => ({
      cost: moneyText(cost),
      features: mapValues(features, moneyText),
    })),
    attempts: mapValues(costs.attempts, moneyText),
    cancelled: moneyText(costs.cancelled),
    notAssigned: moneyText(costs.notAssigned),
    unknownAccount: moneyText(costs.unknownAccount),
    failedCalls: costs.failedCalls,
    pricesValidUntil: costs.pricesValidUntil,
    hosting:
      costs.hosting.status === "available"
        ? { status: "available", cost: moneyText(costs.hosting.cost) }
        : costs.hosting,
    documentRecognition: {
      ...costs.documentRecognition,
      cost: moneyText(costs.documentRecognition.cost),
    },
    otherServices: costs.otherServices,
  };
}

const withLabels = (rows, name) =>
  rows.map(({ days, ...attempts }, index) => ({
    label: `${name} ${index + 1}`,
    attempts,
    days,
  }));

const SOURCE_LIMITS = {
  synthetic: "All data is synthetic. It tests the calculations and says nothing about customers.",
  simulated:
    "No customers are behind this data. It comes from our own tests of the application, so adoption, concentration and repeat use say nothing about demand. Answer rate and cost were measured, but only for the questions we asked.",
  guests:
    "The guests are fictional. Automated tests played them with invitations, fixed documents and fixed questions. Cost and answers were measured, but the use says nothing about real visitors or demand.",
};

function documentLimit({ kind, costs }) {
  if (kind === "guests") {
    return "Guests cannot use document recognition, so none is counted.";
  }
  const { calls, pagesPerCall } = costs.documentRecognition;
  return `Document recognition is an upper estimate for the whole environment: ${calls} ${calls === 1 ? "call" : "calls"} with ${pagesPerCall} pages each, the most one call can send.`;
}

function limitsOf({ kind, period, costs }) {
  return [
    SOURCE_LIMITS[kind],
    `The period covers ${period.days} ${period.days === 1 ? "day" : "days"}. It proves nothing about monthly behaviour or whether anyone is willing to pay.`,
    "AI cost uses list prices. It excludes taxes, discounts, staff, support and speech services.",
    "Chat sometimes replies with a question of its own. Such a reply counts as an answer.",
    "Hosting is an estimate for the whole environment. Chat carries the same share of it as of AI cost. Final amounts are only available for periods that ended at least 3 days ago.",
    ...(kind === "guests"
      ? [
          "The full cost per answer is an upper estimate. It includes hosting that our own use caused.",
        ]
      : []),
    documentLimit({ kind, costs }),
  ];
}

/**
 * @param {object} input
 * @param {ReturnType<typeof import("./kpis.mjs").calculateKpis>} input.result
 * @param {ReturnType<typeof import("./ratings.mjs").rateReport>} input.rating
 * @param {"synthetic" | "simulated" | "guests"} input.kind Decides the label, which nobody can choose
 * @param {{ from: string, toExclusive: string, days: number }} input.period
 * @param {Date} input.createdAt
 */
export function buildReportData({ result, rating, kind, period, createdAt }) {
  const { kpis, costs, sample, selection } = result;
  return {
    schemaVersion: 1,
    label: LABELS[kind],
    createdAt: createdAt.toISOString(),
    period,
    sample: { ...sample, directional: rating.directional },
    selection,
    rating: { overall: rating.overall, reasons: rating.reasons },
    kpis: Object.fromEntries(
      Object.entries(kpis).map(([name, kpi]) => [
        name,
        toKpi(kpi, rating.ratings[name], costs.currency),
      ]),
    ),
    costs: toCosts(costs),
    prices: result.prices,
    accounts: withLabels(result.accounts, "Account"),
    notebooks: withLabels(result.notebooks, "Notebook"),
    limits: limitsOf({ kind, period, costs }),
  };
}
