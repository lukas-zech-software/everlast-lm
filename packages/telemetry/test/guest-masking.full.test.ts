import { describe, expect, it } from "vitest";
import {
  FULL_TELEMETRY_CONTENT,
  maskCredentials,
  maskCredentialText,
} from "../src/content-mode.ts";

/**
 * [022-guest-invitation-access] T002 — Guest activation code & session token masking in `full` mode
 * (FR-GA-01, FR-GA-03, NFR-SEC-01, DEV-10 amended 2026-12-21, SC-002).
 */
describe("Guest credential masking in full telemetry mode (FR-GA-01, DEV-10)", () => {
  const syntheticGuestToken = `everlast_gst_v1.${"a".repeat(24)}.${"b".repeat(43)}`;
  const syntheticInviteCode = `g${"x".repeat(31)}`;

  it("runs under EVERLAST_TELEMETRY_CONTENT=full", () => {
    expect(FULL_TELEMETRY_CONTENT).toBe(true);
  });

  it("masks bare guest session tokens, /invite/<code> paths, and guest code keys", () => {
    const text = [
      `token=${syntheticGuestToken}`,
      `bare ${syntheticGuestToken} trailing`,
      `GET https://app.example/invite/${syntheticInviteCode}?foo=1`,
      `{"activation_code":"${syntheticInviteCode}","invite_code":"${syntheticInviteCode}","note":"kept"}`,
    ].join("\n");
    const maskedText = maskCredentialText(text);
    expect(maskedText).not.toContain(syntheticGuestToken);
    expect(maskedText).not.toContain(syntheticInviteCode);
    expect(maskedText).toContain("kept");

    const maskedObj = maskCredentials({
      activation_code: syntheticInviteCode,
      invite_code: syntheticInviteCode,
      guest_token: syntheticGuestToken,
      guestSessionToken: syntheticGuestToken,
      url: `/invite/${syntheticInviteCode}`,
      safe: "visible",
    }) as Record<string, unknown>;
    expect(maskedObj.activation_code).toBe("[masked]");
    expect(maskedObj.invite_code).toBe("[masked]");
    expect(maskedObj.guest_token).toBe("[masked]");
    expect(maskedObj.guestSessionToken).toBe("[masked]");
    expect(String(maskedObj.url)).not.toContain(syntheticInviteCode);
    expect(maskedObj.safe).toBe("visible");
  });
});
