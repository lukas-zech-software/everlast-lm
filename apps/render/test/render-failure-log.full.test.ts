import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { captureLogLines, type CapturedLogLines } from "@everlast-lm/testkit/telemetry";
import { logRenderFailure, logRenderSuccess } from "../src/main.ts";

/**
 * [021-observability-telemetry] T090 — content mode `full` in `render` (DEV-10, D29; FR-036). Runs in the `unit-full`
 * project. Redaction point R15: converter output and object names reach the log on `dev`.
 */
describe("render logs in content mode full (R15)", () => {
  let capture: CapturedLogLines;
  beforeEach(() => {
    capture = captureLogLines();
  });
  afterEach(() => capture.restore());

  const request = {
    operationId: "op-1",
    command: "audio-to-flac" as const,
    inputObject: "notebooks/n1/sources/s1/input.m4a",
    outputObject: "notebooks/n1/sources/s1/output.flac",
  };

  it("logs the converter message and the object names on failure", () => {
    const err = Object.assign(
      new Error("Command failed: ffmpeg -i in.m4a\nMetadata:\n  title: SECRET-DOC-TITLE"),
      { code: 1, signal: null, killed: false, stderr: "title: SECRET-DOC-TITLE" },
    );
    logRenderFailure(request, err);
    const entry = capture.entries()[0];
    expect(entry).toMatchObject({
      scope: "render.execution",
      operation_id: "op-1",
      input_object: request.inputObject,
      output_object: request.outputObject,
      exit_code: 1,
    });
    expect(String(entry!.error_message)).toContain("SECRET-DOC-TITLE");
    expect(entry!.details).toMatchObject({ stderr: "title: SECRET-DOC-TITLE" });
  });

  it("logs the object names on success", () => {
    logRenderSuccess(request, { bytes: 42 });
    expect(capture.entries()[0]).toMatchObject({
      message: "render finished",
      input_object: request.inputObject,
      output_object: request.outputObject,
      bytes: 42,
    });
  });
});
