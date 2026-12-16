import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  captureCodeLocation,
  getTelemetryContext,
  runWithTelemetryContext,
} from "../src/context.ts";
import { shutdownTelemetry, startTelemetry } from "../src/sdk.ts";
import { InMemorySpanExporter } from "@opentelemetry/sdk-trace-base";

/**
 * [021-observability-telemetry] T011 — the in-process telemetry context (FR-005, research R7). It carries the
 * feature, notebook, user and the calling code location; it is never exported as baggage.
 *
 * Recompile the source-map fixture after editing `fixtures/compiled/src/caller.ts`:
 *   F=packages/telemetry/test/fixtures/compiled; npx tsc --ignoreConfig $F/src/caller.ts --rootDir $F/src \
 *     --outDir $F/js --sourceMap --module nodenext --moduleResolution nodenext --target es2022 --types node \
 *     --skipLibCheck --noResolve --noCheck
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const NOTEBOOK = "4f9a1c2e-1111-4222-8333-444455556666";

describe("captureCodeLocation (NFR-OBS-01, NFR-SEC-01)", () => {
  it("preserves parentheses in a bare path and parses the final line and column", () => {
    expect(captureCodeLocation("Error\n    at async /workspace (copy)/a:b.ts:19:3")).toEqual({
      filePath: "/workspace (copy)/a:b.ts",
      lineNumber: 19,
    });
  });

  it("skips invalid frames and resolves a file URL with an aliased function", () => {
    const stack = [
      "Error",
      "    at skip (file:///broken%ZZ.ts:21:4)",
      "    at skip (/workspace/broken.ts:17:4",
      "    at async new Client.send [as post] (file:///workspace/my%20app.ts:42:11)",
    ].join("\n");
    expect(captureCodeLocation(stack)).toEqual({
      filePath: "/workspace/my app.ts",
      lineNumber: 42,
      functionName: "Client.send",
    });
  });
});

describe("runWithTelemetryContext", () => {
  it("is visible in nested async work and does not leak to sibling work", async () => {
    startTelemetry({ serviceName: "ctx", env: {}, spanExporter: new InMemorySpanExporter() });
    try {
      const seen: Array<string | undefined> = [];
      const sibling = async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        seen.push(getTelemetryContext()?.feature);
      };
      await Promise.all([
        runWithTelemetryContext(
          { feature: "chat", notebookId: NOTEBOOK, userId: "u-1" },
          async () => {
            await new Promise((resolve) => setTimeout(resolve, 1));
            const nested = await Promise.resolve().then(() => getTelemetryContext());
            expect(nested).toMatchObject({ feature: "chat", notebookId: NOTEBOOK, userId: "u-1" });
            seen.push(nested?.feature);
          },
        ),
        sibling(),
      ]);
      expect(seen.sort()).toEqual(["chat", undefined].sort());
      expect(getTelemetryContext()).toBeUndefined();
    } finally {
      await shutdownTelemetry();
    }
  });

  it("captures the repository-relative .ts location of the first caller outside packages/telemetry/src", () => {
    let location: ReturnType<typeof getTelemetryContext> extends infer C
      ? C extends { codeLocation: infer L }
        ? L
        : never
      : never;
    function callerUnderTest() {
      runWithTelemetryContext({ feature: "report" }, () => {
        location = getTelemetryContext()!.codeLocation;
      });
    }
    callerUnderTest();
    expect(location!.filePath).toBe("packages/telemetry/test/context.test.ts");
    expect(location!.lineNumber).toBeGreaterThan(0);
    expect(location!.functionName).toBe("callerUnderTest");
  });

  it("maps compiled frames back to .ts sources under --enable-source-maps (api runtime)", () => {
    const fixture = join(ROOT, "packages/telemetry/test/fixtures/compiled/js/caller.js");
    const result = spawnSync(process.execPath, ["--enable-source-maps", fixture], {
      cwd: ROOT,
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
    const location = JSON.parse(result.stdout.trim()) as {
      filePath: string;
      lineNumber: number;
      functionName: string;
    };
    expect(location.filePath).toBe("packages/telemetry/test/fixtures/compiled/src/caller.ts");
    expect(location.lineNumber).toBe(7);
    expect(location.functionName).toBe("compiledCaller");
  });
});
