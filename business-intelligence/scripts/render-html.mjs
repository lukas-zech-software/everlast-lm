/**
 * Self-contained HTML Business Intelligence report renderer for Everlast LM.
 * Produces a single standalone HTML file with inline CSS and inline SVG charts (zero CDN dependencies).
 */

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatNumber(value, decimals = 0) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "—";
  }
  return num.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function formatCurrency(value, currency = "USD") {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "—";
  }
  return num.toLocaleString("en-US", {
    style: "currency",
    currency: /^[A-Z]{3}$/.test(currency) ? currency : "USD",
  });
}

function formatCompact(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return "—";
  }
  if (num >= 1_000_000) {
    return `${(num / 1_000_000).toFixed(2)}M`;
  }
  if (num >= 1_000) {
    return `${(num / 1_000).toFixed(1)}k`;
  }
  return formatNumber(num);
}

function badgeClass(status) {
  switch (status) {
    case "LIVE":
      return "badge-live";
    case "ESTIMATED":
      return "badge-estimated";
    case "DEMO":
      return "badge-demo";
    case "NO_DATA":
      return "badge-muted";
    default:
      return "badge-warn";
  }
}

function severityBadgeClass(severity) {
  switch (String(severity).toUpperCase()) {
    case "CRITICAL":
    case "ALERT":
    case "EMERGENCY":
      return "sev-critical";
    case "ERROR":
      return "sev-error";
    default:
      return "sev-warning";
  }
}

function renderHorizontalBars(
  items,
  { valueFormatter = formatNumber, color = "#2563eb", emptyText = "No data in window" } = {},
) {
  if (!items || items.length === 0) {
    return `<p class="empty">${escapeHtml(emptyText)}</p>`;
  }
  const maxVal = Math.max(...items.map((item) => Number(item.value) || 0), 1);
  const rows = items.map((item) => {
    const val = Number(item.value) || 0;
    const pct = Math.max((val / maxVal) * 100, val > 0 ? 2 : 0);
    const fill = item.color ?? color;
    return `<div class="bar-row">
      <div class="bar-label" title="${escapeHtml(item.label)}">${escapeHtml(item.label)}</div>
      <div class="bar-track">
        <svg class="bar-svg" viewBox="0 0 200 14" preserveAspectRatio="none" aria-hidden="true">
          <rect x="0" y="0" width="200" height="14" rx="4" fill="var(--track)"></rect>
          <rect x="0" y="0" width="${(pct * 2).toFixed(1)}" height="14" rx="4" fill="${escapeHtml(fill)}"></rect>
        </svg>
      </div>
      <div class="bar-value">${escapeHtml(valueFormatter(val))}</div>
    </div>`;
  });
  return `<div class="bar-chart">${rows.join("")}</div>`;
}

function renderTable(headers, rows, emptyText = "No rows returned for this window.") {
  if (!rows || rows.length === 0) {
    return `<p class="empty">${escapeHtml(emptyText)}</p>`;
  }
  const ths = headers
    .map((h) => `<th class="${h.align === "right" ? "num" : ""}">${escapeHtml(h.label)}</th>`)
    .join("");
  const trs = rows
    .map((cells) => {
      const tds = cells
        .map((cell, idx) => {
          const cls = headers[idx]?.align === "right" ? "num" : "";
          const content =
            cell && typeof cell === "object" && "html" in cell ? cell.html : escapeHtml(cell);
          return `<td class="${cls}">${content}</td>`;
        })
        .join("");
      return `<tr>${tds}</tr>`;
    })
    .join("");
  return `<div class="table-wrap"><table><thead><tr>${ths}</tr></thead><tbody>${trs}</tbody></table></div>`;
}

