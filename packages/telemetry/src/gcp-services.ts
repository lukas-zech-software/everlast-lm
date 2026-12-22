import type { EverlastGcpOperation, GcpClientService } from "./generated/enums.ts";

/**
 * Table-driven Google Cloud request classifier (FR-012, FR-018, research R9; [021-observability-telemetry] T044).
 * Maps an outbound request (host, path, method) to the bounded `gcp.client.service` and `everlast.gcp.operation`
 * values. Non-Google hosts return `undefined`, so their spans get no Google attributes; the export filter drops their
 * host and URL (FR-018). An unknown `*.googleapis.com` host or path is `other`, never a raw value.
 */

export interface GoogleRequest {
  /** `host[:port]` or hostname. */
  readonly host: string;
  /** Path with optional query string. */
  readonly path: string;
  readonly method: string;
}

export interface GoogleClassification {
  readonly service: GcpClientService;
  readonly operation: EverlastGcpOperation;
}

type OperationRule = (
  path: string,
  method: string,
  query: string,
) => EverlastGcpOperation | undefined;

const METADATA_HOSTS = new Set(["metadata.google.internal", "169.254.169.254"]);
const GOOGLEAPIS = /^(?:[a-z0-9-]+\.)*googleapis\.com$/;
const LONG_RUNNING = /\/operations\/[^/]+$/;

/** The first operation whose path suffix matches. */
function bySuffix(
  path: string,
  table: ReadonlyArray<readonly [string, EverlastGcpOperation]>,
): EverlastGcpOperation | undefined {
  return table.find(([suffix]) => path.endsWith(suffix))?.[1];
}

/** A suffix table plus long-running operation polls (`…/operations/{id}`). */
function withOperations(
  table: ReadonlyArray<readonly [string, EverlastGcpOperation]>,
): OperationRule {
  return (path) => bySuffix(path, table) ?? (LONG_RUNNING.test(path) ? "get_operation" : undefined);
}

const AIPLATFORM_SUFFIXES: ReadonlyArray<readonly [string, EverlastGcpOperation]> = [
  [":generateContent", "generate_content"],
  [":streamGenerateContent", "generate_content"],
  [":countTokens", "count_tokens"],
  [":embedContent", "embed_content"],
  [":batchEmbedContents", "embed_content"],
  [":predict", "embed_content"],
  [":execute", "sandbox_execute"],
];

function aiplatform(path: string, method: string): EverlastGcpOperation | undefined {
  const known = bySuffix(path, AIPLATFORM_SUFFIXES);
  if (known) return known;
  if (path.endsWith("/sandboxEnvironments") && method === "POST") return "sandbox_create";
  if (/\/sandboxEnvironments\/[^/:]+$/.test(path) && method === "DELETE") return "sandbox_delete";
  return LONG_RUNNING.test(path) ? "get_operation" : undefined;
}

function storage(path: string, method: string, query: string): EverlastGcpOperation | undefined {
  if (path.startsWith("/upload/")) return "upload";
  if (path.startsWith("/download/") || /(?:^|&)alt=media(?:&|$)/.test(query)) return "download";
  if (!/^\/storage\/v1\/b\/[^/]+\/o\/[^/]+$/.test(path)) return undefined;
  if (method === "DELETE") return "delete";
  return method === "GET" ? "get_metadata" : undefined;
}

function secretmanager(path: string, method: string): EverlastGcpOperation | undefined {
  const known = bySuffix(path, [
    [":access", "access_version"],
    [":addVersion", "add_version"],
  ]);
  if (known) return known;
  return method === "POST" && path.endsWith("/secrets") ? "create_secret" : undefined;
}

function drive(path: string): EverlastGcpOperation | undefined {
  if (/^\/drive\/v3\/files\/[^/]+\/export$/.test(path)) return "files_export";
  if (/^\/drive\/v3\/files\/[^/]+$/.test(path)) return "files_get";
  return path.startsWith("/drive/v3/operations/") ? "get_operation" : undefined;
}

