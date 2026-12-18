import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import http, { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import https from "node:https";
import { connect, type AddressInfo, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  Agent,
  buildConnector,
  getGlobalDispatcher,
  setGlobalDispatcher,
  type Dispatcher,
} from "undici";

/**
 * TEST DOUBLE for every Google Cloud HTTP endpoint ([021-observability-telemetry] T043; FR-012, D24). The process-wide
 * `fetch` dispatcher and the default `node:https`/`node:http` agents (gaxios, and so `google-auth-library` and
 * `@google-cloud/storage`, use node-fetch over `node:https`) connect each `*.googleapis.com` host and the metadata
 * server to one local plain-HTTP server. The real adapters and the OpenTelemetry `undici`/`http` instrumentations run
 * unchanged while nothing reaches Google.
 * A generated service-account key file serves as Application Default Credentials; the double answers its OAuth token
 * exchange. Other origins (the local API) connect normally.
 */

export interface GoogleDoubleRequest {
  readonly method: string;
  readonly host: string;
  readonly path: string;
  readonly body: string;
}

export interface GoogleDoubleReply {
  readonly status?: number;
  readonly json?: unknown;
}

/** Answers one request; `undefined` falls back to `200 {}`. */
export type GoogleDoubleRoute = (
  request: GoogleDoubleRequest,
) => GoogleDoubleReply | undefined | Promise<GoogleDoubleReply | undefined>;

export interface GoogleDouble {
  /** Requests received so far, in order (token exchanges included). */
  readonly requests: () => GoogleDoubleRequest[];
  /** A service-account key file for `GOOGLE_APPLICATION_CREDENTIALS` (project `everlast-test`). */
  readonly credentialsFile: string;
  readonly route: (handler: GoogleDoubleRoute) => void;
  readonly close: () => Promise<void>;
}

const GOOGLE_HOST = /(?:^|\.)googleapis\.com$|^metadata\.google\.internal$|^169\.254\.169\.254$/i;
const TOKEN = { access_token: "test-access-token", expires_in: 3600, token_type: "Bearer" };

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    request.on("error", reject);
  });
}

function writeCredentials(dir: string): string {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
  const file = join(dir, "adc.json");
  writeFileSync(
    file,
    JSON.stringify({
      type: "service_account",
      project_id: "everlast-test",
      private_key_id: "test-key",
      private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
      client_email: "everlast-test@everlast-test.iam.gserviceaccount.com",
      client_id: "1",
      token_uri: "https://oauth2.googleapis.com/token",
    }),
  );
  return file;
}

/** Sends this agent's connections to Google hosts to the double; other hosts connect as usual. */
function routeGoogle<T extends http.Agent>(agent: T, toDouble: () => Socket): T {
  const direct = agent.createConnection.bind(agent);
  const routed = (options: { host?: string | null }, callback?: unknown) =>
    GOOGLE_HOST.test(options.host ?? "") ? toDouble() : direct(options, callback as never);
  agent.createConnection = routed;
  return agent;
}

export async function startGoogleDouble(initial?: GoogleDoubleRoute): Promise<GoogleDouble> {
  const received: GoogleDoubleRequest[] = [];
  let handler: GoogleDoubleRoute | undefined = initial;
  const server = createServer((request: IncomingMessage, response: ServerResponse) => {
    void (async () => {
      const seen: GoogleDoubleRequest = {
        method: request.method ?? "GET",
        host: (request.headers.host ?? "").replace(/:\d+$/, ""),
        path: request.url ?? "/",
        body: await readBody(request),
      };
      received.push(seen);
      const isToken = seen.host === "oauth2.googleapis.com" && seen.path.startsWith("/token");
      const reply = (await handler?.(seen)) ?? (isToken ? { json: TOKEN } : undefined);
      response
        .writeHead(reply?.status ?? 200, { "content-type": "application/json" })
        .end(JSON.stringify(reply?.json ?? {}));
    })();
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;

  const toDouble = (): Socket => connect(port, "127.0.0.1");
  // node:https and node:http: Google hosts get a plain socket to the double (the client still believes it is TLS).
  const previousHttps = https.globalAgent;
  const previousHttp = http.globalAgent;
  Reflect.set(https, "globalAgent", routeGoogle(new https.Agent({ keepAlive: false }), toDouble));
  Reflect.set(http, "globalAgent", routeGoogle(new http.Agent({ keepAlive: false }), toDouble));

  const previous: Dispatcher = getGlobalDispatcher();
  const direct = buildConnector({});
  setGlobalDispatcher(
    new Agent({
      connect: (options, callback) => {
        if (!GOOGLE_HOST.test(options.hostname)) {
          direct(options, callback);
          return;
        }
        const socket = toDouble();
        socket.once("connect", () => callback(null, socket));
        socket.once("error", (error) => callback(error, null));
      },
    }),
  );

  const dir = mkdtempSync(join(tmpdir(), "everlast-google-double-"));
  return {
    requests: () => [...received],
    credentialsFile: writeCredentials(dir),
    route: (next) => {
      handler = next;
    },
    close: async () => {
      setGlobalDispatcher(previous);
      Reflect.set(https, "globalAgent", previousHttps);
      Reflect.set(http, "globalAgent", previousHttp);
      await new Promise((resolve) => server.close(resolve));
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