function renderDailyTrafficChart(days, peak, median) {
  const width = Math.max(560, 78 + days.length * 26);
  const height = 276;
  const left = 60;
  const right = width - 18;
  const top = 27;
  const bottom = height - 46;
  const step = (right - left) / days.length;
  const barWidth = Math.min(42, step * 0.7);
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, peak / 4)));
  const tickStep = [1, 2, 5, 10].map((factor) => factor * magnitude).find((n) => n >= peak / 4);
  const tickCount = Math.max(1, Math.ceil(peak / tickStep));
  const y = (count) => bottom - (count / (tickCount * tickStep)) * (bottom - top);
  const grid = Array.from({ length: tickCount + 1 }, (_, index) => {
    const count = index * tickStep;
    return `<line class="daily-traffic-grid" x1="${left}" y1="${y(count)}" x2="${right}" y2="${y(count)}" />
      <text x="${left - 8}" y="${y(count) + 4}" text-anchor="end">${formatNumber(count)}</text>`;
  }).join("");
  const labelEvery = Math.ceil(days.length / 8);
  const bars = days
    .map(({ date, totalRequests, errorRequests }, index) => {
      const center = left + (index + 0.5) * step;
      const x = center - barWidth / 2;
      const otherRequests = totalRequests - errorRequests;
      const showDate =
        index === days.length - 1 ||
        (index % labelEvery === 0 && days.length - 1 - index >= labelEvery);
      return `<g>
      <title>${escapeHtml(date)}: ${formatNumber(totalRequests)} requests, ${formatNumber(errorRequests)} errors</title>
      <rect x="${center - step / 2}" y="${top}" width="${step}" height="${bottom - top}" fill="transparent" />
      <rect class="daily-traffic-requests" x="${x}" y="${y(otherRequests)}" width="${barWidth}" height="${bottom - y(otherRequests)}" />
      <rect class="daily-traffic-errors" x="${x}" y="${y(totalRequests)}" width="${barWidth}" height="${y(otherRequests) - y(totalRequests)}" />
      ${showDate ? `<text x="${center}" y="${bottom + 18}" text-anchor="middle">${escapeHtml(date.slice(5))}</text>` : ""}
    </g>`;
    })
    .join("");
  return `<div class="daily-chart" tabindex="0" role="region" aria-label="Daily web traffic chart">
    <svg role="img" aria-labelledby="daily-chart-title" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <title id="daily-chart-title">Daily total and error requests with a median line</title>
      <text x="${left}" y="14">Requests</text>
      ${grid}
      ${bars}
      <line class="daily-traffic-median" x1="${left}" y1="${y(median)}" x2="${right}" y2="${y(median)}" />
      <text x="${(left + right) / 2}" y="${height - 6}" text-anchor="middle">Date (UTC)</text>
    </svg>
  </div>`;
}

function renderDailyTraffic(traffic) {
  const days = traffic?.byDay ?? [];
  const heading = '<h2 id="daily-traffic-heading">Daily web traffic</h2>';
  if (days.length === 0) {
    const messages = {
      NO_DATA: "Cloud Monitoring returned no daily web traffic for this period.",
      UNAVAILABLE: "Daily web traffic could not be retrieved from Cloud Monitoring.",
    };
    return `<section class="card" id="section-daily-traffic" aria-labelledby="daily-traffic-heading">
      ${heading}
      <p class="empty">${messages[traffic?.status] ?? "This snapshot has no daily traffic data."}</p>
    </section>`;
  }

  const sortedCounts = days.map(({ totalRequests }) => totalRequests).sort((a, b) => a - b);
  const median =
    (sortedCounts[Math.floor((days.length - 1) / 2)] + sortedCounts[Math.floor(days.length / 2)]) /
    2;
  const peak = sortedCounts.at(-1);
  const peakDays = days.filter(({ totalRequests }) => totalRequests === peak);
  const peakLabel = peakDays.map(({ date }) => date).join(", ");
  const medianLabel = formatNumber(median, Number.isInteger(median) ? 0 : 1);
  return `<section class="card" id="section-daily-traffic" aria-labelledby="daily-traffic-heading">
    ${heading}
    <p class="sub">Web service requests for complete UTC days. Days with no recorded requests show zero.</p>
    <p><strong>Peak traffic</strong> ${formatNumber(peak)} requests${peak ? ` on ${escapeHtml(peakLabel)}` : ""}</p>
    <ul class="daily-traffic-legend" aria-label="Chart legend">
      <li><span class="daily-traffic-requests" aria-hidden="true"></span>Requests without errors</li>
      <li><span class="daily-traffic-errors" aria-hidden="true"></span>HTTP 4xx and 5xx errors</li>
      <li><span class="daily-traffic-median" aria-hidden="true"></span>Median daily requests (${medianLabel})</li>
    </ul>
    ${renderDailyTrafficChart(days, peak, median)}
    <details class="daily-traffic-details">
      <summary>Exact daily counts</summary>
      ${renderTable(
        [
          { label: "Date (UTC)" },
          { label: "Total requests", align: "right" },
          { label: "HTTP errors", align: "right" },
        ],
        days.map(({ date, totalRequests, errorRequests }) => [
          date,
          formatNumber(totalRequests),
          formatNumber(errorRequests),
        ]),
      )}
    </details>
  </section>`;
}