function securetoken(path: string): EverlastGcpOperation | undefined {
  if (path.startsWith("/robot/v1/metadata/x509/")) return "public_keys";
  return path === "/v1/token" ? "token" : undefined;
}

function sqladmin(path: string, method: string): EverlastGcpOperation | undefined {
  if (/^\/v1\/projects\/[^/]+\/instances\/[^/]+$/.test(path)) {
    if (method === "GET") return "get_instance";
    if (method === "PATCH") return "patch_instance";
  }
  return LONG_RUNNING.test(path) ? "get_operation" : undefined;
}

const RULES: Readonly<Record<GcpClientService, OperationRule>> = {
  aiplatform,
  modelarmor: withOperations([
    [":sanitizeUserPrompt", "sanitize_user_prompt"],
    [":sanitizeModelResponse", "sanitize_model_response"],
  ]),
  documentai: withOperations([[":process", "process"]]),
  speech: withOperations([
    [":recognize", "recognize"],
    [":batchRecognize", "batch_recognize"],
  ]),
  storage,
  iamcredentials: (path) => bySuffix(path, [[":signBlob", "sign_blob"]]),
  cloudtasks: (path, method) =>
    method === "POST" && path.endsWith("/tasks") ? "create_task" : undefined,
  run: withOperations([[":run", "run_job"]]),
  identitytoolkit: (path) =>
    bySuffix(path, [
      ["accounts:lookup", "accounts_lookup"],
      ["accounts:update", "accounts_update"],
      ["/config", "config"],
    ]),
  securetoken,
  secretmanager,
  drive,
  oauth2: (path) => (path === "/token" || path === "/oauth2/v4/token" ? "token" : undefined),
  metadata: (path) => (path.endsWith("/token") ? "token" : undefined),
  cloudsql: () => "query",
  sqladmin,
  other: () => undefined,
};

const SERVICE_BY_LABEL: ReadonlySet<string> = new Set([
  "aiplatform",
  "cloudtasks",
  "documentai",
  "iamcredentials",
  "identitytoolkit",
  "modelarmor",
  "oauth2",
  "run",
  "secretmanager",
  "securetoken",
  "speech",
  "sqladmin",
  "storage",
]);

/** `www.googleapis.com` serves several APIs; the path prefix decides. */
function wwwService(path: string): GcpClientService {
  if (path.startsWith("/drive/")) return "drive";
  if (path.startsWith("/robot/v1/metadata/x509/securetoken")) return "securetoken";
  if (path.startsWith("/storage/") || path.startsWith("/upload/storage/")) return "storage";
  if (path.startsWith("/oauth2/")) return "oauth2";
  return "other";
}

function serviceOf(hostname: string, path: string): GcpClientService | undefined {
  if (METADATA_HOSTS.has(hostname)) return "metadata";
  if (!GOOGLEAPIS.test(hostname)) return undefined;
  const first = hostname.slice(0, -".googleapis.com".length).split(".")[0] ?? "";
  if (first === "www") return wwwService(path);
  // Regional endpoints prefix the location: `europe-west4-aiplatform`, `eu-documentai`.
  const label = first.slice(first.lastIndexOf("-") + 1);
  return SERVICE_BY_LABEL.has(label) ? (label as GcpClientService) : "other";
}

export function classifyGoogleRequest(request: GoogleRequest): GoogleClassification | undefined {
  const hostname = request.host.replace(/:\d+$/, "").toLowerCase();
  const queryAt = request.path.indexOf("?");
  const path = queryAt === -1 ? request.path : request.path.slice(0, queryAt);
  const query = queryAt === -1 ? "" : request.path.slice(queryAt + 1);
  const service = serviceOf(hostname, path);
  if (!service) return undefined;
  return {
    service,
    operation: RULES[service](path, request.method.toUpperCase(), query) ?? "other",
  };
}
