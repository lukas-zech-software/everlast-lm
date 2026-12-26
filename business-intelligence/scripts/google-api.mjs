/**
 * Google Cloud access shared by the local reports (FR-BI-02, D34): the owner's sign-in, the project, the billing export
 * and Google's price list. Read-only, through Google's own client libraries.
 */
import { execFileSync } from "node:child_process";
import { CloudCatalogClient } from "@google-cloud/billing";
import { BigQuery } from "@google-cloud/bigquery";
import { OAuth2Client } from "google-auth-library";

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

function authorize(token, quotaProjectId) {
  const client = new OAuth2Client();
  client.setCredentials({ access_token: token });
  client.quotaProjectId = quotaProjectId;
  return client;
}

/** @param {{ apiEndpoint?: string }} [options] another address, for tests */
export const createBigQuery = ({ projectId, token }, options = {}) =>
  new BigQuery({ projectId, authClient: authorize(token, projectId), ...options });

/** Google's public price list. Without a project, so that the Cloud Billing API need not be enabled in it. */
export const createCatalog = ({ token }) =>
  new CloudCatalogClient({ fallback: true, authClient: authorize(token) });

/** Finds the billing export and its column names. Standard, detailed and FOCUS exports differ. */
async function describeBillingTable(bigquery, { projectId, billingTable }) {
  const reference = billingTable.split(".");
  if (reference.length === 2) {
    reference.unshift(projectId);
  }
  if (reference.length !== 3 || reference.some((part) => !part || /[`\\]/.test(part))) {
    throw new Error("--billing-table must be dataset.table or project.dataset.table.");
  }

  const [tableProject, dataset, table] = reference;
  const [{ location, schema }] = await bigquery
    .dataset(dataset, { projectId: tableProject })
    .table(table)
    .getMetadata();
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

/** BigQuery stops a query after this time. The library waits until then, and a stopped query is an error. */
const QUERY_LIMIT_MS = 300_000;

async function runBillingQuery(bigquery, { location, sql, params }) {
  const [rows] = await bigquery.query({
    query: sql,
    params,
    location,
    jobTimeoutMs: QUERY_LIMIT_MS,
  });
  return rows;
}

export async function queryBilling(bigquery, { projectId, billingTable, environment, days }) {
  const bill = await describeBillingTable(bigquery, { projectId, billingTable });
  const sql = `
    SELECT
      ${bill.service} AS service_name,
      COALESCE(${appLabel(bill.labels)}, 'project-level') AS label_scope,
      ${bill.currency} AS currency,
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
  const rows = await runBillingQuery(bigquery, {
    location: bill.location,
    sql,
    params: { days, projectId, environment },
  });
  return rows.map((row) => ({
    service: row.service_name ?? "Unknown",
    labelScope: row.label_scope,
    currency: row.currency ?? "USD",
    grossCostUsd: Number(row.gross_cost ?? 0),
    netCostUsd: Number(row.net_cost ?? 0),
  }));
}

/** Their cost is calculated from tokens and calls, so it must not count as hosting as well (research R8). */
const CALCULATED_SERVICES = new Set(["Vertex AI", "Cloud Document AI"]);

/** Database, servers and storage are hosting, even without the label `app`. The bill shows Cloud Run without labels. */
const HOSTING_SERVICES = new Set(["Cloud SQL", "Cloud Run", "Cloud Storage"]);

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
  bigquery,
  { projectId, billingTable, environment, period, currency },
) {
  const bill = await describeBillingTable(bigquery, { projectId, billingTable });
  const sql = `
    SELECT
      ${bill.service} AS service_name,
      ${appLabel(bill.labels)} AS app,
      ${bill.currency} AS currency,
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
  const { from, toExclusive } = period;
  const rows = await runBillingQuery(bigquery, {
    location: bill.location,
    sql,
    params: { from, toExclusive, projectId, environment },
  });
  return hostingFromRows(rows, { period, currency });
}

function hostingFromRows(rows, { period, currency }) {
  const isCalculated = ({ service_name: service }) => CALCULATED_SERVICES.has(service);
  const isHosting = (row) =>
    !isCalculated(row) &&
    (row.app === "everlast-lm" || (!row.app && HOSTING_SERVICES.has(row.service_name)));
  const hosting = rows.filter(isHosting);
  const others = rows
    .filter((row) => !isHosting(row) && !isCalculated(row) && Number(row.gross_cost) !== 0)
    .map(({ service_name: service }) => service);
  const result = (value) => ({ hosting: value, currency, otherServices: [...new Set(others)] });
  const notAvailable = (reason) => result({ status: "not_available", reason });

  const lastDay = new Date(Date.parse(period.toExclusive) - 86_400_000).toISOString().slice(0, 10);
  if (hosting.length === 0) return notAvailable("The bill has no entry for hosting in the period.");
  if (!rows.some((row) => row.last_day === lastDay)) {
    return notAvailable(`The bill has no entry for the last day of the period, ${lastDay}, yet.`);
  }
  const currencies = [...new Set(hosting.map((row) => row.currency))];
  if (currencies.length > 1 || currencies[0] !== currency) {
    return notAvailable(
      `The bill is in ${currencies.join(" and ")}, but the prices are in ${currency}.`,
    );
  }
  return result({ status: "available", amount: addAmounts(hosting.map((row) => row.gross_cost)) });
}