function renderCostsSection(costs) {
  const costBars = (costs.byService ?? []).map((row) => ({
    label: row.service,
    value: row.netCostUsd,
    color: row.service === "Vertex AI" ? "#7c3aed" : "#2563eb",
  }));
  const instanceBars = (costs.billableInstanceSeconds ?? []).map((row) => ({
    label: row.service,
    value: Number((row.seconds / 3600).toFixed(2)),
    color: "#0ea5e9",
  }));
  const serviceRows = (costs.byService ?? []).map((row) => [
    row.service,
    row.labelScope,
    formatCurrency(row.grossCostUsd, row.currency ?? costs.currency),
    formatCurrency(row.netCostUsd, row.currency ?? costs.currency),
  ]);

  return `<section class="card" id="section-costs">
    <div class="section-head">
      <div>
        <h2>1. Cloud Costs by Service &amp; Product</h2>
        <p class="sub">${escapeHtml(costs.source)}</p>
      </div>
      <span class="badge ${badgeClass(costs.status)}">${escapeHtml(costs.status)}</span>
    </div>
    <div class="two-col">
      <div>
        <h3>Spend by Google Cloud Service (${escapeHtml(costs.currency ?? "USD")})</h3>
        ${renderHorizontalBars(costBars, { valueFormatter: (v) => formatCurrency(v, costs.currency) })}
      </div>
      <div>
        <h3>Cloud Run Billable Instance Hours</h3>
        ${renderHorizontalBars(instanceBars, { valueFormatter: (v) => `${formatNumber(v, 2)} h`, color: "#0ea5e9" })}
      </div>
    </div>
    <h3>Service Cost Breakdown</h3>
    ${renderTable(
      [
        { label: "Google Cloud Service" },
        { label: "Attribution Scope" },
        { label: "Gross Cost", align: "right" },
        { label: "Net Cost", align: "right" },
      ],
      serviceRows,
      "Cloud Billing BigQuery export not configured — see Estimated AI Cost and Cloud Run billable hours above.",
    )}
  </section>`;
}

function renderAiSection(ai) {
  const featureTotals = new Map();
  for (const row of ai.byModelAndFeature ?? []) {
    const tokens =
      (row.inputTokens ?? 0) +
      (row.outputTokens ?? 0) +
      (row.cacheReadTokens ?? 0) +
      (row.reasoningTokens ?? 0);
    featureTotals.set(row.feature, (featureTotals.get(row.feature) ?? 0) + tokens);
  }
  const featureBars = [...featureTotals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value, color: "#7c3aed" }));

  const latencyBars = (ai.latencyByModel ?? []).map((row) => ({
    label: row.model,
    value: row.p95Seconds,
    color: "#8b5cf6",
  }));

  const modelRows = (ai.byModelAndFeature ?? []).map((row) => [
    row.model,
    row.feature,
    formatNumber(row.inputTokens),
    formatNumber(row.outputTokens),
    formatNumber(row.cacheReadTokens ?? 0),
    formatCurrency(row.estimatedCostUsd),
  ]);

  const actionRows = (ai.notebookActions ?? []).map((row) => [
    row.action,
    row.outcome,
    formatNumber(row.count),
  ]);

  return `<section class="card" id="section-ai">
    <div class="section-head">
      <div>
        <h2>2. AI Usage &amp; Product Activity</h2>
        <p class="sub">${escapeHtml(ai.source)}</p>
      </div>
      <span class="badge ${badgeClass(ai.status)}">${escapeHtml(ai.status)}</span>
    </div>
    <div class="two-col">
      <div>
        <h3>Total Tokens by Application Feature</h3>
        ${renderHorizontalBars(featureBars, { valueFormatter: formatCompact, color: "#7c3aed" })}
      </div>
      <div>
        <h3>GenAI P95 Latency by Model (seconds)</h3>
        ${renderHorizontalBars(latencyBars, { valueFormatter: (v) => `${formatNumber(v, 2)} s`, color: "#8b5cf6" })}
      </div>
    </div>
    <h3>Token Consumption by Model &amp; Feature</h3>
    ${renderTable(
      [
        { label: "Model" },
        { label: "Everlast Feature" },
        { label: "Input Tokens", align: "right" },
        { label: "Output Tokens", align: "right" },
        { label: "Cache Read", align: "right" },
        { label: "Est. Token Cost", align: "right" },
      ],
      modelRows,
    )}
    <h3>Notebook Product Actions (<code>everlast.notebook.actions</code>)</h3>
    ${renderTable(
      [{ label: "Action" }, { label: "Outcome" }, { label: "Count", align: "right" }],
      actionRows,
    )}
  </section>`;
}

