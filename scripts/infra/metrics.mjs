/** Cloud Monitoring queries for `infra:status`. */
import { listAll } from "./gcp.mjs";

const MINUTE_MS = 60_000;
/** Cloud Monitoring shows most values after 2 to 4 minutes. An older value is not the current one. */
const CURRENT_MS = 8 * MINUTE_MS;

const pointValue = ({ value }) => Number(value.doubleValue ?? value.int64Value ?? 0);

const labelsOf = (series, groupBy) =>
  groupBy.map((path) => {
    const [source, , name] = path.split(".");
    return series[source]?.labels?.[name] ?? "";
  });

export function createMetrics(request, projectId, { minutes, now = new Date() }) {
  const list = ({ filter, groupBy, period, aligner, reducer, windowMs }) =>
    listAll(
      request,
      `https://monitoring.googleapis.com/v3/projects/${projectId}/timeSeries`,
      "timeSeries",
      {
        filter,
        "interval.startTime": new Date(now.getTime() - windowMs).toISOString(),
        "interval.endTime": now.toISOString(),
        "aggregation.alignmentPeriod": `${period}s`,
        "aggregation.perSeriesAligner": aligner,
        "aggregation.crossSeriesReducer": reducer,
        "aggregation.groupByFields": groupBy,
      },
    );

  /** One number per group for the whole window. */
  const overWindow = async (filter, groupBy, aligner, reducer) => {
    const series = await list({
      filter,
      groupBy,
      aligner,
      reducer,
      period: minutes * 60,
      windowMs: minutes * MINUTE_MS,
    });
    return series
      .filter(({ points }) => points?.length)
      .map((item) => ({ labels: labelsOf(item, groupBy), value: pointValue(item.points[0]) }));
  };

  return {
    /** Total of a counter. */
    total: (filter, groupBy) => overWindow(filter, groupBy, "ALIGN_DELTA", "REDUCE_SUM"),

    /** 95th percentile of a distribution, over all requests or instances of the group. */
    p95: (filter, groupBy) => overWindow(filter, groupBy, "ALIGN_DELTA", "REDUCE_PERCENTILE_95"),

    /** Current value (`null` without a recent one) and highest value of a gauge. */
    async gauge(filter, groupBy, { windowMs = minutes * MINUTE_MS, currentMs = CURRENT_MS } = {}) {
      const series = await list({
        filter,
        groupBy,
        aligner: "ALIGN_MEAN",
        reducer: "REDUCE_SUM",
        period: 60,
        windowMs: Math.max(windowMs, CURRENT_MS),
      });
      return series
        .filter(({ points }) => points?.length)
        .map((item) => {
          const [newest] = item.points;
          const age = now.getTime() - Date.parse(newest.interval.endTime);
          return {
            labels: labelsOf(item, groupBy),
            now: age <= currentMs ? pointValue(newest) : null,
            peak: Math.max(...item.points.map((point) => pointValue(point))),
          };
        });
    },
  };
}
