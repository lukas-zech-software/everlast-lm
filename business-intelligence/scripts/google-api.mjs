/**
 * Google Cloud access shared by both local reports (FR-BI-02, D34): the owner's sign-in, the project and the
 * billing export. Read-only.
 */
import { execFileSync } from "node:child_process";

function tryGcloud(args) {
  try {
    return execFileSync("gcloud", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return "";
  }
}

export function resolveAccessToken(env = process.env) {
  if (env.GOOGLE_OAUTH_ACCESS_TOKEN) {
    return env.GOOGLE_OAUTH_ACCESS_TOKEN.trim();
  }
  const adcToken = tryGcloud(["auth", "application-default", "print-access-token"]);
  if (adcToken) {
    return adcToken;
  }
  return tryGcloud(["auth", "print-access-token"]);
}

export function resolveProjectId(cliProjectId, env = process.env) {
  if (cliProjectId) {
    return cliProjectId;
  }
  if (env.GCP_PROJECT_ID) {
    return env.GCP_PROJECT_ID;
  }
  if (env.GOOGLE_CLOUD_PROJECT) {
    return env.GOOGLE_CLOUD_PROJECT;
  }
  return tryGcloud(["config", "get-value", "project"]) || "lukas-gcloud-playground";
}

const BIGQUERY = "https://bigquery.googleapis.com/bigquery/v2/projects";

/** Finds the billing export and its column names. Standard, detailed and FOCUS exports differ. */
async function describeBillingTable(httpFetch, { projectId, token, billingTable }) {
  const reference = billingTable.split(".");
  if (reference.length === 2) {
    reference.unshift(projectId);
  }
  if (reference.length !== 3 || reference.some((part) => !part || /[`\\]/.test(part))) {
    throw new Error("--billing-table must be dataset.table or project.dataset.table.");
  }

  const [tableProject, dataset, table] = reference.map(encodeURIComponent);
  const headers = {
    Authorization: `Bearer ${token}`,
    "X-Goog-User-Project": projectId,
  };
  const metadataUrl = `${BIGQUERY}/${tableProject}/datasets/${dataset}/tables/${table}?fields=location,schema(fields(name))`;
  const metadataResponse = await httpFetch(metadataUrl, { method: "GET", headers });
  if (!metadataResponse.ok) {
    const text = await metadataResponse.text();
    throw new Error(
      `BigQuery Billing table metadata HTTP ${metadataResponse.status}: ${text.slice(0, 240)}`,
    );
  }
  const { location, schema } = await metadataResponse.json();
  if (!location) {
    throw new Error(`BigQuery did not report a location for billing table ${reference.join(".")}.`);
  }

  const isFocus = schema?.fields?.some(({ name }) => name === "BilledCost");
  const credits = isFocus ? "x_Credits" : "credits";
  const totalCredits = `IFNULL(SUM((SELECT SUM(c.amount) FROM UNNEST(${credits}) AS c)), 0)`;
  return {
    table: reference.join("."),
    location,
    service: isFocus ? "ServiceName" : "service.description",
    labels: isFocus ? "x_Labels" : "labels",
    currency: isFocus ? "BillingCurrency" : "currency",
    chargeStart: isFocus ? "ChargePeriodStart" : "usage_start_time",
    usageProject: isFocus ? "SubAccountId" : "project.id",
    // FOCUS BilledCost already includes credits. Reverse them to recover the pre-credit cost.
    grossCost: isFocus ? `SUM(BilledCost) - ${totalCredits}` : "SUM(cost)",
    netCost: isFocus ? "SUM(BilledCost)" : `SUM(cost) + ${totalCredits}`,
  };
}

/** The value of the label `app`, and the condition that leaves out other environments. */
const appLabel = (labels) => `(SELECT value FROM UNNEST(${labels}) WHERE key = 'app' LIMIT 1)`;
const inEnvironment = (labels) => `(
        NOT EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'environment')
        OR EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'environment' AND value = @environment)
      )`;

/** BigQuery answers after this time even if the query is not finished. Then the result is requested again. */
const QUERY_WAIT_MS = 30_000;
const MAX_RESULT_REQUESTS = 10;

async function runBillingQuery(httpFetch, { projectId, token, location, sql, parameters }) {
  const url = `${BIGQUERY}/${encodeURIComponent(projectId)}/queries`;
  const headers = { Authorization: `Bearer ${token}`, "X-Goog-User-Project": projectId };
  const request = async (address, init) => {
    const response = await httpFetch(address, init);
    if (!response.ok) {
      const text = await response.text();
      throw new Error(`BigQuery Billing HTTP ${response.status}: ${text.slice(0, 240)}`);
    }
    return response.json();
  };

  let result = await request(url, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      timeoutMs: QUERY_WAIT_MS,
      query: sql,
      useLegacySql: false,
      location,
      parameterMode: "NAMED",
      queryParameters: parameters.map(([name, type, value]) => ({
        name,
        parameterType: { type },
        parameterValue: { value },
      })),
    }),
  });
  const wait = new URLSearchParams({ location, timeoutMs: String(QUERY_WAIT_MS) });
  for (let i = 0; result.jobComplete === false && i < MAX_RESULT_REQUESTS; i += 1) {
    const job = encodeURIComponent(result.jobReference.jobId);
    result = await request(`${url}/${job}?${wait}`, { method: "GET", headers });
  }
  // Without this check, an unfinished query would look like an empty bill.
  if (result.jobComplete === false) {
    throw new Error("BigQuery Billing: the query did not finish in time.");
  }
  return (result.rows ?? []).map((row) => row.f.map(({ v }) => v));
}

export async function queryBilling(
  httpFetch,
  { projectId, token, billingTable, environment, days },
) {
  const bill = await describeBillingTable(httpFetch, { projectId, token, billingTable });
  const sql = `
    SELECT
      ${bill.service} AS service_name,
      COALESCE(${appLabel(bill.labels)}, 'project-level') AS label_scope,
      ${bill.currency},
      ROUND(${bill.grossCost}, 4) AS gross_cost,
      ROUND(${bill.netCost}, 4) AS net_cost
    FROM \`${bill.table}\`
    WHERE ${bill.chargeStart} >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND ${bill.usageProject} = @projectId
      AND (
        EXISTS (SELECT 1 FROM UNNEST(${bill.labels}) WHERE key = 'app' AND value = 'everlast-lm')
        OR ${bill.service} IN ('Vertex AI', 'Cloud Document AI', 'Cloud Speech-to-Text')
      )
      AND ${inEnvironment(bill.labels)}
    GROUP BY 1, 2, 3
    ORDER BY net_cost DESC
  `;
  const rows = await runBillingQuery(httpFetch, {
    projectId,
    token,
    location: bill.location,
    sql,
    parameters: [
      ["days", "INT64", String(days)],
      ["projectId", "STRING", projectId],
      ["environment", "STRING", environment],
    ],
  });
  return rows.map((row) => ({
    service: row[0] ?? "Unknown",
    labelScope: row[1] ?? "project-level",
    currency: row[2] ?? "USD",
    grossCostUsd: Number(row[3] ?? 0),
    netCostUsd: Number(row[4] ?? 0),
  }));
}

/** Their cost is calculated from tokens and calls, so it must not count as hosting as well (research R8). */
const CALCULATED_SERVICES = new Set(["Vertex AI", "Cloud Document AI"]);

/** Adds decimal amounts with at most six decimal places without rounding. */
function addAmounts(amounts) {
  const millionths = amounts.reduce((sum, amount) => {
    const [whole, fraction = ""] = amount.split(".");
    const isNegative = whole.startsWith("-");
    const value = BigInt(whole.replace("-", "") + fraction.padEnd(6, "0"));
    return sum + (isNegative ? -value : value);
  }, 0n);
  const digits = String(millionths).padStart(7, "0");
  return `${digits.slice(0, -6)}.${digits.slice(-6)}`.replace(/\.?0+$/, "");
}

/** Hosting cost of an exact period, before credits (FR-BI-02, FR-014, FR-018, FR-020, research R8). */
export async function queryHosting(
  httpFetch,
  { projectId, token, billingTable, environment, period, currency },
) {
  const bill = await describeBillingTable(httpFetch, { projectId, token, billingTable });
  const sql = `
    SELECT
      ${bill.service} AS service_name,
      ${appLabel(bill.labels)} AS app,
      ${bill.currency},
      CAST(ROUND(CAST(${bill.grossCost} AS NUMERIC), 6) AS STRING) AS gross_cost,
      CAST(DATE(MAX(${bill.chargeStart})) AS STRING) AS last_day
    FROM \`${bill.table}\`
    WHERE ${bill.chargeStart} >= TIMESTAMP(@from)
      AND ${bill.chargeStart} < TIMESTAMP(@toExclusive)
      AND ${bill.usageProject} = @projectId
      AND ${inEnvironment(bill.labels)}
    GROUP BY 1, 2, 3
    ORDER BY 1
  `;
  const rows = await runBillingQuery(httpFetch, {
    projectId,
    token,
    location: bill.location,
    sql,
    parameters: [
      ["from", "STRING", period.from],
      ["toExclusive", "STRING", period.toExclusive],
      ["projectId", "STRING", projectId],
      ["environment", "STRING", environment],
    ],
  });
  return hostingFromRows(rows, { period, currency });
}

function hostingFromRows(rows, { period, currency }) {
  const isHosting = ([service, app]) => app === "everlast-lm" && !CALCULATED_SERVICES.has(service);
  const hosting = rows.filter(isHosting);
  const others = rows
    .filter((row) => !isHosting(row) && !CALCULATED_SERVICES.has(row[0]) && Number(row[3]) !== 0)
    .map(([service]) => service);
  const result = (value) => ({ hosting: value, currency, otherServices: [...new Set(others)] });
  const notAvailable = (reason) => result({ status: "not_available", reason });

  const lastDay = new Date(Date.parse(period.toExclusive) - 86_400_000).toISOString().slice(0, 10);
  if (hosting.length === 0) return notAvailable("The bill has no entry for hosting in the period.");
  if (!rows.some((row) => row[4] === lastDay)) {
    return notAvailable(`The bill has no entry for the last day of the period, ${lastDay}, yet.`);
  }
  const currencies = [...new Set(hosting.map((row) => row[2]))];
  if (currencies.length > 1 || currencies[0] !== currency) {
    return notAvailable(
      `The bill is in ${currencies.join(" and ")}, but the prices are in ${currency}.`,
    );
  }
  return result({ status: "available", amount: addAmounts(hosting.map((row) => row[3])) });
}