function renderApiWebSection(apiWeb) {
  const serviceBars = (apiWeb.byCloudRunService ?? []).map((row) => ({
    label: row.service,
    value: (row.requests2xx ?? 0) + (row.requests4xx ?? 0) + (row.requests5xx ?? 0),
    color: "#059669",
  }));

  const serviceRows = (apiWeb.byCloudRunService ?? []).map((row) => {
    const total = (row.requests2xx ?? 0) + (row.requests4xx ?? 0) + (row.requests5xx ?? 0);
    return [
      row.service,
      formatNumber(total),
      formatNumber(row.requests2xx),
      formatNumber(row.requests4xx),
      formatNumber(row.requests5xx),
      `${formatNumber(row.p95LatencyMs, 0)} ms`,
      formatNumber(row.maxInstances),
      `${formatNumber((row.cpuP95Ratio ?? 0) * 100, 1)}%`,
    ];
  });

  const routeRows = (apiWeb.byHttpRoute ?? []).map((row) => [
    row.route,
    formatNumber(row.requests),
    formatNumber(row.errors5xx),
    `${formatNumber(row.p95Seconds, 2)} s`,
  ]);

  const gcpRows = (apiWeb.outboundGcpServices ?? []).map((row) => [
    row.service,
    formatNumber(row.calls),
    `${formatNumber(row.p95Seconds, 3)} s`,
  ]);

  return `<section class="card" id="section-api-web">
    <div class="section-head">
      <div>
        <h2>3. API &amp; Web Health, Response Time, Load &amp; Total Requests</h2>
        <p class="sub">${escapeHtml(apiWeb.source)}</p>
      </div>
      <span class="badge ${badgeClass(apiWeb.status)}">${escapeHtml(apiWeb.status)}</span>
    </div>
    <h3>Request Volume by Cloud Run Service (<code>web</code>, <code>api</code>, <code>worker</code>)</h3>
    ${renderHorizontalBars(serviceBars, { valueFormatter: formatNumber, color: "#059669" })}
    <h3>Cloud Run Health, Latency &amp; Load</h3>
    ${renderTable(
      [
        { label: "Service" },
        { label: "Total Requests", align: "right" },
        { label: "2xx", align: "right" },
        { label: "4xx", align: "right" },
        { label: "5xx", align: "right" },
        { label: "P95 Latency", align: "right" },
        { label: "Max Instances", align: "right" },
        { label: "CPU P95", align: "right" },
      ],
      serviceRows,
    )}
    <div class="two-col">
      <div>
        <h3>API &amp; Worker Route Performance (OTel <code>spanmetrics</code>)</h3>
        ${renderTable(
          [
            { label: "Route" },
            { label: "Requests", align: "right" },
            { label: "5xx", align: "right" },
            { label: "P95", align: "right" },
          ],
          routeRows,
        )}
      </div>
      <div>
        <h3>Outbound Google Cloud Dependencies</h3>
        ${renderTable(
          [
            { label: "GCP Service" },
            { label: "Calls", align: "right" },
            { label: "P95", align: "right" },
          ],
          gcpRows,
        )}
      </div>
    </div>
  </section>`;
}

