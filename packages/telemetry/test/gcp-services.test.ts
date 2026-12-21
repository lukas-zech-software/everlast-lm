import { describe, expect, it } from "vitest";
import { classifyGoogleRequest } from "../src/gcp-services.ts";

/**
 * [021-observability-telemetry] T038 — Google Cloud request classification (FR-012, FR-018, research R9, NFR-OBS-02).
 * Every R9 row (host plus path prefix) maps to its `gcp.client.service` and `everlast.gcp.operation`.
 */

const P = "/v1/projects/p/locations/europe-west4";
const ROWS: Array<[method: string, url: string, service: string, operation: string]> = [
  [
    "POST",
    `https://aiplatform.eu.rep.googleapis.com/v1${P.slice(3)}/publishers/google/models/gemini-2.5-flash:generateContent`,
    "aiplatform",
    "generate_content",
  ],
  [
    "POST",
    `https://aiplatform.eu.rep.googleapis.com/v1${P.slice(3)}/publishers/google/models/gemini-2.5-flash:streamGenerateContent?alt=sse`,
    "aiplatform",
    "generate_content",
  ],
  [
    "POST",
    `https://europe-west4-aiplatform.googleapis.com${P}/publishers/google/models/gemini-2.5-flash:countTokens`,
    "aiplatform",
    "count_tokens",
  ],
  [
    "POST",
    `https://europe-west4-aiplatform.googleapis.com${P}/publishers/google/models/text-embedding-005:predict`,
    "aiplatform",
    "embed_content",
  ],
  [
    "POST",
    `https://europe-west4-aiplatform.googleapis.com${P}/publishers/google/models/gemini-embedding-001:embedContent`,
    "aiplatform",
    "embed_content",
  ],
  [
    "POST",
    `https://europe-west4-aiplatform.googleapis.com/v1beta1${P.slice(3)}/reasoningEngines/1/sandboxEnvironments`,
    "aiplatform",
    "sandbox_create",
  ],
  [
    "POST",
    `https://europe-west4-aiplatform.googleapis.com/v1beta1${P.slice(3)}/reasoningEngines/1/sandboxEnvironments/s1:execute`,
    "aiplatform",
    "sandbox_execute",
  ],
  [
    "DELETE",
    `https://europe-west4-aiplatform.googleapis.com/v1beta1${P.slice(3)}/reasoningEngines/1/sandboxEnvironments/s1`,
    "aiplatform",
    "sandbox_delete",
  ],
  [
    "POST",
    `https://modelarmor.europe-west4.rep.googleapis.com${P}/templates/t:sanitizeUserPrompt`,
    "modelarmor",
    "sanitize_user_prompt",
  ],
  [
    "POST",
    `https://modelarmor.europe-west4.rep.googleapis.com${P}/templates/t:sanitizeModelResponse`,
    "modelarmor",
    "sanitize_model_response",
  ],
  [
    "POST",
    `https://eu-documentai.googleapis.com/v1/projects/p/locations/eu/processors/x:process`,
    "documentai",
    "process",
  ],
  [
    "POST",
    `https://europe-west4-speech.googleapis.com/v2${P.slice(3)}/recognizers/_:recognize`,
    "speech",
    "recognize",
  ],
  [
    "POST",
    `https://europe-west4-speech.googleapis.com/v2${P.slice(3)}/recognizers/_:batchRecognize`,
    "speech",
    "batch_recognize",
  ],
  [
    "GET",
    `https://europe-west4-speech.googleapis.com/v2${P.slice(3)}/operations/42`,
    "speech",
    "get_operation",
  ],
  [
    "POST",
    "https://storage.googleapis.com/upload/storage/v1/b/bucket/o?uploadType=resumable",
    "storage",
    "upload",
  ],
  [
    "GET",
    "https://storage.googleapis.com/download/storage/v1/b/bucket/o/x?alt=media",
    "storage",
    "download",
  ],
  [
    "GET",
    "https://storage.googleapis.com/storage/v1/b/bucket/o/x?alt=media",
    "storage",
    "download",
  ],
  ["GET", "https://storage.googleapis.com/storage/v1/b/bucket/o/x", "storage", "get_metadata"],
  [
    "DELETE",
    "https://storage.googleapis.com/storage/v1/b/bucket/o/x?generation=1",
    "storage",
    "delete",
  ],
  [
    "POST",
    "https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/sa:signBlob",
    "iamcredentials",
    "sign_blob",
  ],
  [
    "POST",
    "https://cloudtasks.googleapis.com/v2/projects/p/locations/europe-west4/queues/q/tasks",
    "cloudtasks",
    "create_task",
  ],
  [
    "POST",
    "https://run.googleapis.com/v2/projects/p/locations/europe-west4/jobs/render:run",
    "run",
    "run_job",
  ],
  [
    "GET",
    "https://run.googleapis.com/v2/projects/p/locations/europe-west4/operations/o1",
    "run",
    "get_operation",
  ],
  [
    "POST",
    "https://identitytoolkit.googleapis.com/v1/projects/p/accounts:lookup",
    "identitytoolkit",
    "accounts_lookup",
  ],
  [
    "POST",
    "https://identitytoolkit.googleapis.com/v1/projects/p/accounts:update",
    "identitytoolkit",
    "accounts_update",
  ],
  [
    "GET",
    "https://identitytoolkit.googleapis.com/admin/v2/projects/p/config",
    "identitytoolkit",
    "config",
  ],
  [
    "GET",
    "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com",
    "securetoken",
    "public_keys",
  ],
  ["POST", "https://securetoken.googleapis.com/v1/token", "securetoken", "token"],
  [
    "GET",
    "https://secretmanager.googleapis.com/v1/projects/p/secrets/s/versions/latest:access",
    "secretmanager",
    "access_version",
  ],
  [
    "POST",
    "https://secretmanager.googleapis.com/v1/projects/p/secrets/s:addVersion",
    "secretmanager",
    "add_version",
  ],
  [
    "POST",
    "https://secretmanager.googleapis.com/v1/projects/p/secrets?secretId=s",
    "secretmanager",
    "create_secret",
  ],
  ["GET", "https://www.googleapis.com/drive/v3/files/f1?fields=id", "drive", "files_get"],
  [
    "GET",
    "https://www.googleapis.com/drive/v3/files/f1/export?mimeType=application/pdf",
    "drive",
    "files_export",
  ],
  ["GET", "https://www.googleapis.com/drive/v3/operations/op1", "drive", "get_operation"],
  ["POST", "https://oauth2.googleapis.com/token", "oauth2", "token"],
  [
    "GET",
    "https://sqladmin.googleapis.com/v1/projects/p/instances/everlast-dev",
    "sqladmin",
    "get_instance",
  ],
  [
    "PATCH",
    "https://sqladmin.googleapis.com/v1/projects/p/instances/everlast-dev",
    "sqladmin",
    "patch_instance",
  ],
];

