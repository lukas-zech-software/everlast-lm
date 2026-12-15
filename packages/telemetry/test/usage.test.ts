import { metrics, trace, type MeterProvider } from "@opentelemetry/api";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { setLogProject } from "../src/logger.ts";
import { recordUsage, type UsageInput } from "../src/usage.ts";
import { memorySdk } from "./support/memory-sdk.ts";

/**
 * [021-observability-telemetry] T055 — `recordUsage` adds one `everlast.notebook.actions` increment and writes one
 * `everlast.usage` log event, and never fails the action (FR-022, FR-024, FR-025, NFR-OBS-04). The log event is checked
 * against a Zod mirror of the usage part of `contracts/log-entry.schema.json`.
 */

const UsageEvent = z
  .object({
    severity: z.literal("INFO"),
    message: z.string(),
    event_name: z.literal("everlast.usage"),
    "everlast.action": z.enum([
      "notebook.created",
      "notebook.opened",
      "notebook.deleted",
      "source.added",
      "source.removed",
      "chat.turn",
      "note.saved",
      "studio.requested",
      "studio.finished",
    ]),
    "everlast.outcome": z.enum(["none", "answered", "refused", "failed", "completed", "cancelled"]),
    "everlast.notebook.id": z.uuid(),
    "user.id": z.string().min(1),
    "everlast.source.media_type": z.string().max(64).optional(),
    "everlast.studio.artifact_type": z.string().max(64).optional(),
    "logging.googleapis.com/trace": z.string().optional(),
    "logging.googleapis.com/spanId": z.string().optional(),
  })
  .loose();

const NOTEBOOK = "6f1c2b9e-7d1a-4c3e-9a51-2f0e8b7c4d11";
const USER = "0b8e6c1d-2a3f-4e5d-8c7b-9a0f1e2d3c4b";
const telemetry = memorySdk("usage-test");
let stdout: string[] = [];

beforeEach(async () => {
  await telemetry.restart();
  setLogProject("everlast-test");
  stdout = [];
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout.push(...String(chunk).split("\n").filter(Boolean));
    return true;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await telemetry.stop();
});

const usageEvents = () =>
  stdout
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => entry.event_name === "everlast.usage");

describe("recordUsage (FR-022, FR-024, FR-025)", () => {
  it("adds 1 to everlast.notebook.actions with exactly the given attributes", async () => {
    recordUsage({
      action: "source.added",
      notebookId: NOTEBOOK,
      userId: USER,
      outcome: "none",
      mediaType: "application/pdf",
    });
    const points = (await telemetry.metricPoints()).filter(
      (p) => p.name === "everlast.notebook.actions",
    );
    expect(points).toEqual([
      {
        name: "everlast.notebook.actions",
        value: 1,
        attributes: {
          "everlast.action": "source.added",
          "everlast.notebook.id": NOTEBOOK,
          "user.id": USER,
          "everlast.outcome": "none",
          "everlast.source.media_type": "application/pdf",
        },
      },
    ]);
  });

  it("writes one schema-valid usage event, with trace fields inside a span", async () => {
    await trace.getTracer("test").startActiveSpan("request", (span) => {
      recordUsage({
        action: "studio.requested",
        notebookId: NOTEBOOK,
        userId: USER,
        outcome: "none",
        artifactType: "report",
      });
      span.end();
      return Promise.resolve();
    });
    const events = usageEvents();
    expect(events).toHaveLength(1);
    const event = UsageEvent.parse(events[0]);
    expect(event).toMatchObject({
      "everlast.action": "studio.requested",
      "everlast.notebook.id": NOTEBOOK,
      "user.id": USER,
      "everlast.studio.artifact_type": "report",
    });
    expect(event["logging.googleapis.com/trace"]).toMatch(
      /^projects\/everlast-test\/traces\/[0-9a-f]{32}$/,
    );
    expect(event["logging.googleapis.com/spanId"]).toMatch(/^[0-9a-f]{16}$/);
  });

  it("rejects actions and outcomes outside the registry enums at compile time", () => {
    const typeChecks = () => {
      // @ts-expect-error -- not an `everlast.action` value
      const action: UsageInput["action"] = "notebook.renamed";
      // @ts-expect-error -- not an `everlast.outcome` value
      const outcome: UsageInput["outcome"] = "ok";
      recordUsage({ action, notebookId: NOTEBOOK, userId: USER, outcome });
    };
    expect(typeChecks).toBeTypeOf("function");
  });

  it("swallows a throwing meter and a throwing log stream", async () => {
    await telemetry.stop();
    const throwing = {
      getMeter: () => {
        throw new Error("meter down");
      },
    } as unknown as MeterProvider;
    metrics.setGlobalMeterProvider(throwing);
    vi.spyOn(process.stdout, "write").mockImplementation(() => {
      throw new Error("stdout closed");
    });
    expect(() => {
      recordUsage({ action: "chat.turn", notebookId: NOTEBOOK, userId: USER, outcome: "failed" });
    }).not.toThrow();
    metrics.disable();
  });
});