function renderErrorsSection(errors) {
  const sevColors = { CRITICAL: "#dc2626", ERROR: "#ea580c", WARNING: "#d97706" };
  const sevBars = (errors.bySeverity ?? []).map((row) => ({
    label: row.severity,
    value: row.count,
    color: sevColors[row.severity] ?? "#ea580c",
  }));

  const serviceSevRows = (errors.byServiceAndSeverity ?? []).map((row) => [
    row.service,
    {
      html: `<span class="sev ${severityBadgeClass(row.severity)}">${escapeHtml(row.severity)}</span>`,
    },
    formatNumber(row.count),
  ]);

  const gcpErrRows = (errors.outboundGcpErrors ?? []).map((row) => [
    row.service,
    row.errorType,
    formatNumber(row.count),
  ]);

  const sampleRows = (errors.recentSamples ?? []).map((row) => [
    row.timestamp,
    row.service,
    {
      html: `<span class="sev ${severityBadgeClass(row.severity)}">${escapeHtml(row.severity)}</span>`,
    },
    row.message,
  ]);

  return `<section class="card" id="section-errors">
    <div class="section-head">
      <div>
        <h2>4. Errors — Count &amp; Severity</h2>
        <p class="sub">${escapeHtml(errors.source)}</p>
      </div>
      <span class="badge ${badgeClass(errors.status)}">${escapeHtml(errors.status)}</span>
    </div>
    <h3>Log Entries by Severity</h3>
    ${renderHorizontalBars(sevBars, { valueFormatter: formatNumber, color: "#dc2626" })}
    <div class="two-col">
      <div>
        <h3>Count by Service &amp; Severity</h3>
        ${renderTable(
          [{ label: "Service / Job" }, { label: "Severity" }, { label: "Count", align: "right" }],
          serviceSevRows,
        )}
      </div>
      <div>
        <h3>Outbound Google Cloud Span Errors</h3>
        ${renderTable(
          [{ label: "GCP Service" }, { label: "Error Type" }, { label: "Count", align: "right" }],
          gcpErrRows,
        )}
      </div>
    </div>
    <h3>Recent Warning / Error / Critical Samples</h3>
    ${renderTable(
      [{ label: "Timestamp" }, { label: "Service" }, { label: "Severity" }, { label: "Message" }],
      sampleRows,
      "No recent warning/error log entries sampled.",
    )}
  </section>`;
}

function renderSummaryCards(data) {
  const { cloudCosts, aiUsage, apiWebHealth, errors } = data.sections;
  const criticalAndError = (errors.bySeverity ?? [])
    .filter((row) => row.severity === "CRITICAL" || row.severity === "ERROR")
    .reduce((acc, row) => acc + (Number(row.count) || 0), 0);
  const hasBilledCost =
    cloudCosts.totalNetCostUsd !== null && cloudCosts.totalNetCostUsd !== undefined;
  const topCost = hasBilledCost
    ? formatCurrency(cloudCosts.totalNetCostUsd, cloudCosts.currency)
    : formatCurrency(cloudCosts.estimatedAiCostUsd);
  const costLabel = hasBilledCost ? "Total Net Cloud Cost" : "Est. AI Token Spend";
  const topModelLatency = (aiUsage.latencyByModel ?? []).reduce(
    (max, row) => Math.max(max, Number(row.p95Seconds) || 0),
    0,
  );

  return `<div class="kpi-grid">
    <a class="kpi" href="#section-costs">
      <div class="kpi-label">${escapeHtml(costLabel)}</div>
      <div class="kpi-value">${escapeHtml(topCost)}</div>
      <div class="kpi-meta">Est. AI tokens: ${escapeHtml(formatCurrency(cloudCosts.estimatedAiCostUsd))}</div>
    </a>
    <a class="kpi" href="#section-ai">
      <div class="kpi-label">Total AI Tokens</div>
      <div class="kpi-value">${escapeHtml(formatCompact(aiUsage.totalTokens))}</div>
      <div class="kpi-meta">Max model P95: ${escapeHtml(topModelLatency > 0 ? `${formatNumber(topModelLatency, 2)} s` : "—")}</div>
    </a>
    <a class="kpi" href="#section-api-web">
      <div class="kpi-label">Total API &amp; Web Requests</div>
      <div class="kpi-value">${escapeHtml(formatCompact(apiWebHealth.totalRequests))}</div>
      <div class="kpi-meta">5xx rate: ${escapeHtml(formatNumber(apiWebHealth.errorRatePercent, 2))}%</div>
    </a>
    <a class="kpi" href="#section-errors">
      <div class="kpi-label">Errors &amp; Warnings</div>
      <div class="kpi-value">${escapeHtml(formatNumber(errors.totalEntries))}</div>
      <div class="kpi-meta">ERROR + CRITICAL: ${escapeHtml(formatNumber(criticalAndError))}</div>
    </a>
  </div>`;
}

