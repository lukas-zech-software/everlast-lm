/**
 * Rates the six KPIs and the whole report (FR-BI-03, D34). Compares by multiplication, so that a value exactly on a
 * threshold is never moved by rounding (research R7).
 */
const MIN_NOTEBOOKS = 30;
const MIN_ATTEMPTS = 200;
const MAX_DECIMALS = 6;

/** Limits in percent. Without `watchlist`, a KPI can never be a Blocker. */
const THRESHOLDS = {
  usableAnswerRate: { better: "higher", ready: 90, watchlist: 80 },
  unpaidCostShare: { better: "lower", ready: 10, watchlist: 20 },
  top10AccountShare: { better: "lower", ready: 50 },
  chatShareOfAiCost: { better: "higher", ready: 60 },
  chatAdoption: { better: "higher", ready: 50, watchlist: 30 },
  twoOrMoreAttempts: { better: "higher", ready: 60, watchlist: 40 },
};

function rateShare({ better, ready, watchlist }, { numerator, denominator }) {
  const reaches = (percent) => {
    const difference = numerator * 100n - BigInt(percent) * denominator;
    return better === "higher" ? difference >= 0n : difference <= 0n;
  };
  if (reaches(ready)) return "ready";
  return watchlist === undefined || reaches(watchlist) ? "watchlist" : "blocker";
}

/** Percent, rounded half up, as a whole number of the last decimal place. */
export function roundedPercent({ numerator, denominator }, decimals) {
  const scaled = numerator * 100n * 10n ** BigInt(decimals);
  return (scaled * 2n + denominator) / (denominator * 2n);
}

/** Enough decimals that the displayed value would get the same rating: 89.96% must not appear as 90.0%. */
function decimalsFor(threshold, share, rating) {
  let decimals = 1;
  while (decimals < MAX_DECIMALS) {
    const shown = {
      numerator: roundedPercent(share, decimals),
      denominator: 100n * 10n ** BigInt(decimals),
    };
    if (rateShare(threshold, shown) === rating) break;
    decimals += 1;
  }
  return decimals;
}

function rateKpi(threshold, kpi) {
  const readyAt = `${threshold.better === "higher" ? "at least" : "at most"} ${threshold.ready}%`;
  if (kpi.status !== "available") return { rating: "not_rated", readyAt };
  const rating = rateShare(threshold, kpi);
  return { rating, readyAt, decimals: decimalsFor(threshold, kpi, rating) };
}

/**
 * @param {{ kpis: object, sample: { activeNotebooks: number, attempts: { total: number } } }} result
 * @returns the overall rating, everything that causes it, and the rating of each KPI
 */
export function rateReport({ kpis, sample }) {
  const ratings = Object.fromEntries(
    Object.entries(THRESHOLDS).map(([name, threshold]) => [name, rateKpi(threshold, kpis[name])]),
  );
  const directional =
    sample.activeNotebooks < MIN_NOTEBOOKS || sample.attempts.total < MIN_ATTEMPTS;
  const withRating = (...wanted) =>
    Object.keys(ratings).filter((name) => wanted.includes(ratings[name].rating));

  const blockers = withRating("blocker");
  if (blockers.length > 0) return { overall: "blocker", reasons: blockers, directional, ratings };
  const reasons = [
    ...withRating("watchlist"),
    ...(directional ? ["sample"] : []),
    ...withRating("not_rated"),
  ];
  return { overall: reasons.length > 0 ? "watchlist" : "ready", reasons, directional, ratings };
}
