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

export async function queryBilling(
  httpFetch,
  { projectId, token, billingTable, environment, days },
) {
  const reference = billingTable.split(".");
  if (reference.length === 2) {
    reference.unshift(projectId);
  }
  if (reference.length !== 3 || reference.some((part) => !part || /[`\\]/.test(part))) {
    throw new Error("--billing-table must be dataset.table or project.dataset.table.");
  }

  const [tableProject, dataset, table] = reference.map(encodeURIComponent);
  const api = "https://bigquery.googleapis.com/bigquery/v2/projects";
  const headers = {
    Authorization: `Bearer ${token}`,
    "X-Goog-User-Project": projectId,
  };
  const metadataUrl = `${api}/${tableProject}/datasets/${dataset}/tables/${table}?fields=location,schema(fields(name))`;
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
  const service = isFocus ? "ServiceName" : "service.description";
  const labels = isFocus ? "x_Labels" : "labels";
  const currency = isFocus ? "BillingCurrency" : "currency";
  const chargeStart = isFocus ? "ChargePeriodStart" : "usage_start_time";
  const usageProject = isFocus ? "SubAccountId" : "project.id";
  const credits = isFocus ? "x_Credits" : "credits";
  const totalCredits = `IFNULL(SUM((SELECT SUM(c.amount) FROM UNNEST(${credits}) AS c)), 0)`;
  // FOCUS BilledCost already includes credits. Reverse them to recover the pre-credit cost.
  const grossCost = isFocus ? `SUM(BilledCost) - ${totalCredits}` : "SUM(cost)";
  const netCost = isFocus ? "SUM(BilledCost)" : `SUM(cost) + ${totalCredits}`;
  const sql = `
    SELECT
      ${service} AS service_name,
      COALESCE((SELECT value FROM UNNEST(${labels}) WHERE key = 'app' LIMIT 1), 'project-level') AS label_scope,
      ${currency},
      ROUND(${grossCost}, 4) AS gross_cost,
      ROUND(${netCost}, 4) AS net_cost
    FROM \`${reference.join(".")}\`
    WHERE ${chargeStart} >= TIMESTAMP_SUB(CURRENT_TIMESTAMP(), INTERVAL @days DAY)
      AND ${usageProject} = @projectId
      AND (
        EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'app' AND value = 'everlast-lm')
        OR ${service} IN ('Vertex AI', 'Cloud Document AI', 'Cloud Speech-to-Text')
      )
      AND (
        NOT EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'environment')
        OR EXISTS (SELECT 1 FROM UNNEST(${labels}) WHERE key = 'environment' AND value = @environment)
      )
    GROUP BY 1, 2, 3
    ORDER BY net_cost DESC
  `;
  const response = await httpFetch(`${api}/${encodeURIComponent(projectId)}/queries`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: sql,
      useLegacySql: false,
      location,
      parameterMode: "NAMED",
      queryParameters: [
        { name: "days", parameterType: { type: "INT64" }, parameterValue: { value: String(days) } },
        {
          name: "projectId",
          parameterType: { type: "STRING" },
          parameterValue: { value: projectId },
        },
        {
          name: "environment",
          parameterType: { type: "STRING" },
          parameterValue: { value: environment },
        },
      ],
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`BigQuery Billing HTTP ${response.status}: ${text.slice(0, 240)}`);
  }
  const json = await response.json();
  return (json.rows ?? []).map((row) => ({
    service: row.f[0]?.v ?? "Unknown",
    labelScope: row.f[1]?.v ?? "project-level",
    currency: row.f[2]?.v ?? "USD",
    grossCostUsd: Number(row.f[3]?.v ?? 0),
    netCostUsd: Number(row.f[4]?.v ?? 0),
  }));
}