describe("classifyGoogleRequest (FR-012)", () => {
  it.each(ROWS)("%s %s → %s/%s", (method, url, service, operation) => {
    const { host, pathname, search } = new URL(url);
    expect(classifyGoogleRequest({ host, path: `${pathname}${search}`, method })).toEqual({
      service,
      operation,
    });
  });

  it("maps an unknown *.googleapis.com host, and unknown paths of known hosts, to other/other", () => {
    expect(
      classifyGoogleRequest({ host: "newservice.googleapis.com", path: "/v1/x", method: "GET" }),
    ).toEqual({
      service: "other",
      operation: "other",
    });
    expect(
      classifyGoogleRequest({
        host: "cloudtasks.googleapis.com",
        path: "/v2/projects/p/locations",
        method: "GET",
      }),
    ).toEqual({ service: "cloudtasks", operation: "other" });
  });

  it("maps the metadata server to metadata (its spans are never created: UNTRACED_HOSTS in sdk.ts)", () => {
    for (const host of ["metadata.google.internal", "169.254.169.254"]) {
      const result = classifyGoogleRequest({
        host,
        path: "/computeMetadata/v1/instance/service-accounts/default/token",
        method: "GET",
      });
      expect(result).toEqual({ service: "metadata", operation: "token" });
    }
  });

  it("returns nothing for a non-Google host, with or without a port", () => {
    for (const host of [
      "intranet.example.test",
      "example.com:8443",
      "googleapis.com.evil.test",
      "127.0.0.1:8081",
    ]) {
      expect(
        classifyGoogleRequest({ host, path: "/googleapis.com/x", method: "GET" }),
      ).toBeUndefined();
    }
  });

  it("ignores the port and letter case of a Google host", () => {
    expect(
      classifyGoogleRequest({ host: "OAuth2.GoogleAPIs.com:443", path: "/token", method: "POST" }),
    ).toEqual({ service: "oauth2", operation: "token" });
  });
});
