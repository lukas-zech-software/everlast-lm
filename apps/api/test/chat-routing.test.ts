import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { resolveEnterpriseGeminiConfig } from "@everlast-lm/cloud";
import { GoogleGenAI } from "@google/genai";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createGroundedModelFromEnv,
  AdkGroundedModel,
  DEFAULT_GROUNDED_MODEL_TIMEOUT_MS,
  ModelUnavailableError,
} from "../src/chat/model.ts";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("D23 grounded chat transport (FR-GC-01/02, NFR-SEC-01)", () => {
  it("rejects an unsupported dedicated region or missing project", () => {
    expect(() =>
      resolveEnterpriseGeminiConfig("flash", {
        VERTEX_PROJECT: "project",
        GEMINI_LOCATION: "global",
      }),
    ).toThrow("GEMINI_LOCATION must be eu");
    expect(() => resolveEnterpriseGeminiConfig("flash", { VERTEX_PROJECT: "  " })).toThrow(
      "required for enterprise Gemini",
    );
  });

  it("rejects thinking levels unsupported by the ADK LlmAgent boundary", () => {
    expect(
      () =>
        new AdkGroundedModel({
          project: "approved-project",
          location: "eu",
          model: "gemini-3.8-flash",
          thinkingConfig: { thinkingLevel: "XHIGH" as never },
        }),
    ).toThrow("Unsupported ADK thinking level: XHIGH");
  });

  it("sends chat and private probes to the pinned EU Flash route using ADC", async () => {
    // Supply fake ADC via local metadata and intercept generation only at the final SDK fetch.
    const metadata = createServer((request, response) => {
      if (
        request.url?.split("?")[0] !== "/computeMetadata/v1/instance/service-accounts/default/token"
      ) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "Metadata-Flavor": "Google", "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          access_token: "fixture-adc-token",
          expires_in: 3600,
          token_type: "Bearer",
        }),
      );
    });
    metadata.listen(0, "127.0.0.1");
    await once(metadata, "listening");
    try {
      vi.stubEnv("GCE_METADATA_HOST", `127.0.0.1:${(metadata.address() as AddressInfo).port}`);
      vi.stubEnv("METADATA_SERVER_DETECTION", "assume-present");
      vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", undefined);
      vi.stubEnv("CLOUDSDK_CONFIG", "/nonexistent-everlast-adc-fixture");
      vi.stubEnv("GOOGLE_CLOUD_PROJECT", "sdk-project");
      vi.stubEnv("GOOGLE_CLOUD_LOCATION", "global");
      vi.stubEnv("GOOGLE_GENAI_USE_VERTEXAI", "false");
      vi.stubEnv("GOOGLE_VERTEX_BASE_URL", "https://vertex-override.invalid");
      vi.stubEnv("GOOGLE_GEMINI_BASE_URL", "https://developer-override.invalid");
      vi.stubEnv("GOOGLE_API_KEY", "fixture-developer-key");
      vi.stubEnv("GEMINI_API_KEY", undefined);

      const draft = { status: "not_in_sources", missing_topic: "world cup", sentences: [] };
      const responses = [draft, draft];
      const requests: Array<{ url: URL; headers: Headers; body: Record<string, unknown> }> = [];
      const fetchMetadata = globalThis.fetch;
      vi.stubGlobal("fetch", async (url: string | URL | Request, init: RequestInit) => {
        const target = new URL(url instanceof Request ? url.url : url);
        if (target.host === process.env.GCE_METADATA_HOST) return fetchMetadata(url, init);
        requests.push({
          url: target,
          headers: new Headers(init.headers),
          body: JSON.parse(typeof init.body === "string" ? init.body : "{}") as Record<
            string,
            unknown
          >,
        });
        const result = responses.shift();
        return result
          ? Response.json({
              candidates: [
                {
                  content: { role: "model", parts: [{ text: JSON.stringify(result) }] },
                  finishReason: "STOP",
                },
              ],
            })
          : Response.json({ error: { code: 503, status: "UNAVAILABLE" } }, { status: 503 });
      });

      const model = createGroundedModelFromEnv({
        VERTEX_PROJECT: "approved-project",
        VERTEX_LOCATION: "europe-west4",
        CHAT_MODEL: "gemini-2.5-flash",
      });
      const chat = { question: "Who won the FIFA World Cup?", chunks: [], history: [] };
      expect(await model.generate(chat)).toEqual(draft);
      expect(await model.generate(chat)).toEqual(draft);
      await expect(model.generate(chat)).rejects.toBeInstanceOf(ModelUnavailableError);

      expect(requests).toHaveLength(3);
      for (const request of requests) {
        expect(request.url.origin).toBe("https://aiplatform.eu.rep.googleapis.com");
        expect(request.url.pathname).toMatch(
          /^\/v1(?:beta1)?\/projects\/approved-project\/locations\/eu\/publishers\/google\/models\/gemini-3\.8-flash:generateContent$/,
        );
        expect(request.url.searchParams.has("key")).toBe(false);
        expect(request.headers.has("x-goog-api-key")).toBe(false);
        expect(request.headers.get("authorization")).toBe("Bearer fixture-adc-token");
        expect(request.body.generationConfig).toMatchObject({
          thinkingConfig: { thinkingLevel: "LOW" },
          responseMimeType: "application/json",
          responseJsonSchema: {
            type: "object",
            required: ["status", "sentences"],
          },
        });
        expect(request.body.generationConfig).not.toHaveProperty("responseSchema");
        expect(request.headers.get("x-server-timeout")).toBe("120");
      }
      expect(DEFAULT_GROUNDED_MODEL_TIMEOUT_MS).toBe(120_000);
      expect(model.id).toBe("vertex:eu:gemini-3.8-flash");
      expect(requests[0]!.body.generationConfig).not.toHaveProperty("maxOutputTokens");
      expect(requests[1]!.body.generationConfig).not.toHaveProperty("maxOutputTokens");
      expect(requests[2]!.body.generationConfig).not.toHaveProperty("maxOutputTokens");

      // Downstream consumers use the same options with their direct SDK client.
      const lite = resolveEnterpriseGeminiConfig("flash-lite", {
        GCP_PROJECT_ID: "approved-project",
        GEMINI_LOCATION: "eu",
        VERTEX_LOCATION: "europe-west4",
      });
      responses.push(draft);
      const sdk = new GoogleGenAI(lite.clientOptions);
      await sdk.models.generateContent({
        model: lite.model,
        contents: "Fixture",
        config: { thinkingConfig: lite.thinkingConfig },
      });
      expect(requests).toHaveLength(4);
      const direct = requests[3]!;
      expect(direct.url.origin).toBe("https://aiplatform.eu.rep.googleapis.com");
      expect(direct.url.pathname).toMatch(
        /\/projects\/approved-project\/locations\/eu\/publishers\/google\/models\/gemini-3\.5-flash-lite:generateContent$/,
      );
      expect(direct.url.searchParams.has("key")).toBe(false);
      expect(direct.headers.has("x-goog-api-key")).toBe(false);
      expect(direct.headers.get("authorization")).toBe("Bearer fixture-adc-token");
      expect(direct.body.generationConfig).toMatchObject({
        thinkingConfig: { thinkingLevel: "MINIMAL" },
      });
    } finally {
      await new Promise<void>((resolve, reject) =>
        metadata.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it("logs status, server-timing, and retry-after but no error text on non-OK Vertex responses", async () => {
    const metadata = createServer((request, response) => {
      if (
        request.url?.split("?")[0] !== "/computeMetadata/v1/instance/service-accounts/default/token"
      ) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "Metadata-Flavor": "Google", "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          access_token: "fixture-adc-token",
          expires_in: 3600,
          token_type: "Bearer",
        }),
      );
    });
    metadata.listen(0, "127.0.0.1");
    await once(metadata, "listening");
    const stdout = vi.spyOn(process.stdout, "write").mockImplementation(() => true);
    try {
      vi.stubEnv("GCE_METADATA_HOST", `127.0.0.1:${(metadata.address() as AddressInfo).port}`);
      vi.stubEnv("METADATA_SERVER_DETECTION", "assume-present");
      vi.stubEnv("GOOGLE_CLOUD_PROJECT", "sdk-project");
      vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", undefined);
      vi.stubEnv("CLOUDSDK_CONFIG", "/nonexistent-everlast-adc-fixture");

      const errorPayload = JSON.stringify({
        error: {
          code: 429,
          status: "RESOURCE_EXHAUSTED",
          message: "Resource exhausted (Bearer secret-token-value)",
        },
      });
      const fetchMetadata = globalThis.fetch;
      vi.stubGlobal("fetch", async (url: string | URL | Request, init: RequestInit) => {
        const target = new URL(url instanceof Request ? url.url : url);
        if (target.host === process.env.GCE_METADATA_HOST) return fetchMetadata(url, init);
        return new Response(errorPayload, {
          status: 429,
          headers: {
            "content-type": "application/json",
            "server-timing": "gfet4t7; dur=43831",
            "retry-after": "12",
          },
        });
      });

      const model = new AdkGroundedModel({
        project: "approved-project",
        location: "eu",
        model: "gemini-3.8-flash",
      });
      await expect(model.generate({ question: "Q?", chunks: [], history: [] })).rejects.toThrow(
        "Model error 429",
      );

      const lines = stdout.mock.calls
        .map(([chunk]) => String(chunk))
        .flatMap((text) => text.split("\n"))
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const entry = lines.find((l) => l.message === "Vertex AI grounded chat HTTP error");
      expect(entry).toMatchObject({
        severity: "WARNING",
        upstream_status: 429,
        server_timing: "gfet4t7; dur=43831",
        retry_after: "12",
        error_code: 429,
        error_status: "RESOURCE_EXHAUSTED",
      });
      expect(entry).not.toHaveProperty("error_body");
      expect(JSON.stringify(entry)).not.toContain("Resource exhausted");
    } finally {
      stdout.mockRestore();
      await new Promise<void>((resolve, reject) =>
        metadata.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it("preserves abortSignal.reason as Model request timed out instead of INVOCATION_ABORTED", async () => {
    const model = new AdkGroundedModel({
      project: "test",
      location: "eu",
      model: "gemini-3.8-flash",
      timeoutMs: 30,
    });
    vi.spyOn(model.llm, "generateContentAsync").mockImplementation(
      // eslint-disable-next-line require-yield -- waits for abort before emitting anything
      async function* (_req, _stream, abortSignal) {
        await new Promise((_resolve, reject) => {
          const rejectReason = () => {
            const reason: unknown = abortSignal?.reason;
            reject(reason instanceof Error ? reason : new Error("aborted"));
          };
          if (abortSignal?.aborted) {
            rejectReason();
            return;
          }
          abortSignal?.addEventListener("abort", rejectReason, { once: true });
        });
      },
    );

    await expect(model.generate({ question: "Q?", chunks: [], history: [] })).rejects.toThrow(
      "Model request timed out",
    );
  });

  it("preserves a caller abort reason instead of INVOCATION_ABORTED", async () => {
    const model = new AdkGroundedModel({
      project: "test",
      location: "eu",
      model: "gemini-3.8-flash",
      timeoutMs: 5_000,
    });
    const controller = new AbortController();
    vi.spyOn(model.llm, "generateContentAsync").mockImplementation(
      // eslint-disable-next-line require-yield -- waits for caller abort
      async function* (_req, _stream, abortSignal) {
        await new Promise((_resolve, reject) => {
          abortSignal?.addEventListener("abort", () => reject(new Error("inner abort")), {
            once: true,
          });
        });
      },
    );

    const pending = model.generate({
      question: "Q?",
      chunks: [],
      history: [],
      signal: controller.signal,
    });
    controller.abort(new Error("caller cancelled"));
    await expect(pending).rejects.toThrow("caller cancelled");
  });

  it("converts nullable responseSchema fields to standard JSON Schema for responseJsonSchema", async () => {
    const metadata = createServer((request, response) => {
      if (
        request.url?.split("?")[0] !== "/computeMetadata/v1/instance/service-accounts/default/token"
      ) {
        response.writeHead(404).end();
        return;
      }
      response.writeHead(200, { "Metadata-Flavor": "Google", "Content-Type": "application/json" });
      response.end(
        JSON.stringify({
          access_token: "fixture-adc-token",
          expires_in: 3600,
          token_type: "Bearer",
        }),
      );
    });
    metadata.listen(0, "127.0.0.1");
    await once(metadata, "listening");
    try {
      vi.stubEnv("GCE_METADATA_HOST", `127.0.0.1:${(metadata.address() as AddressInfo).port}`);
      vi.stubEnv("METADATA_SERVER_DETECTION", "assume-present");
      vi.stubEnv("GOOGLE_CLOUD_PROJECT", "sdk-project");
      vi.stubEnv("GOOGLE_APPLICATION_CREDENTIALS", undefined);
      vi.stubEnv("CLOUDSDK_CONFIG", "/nonexistent-everlast-adc-fixture");

      let body: Record<string, unknown> | undefined;
      const fetchMetadata = globalThis.fetch;
      vi.stubGlobal("fetch", async (url: string | URL | Request, init: RequestInit) => {
        const target = new URL(url instanceof Request ? url.url : url);
        if (target.host === process.env.GCE_METADATA_HOST) return fetchMetadata(url, init);
        body = JSON.parse(typeof init.body === "string" ? init.body : "{}") as Record<
          string,
          unknown
        >;
        return Response.json({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ text: JSON.stringify({ status: "not_in_sources", sentences: [] }) }],
              },
              finishReason: "STOP",
            },
          ],
        });
      });

      const model = new AdkGroundedModel({
        project: "approved-project",
        location: "eu",
        model: "gemini-3.8-flash",
        codeExecution: true,
      });
      await model.generate({ question: "Sum?", chunks: [], history: [] });

      const config = body?.generationConfig as Record<string, unknown>;
      expect(config).not.toHaveProperty("responseSchema");
      expect(config.responseJsonSchema).toMatchObject({
        type: "object",
        required: ["status", "sentences"],
        properties: {
          computation: {
            properties: {
              dataset: {
                items: {
                  properties: {
                    unit: { type: ["string", "null"] },
                  },
                },
              },
            },
          },
        },
      });
      expect(JSON.stringify(config.responseJsonSchema)).not.toContain('"nullable"');
    } finally {
      await new Promise<void>((resolve, reject) =>
        metadata.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});
