/** A local stand-in for BigQuery, so that the tests use Google's real client library (FR-BI-02). */
import { createServer } from "node:http";
import { after } from "node:test";
import { createBigQuery } from "../../../business-intelligence/scripts/google-api.mjs";

const JOB = "job-1";

async function readBody(request) {
  const chunks = await Array.fromAsync(request);
  return chunks.length > 0 ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : undefined;
}

/**
 * @param {{ location?: string, field?: string, columns: Record<string, "STRING" | "FLOAT">, rows: unknown[][],
 *   unfinished?: number, failure?: string }} options `unfinished` is the number of answers without a result
 */
export async function bigQueryStub({
  location = "EU",
  field = "cost",
  columns,
  rows,
  unfinished = 0,
  failure,
}) {
  const requests = [];
  let waiting = unfinished;
  const answer = (method, path) => {
    const jobReference = { projectId: "everlast-test", jobId: JOB, location };
    if (path.includes("/tables/")) {
      return { location, schema: { fields: [{ name: field, type: "FLOAT" }] } };
    }
    if (method === "POST") return { jobReference, status: { state: "RUNNING" } };
    if (waiting > 0) {
      waiting -= 1;
      return { jobReference, jobComplete: false };
    }
    return {
      jobReference,
      jobComplete: true,
      schema: { fields: Object.entries(columns).map(([name, type]) => ({ name, type })) },
      rows: rows.map((row) => ({ f: row.map((v) => ({ v })) })),
      totalRows: String(rows.length),
    };
  };

  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const { method, headers } = request;
    requests.push({ method, path: url.pathname, url, headers, body: await readBody(request) });
    const hasFailed = failure && url.pathname.includes(`/queries/${JOB}`);
    response.writeHead(hasFailed ? 400 : 200, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify(
        hasFailed
          ? { error: { code: 400, message: failure, errors: [{ reason: "stopped" }] } }
          : answer(method, url.pathname),
      ),
    );
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  after(() => {
    server.closeAllConnections();
    server.close();
  });
  const apiEndpoint = `http://127.0.0.1:${server.address().port}`;
  return {
    requests,
    createBigQuery: (access) => createBigQuery(access, { apiEndpoint }),
    /** The query that was started, with its parameters as an object. */
    query() {
      const { body } = requests.find(({ method }) => method === "POST");
      const { query, queryParameters } = body.configuration.query;
      const parameters = Object.fromEntries(
        queryParameters.map(({ name, parameterValue }) => [name, parameterValue.value]),
      );
      return { query, parameters, location: body.jobReference.location };
    },
  };
}

/** The columns of both billing queries. */
export const HOSTING_COLUMNS = {
  service_name: "STRING",
  app: "STRING",
  currency: "STRING",
  gross_cost: "STRING",
  last_day: "STRING",
};
export const BILLING_COLUMNS = {
  service_name: "STRING",
  label_scope: "STRING",
  currency: "STRING",
  gross_cost: "FLOAT",
  net_cost: "FLOAT",
};
