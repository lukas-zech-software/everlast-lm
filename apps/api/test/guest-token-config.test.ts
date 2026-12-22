import { describe, expect, it } from "vitest";
import { loadApiConfig } from "../src/config/api-config.ts";
import { GuestTokenService } from "../src/guest/guest-token.ts";

/**
 * [022-guest-invitation-access] T006 — Guest HMAC-SHA256 session token crypto & fail-closed guest ApiConfig
 * (FR-GA-01, FR-GA-02, FR-GA-06).
 */
describe("GuestTokenService & ApiConfig guest settings (FR-GA-01, FR-GA-02, FR-GA-06)", () => {
  const key = Buffer.from("0123456789abcdef0123456789abcdef", "utf8");

  it("signs and verifies everlast_gst_v1 tokens and rejects tampered, expired, or wrong-prefix tokens", () => {
    let nowMs = 1_800_000_000_000;
    const tokens = new GuestTokenService(key, () => nowMs);
    const signed = tokens.sign({
      sessionId: "00000000-0000-4000-8000-000000000001",
      guestUserId: "00000000-0000-4000-8000-000000000002",
      expiresAt: new Date(nowMs + 3_600_000),
    });
    expect(signed.startsWith("everlast_gst_v1.")).toBe(true);

    const verified = tokens.verify(signed);
    expect(verified).toEqual({
      ok: true,
      sessionId: "00000000-0000-4000-8000-000000000001",
      guestUserId: "00000000-0000-4000-8000-000000000002",
      expiresAt: new Date(nowMs + 3_600_000),
    });

    // Tampered payload
    const parts = signed.split(".");
    const tampered = `${parts[0]}.${parts[1]}x.${parts[2]}`;
    expect(tokens.verify(tampered)).toEqual({ ok: false, reason: "invalid" });

    // Wrong prefix
    expect(tokens.verify("eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.sig")).toEqual({
      ok: false,
      reason: "invalid",
    });

    // Expired
    nowMs += 3_600_001;
    expect(tokens.verify(signed)).toEqual({ ok: false, reason: "expired" });
  });

  it("fails closed when GUEST_ACCESS_ENABLED=true without valid GUEST_CONTACT_EMAIL or out-of-range idle minutes", () => {
    expect(() =>
      loadApiConfig({
        AUTH_MODE: "local",
        GUEST_ACCESS_ENABLED: "true",
      }),
    ).toThrow(/GUEST_CONTACT_EMAIL/);

    for (const badEmail of [
      "not-an-email",
      "a@b@c.com",
      "owner@.example.com",
      "owner@example.",
      "owner@a..b.com",
      `!@!.${"!.".repeat(5_000)}`,
    ]) {
      expect(() =>
        loadApiConfig({
          AUTH_MODE: "local",
          GUEST_ACCESS_ENABLED: "true",
          GUEST_CONTACT_EMAIL: badEmail,
        }),
      ).toThrow(/GUEST_CONTACT_EMAIL/);
    }

    expect(() =>
      loadApiConfig({
        AUTH_MODE: "local",
        GUEST_ACCESS_ENABLED: "true",
        GUEST_CONTACT_EMAIL: "owner@example.com",
        GUEST_IDLE_PAUSE_MINUTES: "2",
      }),
    ).toThrow(/GUEST_IDLE_PAUSE_MINUTES/);

    const ok = loadApiConfig({
      AUTH_MODE: "local",
      GUEST_ACCESS_ENABLED: "true",
      GUEST_CONTACT_EMAIL: "owner@example.com",
      GUEST_IDLE_PAUSE_MINUTES: "30",
    });
    expect(ok.guestAccessEnabled).toBe(true);
    expect(ok.guestContactEmail).toBe("owner@example.com");
    expect(ok.guestIdlePauseMinutes).toBe(30);
  });
});
