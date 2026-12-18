import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createEnterpriseStructuredGenerator,
  StructuredGenerationError,
  type GenAiFactoryOptions,
} from "../src/index.ts";
import { logFailure } from "../src/log.ts";

/**
 * [021-observability-telemetry] T088 — content mode `full` (DEV-10, D29; FR-036, FR-038). Runs in the `unit-full`
 * project. Redaction points R8/R9 (`logFailure`) and R12/R17 (structured generation) of the plan amendment.
 */

const BLUEBIRD = "Project Bluebird";
let written: Array<{ stream: "stdout" | "stderr"; line: string }> = [];
const entries = () => written.map((w) => JSON.parse(w.line) as Record<string, unknown>);

beforeEach(() => {
  written = [];
  for (const stream of ["stdout", "stderr"] as const) {
    vi.spyOn(process[stream], "write").mockImplementation((chunk) => {
      for (const raw of String(chunk).split("\n").filter(Boolean))
        written.push({ stream, line: raw });
      return true;
    });
  }
});
afterEach(() => vi.restoreAllMocks());

describe("logFailure in content mode full (R8, R9)", () => {
  it("ignores messages: none and logs message, full stack, cause chain and masked properties", () => {
    const err = Object.assign(
      new Error(`model said: ${BLUEBIRD}`, { cause: new Error("upstream detail: quota") }),
      { code: "E_MODEL", config: { headers: { Authorization: "Bearer tok-1" } } },
    );
    logFailure("chat.turn", { request_id: "r-1" }, err, "ERROR", { messages: "none" });
    const [entry] = entries();
    expect(written[0]!.stream).toBe("stderr");
    expect(entry).toMatchObject({
      severity: "ERROR",
      scope: "chat.turn",
      request_id: "r-1",
      error_name: "Error",
      error_message: `model said: ${BLUEBIRD}`,
      error_code: "E_MODEL",
      cause_name: "Error",
      cause_message: "upstream detail: quota",
    });
    expect(String(entry!.message)).toBe(`chat.turn failed: Error: model said: ${BLUEBIRD}`);
    expect(String(entry!.stack)).toMatch(new RegExp(`^Error: model said: ${BLUEBIRD}\\n {4}at `));
    expect(entry!.causes).toEqual([expect.objectContaining({ message: "upstream detail: quota" })]);
    expect(entry!.details).toMatchObject({ config: { headers: { Authorization: "[masked]" } } });
    expect(written[0]!.line).not.toContain("tok-1");
  });
});

function failingTransport(failure: () => Promise<{ text?: string }>) {
  return vi.fn((_options: GenAiFactoryOptions) => ({
    models: { generateContent: vi.fn(failure) },
  }));
}

const input = (cachedContent?: string) => ({
  contents: { question: BLUEBIRD },
  responseSchema: { type: "OBJECT", properties: { ok: { type: "BOOLEAN" } }, required: ["ok"] },
  schema: {
    safeParse: (data: unknown) =>
      (data as { ok?: unknown }).ok === true
        ? ({ success: true, data } as const)
        : ({ success: false } as const),
  },
  ...(cachedContent ? { cachedContent } : {}),
});

describe("structured generation in content mode full (R12, R17)", () => {
  it("logs the upstream message for private-cache calls and keeps the original as cause", async () => {
    const upstream = Object.assign(new Error(`cached prompt rejected: ${BLUEBIRD}`), {
      status: 400,
    });
    const client = createEnterpriseStructuredGenerator(
      "flash",
      { VERTEX_PROJECT: "p" },
      { createClient: failingTransport(() => Promise.reject(upstream)), timeoutMs: 20_000 },
    );
    const error = await client
      .generateStructured(input("projects/p/locations/eu/cachedContents/c") as never)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(StructuredGenerationError);
    expect((error as Error).cause).toBe(upstream);
    const logged = entries().find((e) => e.message === "Vertex AI structured generation failed");
    expect(logged?.upstream_message).toBe(`cached prompt rejected: ${BLUEBIRD}`);
    expect(String(logged?.stack)).toContain("cached prompt rejected");
  });

  it("logs the rejected model output", async () => {
    const client = createEnterpriseStructuredGenerator(
      "flash",
      { VERTEX_PROJECT: "p" },
      {
        createClient: failingTransport(() =>
          Promise.resolve({ text: `not json about ${BLUEBIRD}` }),
        ),
        timeoutMs: 20_000,
      },
    );
    await expect(client.generateStructured(input() as never)).rejects.toBeInstanceOf(
      StructuredGenerationError,
    );
    const logged = entries().find((e) => e.message === "Vertex AI structured output rejected");
    expect(logged).toMatchObject({
      reason: "invalid_json",
      response_text: `not json about ${BLUEBIRD}`,
    });
  });
});
