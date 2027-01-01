import { describe, expect, it } from "vitest";
import { describeHttpFailure } from "../src/chat/http-failure.ts";

const MESSAGE = "Invalid text: 'confidential source passage' (Bearer fixture-value)";
const failure = {
  code: 400,
  status: "INVALID_ARGUMENT",
  message: MESSAGE,
  details: [
    { reason: "RATE_LIMIT_EXCEEDED", metadata: { prompt: "confidential source passage" } },
    { reason: "confidential source passage" },
    { description: "confidential source passage" },
  ],
};

describe("Vertex HTTP failure log fields (NFR-SEC-01, DEV-10)", () => {
  it("keeps only code, status and reasons in redacted mode", () => {
    const expected = {
      error_code: 400,
      error_status: "INVALID_ARGUMENT",
      error_reasons: ["RATE_LIMIT_EXCEEDED"],
    };
    expect(describeHttpFailure(JSON.stringify({ error: failure }), false)).toEqual(expected);
    // Streaming endpoints wrap the error in an array.
    expect(describeHttpFailure(JSON.stringify([{ error: failure }]), false)).toEqual(expected);
  });

  it("logs nothing from a body that is not a well-formed Google error in redacted mode", () => {
    const bodies = [
      "",
      "<html>confidential</html>",
      "null",
      "[]",
      '{"error":"confidential"}',
      JSON.stringify({ error: { code: "confidential", status: "confidential text", details: {} } }),
    ];
    for (const body of bodies) {
      expect(describeHttpFailure(body, false)).toEqual({});
    }
  });

  it("adds the credential-masked, capped body in full mode", () => {
    const fields = describeHttpFailure(JSON.stringify({ error: failure }), true);
    expect(fields.error_body).toContain("confidential source passage");
    expect(fields.error_body).not.toContain("fixture-value");
    const capped = describeHttpFailure("x".repeat(20_000), true).error_body ?? "";
    expect(/x+/.exec(capped)?.[0]).toHaveLength(16_384);
  });
});
