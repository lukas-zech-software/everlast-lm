import http from "node:http";
import pg from "pg";

/**
 * [021-observability-telemetry] T007 fixture (NFR-OBS-01, research R5): a type-stripped TypeScript server like
 * `worker`. Each request runs one `pg` query and one `fetch` to a local double, so a preloaded SDK must produce a
 * SERVER span with a `pg` CLIENT span and an `undici` CLIENT span in one trace.
 */
const pool = new pg.Pool({ connectionString: process.env.TEST_DATABASE_URL, max: 2 });
const target = process.env.SPIKE_FETCH_URL ?? "";

const server = http.createServer((req, res) => {
  if (req.url === "/healthz") {
    res.writeHead(200).end("ok");
    return;
  }
  pool
    .query("SELECT 1 AS one")
    .then(() => fetch(target))
    .then((response) => response.text())
    .then(() => res.writeHead(200).end("done"))
    .catch(() => res.writeHead(500).end());
});

server.listen(0, "127.0.0.1", () => {
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  console.log(JSON.stringify({ severity: "INFO", message: "spike listening", port }));
});

process.once("SIGTERM", () => {
  server.close();
  void pool.end().then(() => process.exit(0));
});
