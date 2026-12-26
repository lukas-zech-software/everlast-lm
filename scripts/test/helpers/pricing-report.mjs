/** [023-chat-monetization-report] The steps of the command without its files, for the tests of the page. */
import { calculateKpis } from "../../../business-intelligence/pricing/kpis.mjs";
import { loadPrices } from "../../../business-intelligence/pricing/prices.mjs";
import { promoWeek } from "../../../business-intelligence/pricing/promo-week.mjs";
import { rateReport } from "../../../business-intelligence/pricing/ratings.mjs";
import { buildReportData } from "../../../business-intelligence/pricing/report-data.mjs";
import { readDataset } from "../../../business-intelligence/pricing/telemetry.mjs";

/** `data.json` of the promo week. `change` can adjust the calculated result before it is rated. */
export async function promoReportData({ change = (result) => result, kind = "synthetic" } = {}) {
  const { source, prices, currency, bill } = promoWeek();
  const dataset = await readDataset(source);
  const result = change(calculateKpis({ dataset, prices: loadPrices(prices), currency, bill }));
  return buildReportData({
    result,
    rating: rateReport(result),
    kind,
    period: dataset.period,
    createdAt: new Date("2026-12-23T12:00:00Z"),
  });
}