export function renderHtmlReport(data) {
  const { meta, consoleLinks, sections } = data;
  const modeBanner =
    meta.mode === "demo"
      ? `<div class="banner banner-demo"><strong>DEMO MODE:</strong> ${escapeHtml(meta.note)}</div>`
      : "";

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Everlast LM — Business Intelligence Report (${escapeHtml(meta.environment)})</title>
  <style>
    :root {
      --bg: #f8fafc; --surface: #ffffff; --border: #e2e8f0; --text: #0f172a;
      --muted: #475569; --track: #e2e8f0; --accent: #2563eb;
      --traffic-requests: #2563eb; --traffic-errors: #c2410c; --traffic-median: #0f172a;
    }
    @media (prefers-color-scheme: dark) {
      :root {
        --bg: #0b1120; --surface: #111827; --border: #1f2937; --text: #f1f5f9;
        --muted: #94a3b8; --track: #1f2937; --accent: #60a5fa;
      }
    }
    * { box-sizing: border-box; }
    body { margin: 0; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
    main { max-width: 1180px; margin: 0 auto; padding: 24px 20px 56px; }
    header { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: flex-start; gap: 16px; margin-bottom: 20px; }
    h1 { margin: 0 0 4px; font-size: 24px; }
    h2 { margin: 0 0 4px; font-size: 18px; }
    h3 { margin: 18px 0 8px; font-size: 14px; color: var(--muted); text-transform: uppercase; letter-spacing: 0.04em; }
    p.sub { margin: 0; color: var(--muted); font-size: 13px; }
    .meta-pills { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    .pill { padding: 3px 10px; border-radius: 999px; border: 1px solid var(--border); background: var(--surface); font-size: 12px; color: var(--muted); }
    .banner { padding: 12px 16px; border-radius: 10px; margin-bottom: 18px; border: 1px solid #f59e0b; background: rgba(245, 158, 11, 0.12); font-size: 13px; }
    .kpi-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; margin-bottom: 20px; }
    .kpi { display: block; text-decoration: none; color: inherit; background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 16px; transition: border-color 0.15s; }
    .kpi:hover { border-color: var(--accent); }
    .kpi-label { font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
    .kpi-value { font-size: 28px; font-weight: 700; margin: 4px 0; }
    .kpi-meta { font-size: 12px; color: var(--muted); }
    .card { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 20px; margin-bottom: 18px; }
    .section-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 10px; }
    .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 20px; }
    .badge { padding: 3px 10px; border-radius: 999px; font-size: 11px; font-weight: 700; letter-spacing: 0.04em; }
    .badge-live { background: rgba(5, 150, 105, 0.16); color: #059669; }
    .badge-estimated { background: rgba(37, 99, 235, 0.16); color: #2563eb; }
    .badge-demo { background: rgba(217, 119, 6, 0.18); color: #d97706; }
    .badge-muted { background: rgba(100, 116, 139, 0.18); color: #64748b; }
    .badge-warn { background: rgba(220, 38, 38, 0.16); color: #dc2626; }
    .sev { padding: 2px 8px; border-radius: 6px; font-size: 11px; font-weight: 700; }
    .sev-critical { background: rgba(220, 38, 38, 0.16); color: #dc2626; }
    .sev-error { background: rgba(234, 88, 12, 0.16); color: #ea580c; }
    .sev-warning { background: rgba(217, 119, 6, 0.16); color: #d97706; }
    .bar-chart { display: flex; flex-direction: column; gap: 8px; }
    .bar-row { display: grid; grid-template-columns: minmax(120px, 190px) 1fr 78px; align-items: center; gap: 10px; font-size: 13px; }
    .bar-label { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bar-svg { width: 100%; height: 14px; display: block; }
    .bar-value { text-align: right; font-variant-numeric: tabular-nums; font-weight: 600; }
    .daily-chart { overflow-x: auto; }
    .daily-chart svg { display: block; max-width: none; }
    .daily-chart text { fill: var(--muted); font-size: 11px; }
    .daily-traffic-grid { stroke: var(--border); }
    .daily-traffic-requests { fill: var(--traffic-requests); }
    .daily-traffic-errors { fill: var(--traffic-errors); }
    .daily-traffic-median { stroke: var(--traffic-median); stroke-width: 2; stroke-dasharray: 6 4; pointer-events: none; }
    .daily-traffic-legend { display: flex; flex-wrap: wrap; gap: 6px 18px; padding: 0; list-style: none; }
    .daily-traffic-legend li { display: inline-flex; gap: 8px; align-items: center; }
    .daily-traffic-legend span { display: inline-block; width: 18px; height: 9px; }
    .daily-traffic-legend .daily-traffic-requests { background: var(--traffic-requests); }
    .daily-traffic-legend .daily-traffic-errors { background: var(--traffic-errors); }
    .daily-traffic-legend .daily-traffic-median { border-top: 2px dashed var(--traffic-median); height: 0; }
    .daily-traffic-details { margin-top: 12px; }
    .daily-traffic-details summary { cursor: pointer; color: var(--accent); }
    .table-wrap { overflow-x: auto; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid var(--border); }
    th { font-weight: 600; color: var(--muted); }
    th.num, td.num { text-align: right; font-variant-numeric: tabular-nums; }
    .links { display: flex; flex-wrap: wrap; gap: 8px; }
    .links a { text-decoration: none; font-size: 12px; padding: 6px 12px; border-radius: 8px; border: 1px solid var(--border); color: var(--accent); background: var(--surface); }
    .links a:hover { border-color: var(--accent); }
    .empty { color: var(--muted); font-style: italic; margin: 6px 0; }
    footer { margin-top: 24px; font-size: 12px; color: var(--muted); display: flex; flex-wrap: wrap; justify-content: space-between; gap: 12px; }
    code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  </style>
</head>
<body>
  <main>
    <header>
      <div>
        <h1>Everlast LM — Business Intelligence Report</h1>
        <p class="sub">KPI snapshot from OpenTelemetry Weaver contracts, Cloud Monitoring, Cloud Logging, and Cloud Billing.</p>
        <div class="meta-pills">
          <span class="pill">Project: <strong>${escapeHtml(meta.projectId)}</strong></span>
          <span class="pill">Env: <strong>${escapeHtml(meta.environment)}</strong></span>
          <span class="pill">Region: <strong>${escapeHtml(meta.region)}</strong></span>
          <span class="pill">Window: <strong>${escapeHtml(meta.windowDays)}d</strong></span>
          <span class="pill">Backend: <strong>${escapeHtml(meta.backend)}</strong></span>
          <span class="pill">Generated: <strong>${escapeHtml(meta.generatedAt)}</strong></span>
        </div>
      </div>
      <div class="links">
        <a href="${escapeHtml(consoleLinks.monitoringDashboards)}" target="_blank" rel="noreferrer">Cloud Monitoring</a>
        <a href="${escapeHtml(consoleLinks.billingReports)}" target="_blank" rel="noreferrer">Cloud Billing</a>
        <a href="${escapeHtml(consoleLinks.traceExplorer)}" target="_blank" rel="noreferrer">Cloud Trace</a>
        <a href="${escapeHtml(consoleLinks.logAnalytics)}" target="_blank" rel="noreferrer">Log Analytics</a>
        <a href="${escapeHtml(consoleLinks.errorReporting)}" target="_blank" rel="noreferrer">Error Reporting</a>
        <a href="${escapeHtml(consoleLinks.bigqueryStudio)}" target="_blank" rel="noreferrer">BigQuery</a>
      </div>
    </header>
    ${modeBanner}
    ${renderSummaryCards(data)}
    ${renderDailyTraffic(sections.dailyTraffic)}
    ${renderCostsSection(sections.cloudCosts)}
    ${renderAiSection(sections.aiUsage)}
    ${renderApiWebSection(sections.apiWebHealth)}
    ${renderErrorsSection(sections.errors)}
    <footer>
      <span>Contract source: <code>${escapeHtml(meta.contractSource)}</code></span>
      <span>Window: <code>${escapeHtml(meta.windowStartIso)}</code> → <code>${escapeHtml(meta.windowEndIso)}</code></span>
    </footer>
  </main>
</body>
</html>
`;
}
